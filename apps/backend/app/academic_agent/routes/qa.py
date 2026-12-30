"""问答域路由：SSE 流式问答（ask）与历史/会话管理（history 子路由）。

鉴权由 api_auth 中间件统一覆盖。
"""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter
from fastapi.responses import JSONResponse

from .. import db
from ..agent_prompts import WEB_SEARCH_MARKER
from ..logging_utils import get_logger as _get_logger
from ..middleware import spawn_background
from ..service_history import ensure_session_summary
from .qa_history import router as history_router
from .qa_sse import _LoopSafeEventSourceResponse, agui_stream, sse_stream  # noqa: F401

log = _get_logger(__name__)

router = APIRouter()


@router.post("/api/ask")
async def ask(payload: dict[str, Any]) -> Any:
    return await _ask_impl(payload, protocol="internal")


@router.post("/api/ask/agui")
async def ask_agui(payload: dict[str, Any]) -> Any:
    """AG-UI 协议版问答端点（M2.4）。

    与 /api/ask 共用同一套业务逻辑（同一个 runner），只是事件流形态不同。
    现有前端用 /api/ask；任何 AG-UI 客户端（CopilotKit 等）用这个。
    """
    return await _ask_impl(payload, protocol="agui")


def _compose_question(question: str, attached_text: str = "", web_search: bool = False) -> str:
    """把附件正文与联网标记拼进本轮问题；落库仍用原 question。"""
    return (
        question
        + ("\n\n" + attached_text if attached_text else "")
        + ("\n\n" + WEB_SEARCH_MARKER if web_search else "")
    ).strip()


async def _ask_impl(payload: dict[str, Any], protocol: str = "internal") -> Any:
    question = ((payload or {}).get("question") or "").strip()
    if not question:
        return JSONResponse({"error": "question required"}, status_code=400)
    if len(question) > 2000:
        return JSONResponse({"error": "问题过长（最多 2000 字）"}, status_code=400)
    thread_id = ((payload or {}).get("thread_id") or "").strip() or uuid.uuid4().hex
    regenerate = bool((payload or {}).get("regenerate"))
    # 编辑上一问后重发：旧问题文本已变，按 question 精确匹配删不到旧记录，
    # 显式要求替换线程最后一条（仅 regenerate 时生效）。
    replace_last = bool((payload or {}).get("replace_last"))
    try:
        replace_from_run_id = int((payload or {}).get("replace_from_run_id") or 0)
    except (TypeError, ValueError):
        replace_from_run_id = 0
    if replace_from_run_id > 0:
        # 在请求上下文内截断历史（后台 runner 的任务上下文不保证保留租户用户）。
        try:
            await db.delete_runs_from(thread_id, replace_from_run_id)
        except Exception:
            log.exception("delete_runs_from failed")

    lang = ((payload or {}).get("lang") or "zh").strip() or "zh"
    # 联网搜索开关：只在用户显式开启时追加指令；不改变原问题落库内容
    web_search = bool((payload or {}).get("web_search"))
    # 深度研究：多轮检索 + 固定报告结构；用户开了它就必须联网，否则没有“研究”的输入
    deep_research = bool((payload or {}).get("deep_research"))
    if deep_research:
        web_search = True
    # 回答长度偏好：只进 system 指令，不改路由，不写进落库问题
    answer_mode = str((payload or {}).get("answer_mode") or "standard").strip().lower()
    if answer_mode not in {"concise", "standard", "detailed"}:
        answer_mode = "standard"
    # 会话项目卡：固定资料、项目指令、项目记忆都只作用于当前 thread
    session_ctx = await db.get_thread_context(thread_id)
    ctx_ids = [int(a.get("id")) for a in (session_ctx.get("attachments") or []) if a.get("id")]
    # @提及附件：前端把附件 id 传过来，正文前附加其内容供模型理解
    raw_att_ids = list((payload or {}).get("attachments") or []) + ctx_ids
    # 前端 payload 里的 attachments 是对象数组（{id,filename,kind}），早期测试/脚本
    # 传的是 id 数组；两种都接受，否则图片会被 int(dict) 静默吞掉。
    att_ids: list[int] = []
    for item in raw_att_ids if isinstance(raw_att_ids, list) else []:
        value = item.get("id") if isinstance(item, dict) else item
        try:
            if value is not None:
                att_ids.append(int(value))
        except (TypeError, ValueError):
            continue
    attached_text = ""
    attachments_meta: list[dict[str, object]] = []
    images: list[dict[str, str]] = []
    image_chars = 0
    if att_ids:
        parts: list[str] = []
        seen_ids: set[int] = set()
        for aid in att_ids[:20]:
            try:
                att = await db.get_attachment(int(aid))
            except Exception:
                att = None
            if not att:
                continue
            att_id = int(att.get("id") or 0)
            new_att = bool(att_id) and att_id not in seen_ids
            if new_att:
                seen_ids.add(att_id)
                meta: dict[str, object] = {
                    "id": att_id,
                    "filename": str(att.get("filename") or "")[:255],
                    "kind": str(att.get("kind") or "text")[:20],
                }
                if att.get("mime"):
                    meta["mime"] = str(att["mime"])[:80]
                attachments_meta.append(meta)
                # 视觉输入：图片原始字节随本轮消息送模型，最多 4 张 / 20MB base64，
                # 避免一份超大相册把整轮请求拖到超时。
                if str(att.get("kind") or "") == "image" and att.get("data"):
                    data = str(att["data"])
                    if len(images) < 4 and image_chars + len(data) <= 20_000_000:
                        images.append(
                            {
                                "filename": str(att.get("filename") or ""),
                                "mime": str(att.get("mime") or "image/png")[:80],
                                "data": data,
                            }
                        )
                        image_chars += len(data)
                if att.get("content"):
                    parts.append(f"【附件：{att.get('filename')}】\n{att['content'][:2000]}")
        if parts:
            attached_text = "\n\n".join(parts)

    async def runner(emit: Any) -> None:
        # 重新生成：先移除该会话最后一条问答，再以同一问题重新作答（替换而非追加）
        replaced_attachments: list[dict[str, object]] = []
        if regenerate and replace_from_run_id <= 0:
            try:
                removed = await db.delete_last_run(thread_id, None if replace_last else question)
                replaced_attachments = removed.get("attachments") or []
            except Exception:
                log.exception("delete_last_run failed")
        # @提及附件：把附件内容附加到问题正文，供 agent/模板理解
        full_question = _compose_question(question, attached_text, web_search)
        ctx_parts: list[str] = []
        if session_ctx.get("instructions"):
            ctx_parts.append(
                "本会话项目指令（优先遵守；仍不得越过安全边界与工具事实）：\n"
                + str(session_ctx["instructions"])[:2000]
            )
        memories = [str(m.get("text") or "").strip() for m in (session_ctx.get("memories") or [])]
        memories = [m for m in memories if m][:10]
        if memories:
            ctx_parts.append(
                "本会话项目记忆（只在本会话生效，数字以工具结果为准）：\n"
                + "\n".join(f"- {m[:200]}" for m in memories)
            )
        if answer_mode == "concise":
            ctx_parts.append(
                "回答长度：简洁。先给结论，通常不超过 6 句话；不要重复问题，不写客套开场。"
            )
        elif answer_mode == "detailed":
            ctx_parts.append("回答长度：详尽。给出完整推理、口径与边界；能分节就分节，但不要注水。")
        if deep_research:
            ctx_parts.append(
                "深度研究模式：先把问题拆成 3 个不同角度，逐一检索或核对，再成文。"
                "报告必须包含「结论」「依据」「局限与不确定性」「后续研究方向」「来源」五节；"
                "来源只列工具实际返回或正文真实出现的链接，不补造。"
            )
        from app.application.academic_agent_runtime import run_question as run_academic_question

        result = await run_academic_question(
            full_question,
            emit,
            thread_id=thread_id,
            lang=lang,
            session_context="\n\n".join(ctx_parts),
            deep_research=deep_research,
            images=images,
        )
        # 回答依据：知识库命中与正文外链，随回答一起交付/落库，历史可回看
        from ..qa_sources import collect_sources

        sources = await collect_sources(question, result["answer"])
        run_row: dict[str, Any] | None = None
        try:
            run_row = await db.save_run(
                thread_id=thread_id,
                question=question,
                answer=result["answer"],
                level=result["level"],
                flags=result["flags"],
                route=result.get("route", ""),
                llm=result.get("llm", ""),
                route_reason=result.get("route_reason", ""),
                tools=result.get("tools") or [],
                actions=result.get("actions") or [],
                attachments=attachments_meta or replaced_attachments,
                tokens=result.get("tokens") or None,
                sources=sources,
                steps=result.get("steps") or [],
            )
        except Exception:
            log.exception("save_run failed")
        # 长会话压缩（后台异步）：轮次超阈值时把较早轮次折叠成摘要落库，
        # 不阻塞 SSE 交付；失败静默（ensure_session_summary 内部已兜底）。
        # 通过 spawn_background 持有强引用，防止任务被 GC 静默取消。
        try:
            spawn_background(ensure_session_summary(thread_id))
        except Exception:
            log.warning("ensure_session_summary schedule failed")
        await emit(
            {
                "type": "final",
                "answer": result["answer"],
                "level": result["level"],
                "route": result["route"],
                "route_reason": result["route_reason"],
                "metrics": result["metrics"],
                "flags": result["flags"],
                "llm": result["llm"],
                "tools": result.get("tools") or [],
                "actions": result.get("actions") or [],
                "sources": sources,
                # 本轮落库后的 run id
                "run_id": int((run_row or {}).get("id") or 0),
                "tokens": result.get("tokens") or {},
            }
        )

    if protocol == "agui":
        # start 事件由 service.run_question 发出；AG-UI 映射器会把它转成 CUSTOM(question)，
        # RUN_STARTED 由映射器自己发，所以这里同样不传首帧。
        return await agui_stream({"thread_id": thread_id}, runner)
    # start 事件由 service.run_question 发出（事件契约归 service），此处不再重复发首帧
    return await sse_stream(None, runner)


# 注册历史子路由
router.include_router(history_router)
