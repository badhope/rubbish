"""用户上下文：当前请求对应的 Rubbish 映射账号 id。

ContextVar 按 asyncio task 隔离，不会在并发请求间串号；中间件解析
X-Academic-Token 后把本地账号 id 写入上下文，数据层默认按该 id 读写。
0 表示未登录/内部调用（例如公开健康检查）。
"""

from __future__ import annotations

from contextvars import ContextVar

# 默认租户：未启用多用户（或系统内部任务，如定时晨报）时使用
LOCAL_USER_ID = 0

_current_user_id: ContextVar[int] = ContextVar("rubbish_academic_user_id", default=LOCAL_USER_ID)
_current_tenant_id: ContextVar[int] = ContextVar(
    "rubbish_academic_user_id", default=LOCAL_USER_ID
)


def current_user_id() -> int:
    """当前用户 id（0 = 本机默认租户）。"""
    return _current_user_id.get()


def set_current_user_id(user_id: int) -> object:
    """设置当前用户，返回可用于还原的 token。"""
    return _current_user_id.set(int(user_id or LOCAL_USER_ID))


def reset_current_user_id(token: object) -> None:
    _current_user_id.reset(token)  # type: ignore[arg-type]


def current_tenant_id() -> int:
    """当前请求所属租户 id（组织域使用；0 = 本机账本）。"""
    return _current_tenant_id.get()


def set_current_tenant_id(tenant_id: int) -> object:
    return _current_tenant_id.set(int(tenant_id or LOCAL_USER_ID))


def reset_current_tenant_id(token: object) -> None:
    _current_tenant_id.reset(token)  # type: ignore[arg-type]


class use_user:
    """同步/异步上下文里临时切换租户（后台任务、跨租户统计用）。"""

    def __init__(self, user_id: int) -> None:
        self.user_id = int(user_id or LOCAL_USER_ID)
        self._token: object | None = None
        self._tenant_token: object | None = None

    def __enter__(self) -> int:
        self._token = set_current_user_id(self.user_id)
        # 个人租户 id == user_id；显式设置避免后台任务读到上一个请求的租户。
        self._tenant_token = set_current_tenant_id(self.user_id)
        return self.user_id

    def __exit__(self, *exc: object) -> None:
        if self._tenant_token is not None:
            reset_current_tenant_id(self._tenant_token)
        if self._token is not None:
            reset_current_user_id(self._token)
        self._tenant_token = None
        self._token = None
