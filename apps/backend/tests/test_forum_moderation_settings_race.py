"""First read of the forum moderation settings must survive a concurrent first read.

``load_settings_row`` creates the tenant's single settings row on first use. On a fresh database
two requests that arrive together (the content admin page asks for the queue and the policy at
once) can both see no row and both insert one; the loser used to fail with
``UNIQUE constraint failed: forum_moderation_settings.tenant_id``. This test makes the race
deterministic: a second session inserts and commits the row between the first session's SELECT
and its INSERT.

It uses its own file-backed SQLite engine, because the shared in-memory test engine runs every
session on one connection and cannot show two transactions racing.
"""

from __future__ import annotations

import tempfile
from pathlib import Path
from uuid import uuid4

import pytest
from sqlalchemy import event, func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.db import _apply_sqlite_pragmas
from app.domain.forum import moderation_service as moderation
from app.domain.forum.models import ForumModerationSetting
from app.models import Base, Tenant


@pytest.mark.asyncio
async def test_first_settings_read_uses_the_row_a_concurrent_read_created() -> None:
    with tempfile.TemporaryDirectory() as folder:
        engine = create_async_engine(f"sqlite+aiosqlite:///{Path(folder) / 'race.db'}")
        event.listen(engine.sync_engine, "connect", _apply_sqlite_pragmas)
        factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
        try:
            async with engine.begin() as conn:
                await conn.run_sync(Base.metadata.create_all)
            tenant_id = uuid4()
            async with factory() as setup:
                setup.add(Tenant(id=tenant_id, slug="race", name="race"))
                await setup.commit()

            async with factory() as loser:
                real_execute = loser.execute
                raced = False

                async def execute_then_lose_the_race(*args, **kwargs):  # type: ignore[no-untyped-def]
                    nonlocal raced
                    result = await real_execute(*args, **kwargs)
                    if not raced:
                        raced = True
                        async with factory() as winner:
                            winner.add(
                                ForumModerationSetting(
                                    tenant_id=tenant_id,
                                    manual_threshold=55,
                                    weights={},
                                    gray_rules={},
                                )
                            )
                            await winner.commit()
                    return result

                loser.execute = execute_then_lose_the_race  # type: ignore[method-assign]
                row = await moderation.load_settings_row(loser, tenant_id)
                assert raced
                # The winner's row is used, not a second default row.
                assert row.manual_threshold == 55
                await loser.commit()

            async with factory() as check:
                count = (
                    await check.execute(
                        select(func.count(ForumModerationSetting.id)).where(
                            ForumModerationSetting.tenant_id == tenant_id
                        )
                    )
                ).scalar_one()
                assert count == 1
        finally:
            await engine.dispose()


@pytest.mark.asyncio
async def test_first_settings_read_still_creates_defaults() -> None:
    with tempfile.TemporaryDirectory() as folder:
        engine = create_async_engine(f"sqlite+aiosqlite:///{Path(folder) / 'plain.db'}")
        event.listen(engine.sync_engine, "connect", _apply_sqlite_pragmas)
        factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
        try:
            async with engine.begin() as conn:
                await conn.run_sync(Base.metadata.create_all)
            tenant_id = uuid4()
            async with factory() as session:
                session.add(Tenant(id=tenant_id, slug="plain", name="plain"))
                await session.commit()
                row = await moderation.load_settings_row(session, tenant_id)
                assert row.manual_threshold == 40
                assert row.auto_publish_enabled is True
                again = await moderation.load_settings_row(session, tenant_id)
                assert again.id == row.id
                await session.commit()
        finally:
            await engine.dispose()
