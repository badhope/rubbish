"""Rubbish 学术助手：完整智能体内核的学术问答运行入口。

替代原项目以财务域为主的 LangGraph supervisor 路由，直接以学术 system prompt +
学术工具集驱动原项目的 ``agent.run_agent``（保留其工具循环、Studio Hooks、知识库、
长期记忆、上下文压缩、SSE 事件契约与模型路由能力），确保对话里只出现学术场景。
"""

from __future__ import annotations

from typing import Any

from app.core.academic_agent_tools import (
    ACADEMIC_IMPL,
    ACADEMIC_SYSTEM,
    ACADEMIC_TOOLS,
)
from app.core.logging import get_logger

logger = get_logger("rubbish.academic_agent.runtime")

_NO_MODEL_TEXT = (
    "当前还没有接入模型。你可以在「助手设置 → AI 回答」里填写可用的模型端点与 API Key，"
    "再回来继续学术问答。你的研究项目、日志、待办和文献库数据不受影响。"
)
_MODEL_ERROR_TEXT = (
    "模型服务这次没有成功返回（可能未配置正确、限流或网络波动）。"
    "请检查「助手设置 → AI 回答」里的模型端点与密钥，稍后再试；你的研究数据没有被改动。"
)


def _merge_tools() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    from app.academic_agent.agent_tooling import GENERAL_IMPL, GENERAL_TOOLS

    # 通用工具保留：get_now / web_search；学术工具在前，避免被通用工具名遮蔽。
    return [*ACADEMIC_TOOLS, *GENERAL_TOOLS], {**ACADEMIC_IMPL, **GENERAL_IMPL}


async def run_question(
    question: str,
    emit,
    thread_id: str | None = None,
    lang: str = "zh",
    *,
    session_context: str = "",
    deep_research: bool = False,
    llm_options: dict[str, Any] | None = None,
    images: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """执行一轮学术问答，返回与旧 service.run_question 同形的结果字典。"""
    await emit({"type": "start", "question": question})
    from app.academic_agent import agent as agent_mod
    from app.academic_agent import llm
    from app.academic_agent import service_history

    try:
        history = await service_history._build_history(thread_id)
    except Exception:  # noqa: BLE001 — 历史读取失败不阻断本轮
        logger.warning("academic_agent.history_failed", exc_info=True)
        history = []

    if not await llm.llm_available():
        await emit({"type": "text", "delta": _NO_MODEL_TEXT})
        return {
            "answer": _NO_MODEL_TEXT,
            "level": "",
            "route": "academic",
            "route_reason": "学术问答（未接入模型）",
            "metrics": {},
            "flags": [],
            "llm": "template",
            "tools": [],
            "steps": [],
            "actions": [],
            "tokens": {},
        }

    tools_list, impl_map = _merge_tools()
    try:
        result = await agent_mod.run_agent(
            question,
            emit,
            history,
            lang,
            system=ACADEMIC_SYSTEM,
            tools_list=tools_list,
            impl_map=impl_map,
            inject_memories=True,
            session_context=session_context,
            deep_research=deep_research,
            llm_options=llm_options,
            images=images,
            route="academic",
        )
    except agent_mod.AgentUnavailable as exc:
        logger.warning("academic_agent.unavailable", error=str(exc))
        await emit({"type": "text", "delta": _MODEL_ERROR_TEXT})
        return {
            "answer": _MODEL_ERROR_TEXT,
            "level": "",
            "route": "academic",
            "route_reason": "学术问答（模型暂不可用）",
            "metrics": {},
            "flags": [],
            "llm": "template",
            "tools": [],
            "steps": [],
            "actions": [],
            "tokens": {},
        }

    result = dict(result)
    result.update(
        {
            "level": "",
            "route": "academic",
            "route_reason": "Rubbish 学术助手",
            "metrics": result.get("metrics") or {},
            "flags": result.get("flags") or [],
            "tools": result.get("tools_used") or result.get("tools") or [],
            "actions": result.get("actions") or [],
            "steps": result.get("steps") or [],
        }
    )
    return result