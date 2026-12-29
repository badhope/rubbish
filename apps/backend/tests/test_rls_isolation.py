"""Exercise the migrated catalogue's row policies on a disposable PostgreSQL test DB.

Seed in a single transaction, verify row visibility with a non-login reader
role, then roll back the role and all fixtures. No tables or policies from
the database under test are created, dropped, or modified.
"""

from __future__ import annotations

import os
import uuid

import pytest
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.domain.catalog.models import Resource
from app.models import Tenant

DB_URL = os.environ.get("RUBBISH_DATABASE_URL", "")
pytestmark = [
    pytest.mark.pg,
    pytest.mark.asyncio,
    pytest.mark.skipif(not DB_URL.startswith("postgresql"), reason="requires migrated PostgreSQL"),
]


@pytest.fixture
async def catalogue():
    engine = create_async_engine(DB_URL)
    try:
        async with AsyncSession(engine, expire_on_commit=False) as session:
            async with session.begin():
                suffix = uuid.uuid4().hex[:12]
                a, b = uuid.uuid4(), uuid.uuid4()
                for label, tid in (("a", a), ("b", b)):
                    session.add(Tenant(id=tid, slug=f"rls-{label}-{suffix}", name=label))
                await session.flush()
                for tid in (a, b):
                    for i in range(5):
                        session.add(
                            Resource(
                                tenant_id=tid,
                                title=f"Test work {i}",
                                type="article",
                                authors=["Test author"],
                                year=2026,
                                discipline="cs",
                                tags=[],
                                abstract="Test abstract",
                                preview="Test preview",
                            )
                        )
                await session.flush()
                # Controls verify both datasets exist before applying the reader role.
                assert await _count(session, a) == 5
                assert await _count(session, b) == 5
                role = f"catalogue_reader_{suffix}"
                await session.execute(text(f"CREATE ROLE {role} NOLOGIN NOSUPERUSER NOBYPASSRLS"))
                await session.execute(text(f"GRANT USAGE ON SCHEMA public TO {role}"))
                await session.execute(text(f"GRANT SELECT ON resources TO {role}"))
                await session.execute(text(f"SET LOCAL ROLE {role}"))
                try:
                    yield session, a, b
                finally:
                    await session.rollback()
    finally:
        await engine.dispose()


async def _count(session: AsyncSession, tenant_id: uuid.UUID) -> int:
    count = await session.scalar(
        select(func.count()).select_from(Resource).where(Resource.tenant_id == tenant_id)
    )
    assert count is not None
    return count


async def _tenant(session: AsyncSession, tenant_id: uuid.UUID | None) -> None:
    await session.execute(
        text("SELECT set_config('app.current_tenant_id', :tenant, true)"),
        {"tenant": str(tenant_id) if tenant_id else ""},
    )


async def test_own_tenant_returns_all_rows(catalogue) -> None:
    session, a, _ = catalogue
    await _tenant(session, a)
    assert await _count(session, a) == 5


async def test_cross_tenant_rows_are_excluded(catalogue) -> None:
    session, a, b = catalogue
    await _tenant(session, a)
    assert await _count(session, b) == 0
    assert (await session.scalar(select(func.count()).select_from(Resource))) == 5


async def test_same_query_sees_the_second_dataset_only_in_its_own_context(catalogue) -> None:
    session, a, b = catalogue
    await _tenant(session, a)
    assert await _count(session, b) == 0
    await _tenant(session, b)
    assert await _count(session, b) == 5
    assert await _count(session, a) == 0


async def test_rls_default_deny_when_no_context_set(catalogue) -> None:
    session, _, _ = catalogue
    await _tenant(session, None)
    assert (await session.scalar(select(func.count()).select_from(Resource))) == 0
