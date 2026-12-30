"""Check the actual migrated schema, including tables without active routes."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings
from app.models import Base, TenantKeyMixin

pytestmark = [
    pytest.mark.pg,
    pytest.mark.skipif(
        not settings.database_url.startswith("postgresql"),
        reason="needs a migrated PostgreSQL database",
    ),
]


def test_migration_metadata_matches_database() -> None:
    # A separate interpreter uses exactly the same module registry as the
    # migration CLI, independent of the tests collected by this worker.
    subprocess.run(
        [sys.executable, "-m", "alembic", "check"],
        cwd=Path(__file__).parents[1],
        check=True,
        timeout=120,
    )


@pytest.mark.asyncio
async def test_tenant_keys_are_indexed_and_references_validated() -> None:
    backed_by_key = {
        mapper.local_table.name
        for mapper in Base.registry.mappers
        if issubclass(mapper.class_, TenantKeyMixin)
    }
    assert {"appeals", "email_login_codes", "coin_purchases", "forum_poll_votes"} <= backed_by_key
    engine = create_async_engine(settings.database_url)
    try:
        async with engine.connect() as conn:
            covered = set(
                await conn.scalars(
                    sa.text("""
                SELECT tab.relname FROM pg_index idx
                JOIN pg_class tab ON idx.indrelid = tab.oid
                JOIN pg_class rel ON idx.indexrelid = rel.oid
                JOIN pg_am am ON rel.relam = am.oid
                JOIN pg_attribute col ON col.attrelid = tab.oid AND col.attnum = idx.indkey[0]
                WHERE tab.relnamespace = 'public'::regnamespace AND idx.indisvalid
                  AND idx.indpred IS NULL AND am.amname = 'btree' AND col.attname = 'tenant_id'
            """)
                )
            )
            assert not backed_by_key - covered
            validated = set(
                await conn.scalars(
                    sa.text("""
                SELECT tab.relname FROM pg_constraint fk
                JOIN pg_class tab ON tab.oid = fk.conrelid
                JOIN pg_attribute col ON col.attrelid = tab.oid AND col.attnum = fk.conkey[1]
                WHERE tab.relnamespace = 'public'::regnamespace AND fk.contype = 'f'
                  AND fk.confrelid = 'public.tenants'::regclass AND fk.convalidated
                  AND fk.confdeltype = 'c' AND col.attname = 'tenant_id'
            """)
                )
            )
            assert {
                "author_claims",
                "github_star_claims",
                "coin_policy",
                "coin_purchases",
                "coin_rules",
                "coin_shop_items",
            } <= validated
    finally:
        await engine.dispose()
