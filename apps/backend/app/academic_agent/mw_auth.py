"""鉴权中间件：解析 SI6 宿主映射的 X-Academic-Token，并写用户上下文。"""

from __future__ import annotations

import asyncio
from collections.abc import Coroutine
from typing import Any

from fastapi import Request
from fastapi.responses import JSONResponse

from .mw_common import _SKIP_AUTH_PATHS

_background_tasks: set[asyncio.Task[None]] = set()


def spawn_background(coro: Coroutine[Any, Any, Any]) -> None:
    """登记后台任务并自动在完成时移除引用；登记失败不影响主流程。"""
    try:
        task = asyncio.create_task(coro)
    except RuntimeError:
        coro.close()
        return
    _background_tasks.add(task)
    task.add_done_callback(_background_tasks.discard)


def agent_bearer_token(request: Request) -> str:
    """取出智能体自己的 JWT；宿主 token 在 Authorization，本应用 token 在 X-Academic-Token。"""
    return request.headers.get("x-academic-token", "").strip()


async def _active_user(token: str) -> dict[str, Any] | None:
    if not token:
        return None
    try:
        from . import db
        from .auth_jwt import _decode_jwt

        payload = _decode_jwt(token)
        uid = int(payload.get("sub") or 0)
        user = await db.user_get(uid) if uid > 0 else None
    except Exception:
        return None
    if not user or user.get("disabled"):
        return None
    return dict(user)


async def api_auth(request: Request, call_next: Any) -> Any:
    path = request.url.path
    if not path.startswith("/api/"):
        return await call_next(request)

    token = agent_bearer_token(request)
    user = await _active_user(token)
    public = path in _SKIP_AUTH_PATHS or "/api/public/shares/" in path
    if not public and user is None:
        return JSONResponse({"error": "未登录或登录已过期"}, status_code=401)

    # 公开路径若携带了合法令牌也绑定用户上下文（例如 /api/health 要读取该用户的模型配置）；
    # 未携带或令牌无效时按匿名放行，不阻断登录/注册/健康检查。
    from .db.tenant import reset_current_user_id, set_current_user_id

    token_ctx = set_current_user_id(int(user["id"])) if user else None
    try:
        return await call_next(request)
    finally:
        if token_ctx is not None:
            reset_current_user_id(token_ctx)
