"""Check protections on both existing and freshly migrated tenant databases."""

from __future__ import annotations

import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings

_GROUPS = {"reading_groups", "reading_group_members", "reading_group_posts", "reading_group_works"}


@pytest.mark.pg
@pytest.mark.skipif(
    not settings.database_url.startswith("postgresql"), reason="requires PostgreSQL"
)
@pytest.mark.asyncio
async def test_group_indexes_and_survey_policy() -> None:
    engine = create_async_engine(settings.database_url)
    try:
        async with engine.connect() as conn:
            covered = set(
                await conn.scalars(
                    sa.text("""
                    SELECT tab.relname FROM pg_class tab
                    JOIN pg_policy p ON p.polrelid = tab.oid
                    WHERE tab.relnamespace = 'public'::regnamespace
                      AND tab.relrowsecurity AND tab.relforcerowsecurity
                      AND p.polname = 'tenant_isolation' AND p.polcmd = '*'
                      AND p.polqual IS NOT NULL AND p.polwithcheck IS NOT NULL
                    """)
                )
            )
            assert _GROUPS | {"forum_survey_votes", "reading_notes"} <= covered
            indexed = set(
                await conn.scalars(
                    sa.text("""
                    SELECT tablename FROM pg_indexes
                    WHERE schemaname = 'public' AND indexname = 'ix_' || tablename || '_tenant_id'
                    """)
                )
            )
            assert _GROUPS <= indexed
    finally:
        await engine.dispose()
