"""工具面装配：把宿主传入的学术工具与通用工具整理成工具循环所需的映射。"""

from __future__ import annotations

from typing import Any

from .agent_tooling import GENERAL_IMPL, GENERAL_TOOLS


def build_toolset(
    tools_list: list[Any] | None,
    impl_map: dict[str, Any] | None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """返回 (tool_schemas, tool_map)；未由宿主传入时退回通用工具。"""
    tool_schemas = list(tools_list) if tools_list is not None else list(GENERAL_TOOLS)
    tool_map = dict(impl_map) if impl_map is not None else dict(GENERAL_IMPL)
    return tool_schemas, tool_map
