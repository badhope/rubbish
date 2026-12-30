"""只读会话分享：创建带过期时间的快照、撤销、公开读取。"""

from __future__ import annotations

import json
import secrets
from datetime import datetime, timedelta
from typing import Any

from ._core import _conn, fetch_all
from .tenant import current_user_id


def _now() -> datetime:
    return datetime.now().astimezone()


async def create_share(thread_id: str, expires_days: int = 7) -> dict[str, Any] | None:
    thread_id = (thread_id or "").strip()
    if not thread_id:
        return None
    rows = await fetch_all(
        "SELECT id, question, answer, created_at, sources_json FROM runs"
        " WHERE user_id=? AND thread_id=? ORDER BY id ASC LIMIT 300",
        (current_user_id(), thread_id),
    )
    if not rows:
        return None
    sessions = await fetch_all(
        "SELECT title FROM sessions WHERE user_id=? AND thread_id=?",
        (current_user_id(), thread_id),
    )
    title = (sessions[0]["title"] if sessions else "") or "学术对话"
    snapshot = []
    for row in rows:
        try:
            sources = json.loads(row.get("sources_json") or "[]")
        except Exception:
            sources = []
        snapshot.append(
            {
                "question": row.get("question") or "",
                "answer": row.get("answer") or "",
                "created_at": row.get("created_at") or "",
                "sources": sources if isinstance(sources, list) else [],
            }
        )
    days = max(1, min(30, int(expires_days or 7)))
    now = _now()
    expires_at = (now + timedelta(days=days)).isoformat(timespec="seconds")
    token = secrets.token_urlsafe(24)
    conn = await _conn()
    await conn.execute(
        "INSERT INTO conversation_shares(token, user_id, thread_id, title, runs_json, expires_at, revoked_at, created_at)"
        " VALUES(?,?,?,?,?,?,?,?)",
        (
            token,
            current_user_id(),
            thread_id,
            title,
            json.dumps(snapshot, ensure_ascii=False),
            expires_at,
            "",
            now.isoformat(timespec="seconds"),
        ),
    )
    await conn.commit()
    return {"ok": True, "token": token, "expires_at": expires_at, "days": days}


async def revoke_share(token: str) -> bool:
    token = (token or "").strip()
    if not token:
        return False
    conn = await _conn()
    cur = await conn.execute(
        "UPDATE conversation_shares SET revoked_at=? WHERE token=? AND user_id=? AND revoked_at=''",
        (_now().isoformat(timespec="seconds"), token, current_user_id()),
    )
    await conn.commit()
    return bool(cur.rowcount)


async def get_public_share(token: str) -> dict[str, Any] | None:
    token = (token or "").strip()
    if not token:
        return None
    conn = await _conn()
    cur = await conn.execute(
        "SELECT title, runs_json, expires_at, revoked_at, created_at FROM conversation_shares WHERE token=?",
        (token,),
    )
    row = await cur.fetchone()
    if row is None:
        return None
    data = dict(row)
    if data.get("revoked_at"):
        return None
    try:
        expires = datetime.fromisoformat(str(data.get("expires_at") or ""))
        if expires.tzinfo is None:
            expires = expires.replace(tzinfo=_now().tzinfo)
        if expires <= _now():
            return None
    except ValueError:
        return None
    try:
        runs = json.loads(data.get("runs_json") or "[]")
    except Exception:
        runs = []
    return {
        "title": data.get("title") or "学术对话",
        "runs": runs if isinstance(runs, list) else [],
        "created_at": data.get("created_at") or "",
        "expires_at": data.get("expires_at") or "",
    }
