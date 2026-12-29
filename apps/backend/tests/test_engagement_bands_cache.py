"""Regression: quartile bands are cached, per-page engagement stays live.

The catalog list used to rescan the whole published corpus (and its
reading/download/save aggregates) on every page request just to derive
percentile bands. Bands are now a short-TTL cache; reads/downloads/saves
for the requested page must still reflect the database immediately.
"""

from __future__ import annotations

import asyncio
import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

import app.domain.catalog.engagement as eng
from app.core.config import settings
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


@pytest.mark.asyncio
async def test_concurrent_cold_lists_recompute_once_per_tenant(
    db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    loads: list[uuid.UUID] = []

    async def count_load(_db: AsyncSession, tenant_id: uuid.UUID) -> eng._Bands:
        loads.append(tenant_id)
        await asyncio.sleep(0)
        return eng._Bands(maxima={}, quartiles={}, global_band={})

    monkeypatch.setattr(eng, "_load_bands", count_load)
    a, b = uuid.uuid4(), uuid.uuid4()
    first, other, duplicate = await asyncio.gather(
        *(eng._cached_bands(db_session, tenant) for tenant in (a, b, a))
    )
    assert loads == [a, b]
    assert first is duplicate and first is not other
    eng.clear_engagement_cache()


@pytest.mark.asyncio
async def test_large_index_preserves_counts_across_batches(
    client: AsyncClient, admin_user: dict, db_session: AsyncSession
) -> None:
    await _seed_two(client, admin_user)
    a, b = (await db_session.scalars(select(Resource).order_by(Resource.id))).all()
    a.download_count = 2
    b.download_count = 8
    await db_session.flush()
    ids = [a.id, *range(-2000, 0), b.id]
    raw = await eng.load_raw_engagement(db_session, ids, a.tenant_id)
    assert len(raw) == len(ids)
    assert raw[a.id] == (0, 2, 0)
    assert raw[b.id] == (0, 8, 0)
    assert raw[-1] == (0, 0, 0)


@pytest.mark.pg
@pytest.mark.asyncio
@pytest.mark.skipif(not settings.database_url.startswith("postgresql"), reason="requires asyncpg")
async def test_library_larger_than_the_driver_parameter_limit() -> None:
    engine = create_async_engine(settings.database_url)
    try:
        async with AsyncSession(engine) as db:
            raw = await eng.load_raw_engagement(db, list(range(40_000)), uuid.uuid4())
            assert len(raw) == 40_000
            assert set(raw.values()) == {(0, 0, 0)}
    finally:
        await engine.dispose()
