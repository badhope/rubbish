"""Agent 执行层：LLM function calling 多轮工具循环。

宿主运行时传入学术工具集与系统提示词；模型自主选择工具取数后成文。
工具结果摘要化后回填（truncate_tool_result）；模型不可用/工具循环失败抛
AgentUnavailable，由 runtime 返回学术化的无模型兜底提示。
"""

from __future__ import annotations

import json
import time
from typing import Any

from . import db, llm
from .agent_errors import AgentUnavailable
from .agent_prompts import AGENT_SYSTEM, GENERAL_SYSTEM, WEB_SEARCH_MARKER
from .agent_stream import Emit, _now_ms, _stream_final_answer
from .agent_studio import studio_post_answer, studio_pre_tool  # noqa: F401
from .agent_tool_rank import rank_tools
from .agent_tooling import (
    DEFAULT_TOOL_TURNS,
    GENERAL_IMPL,
    GENERAL_TOOLS,
    _tool_summary,
    truncate_tool_result,
)
from .agent_turn import RepeatGuard, final_answer_result, wrap_up_answer
from .llm_client import llm_tool_limit
from .logging_utils import get_logger
from .observability import timed

_log = get_logger("agent")

_STALL_MARKERS = ("稍等", "请稍等", "等我", "我先取数", "我再核", "正在分析", "马上给")


def _looks_like_stall(text: str) -> bool:
    """模型把「过程承诺」当终答：没有 tool_calls，却只回一句「我先取数，稍等」。
    这种回答看似礼貌，实际用户拿不到任何结论；应当强制它基于已有工具结果成文。"""
    body = (text or "").strip()
    if not body or len(body) > 600:
        return False
    return any(marker in body for marker in _STALL_MARKERS)


def _drop_image_parts(messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """视觉模型不可用时的降级：把多模态 user 消息还原成纯文本，不丢问题。"""
    for message in messages:
        content = message.get("content")
        if not isinstance(content, list):
            continue
        texts = [
            str(part.get("text") or "")
            for part in content
            if isinstance(part, dict) and part.get("type") == "text"
        ]
        message["content"] = (
            "\n".join(t for t in texts if t).strip()
            + "\n\n（图片未能送入当前模型：请按文字问题回答，并明确说明无法读取图片内容。）"
        )
    return messages


WEB_SEARCH_INSTRUCTION = (
    "用户已开启联网搜索：涉及事实、文献、政策、统计数据或最新研究进展时，先调用 web_search 核实；"
    "检索词用简短关键词（中英文皆可），普通问答最多检索 1–2 次，"
    "拿到结果就直接作答，并在回答中用来源链接标注；"
    "查不到就说明查不到，不要凭记忆编造文献、数据或链接。"
)

DEEP_RESEARCH_INSTRUCTION = (
    "深度研究模式：先用 3 个不同角度各检索一次（例如概念与理论基础、近期实证或综述、反方证据与局限），"
    "再按需补充至多 3 次；最多共 6 次检索、10 轮工具调用。"
    "每次检索后先判断信息是否足够，不要只换同义词重复搜同一个问题。"
    "成文必须包含「结论」「依据」「局限与不确定性」「后续研究方向」「来源」五节；"
    "来源只列工具实际返回或正文真实出现的链接，并标注作者、年份或发布日期（若工具结果有）。"
    "资料不足时写明缺什么，不得用常识补造文献、数字或来源。"
)


async def run_agent(
    question: str,
    emit: Emit,
    history: list[dict[str, str]] | None = None,
    lang: str = "zh",
    *,
    system: str | None = None,
    tools_list: list[Any] | None = None,
    impl_map: dict[str, Any] | None = None,
    inject_memories: bool = True,
    session_context: str = "",
    deep_research: bool = False,
    images: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """跑一轮学术问答：模型自主调用工具后成文。失败抛 AgentUnavailable。"""
    cfg = await llm._config()
    if cfg is None:
        raise AgentUnavailable("未接入模型")

    web_on = WEB_SEARCH_MARKER in question
    if web_on:
        question = question.replace(WEB_SEARCH_MARKER, "").strip()

    # 超时走 LLM_TIMEOUT（默认 60s）：本地 CPU 模型 prefill 7k token 就要几分钟，
    # 写死 60s 会把"模型在算"误判成"模型不可用"。
    client = llm._get_client(cfg)
    from .agent_context import build_turn_context

    messages, role_temperature, _s = await build_turn_context(
        question,
        lang=lang,
        system=system,
        inject_memories=inject_memories,
        history=history,
        cfg=cfg,
        session_context=session_context,
        images=images,
    )
    if web_on:
        messages.append({"role": "system", "content": WEB_SEARCH_INSTRUCTION})
        if deep_research:
            messages.append({"role": "system", "content": DEEP_RESEARCH_INSTRUCTION})
    # 工具轮次上限与失败反思重试（设置中心控制，默认与历史一致）
    turn_cap = max(
        1, min(int((_s.get("agent_tool_turns") or DEFAULT_TOOL_TURNS) or DEFAULT_TOOL_TURNS), 30)
    )
    if deep_research:
        # 深研要给拆题、多角度检索与成文留足轮次；检索次数另有硬上限。
        turn_cap = max(turn_cap, 10)
    search_cap = 6 if deep_research else 2
    reflect = (_s.get("agent_reflect") or "on") != "off"
    # 上下文预算：按 token 而不是消息条数判断。工具结果（文献列表、项目总览）
    # 一条就可能上千 token，用条数判断会等到模型已经超窗才压缩。
    try:
        context_budget = int((_s.get("agent_context_tokens") or 12000) or 12000)
    except (TypeError, ValueError):
        context_budget = 12000
    context_budget = max(2000, min(context_budget, 128000))

    steps: list[dict[str, Any]] = []
    used_tools: list[str] = []
    tool_counts: dict[str, int] = {}

    # 进入循环前先按真实 token 预算压一次（历史注入可能已经很长）
    messages = await _compress_history(messages, cfg, max_tokens=context_budget)

    # 明确「本轮不给工具」：通用闲聊直接一次流式成文，跳掉工具决策轮
    # （这一轮非流式调用要等模型完整输出 tool_calls 判定，是首字延迟的主要来源）。
    # 但带图片时不走快捷路径：视觉端点报错需要经过工具循环里的「去图重试」降级。
    if tools_list is not None and len(tools_list) == 0 and not images:
        return await final_answer_result(
            client,
            cfg,
            messages,
            [],
            emit,
            steps=[],
            used_tools=[],
            tool_counts={},
        )

    from .agent_toolset import build_toolset

    tool_schemas, tool_map = build_toolset(tools_list, impl_map)
    internal_impl: dict[str, Any] = {}
    # 用户显式开启「联网搜索」：确保工具面里有 web_search
    if web_on:
        names = {str((t.get("function") or {}).get("name")) for t in tool_schemas}
        if "web_search" not in names:
            web_schema = next(
                (t for t in GENERAL_TOOLS if (t.get("function") or {}).get("name") == "web_search"),
                None,
            )
            if web_schema is not None:
                tool_schemas = [*tool_schemas, web_schema]
                internal_impl["web_search"] = GENERAL_IMPL["web_search"]
    # 小模型工具面裁剪（默认关闭）：LLM_TOOL_LIMIT>0 时按问题相关度只保留前 N 个。
    # 实测 2B 级模型在 40 个工具的 schema 下一个工具都不调，压到个位数才稳定命中。
    limit = llm_tool_limit()
    if limit and len(tool_schemas) > limit:
        kept = rank_tools(question, tool_schemas, limit)
        kept_names = [str((s.get("function") or {}).get("name")) for s in kept]
        tool_schemas = kept
        tool_map = {k: v for k, v in tool_map.items() if k in kept_names}
        _log.info("agent.tool_rank kept=%s of %s", kept_names, len(tool_map))
    # 循环检测：模型有时会反复用完全相同的参数调同一个工具（尤其工具持续报错时），
    # 白烧 token 也拿不到新信息。连续 3 次完全相同则中断并如实说明。
    _guard = RepeatGuard(max_repeat=3)
    web_calls = 0
    vision_fallback = False

    for _turn in range(turn_cap):
        # 联网检索硬上限：普通问答 2 次（避免小模型反复搜拖慢首字），深研 6 次
        # （3 个角度起步，允许补搜反方证据）。到上限就从工具面摘掉 web_search，
        # 逼它用已有结果成文。
        if web_calls >= search_cap:
            before = len(tool_schemas)
            tool_schemas = [
                t for t in tool_schemas if (t.get("function") or {}).get("name") != "web_search"
            ]
            if len(tool_schemas) != before:
                _log.info("agent.web_search capped at %s calls", web_calls)
        # 首轮带图请求单独限时：不支持视觉的端点有时不报错而是长时间挂住，
        # 不设短超时会把整轮问答卡死。45 秒内没结果就按「不支持视觉」回退文字。
        vision_probe = bool(images) and _turn == 0 and not vision_fallback
        try:
            with timed("llm.tool_loop", model=cfg.get("model", ""), turn=_turn):
                resp = await client.chat.completions.create(
                    model=cfg["model"]
                    or "gpt-4o-mini",  # model 可留空 → 用默认，与 stream_narrate 一致
                    messages=messages,
                    tools=tool_schemas,
                    tool_choice="auto",
                    temperature=role_temperature,
                    # 单轮输出上限：防止模型陷入超长生成把请求拖到超时
                    max_tokens=2048,
                    # 429/5xx 由 LiteLLM 自动重试（与流式路径一致）；带图探测不重试
                    num_retries=0 if vision_probe else 2,
                    timeout=45 if vision_probe else llm.llm_timeout(),
                )
        except Exception as exc:
            if images and _turn == 0 and not vision_fallback:
                # 模型端点不接受 image_url：去掉图片重试一次，并在过程里说明，
                # 避免把「模型不支持视觉」误报成整轮问答失败。
                vision_fallback = True
                messages = _drop_image_parts(messages)
                await emit(
                    {
                        "type": "thinking",
                        "data": {
                            "content": "当前模型端点不接受图片输入，已改按文字问题回答；"
                            "如需读图，请在设置里换用支持视觉的模型。"
                        },
                        "node": "finalize",
                    }
                )
                try:
                    with timed("llm.tool_loop", model=cfg.get("model", ""), turn=_turn):
                        resp = await client.chat.completions.create(
                            model=cfg["model"] or "gpt-4o-mini",
                            messages=messages,
                            tools=tool_schemas,
                            tool_choice="auto",
                            temperature=role_temperature,
                            max_tokens=2048,
                            num_retries=2,
                            timeout=llm.llm_timeout(),
                        )
                except Exception as retry_exc:
                    raise AgentUnavailable(
                        f"模型调用失败：{type(retry_exc).__name__}"
                    ) from retry_exc
            else:
                raise AgentUnavailable(f"模型调用失败：{type(exc).__name__}") from exc

        msg = resp.choices[0].message
        tool_calls = getattr(msg, "tool_calls", None)

        if not tool_calls:
            # 有的模型会把「我先取数，稍等」当作终答：没有 tool_calls，也不再继续。
            # 若直接流式展示，用户等了半分钟只拿到一句过程承诺。检测到这种停摆，
            # 改为「禁止工具 + 直接给结论」的收尾请求，逼它把已有结果写成答案。
            if _looks_like_stall(msg.content or ""):
                _log.info(
                    "agent.stall_detected turn=%s content=%r", _turn, (msg.content or "")[:80]
                )
                return await wrap_up_answer(
                    client,
                    cfg,
                    messages,
                    emit,
                    steps=steps,
                    max_turns=turn_cap,
                )
            # 最终回答：流式输出（逐 token 推送到前端 markdown 渲染）
            # 先尝试流式；失败时退回非流式兜底
            return await final_answer_result(
                client,
                cfg,
                messages,
                tool_schemas,
                emit,
                steps=steps,
                used_tools=used_tools,
                tool_counts=tool_counts,
            )

        # 模型要求调用工具：先原样回填 assistant 消息，再执行工具并回填结果。
        # 若模型在调用工具的同时给出说明（如"我来查一下"），作为 thinking 过程展示。
        if (msg.content or "").strip():
            await emit(
                {
                    "type": "thinking",
                    "data": {"content": (msg.content or "").strip()},
                    "node": "finalize",
                }
            )
        messages.append(
            {
                "role": "assistant",
                "content": msg.content or "",
                "tool_calls": [
                    {
                        "id": tc.id,
                        "type": "function",
                        "function": {"name": tc.function.name, "arguments": tc.function.arguments},
                    }
                    for tc in tool_calls
                ],
            }
        )
        for tc in tool_calls:
            name = tc.function.name
            if name == "web_search":
                # 工具面在 cap 后已摘掉 web_search，但模型可能仍按惯性调用；
                # 执行层再守一次，避免「schema 已移除、实际还在搜」。
                if web_calls >= search_cap:
                    messages.append(
                        {
                            "role": "tool",
                            "tool_call_id": tc.id,
                            "content": (
                                f"本轮联网检索已达上限（{search_cap} 次）。"
                                "请基于已拿到的结果成文，不要继续检索。"
                            ),
                        }
                    )
                    continue
                web_calls += 1
            impl = tool_map.get(name) or internal_impl.get(name)
            if impl is None:
                messages.append(
                    {"role": "tool", "tool_call_id": tc.id, "content": f"工具不可用：{name}"}
                )
                continue
            try:
                args = json.loads(tc.function.arguments or "{}")
                if not isinstance(args, dict):
                    args = {}
            except json.JSONDecodeError:
                args = {}
            # Studio pre_tool Hook：拦截 / 告警（默认拦截 shell、文件写入类外部工具）
            try:
                hook_result = await studio_pre_tool(name, args)
                if hook_result.get("blocked"):
                    messages.append(
                        {
                            "role": "tool",
                            "tool_call_id": tc.id,
                            "content": f"Hook 已拦截：{hook_result.get('reason') or '该工具被安全策略禁止'}",
                        }
                    )
                    await emit(
                        {
                            "type": "agent_step",
                            "name": name,
                            "args": args,
                            "summary": f"Hook 拦截：{hook_result.get('reason') or '安全策略'}",
                        }
                    )
                    continue
            except Exception:
                pass
            tool_counts[name] = tool_counts.get(name, 0) + 1
            used_tools.append(name)
            # 同工具 + 同参数连续重复检测（在真正执行前判定，避免第三次无效调用）
            _repeat_count = _guard.hit(name, args)
            if _guard.exhausted(_repeat_count):
                await emit(
                    {
                        "type": "thinking",
                        "data": {"content": f"检测到重复调用 {name}，已停止以避免空转。"},
                        "node": "finalize",
                    }
                )
                messages.append(
                    {
                        "role": "system",
                        "content": (
                            f"你已连续 {_repeat_count} 次用相同参数调用 {name}，结果不会变化。"
                            "请直接基于已有信息作答，或换一种方式。"
                        ),
                    }
                )
                break
            # 工具生命周期：running → 结果
            await emit(
                {
                    "type": "tool",
                    "data": {
                        "id": tc.id,
                        "name": name,
                        "args": args,
                        "status": "running",
                        "node": "finalize",
                        "ts": _now_ms(),
                    },
                }
            )
            started = time.monotonic()
            try:
                with timed(f"tool.{name}", tool=name):
                    result = truncate_tool_result(await impl(args))
                status = "done"
            except Exception as exc:
                result = f"工具执行失败：{type(exc).__name__}: {exc}"
                status = "error"
                # P1 经验库：把失败「踩坑点」记入 reflections，供下次反思参考（异步不阻塞）
                try:
                    await db.add_reflection(
                        name,
                        args,
                        str(exc)[:200],
                        f"工具 {name} 失败：{type(exc).__name__}。检查参数与调用方式后重试。",
                    )
                except Exception:
                    pass
            duration_ms = int((time.monotonic() - started) * 1000)
            messages.append({"role": "tool", "tool_call_id": tc.id, "content": result})
            # 反思重试（可配置）：工具失败时明确提示模型修正参数/换思路，下一轮自纠（防反复撞同一个错）
            if status == "error" and reflect:
                # 参考经验库里的历史踩坑点，避免重复同一个错误
                lessons = await db.list_reflections(limit=5)
                lesson_txt = ""
                if lessons:
                    lesson_txt = "过往同类踩坑记录：\n" + "\n".join(
                        f"- {ls['tool']}: {ls['lesson']}" for ls in lessons if ls["tool"] == name
                    )
                messages.append(
                    {
                        "role": "system",
                        "content": (
                            "上一次工具调用失败了。请反思原因（参数、关键词、流程），修正后重试，"
                            "不要重复同样的错误；若确实无法完成，如实告诉用户。"
                            + (lesson_txt or "")
                        ),
                    }
                )
            summary = _tool_summary(name, result)
            steps.append(
                {
                    "name": name,
                    "args": args,
                    "summary": summary,
                    "status": status,
                    "duration_ms": duration_ms,
                }
            )
            await emit(
                {
                    "type": "tool",
                    "node": "finalize",
                    "data": {
                        "id": tc.id,
                        "name": name,
                        "status": status,
                        "summary": summary,
                        "duration_ms": duration_ms,
                        "ts": _now_ms(),
                    },
                }
            )
            # 兼容旧契约：agent_step 仍发（summary 聚合）
            await emit({"type": "agent_step", "name": name, "args": args, "summary": summary})

        # 每轮工具结果回填后按 token 预算压缩：真正会让上下文膨胀的是 tool 结果，
        # 而不是循环开始前那一条 user 问题。压缩只动旧轮次/超长工具头部，
        # 不拆 assistant(tool_calls)→tool 配对，避免压缩后请求被端点判 400。
        messages = await _compress_history(messages, cfg, max_tokens=context_budget)

    # 轮次用尽：不要让整次问答作废，交给收尾请求兜底成文（失败抛降级）。
    return await wrap_up_answer(client, cfg, messages, emit, steps=steps, max_turns=turn_cap)


from .agent_history import _compress_history  # noqa: E402 — run_agent 使用

__all__ = [
    "AGENT_SYSTEM",
    "GENERAL_SYSTEM",
    "WEB_SEARCH_MARKER",
    "AgentUnavailable",
    "_compress_history",
    "_stream_final_answer",
    "run_agent",
]
