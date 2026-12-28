"""标签筛选与标签页 SEO：整词匹配，零作品的标签页 404。"""

from __future__ import annotations

import pytest
from conftest import auth_headers
from httpx import AsyncClient

from app.api.seo import build_index_html

_INDEX = "<html><head><title>Rubbish — 荒诞科研社区</title></head><body></body></html>"


class _FakeRequest:
    """build_index_html 只用 base_url；其余按需最小化。"""

    base_url = "https://rubbish.argjiemi.cn/"

    @property
    def url(self):  # type: ignore[no-untyped-def]
        class _Url:
            path = "/"
            query = ""

        return _Url()


def _payload(slug: str, tags: list[str]) -> dict:
    return {
        "type": "paper",
        "title": f"Tag probe {slug}",
        "authors": ["标签测试"],
        "year": 2026,
        "discipline": "computer-science",
        "abstract": "用于验证标签筛选的摘要。",
        "slug": slug,
        "tags": tags,
        "publication_status": "published",
    }


@pytest.mark.asyncio
async def test_tag_filter_matches_whole_word_only(client: AsyncClient, admin_user: dict) -> None:
    headers = auth_headers(admin_user)
    assert (
        await client.post("/api/catalog", json=_payload("tag-ai", ["AI"]), headers=headers)
    ).status_code == 201
    assert (
        await client.post("/api/catalog", json=_payload("tag-aiot", ["AIoT"]), headers=headers)
    ).status_code == 201

    res = await client.get("/api/catalog", params={"tag": "AI"})
    assert res.status_code == 200
    slugs = [row["slug"] for row in res.json()["data"]]
    # ilike 会命中 "AIoT"；整词匹配只该回 "AI"。
    assert slugs == ["tag-ai"]


@pytest.mark.asyncio
async def test_tag_filter_empty_for_unknown_tag(client: AsyncClient, admin_user: dict) -> None:
    headers = auth_headers(admin_user)
    await client.post("/api/catalog", json=_payload("tag-known", ["已知"]), headers=headers)
    res = await client.get("/api/catalog", params={"tag": "没人用的标签"})
    assert res.status_code == 200
    assert res.json()["meta"]["total"] == 0


@pytest.mark.asyncio
async def test_tag_page_metadata_and_404(client: AsyncClient, admin_user: dict, db_session) -> None:
    headers = auth_headers(admin_user)
    await client.post("/api/catalog", json=_payload("tag-seo", ["SEO标签"]), headers=headers)

    body, status = await build_index_html(_INDEX, "tags/SEO标签", _FakeRequest(), db_session)
    assert status == "200"
    assert "<title>标签：SEO标签 — 科情六处</title>" in body
    assert 'property="article:tag" content="SEO标签"' in body

    body, status = await build_index_html(_INDEX, "tags/没人用的标签", _FakeRequest(), db_session)
    assert status == "404"
    assert 'content="noindex"' in body
