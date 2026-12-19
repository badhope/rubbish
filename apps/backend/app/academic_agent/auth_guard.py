"""鉴权依赖：JWT 当前用户与管理员边界（嵌入模式由 Rubbish 外层负责登录）。"""

from __future__ import annotations

import os
import secrets
from typing import Any

from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials

from . import db
from .auth_jwt import _decode_jwt, security


def verify_api_token(request: Request) -> dict[str, Any] | None:
    api_token = os.getenv("API_TOKEN", "").strip()
    if not api_token:
        return None
    q_token = request.query_params.get("token", "")
    h_token = request.headers.get("authorization", "")
    if secrets.compare_digest(q_token, api_token) or secrets.compare_digest(
        h_token, f"Bearer {api_token}"
    ):
        return {"id": 0, "username": "_shared", "role": "admin", "display_name": "共享访问"}
    return None


async def get_current_user(
    request: Request,
    creds: HTTPAuthorizationCredentials | None = Depends(security),
) -> dict[str, Any] | None:
    """解析 X-Academic-Token 对应的本地映射账号。"""
    del creds
    from .mw_auth import agent_bearer_token

    token = agent_bearer_token(request)
    if not token:
        return None
    try:
        payload = _decode_jwt(token)
        user_id = int(payload["sub"])
    except (HTTPException, KeyError, TypeError, ValueError):
        return None
    user = await db.user_get(user_id)
    if not user or user.get("disabled"):
        return None
    return dict(user)


async def require_user(
    user: dict[str, Any] | None = Depends(get_current_user),
) -> dict[str, Any]:
    if not user:
        raise HTTPException(status_code=401, detail="未登录或登录已过期")
    return user


async def admin_only(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="需要管理员权限")
    return user


async def require_instance_admin(
    user: dict[str, Any] | None = Depends(get_current_user),
) -> dict[str, Any]:
    if user is None:
        raise HTTPException(status_code=401, detail="未登录或登录已过期")
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="需要管理员权限")
    return user
