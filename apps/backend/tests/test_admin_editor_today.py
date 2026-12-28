"""后台每日检查接口：备份、数据库、迁移、磁盘与邮件。"""

from __future__ import annotations

from uuid import uuid4

import pytest
from conftest import auth_headers
from httpx import AsyncClient
from sqlalchemy import event, select, text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.core.config import settings
from app.domain.gamification.models import PointEvent
from app.domain.ops.health import health_counts
from app.models import Tenant, User


async def test_editor_today_aggregates_backup_and_email(
    client: AsyncClient, admin_user: dict, test_user: dict
) -> None:
    r = await client.get("/api/admin/editor/today", headers=auth_headers(admin_user))
    assert r.status_code == 200, r.text
    keys = {check["key"] for check in r.json()["checks"]}
    assert {"backup", "database", "migration", "disk", "email"} <= keys

    r = await client.get("/api/admin/editor/today", headers=auth_headers(test_user))
    assert r.status_code == 403


async def test_dashboard_metrics_scoped_to_one_tenant_in_one_read(
    client: AsyncClient, db_session: AsyncSession, admin_user: dict
) -> None:
    tenant = await db_session.scalar(select(Tenant).where(Tenant.slug == "default"))
    assert tenant
    previous = await health_counts(db_session, tenant.id)
    other = Tenant(name="Separate journal", slug="other-dashboard")
    db_session.add(other)
    await db_session.flush()
    user = User(
        tenant_id=other.id,
        username="other_health",
        email="other@journal.example",
        hashed_password="unused",
    )
    db_session.add(user)
    await db_session.flush()
    db_session.add(
        PointEvent(
            tenant_id=other.id, user_id=user.id, identity="coin", reason="sample", delta=8000
        )
    )
    await db_session.commit()
    executed: list[str] = []

    def count_reads(_conn, _cursor, statement, *_args):
        if statement.lstrip().upper().startswith("SELECT"):
            executed.append(statement)

    engine = db_session.get_bind()
    event.listen(engine, "before_cursor_execute", count_reads)
    try:
        current = await health_counts(db_session, tenant.id)
    finally:
        event.remove(engine, "before_cursor_execute", count_reads)
    assert len(executed) == 1
    assert current == previous
    other_metrics = await health_counts(db_session, other.id)
    assert other_metrics["new_users_24h"] == 1
    assert other_metrics["coin_issued_24h"] == 8000
    for endpoint in ("system/health", "editor/today"):
        response = await client.get("/api/admin/" + endpoint, headers=auth_headers(admin_user))
        assert response.status_code == 200
        for key in ("users", "new_users_24h", "coin_issued_24h"):
            assert response.json()["counts"][key] == previous[key]


async def test_missing_metric_does_not_poison_dashboard_or_session(
    db_session: AsyncSession, admin_user: dict, monkeypatch
) -> None:
    from app.domain.ops import health

    tenant = await db_session.scalar(select(Tenant).where(Tenant.slug == "default"))
    assert tenant
    original = health._queries

    def without_queue(tid):
        from sqlalchemy import literal_column

        return {**original(tid), "forum_sla_overdue": select(literal_column("unavailable_metric"))}

    monkeypatch.setattr(health, "_queries", without_queue)
    counts = await health_counts(db_session, tenant.id)
    assert counts["forum_sla_overdue"] == -1
    assert counts["users"] > 0
    assert counts["notification_sent_24h"] == 0
    assert await db_session.scalar(text("SELECT 1")) == 1


@pytest.mark.pg
@pytest.mark.skipif(
    not settings.database_url.startswith("postgresql"), reason="requires PostgreSQL"
)
async def test_postgres_dashboard_handles_missing_table_without_aborting_transaction(
    monkeypatch,
) -> None:
    from app.domain.ops import health

    engine = create_async_engine(settings.database_url)
    tid = uuid4()
    try:
        async with AsyncSession(engine) as db:
            counts = await health_counts(db, tid)
            assert set(counts.values()) == {0}
            metrics = health._queries(tid)
            metrics["pending_reports"] = select(text("count(*) FROM missing_test_health_table"))
            monkeypatch.setattr(health, "_queries", lambda _tenant: metrics)
            partial = await health_counts(db, tid)
            assert partial == {**counts, "pending_reports": -1}
            assert await db.scalar(text("SELECT 1")) == 1
    finally:
        await engine.dispose()
