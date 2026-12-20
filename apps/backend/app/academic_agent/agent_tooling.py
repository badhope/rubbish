"""学术助手的通用工具摘要与结果截断。"""

from __future__ import annotations

import json

from .general_tools import (  # noqa: F401 — 对外导出
    GENERAL_IMPL,
    GENERAL_TOOLS,
    truncate_tool_result,
)

DEFAULT_TOOL_TURNS = 10


def _tool_summary(name: str, result_text: str) -> str:
    """给前端的工具结果摘要（简短、可读）。"""
    try:
        data = json.loads(result_text)
    except Exception:  # noqa: BLE001
        return result_text[:80]
    try:
        from app.application.academic_agent_tools import ACADEMIC_TOOL_SUMMARIES
        from app.application.academic_platform_tools import PLATFORM_TOOL_SUMMARIES

        summaries = {**ACADEMIC_TOOL_SUMMARIES, **PLATFORM_TOOL_SUMMARIES}
        if name in summaries:
            if isinstance(data, dict) and data.get("error"):
                return f"操作未完成：{str(data['error'])[:80]}"
            return summaries[name]
    except Exception:  # noqa: BLE001
        pass
    if name == "web_search":
        return "已完成联网搜索"
    if name == "get_now":
        return "已获取当前时间"
    return result_text[:80]
