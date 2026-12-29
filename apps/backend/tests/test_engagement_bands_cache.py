"""Regression: quartile bands are cached, per-page engagement stays live.

The catalog list used to rescan the whole published corpus (and its
reading/download/save aggregates) on every page request just to derive
percentile bands. Bands are now a short-TTL cache; reads/downloads/saves
for the requested page must still reflect the database immediately.
"""

from __future__ import annotations

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

import app.domain.catalog.engagement as eng
from app.core.ttl_cache import TTLCache
from app.domain.catalog.models import Resource

_SAMPLE = {
    "type": "paper",
    "title": "Bands Cache Paper",
    "authors": ["Alice Author"],
    "year": 2024,
    "venue": "Journal of Testing",
    "discipline": "computer-science",
    "abstract": "Abstract for bands cache regression.",
    "preview": "Preview text.",
    "doi": None,
    "volume": "10",
    "issue": "2",
    "language": "en",
    "publication_status": "published",
}


async def _seed_two(client: AsyncClient, admin_user: dict) -> None:
    for i in range(2):
        payload = dict(_SAMPLE, title=f"Bands Cache Paper {i}")
        resp = await client.post(
            "/api/catalog",
            json=payload,
            headers={"Authorization": f"Bearer {admin_user['token']}"},
        )
        assert resp.status_code == 201


@pytest.mark.asyncio
async def test_bands_cached_within_ttl_and_expire(
    client: AsyncClient,
    admin_user: dict,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await _seed_two(client, admin_user)
    rows = list((await db_session.execute(select(Resource))).scalars().all())
    assert len(rows) == 2

    calls = {"n": 0}
    real_load = eng._load_bands

    async def counting_load(db, tenant_id):
        calls["n"] += 1
        return await real_load(db, tenant_id)

    monkeypatch.setattr(eng, "_load_bands", counting_load)
    now = [0.0]
    cache: TTLCache[object] = TTLCache(max_entries=16, ttl_seconds=3600.0, clock=lambda: now[0])
    monkeypatch.setattr(eng, "_bands_cache", cache)
    eng.clear_engagement_cache()

    first = await eng.compute_engagement(db_session, rows)
    second = await eng.compute_engagement(db_session, rows)
    assert calls["n"] == 1, "second call within TTL must reuse cached bands"
    assert first == second

    # Per-page metrics stay live even while bands are cached.
    rows[0].download_count = 7
    await db_session.flush()
    third = await eng.compute_engagement(db_session, rows)
    assert calls["n"] == 1, "live per-page metrics must not force a band rescan"
    assert third[rows[0].id].downloads == 7

    # TTL expiry forces a recompute.
    now[0] += 3601.0
    await eng.compute_engagement(db_session, rows)
    assert calls["n"] == 2


@pytest.mark.asyncio
async def test_empty_rows_skip_cache(
    db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls = {"n": 0}
    real_load = eng._load_bands

    async def counting_load(db, tenant_id):
        calls["n"] += 1
        return await real_load(db, tenant_id)

    monkeypatch.setattr(eng, "_load_bands", counting_load)
    assert await eng.compute_engagement(db_session, []) == {}
    assert calls["n"] == 0
