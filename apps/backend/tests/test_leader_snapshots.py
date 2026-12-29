"""The scheduler owns a session lock, never a long-lived database snapshot."""

from __future__ import annotations

import os
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core import leader_election

DB_URL = os.environ.get("RUBBISH_DATABASE_URL", "")


@pytest.mark.asyncio
async def test_scheduler_drops_uncertain_lock_connections(monkeypatch: pytest.MonkeyPatch) -> None:
    conn = AsyncMock()
    conn.scalar.side_effect = [True, ConnectionError("heartbeat interrupted")]
    engine = SimpleNamespace(
        dialect=SimpleNamespace(name="postgresql"), connect=AsyncMock(return_value=conn)
    )
    monkeypatch.setattr(leader_election, "engine", engine)
    leader = leader_election.PgLeaderElector("test", (1, 2))
    assert await leader.acquire()
    conn.execution_options.assert_awaited_once_with(isolation_level="AUTOCOMMIT")
    assert not await leader.heartbeat()
    assert not leader.is_leader
    conn.invalidate.assert_awaited_once()
    conn.close.assert_awaited_once()


@pytest.mark.pg
@pytest.mark.asyncio
@pytest.mark.skipif(not DB_URL.startswith("postgresql"), reason="requires PostgreSQL")
async def test_scheduler_owns_lock_without_pinning_a_snapshot(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    engine = create_async_engine(DB_URL, pool_size=3, max_overflow=0)
    monkeypatch.setattr(leader_election, "engine", engine)
    keys = (0x5349, uuid4().int & 0x7FFFFFFF)
    first = leader_election.PgLeaderElector("first", keys)
    second = leader_election.PgLeaderElector("second", keys)

    async def lock_state():
        # Inspect from another connection. A fresh transaction avoids cached statistics.
        async with engine.connect() as observer:
            return (
                await observer.execute(
                    text(
                        "SELECT a.xact_start, a.backend_xmin::text "
                        "FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid "
                        "WHERE a.datname = current_database() AND l.locktype = 'advisory' "
                        "AND l.classid = :k1 AND l.objid = :k2 AND l.objsubid = 2 AND l.granted"
                    ),
                    {"k1": keys[0], "k2": keys[1]},
                )
            ).one_or_none()

    try:
        assert await first.acquire()
        assert await lock_state() == (None, None)
        assert not await second.acquire()
        assert await first.heartbeat()
        assert await lock_state() == (None, None)
        assert not await second.acquire()
        await first.release()
        assert await lock_state() is None
        assert await second.acquire()
        assert await second.heartbeat()
        assert await lock_state() == (None, None)
    finally:
        await first.release()
        await second.release()
        await engine.dispose()
