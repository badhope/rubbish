"""子应用映射令牌的签发与校验（仅供 Rubbish 宿主内部使用）。"""

from __future__ import annotations

import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

import jwt
from fastapi import HTTPException

from .logging_utils import get_logger

log = get_logger(__name__)

_JWT_ALG = "HS256"
_JWT_SECRET = os.getenv("RUBBISH_ACADEMIC_JWT_SECRET", "").strip()
_JWT_EXPIRE_HOURS = int(os.getenv("RUBBISH_ACADEMIC_JWT_EXPIRE_HOURS", "168"))


def check_jwt_secret() -> None:
    """确认签名密钥可用；未配置时生成进程内临时密钥并告警。"""
    global _JWT_SECRET
    if not _JWT_SECRET:
        _JWT_SECRET = secrets.token_hex(32)
        log.warning("JWT_SECRET 未设置 — 已生成进程内临时密钥，重启后旧令牌失效")


def _ensure_secret() -> str:
    global _JWT_SECRET
    if not _JWT_SECRET:
        check_jwt_secret()
    return _JWT_SECRET


def _make_jwt(user: dict[str, Any]) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user["id"]),
        "username": user["username"],
        "role": user.get("role", "user"),
        "display_name": user.get("display_name", ""),
        "iat": now,
        "exp": now + timedelta(hours=_JWT_EXPIRE_HOURS),
    }
    return jwt.encode(payload, _ensure_secret(), algorithm=_JWT_ALG)


def _decode_jwt(token: str) -> dict[str, Any]:
    try:
        return jwt.decode(token, _ensure_secret(), algorithms=[_JWT_ALG])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="令牌已过期，请重新登录") from None
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="无效令牌") from None
