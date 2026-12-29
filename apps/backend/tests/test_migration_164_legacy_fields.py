from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings
from app.models import Base


def test_legacy_columns_preserve_manual_schema_and_ownership() -> None:
    path = Path(__file__).parents[1] / "alembic/versions/164_complete_legacy_fields.py"
    spec = importlib.util.spec_from_file_location("migration_164", path)
    assert spec and spec.loader
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    engine = sa.create_engine("sqlite://")
    with engine.begin() as conn, Operations.context(MigrationContext.configure(conn)):
        for sql in (
            "CREATE TABLE users (id INTEGER PRIMARY KEY)",
            "CREATE TABLE resources (id INTEGER, content_category TEXT, owner_id INTEGER)",
            "CREATE TABLE comments (tenant_id TEXT, created_at TEXT)",
            "CREATE TABLE author_claims (evidence_value TEXT)",
            "CREATE TABLE review_assignments (id INTEGER)",
            "INSERT INTO resources VALUES (1, 'rant', 8), (2, 'academic', NULL)",
            "INSERT INTO comments VALUES ('a', '2026-11-07')",
            "INSERT INTO author_claims VALUES ('kept')",
            "INSERT INTO review_assignments VALUES (1)",
        ):
            conn.exec_driver_sql(sql)
        migration.upgrade()
        assert conn.exec_driver_sql(
            "SELECT content_track FROM resources ORDER BY id"
        ).scalars().all() == ["essay", "paper"]
        assert conn.exec_driver_sql("SELECT status FROM comments").scalar_one() == "published"
        conn.exec_driver_sql("UPDATE comments SET status='rejected', moderation_note='kept'")
        conn.exec_driver_sql("UPDATE resources SET content_track='paper' WHERE id=1")
        migration.upgrade()
        migration.downgrade()
        assert conn.exec_driver_sql(
            "SELECT owner_id, content_track FROM resources WHERE id=1"
        ).one() == (8, "paper")
        assert conn.exec_driver_sql("SELECT status, moderation_note FROM comments").one() == (
            "rejected",
            "kept",
        )
        assert (
            conn.exec_driver_sql("SELECT evidence_value FROM author_claims").scalar_one() == "kept"
        )
        assert conn.exec_driver_sql(
            "SELECT slot, is_adjudicator FROM review_assignments"
        ).one() == (1, False)
        for table, columns in migration._COLUMNS.items():
            assert set(columns) <= {c["name"] for c in sa.inspect(conn).get_columns(table)}
    engine.dispose()


@pytest.mark.pg
@pytest.mark.asyncio
@pytest.mark.skipif(
    not settings.database_url.startswith("postgresql"), reason="requires migrated PostgreSQL"
)
async def test_migrated_tables_include_all_mapped_columns() -> None:
    def missing_columns(conn: sa.Connection) -> dict[str, list[str]]:
        actual = sa.inspect(conn).get_multi_columns(schema="public")
        missing = {}
        for table in Base.metadata.tables.values():
            names = {column["name"] for column in actual.get(("public", table.name), [])}
            absent = sorted(set(table.columns.keys()) - names)
            if absent:
                missing[table.name] = absent
        return missing

    engine = create_async_engine(settings.database_url)
    try:
        async with engine.connect() as conn:
            assert await conn.run_sync(missing_columns) == {}
    finally:
        await engine.dispose()
