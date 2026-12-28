"""RLS enforcement 回归（审计 M6）：跨租户读/写/插入必须被 PG 策略挡住。

单测走 SQLite（RLS no-op），策略"存在性"由 test_rls_coverage 保证，但
"生效性"此前无任何断言。本文件只在 PG lane 运行：CI migrations job 在
``alembic upgrade head`` 后跑 ``pytest -m pg``；本地把 RUBBISH_DATABASE_URL
指向 PG 测试库即可复跑，SQLite 环境自动 skip。

不复用 conftest 的 SQLite engine/client fixtures：自带 engine 直接 ORM
播种，GUC 由 app.core.db 的全局 after_begin 监听器按 TENANT_CONTEXT_VAR 注入。
"""

from __future__ import annotations

import uuid
from collections.abc import AsyncGenerator

import pytest
from sqlalchemy import delete, select, text, update
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import settings
from app.core.tenant import TENANT_CONTEXT_VAR
from app.domain.submission.models import Submission
from app.models import Tenant, User

pytestmark = [
    pytest.mark.pg,
    pytest.mark.skipif(
        settings.database_url.startswith("sqlite"),
        reason="RLS enforcement requires PostgreSQL",
    ),
]


@pytest.fixture
async def pg_factory() -> AsyncGenerator[async_sessionmaker[AsyncSession], None]:
    """Use the ordinary session lifecycle with a non-login role in one transaction."""
    probe = f"rls_probe_{uuid.uuid4().hex[:8]}"
    engine = create_async_engine(settings.database_url)
    try:
        async with engine.connect() as conn:
            await conn.begin()
            await conn.execute(text(f"CREATE ROLE {probe} NOLOGIN NOSUPERUSER NOBYPASSRLS"))
            await conn.execute(text(f"GRANT USAGE ON SCHEMA public TO {probe}"))
            await conn.execute(
                text(f"GRANT SELECT, INSERT ON tenants, users, submissions TO {probe}")
            )
            await conn.execute(text(f"GRANT UPDATE, DELETE ON submissions TO {probe}"))
            await conn.execute(
                text(f"GRANT USAGE ON SEQUENCE users_id_seq, submissions_id_seq TO {probe}")
            )
            await conn.execute(text(f"SET LOCAL ROLE {probe}"))
            yield async_sessionmaker(
                conn, expire_on_commit=False, join_transaction_mode="create_savepoint"
            )
    finally:
        await engine.dispose()


def _submission(tenant_id: uuid.UUID, user_id: int, title: str) -> Submission:
    return Submission(
        tenant_id=tenant_id,
        submitted_by=user_id,
        title=title,
        type="paper",
        authors=["rls probe"],
        year=2026,
        discipline="computer science",
        tags=[],
        abstract="rls enforcement probe",
        preview="rls enforcement probe",
    )


async def test_cross_tenant_reads_and_writes_are_blocked(
    pg_factory: async_sessionmaker[AsyncSession],
) -> None:
    suffix = uuid.uuid4().hex[:10]
    async with pg_factory() as s:
        ta = Tenant(slug=f"rlsa{suffix}", name="RLS A")
        tb = Tenant(slug=f"rlsb{suffix}", name="RLS B")
        s.add_all([ta, tb])
        await s.commit()
        ta_id, tb_id = ta.id, tb.id

    ids: dict[str, int] = {}
    author_ids: dict[str, int] = {}
    for key, tid in (("a", ta_id), ("b", tb_id)):
        async with pg_factory() as s:
            TENANT_CONTEXT_VAR.set(tid)
            user = User(
                tenant_id=tid,
                email=f"rls{key}{suffix}@example.test",
                username=f"rls{key}{suffix}",
                hashed_password="x",
            )
            s.add(user)
            await s.flush()
            author_ids[key] = user.id
            sub = _submission(tid, user.id, f"RLS {key}")
            s.add(sub)
            await s.commit()
            ids[key] = sub.id

    try:
        async with pg_factory() as s:
            TENANT_CONTEXT_VAR.set(ta_id)
            rows = (await s.execute(select(Submission))).scalars().all()
            assert all(r.tenant_id == ta_id for r in rows)
            assert ids["a"] in {r.id for r in rows}
            assert ids["b"] not in {r.id for r in rows}

            crossed = await s.execute(
                update(Submission).where(Submission.id == ids["b"]).values(title="hacked")
            )
            assert crossed.rowcount == 0
            removed = await s.execute(delete(Submission).where(Submission.id == ids["b"]))
            assert removed.rowcount == 0

        async with pg_factory() as s:
            TENANT_CONTEXT_VAR.set(ta_id)
            s.add(_submission(tb_id, author_ids["b"], "cross-tenant insert"))
            with pytest.raises(DBAPIError) as denied:
                await s.flush()
            assert getattr(denied.value.orig, "sqlstate", None) == "42501"
            await s.rollback()

        # A savepoint shares the outer transaction's transaction-local GUC.
        # Explicitly clear it just as the connection pool does on transaction end.
        async with pg_factory() as s:
            TENANT_CONTEXT_VAR.set(None)
            await s.execute(text("RESET app.current_tenant_id"))
            await s.commit()
        async with pg_factory() as s:
            TENANT_CONTEXT_VAR.set(None)
            assert (await s.execute(select(Submission))).scalars().all() == []
    finally:
        # Closing the outer connection rolls back both fixtures and the role.
        TENANT_CONTEXT_VAR.set(None)
