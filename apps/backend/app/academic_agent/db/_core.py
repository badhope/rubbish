"""Rubbish 学术助手 SQLite 连接与通用查询助手。

每个 Rubbish 映射账号拥有独立数据目录；库内仍保留 user_id 列做一重隔离。
这里只负责连接生命周期、建表与通用读写。
"""

from __future__ import annotations

import asyncio
import json
import uuid
import weakref as _weakref
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

import aiosqlite

from ._schema import DEFAULT_SETTINGS, SCHEMA
from .db_paths import DB_PATH, data_dir


def json_dict(raw: str) -> dict[str, Any]:
    try:
        value = json.loads(raw or "{}")
        return value if isinstance(value, dict) else {}
    except (TypeError, ValueError):
        return {}


def row_dict(row: Any) -> dict[str, Any]:
    return dict(row) if row is not None else {}


def uuid_hex() -> str:
    return uuid.uuid4().hex


def _clamp_limit(limit: int, default: int = 50) -> int:
    try:
        n = int(limit)
    except (TypeError, ValueError):
        return default
    if n <= 0:
        return default
    return min(n, 500)


PENDING_TTL_MINUTES = 30

_db: aiosqlite.Connection | None = None
_inited = False
_db_loop: object | None = None


async def init_db() -> None:
    global _db, _inited, _db_loop
    loop = asyncio.get_running_loop()
    if _inited and _db is not None and _db_loop is loop:
        return
    if _db_loop is not None and _db_loop is not loop:
        _db = None
        _inited = False
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    _db = await aiosqlite.connect(str(DB_PATH), isolation_level=None)
    _db.row_factory = aiosqlite.Row
    await _db.execute("PRAGMA journal_mode=WAL")
    await _db.execute("PRAGMA busy_timeout=5000")
    await _db.execute("PRAGMA synchronous=NORMAL")
    await _db.execute("PRAGMA foreign_keys=ON")
    _db_loop = loop
    await _db.executescript(SCHEMA)
    # 旧库迁移：经验库原本是单机版本地表，没有 user_id，嵌入多用户后必须隔离。
    reflection_cols = await fetch_all("PRAGMA table_info(reflections)")
    if "user_id" not in {str(r.get("name") or "") for r in reflection_cols}:
        await _db.execute("ALTER TABLE reflections ADD COLUMN user_id INTEGER NOT NULL DEFAULT 0")
    await _db.execute(
        "CREATE INDEX IF NOT EXISTS idx_reflections_user"
        " ON reflections(user_id, resolved_at, created_at DESC)"
    )
    # 给每个已存在的账号补齐默认设置键；新库只落默认用户 0。
    rows = await fetch_all("SELECT DISTINCT user_id FROM settings")
    uids = {int(r["user_id"]) for r in rows} or {0}
    params = [(uid, k, v) for uid in sorted(uids) for k, v in DEFAULT_SETTINGS.items()]
    await _db.executemany("INSERT OR IGNORE INTO settings(user_id,key,value) VALUES(?,?,?)", params)
    # 旧默认只给 5 轮工具调用，多步长任务（建项目→批量落库→查待办→更新状态→查总览）
    # 会在最后一次工具调用后用尽轮次，只来得及落库却来不及出终答。设置页未暴露
    # 该键，存量值 5 只可能来自旧默认，统一迁移到 10 轮，给终答留出正常流式轮次。
    await _db.execute(
        "UPDATE settings SET value=? WHERE key='agent_tool_turns' AND value='5'",
        (DEFAULT_SETTINGS["agent_tool_turns"],),
    )
    await _db.commit()
    _inited = True


async def close_db(timeout: float = 5.0) -> None:  # noqa: ASYNC109
    global _db, _inited, _db_loop
    conn, _db = _db, None
    _inited = False
    _db_loop = None
    if conn is not None:
        try:
            await asyncio.wait_for(conn.rollback(), timeout=timeout)
        except Exception:
            pass
        try:
            await asyncio.wait_for(conn.close(), timeout=timeout)
        except Exception:
            pass
    _write_locks.clear()


async def _conn() -> aiosqlite.Connection:
    if _db is None:
        await init_db()
    assert _db is not None
    return _db


_write_locks: _weakref.WeakKeyDictionary[Any, asyncio.Lock] = _weakref.WeakKeyDictionary()


def get_write_lock() -> asyncio.Lock:
    """取当前事件循环的写锁，供 Studio 配置读改写等短事务串行使用。"""
    loop = asyncio.get_running_loop()
    lk = _write_locks.get(loop)
    if lk is None:
        lk = asyncio.Lock()
        _write_locks[loop] = lk
    return lk


@asynccontextmanager
async def write_txn() -> AsyncIterator[aiosqlite.Connection]:
    """在当前连接上执行一个串行写事务（BEGIN IMMEDIATE）。

    连接处于 autocommit 模式；跨多条写语句必须显式成组，否则中途失败会留下
    半截数据。写锁与其余写入路径共用，避免并发代码提前 commit 掉本事务。
    """
    conn = await _conn()
    async with get_write_lock():
        await conn.execute("BEGIN IMMEDIATE")
        try:
            yield conn
        except BaseException:
            await conn.rollback()
            raise
        else:
            await conn.commit()


async def fetch_all(sql: str, params: tuple[Any, ...] = ()) -> list[dict[str, Any]]:
    c = await _conn()
    cur = await c.execute(sql, params)
    try:
        return [dict(r) for r in await cur.fetchall()]
    finally:
        await cur.close()


async def fetch_one(sql: str, params: tuple[Any, ...] = ()) -> aiosqlite.Row | None:
    c = await _conn()
    cur = await c.execute(sql, params)
    try:
        row = await cur.fetchone()
        await cur.fetchall()
        return row
    finally:
        await cur.close()


async def execute(sql: str, params: tuple[Any, ...] = ()) -> None:
    c = await _conn()
    await c.execute(sql, params)
    await c.commit()


async def get_settings() -> dict[str, str]:
    from .tenant import current_user_id

    rows = await fetch_all("SELECT key, value FROM settings WHERE user_id=?", (current_user_id(),))
    out = dict(DEFAULT_SETTINGS)
    out.update({r["key"]: r["value"] for r in rows})
    return out


async def set_setting(key: str, value: str) -> dict[str, Any]:
    from .tenant import current_user_id

    c = await _conn()
    await c.execute(
        "INSERT INTO settings(user_id,key,value) VALUES(?,?,?) "
        "ON CONFLICT(user_id,key) DO UPDATE SET value=excluded.value",
        (current_user_id(), str(key), str(value)),
    )
    await c.commit()
    return {"ok": True}


__all__ = [
    "DB_PATH",
    "PENDING_TTL_MINUTES",
    "_clamp_limit",
    "_conn",
    "close_db",
    "data_dir",
    "execute",
    "fetch_all",
    "fetch_one",
    "get_settings",
    "get_write_lock",
    "init_db",
    "json_dict",
    "row_dict",
    "set_setting",
    "uuid_hex",
    "write_txn",
]
