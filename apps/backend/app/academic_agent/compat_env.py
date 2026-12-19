"""Rubbish 学术助手环境变量读取（统一 ``RUBBISH_ACADEMIC_`` 前缀）。"""

from __future__ import annotations

import os

_PREFIX = "RUBBISH_ACADEMIC_"


def getenv(name: str, default: str = "") -> str:
    """读取 ``RUBBISH_ACADEMIC_*`` 配置项。"""
    if not name.startswith(_PREFIX):
        raise ValueError(f"配置名必须以 {_PREFIX} 开头：{name}")
    return os.getenv(name) or default
