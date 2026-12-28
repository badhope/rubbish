"""Lightweight index for the six-archive department hubs."""

from __future__ import annotations

import pytest
from httpx import AsyncClient

from app.core.ttl_cache import TTLCache
from app.interfaces.http.catalog import routes

_SAMPLE = {
    "type": "paper",
    "title": "Department Index Sample",
    "authors": ["Index Tester"],
    "year": 2026,
    "discipline": "计算机科学",
    "tags": ["人工智能"],
    "abstract": "中文📖" * 140,
    "preview": "P" * 400,
    "publication_status": "published",
}


async def test_department_index_is_compact_and_public(
    client: AsyncClient, admin_user: dict
) -> None:
    created = await client.post(
        "/api/catalog",
        json=_SAMPLE,
        headers={"Authorization": f"Bearer {admin_user['token']}"},
    )
    assert created.status_code == 201

    res = await client.get("/api/catalog/department-index")
    assert res.status_code == 200
    body = res.json()
    rows = body["data"]
    assert body["total"] == len(rows)
    row = next(item for item in rows if item["title"] == "Department Index Sample")
    assert row["discipline"] == "计算机科学"
    assert row["content_track"] == "paper"
    assert row["abstract"] == _SAMPLE["abstract"][:220]
    assert "preview" not in row
    assert "authors_detail" not in row
    assert row["reads"] >= 0


@pytest.mark.parametrize("cached", [False, True])
async def test_latest_headlines_are_bounded_ordered_and_apply_index_visibility(
    client: AsyncClient, admin_user: dict, monkeypatch: pytest.MonkeyPatch, cached: bool
) -> None:
    monkeypatch.setattr(routes, "production_cache_enabled", lambda: cached)
    monkeypatch.setattr(routes, "_dept_index_cache", TTLCache(max_entries=16))
    headers = {"Authorization": f"Bearer {admin_user['token']}"}
    for i in range(3):
        created = await client.post(
            "/api/catalog",
            json={
                **_SAMPLE,
                "title": f"Headline {i}",
                "publication_status": "draft" if i == 2 else "published",
            },
            headers=headers,
        )
        assert created.status_code == 201, created.text
    url = "/api/catalog/department-index"
    for actor in ({}, headers):
        expected = (await client.get(url, headers=actor)).json()["data"]
        result = await client.get(url, headers=actor, params={"latest_limit": 1})
        assert result.status_code == 200
        assert result.json()["has_more"] is True
        first = result.json()["data"]
        assert len(first) == 1
        assert first[0]["id"] == expected[0]["id"]
        assert (
            not {"abstract", "authors", "preview", "reads", "downloads", "saves"} & first[0].keys()
        )
        assert {
            "created_at",
            "discipline",
            "track",
            "content_track",
            "content_genre",
            "tags",
        } <= first[0].keys()
        all_new = (await client.get(url, headers=actor, params={"latest_limit": 100})).json()
        assert all_new["has_more"] is False
        assert [r["id"] for r in all_new["data"]] == [r["id"] for r in expected]
        assert ("Headline 2" in [r["title"] for r in expected]) is bool(actor)
    # After both public and admin reads, hits for each public shape must stay isolated.
    assert len(routes._dept_index_cache) == (3 if cached else 0)
    full = (await client.get(url)).json()
    assert full["total"] == 2
    for limit in (1, 100):
        latest = (await client.get(url, params={"latest_limit": limit})).json()
        assert latest["has_more"] is (limit == 1)
        assert [r["id"] for r in latest["data"]] == [r["id"] for r in full["data"][:limit]]
    for limit in (0, 101):
        assert (await client.get(url, params={"latest_limit": limit})).status_code == 422
