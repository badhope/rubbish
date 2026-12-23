"""在线书库公开接口与后台书目维护。"""

from __future__ import annotations

import pytest
from httpx import AsyncClient


def _book_payload(slug: str = "test-book") -> dict[str, object]:
    return {
        "slug": slug,
        "title": "测试之书",
        "subtitle": "上册",
        "author": "Rubbish 书库",
        "category": "古籍与文学",
        "summary": "一本用来测书库接口的在线书。",
        "description": "第一段。\n\n第二段。",
        "meta": "三卷 · 十二篇",
        "highlights": "总目\n影印叶",
        "accent": "indigo",
        "reader_url": "/book-reader/test-book/",
        "source_url": "https://github.com/badhope/yongle-dadian",
        "is_featured": True,
        "sort_order": 1,
    }


@pytest.mark.asyncio
async def test_books_list_is_public_and_has_shape(client: AsyncClient) -> None:
    r = await client.get("/api/books")
    assert r.status_code == 200, r.text
    body = r.json()
    assert isinstance(body["items"], list)
    assert isinstance(body["categories"], list)
    assert body["total"] == len(body["items"])


@pytest.mark.asyncio
async def test_admin_can_create_patch_and_delete_book(
    client: AsyncClient, admin_user: dict
) -> None:
    headers = {"Authorization": f"Bearer {admin_user['token']}"}
    created = await client.post("/api/books/admin/items", json=_book_payload(), headers=headers)
    assert created.status_code == 201, created.text
    item = created.json()
    item_id = item["id"]
    assert item["slug"] == "test-book"
    assert item["is_active"] is True

    listed = await client.get("/api/books")
    assert any(b["slug"] == "test-book" for b in listed.json()["items"])
    assert any(c["key"] == "古籍与文学" for c in listed.json()["categories"])

    detail = await client.get("/api/books/test-book")
    assert detail.status_code == 200
    assert detail.json()["item"]["title"] == "测试之书"
    assert detail.json()["item"]["description"] == "第一段。\n\n第二段。"

    patched = await client.patch(
        f"/api/books/admin/items/{item_id}",
        json={"summary": "改过的简介。", "reader_url": "https://example.org/read"},
        headers=headers,
    )
    assert patched.status_code == 200, patched.text
    assert patched.json()["summary"] == "改过的简介。"
    assert patched.json()["reader_url"] == "https://example.org/read"

    patched_inactive = await client.patch(
        f"/api/books/admin/items/{item_id}", json={"is_active": False}, headers=headers
    )
    assert patched_inactive.status_code == 200
    assert (await client.get("/api/books/test-book")).status_code == 404
    assert not any(
        b["slug"] == "test-book" for b in (await client.get("/api/books")).json()["items"]
    )

    removed = await client.delete(f"/api/books/admin/items/{item_id}", headers=headers)
    assert removed.status_code == 204


@pytest.mark.asyncio
async def test_book_validation_rejects_unsafe_reader_url(
    client: AsyncClient, admin_user: dict
) -> None:
    headers = {"Authorization": f"Bearer {admin_user['token']}"}
    payload = _book_payload("bad-url")
    payload["reader_url"] = "javascript:alert(1)"
    r = await client.post("/api/books/admin/items", json=payload, headers=headers)
    assert r.status_code == 422

    payload = _book_payload("bad-accent")
    payload["accent"] = "rainbow"
    r = await client.post("/api/books/admin/items", json=payload, headers=headers)
    assert r.status_code == 422


@pytest.mark.asyncio
async def test_book_duplicate_slug_is_conflict(client: AsyncClient, admin_user: dict) -> None:
    headers = {"Authorization": f"Bearer {admin_user['token']}"}
    first = await client.post(
        "/api/books/admin/items", json=_book_payload("dup-book"), headers=headers
    )
    assert first.status_code == 201
    second = await client.post(
        "/api/books/admin/items", json=_book_payload("dup-book"), headers=headers
    )
    assert second.status_code == 409


@pytest.mark.asyncio
async def test_book_admin_requires_chief_editor(client: AsyncClient) -> None:
    r = await client.get("/api/books/admin/items")
    assert r.status_code in (401, 403)


class _FakeRequest:
    base_url = "https://rubbish.argjiemi.cn/"

    @property
    def url(self):  # type: ignore[no-untyped-def]
        class _Url:
            path = "/books"
            query = ""

        return _Url()


@pytest.mark.asyncio
async def test_book_detail_has_seo_metadata_and_inactive_is_404(
    client: AsyncClient, admin_user: dict, db_session
) -> None:
    from app.api.seo import build_index_html

    headers = {"Authorization": f"Bearer {admin_user['token']}"}
    created = await client.post(
        "/api/books/admin/items", json=_book_payload("seo-book"), headers=headers
    )
    assert created.status_code == 201, created.text
    index_html = "<html><head><title>Rubbish — 荒诞科研社区</title></head><body></body></html>"
    body, status = await build_index_html(index_html, "books/seo-book", _FakeRequest(), db_session)
    assert status == "200"
    assert "<title>测试之书 · 上册 · 书库 — Rubbish</title>" in body
    assert "一本用来测书库接口的在线书。" in body
    assert 'name="robots" content="noindex"' not in body

    await client.patch(
        f"/api/books/admin/items/{created.json()['id']}",
        json={"is_active": False},
        headers=headers,
    )
    body, status = await build_index_html(index_html, "books/seo-book", _FakeRequest(), db_session)
    assert status == "404"
    assert 'name="robots" content="noindex"' in body
