"""工具面装配：把宿主传入的学术工具与通用工具整理成工具循环所需的映射。

原项目的财务工具白名单、技能开关、MCP 动态工具与角色白名单已不再适用：
Rubbish 学术助手由宿主显式传入工具 schema 与实现映射，这里做最小装配。
"""

from __future__ import annotations

from typing import Any

from .agent_tooling import ALLOWED_IMPL, READ_TOOLS
from .logging_utils import get_logger

log = get_logger(__name__)


async def build_toolset(
    tools_list: list | None,
    impl_map: dict | None,
    *,
    route: str | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any], dict[str, Any], list[dict[str, Any]]]:
    """返回 (tool_schemas, tool_map, internal_impl, mcp_schemas)。"""
    del route
    tool_schemas = list(tools_list) if tools_list is not None else list(READ_TOOLS)
    tool_map = dict(impl_map) if impl_map is not None else dict(ALLOWED_IMPL)
    return tool_schemas, tool_map, {}, []
