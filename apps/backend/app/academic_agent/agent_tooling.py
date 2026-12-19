"""Agent 的通用工具面与结果摘要。

原项目里的财务工具已剔除；这里只保留领域无关的时间与联网搜索，以及学术
工具的摘要映射（由 Rubbish 宿主侧 ``academic_agent_tools`` 提供）。
"""

from __future__ import annotations

import json
from typing import Any

from .general_tools import (
    GENERAL_IMPL,
    GENERAL_TOOLS,
    truncate_tool_result,
)
from .logging_utils import get_logger

log = get_logger(__name__)

# 对外保持原模块符号，供 agent.py 的兼容导出；学术工具由宿主显式传入。
WRITE_EXCLUDED: set[str] = set()
READ_TOOLS = list(GENERAL_TOOLS)
ALLOWED_IMPL = dict(GENERAL_IMPL)
MAX_TURNS = 5


def _tool_summary(name: str, result_text: str) -> str:
    """给前端的工具结果摘要（简短、可读）。"""
    try:
        data = json.loads(result_text)
    except Exception:  # noqa: BLE001
        return result_text[:80]
    try:
        from app.core.academic_agent_tools import ACADEMIC_TOOL_SUMMARIES

        if name in ACADEMIC_TOOL_SUMMARIES:
            if isinstance(data, dict) and data.get("error"):
                return f"操作未完成：{str(data['error'])[:80]}"
            return ACADEMIC_TOOL_SUMMARIES[name]
    except Exception:  # noqa: BLE001
        pass
    if name == "web_search":
        return "已完成联网搜索"
    if name == "get_now":
        return "已获取当前时间"
    return result_text[:80]
