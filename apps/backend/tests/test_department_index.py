"""Lightweight index for the six-archive department hubs."""

from __future__ import annotations

from httpx import AsyncClient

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
