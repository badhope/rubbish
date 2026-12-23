"""Rubbish 映射账号存储：每个宿主用户对应一个本地助手工号。"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from ._core import _conn


async def user_create(username: str, display_name: str = "", role: str = "user") -> int:
    """创建映射账号，返回行 id；username 唯一。"""
    conn = await _conn()
    now = datetime.now().strftime("%Y-%m-%dT%H:%M:%S")
    cur = await conn.execute(
        "INSERT INTO users(username, password_hash, display_name, role, created_at) "
        "VALUES(?,?,?,?,?)",
        (username, "", display_name or username, role, now),
    )
    uid = int(cur.lastrowid or 0)
    await conn.commit()
    return uid


async def user_get_by_username(username: str) -> dict[str, Any] | None:
    conn = await _conn()
    cur = await conn.execute(
        "SELECT id, username, display_name, role, disabled, last_login, created_at "
        "FROM users WHERE username=?",
        (username,),
    )
    row = await cur.fetchone()
    return dict(row) if row else None


async def user_get(uid: int) -> dict[str, Any] | None:
    conn = await _conn()
    cur = await conn.execute(
        "SELECT id, username, display_name, role, disabled, last_login, created_at "
        "FROM users WHERE id=?",
        (uid,),
    )
    row = await cur.fetchone()
    return dict(row) if row else None
