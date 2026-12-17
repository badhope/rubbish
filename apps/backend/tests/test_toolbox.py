"""工具库公开接口：只读、分类计数、按词过滤。"""

from __future__ import annotations

import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_toolbox_is_public_and_grouped(client: AsyncClient) -> None:
    r = await client.get("/api/toolbox")
    assert r.status_code == 200, r.text
    body = r.json()
    assert isinstance(body["items"], list)
    keys = [c["key"] for c in body["categories"]]
    assert keys == [
        "finder",
        "tool",
        "ai",
        "office",
        "nav",
        "practice",
        "data",
        "course",
        "free",
        "client",
    ]


@pytest.mark.asyncio
async def test_toolbox_category_filter_accepted(client: AsyncClient) -> None:
    r = await client.get("/api/toolbox", params={"category": "tool"})
    assert r.status_code == 200
    assert all(item["category"] == "tool" for item in r.json()["items"])


@pytest.mark.asyncio
async def test_toolbox_search_accepts_words(client: AsyncClient) -> None:
    r = await client.get("/api/toolbox", params={"q": "文献"})
    assert r.status_code == 200


@pytest.mark.asyncio
async def test_admin_can_create_and_delete_item(client: AsyncClient, admin_user: dict) -> None:
    headers = {"Authorization": f"Bearer {admin_user['token']}"}
    payload = {
        "slug": "test-tool-x",
        "name": "测试工具",
        "url": "https://example.org/",
        "category": "tool",
        "summary": "一句用途。",
        "caveat": "一句代价。",
        "tags": "测试",
        "sort_order": 9,
    }
    created = await client.post("/api/toolbox/admin/items", json=payload, headers=headers)
    assert created.status_code == 201, created.text
    item_id = created.json()["id"]

    public = await client.get("/api/toolbox")
    assert any(i["slug"] == "test-tool-x" for i in public.json()["items"])

    patched = await client.patch(
        f"/api/toolbox/admin/items/{item_id}",
        json={"summary": "改过的用途。", "is_active": False},
        headers=headers,
    )
    assert patched.status_code == 200
    assert patched.json()["summary"] == "改过的用途。"

    public_again = await client.get("/api/toolbox")
    assert not any(i["slug"] == "test-tool-x" for i in public_again.json()["items"])

    removed = await client.delete(f"/api/toolbox/admin/items/{item_id}", headers=headers)
    assert removed.status_code == 204


@pytest.mark.asyncio
async def test_create_requires_caveat(client: AsyncClient, admin_user: dict) -> None:
    headers = {"Authorization": f"Bearer {admin_user['token']}"}
    r = await client.post(
        "/api/toolbox/admin/items",
        json={
            "slug": "no-caveat",
            "name": "没有代价",
            "url": "https://example.org/",
            "category": "tool",
            "summary": "一句用途。",
            "caveat": "   ",
        },
        headers=headers,
    )
    assert r.status_code == 422


@pytest.mark.asyncio
async def test_normal_user_cannot_manage(client: AsyncClient, test_user: dict) -> None:
    headers = {"Authorization": f"Bearer {test_user['token']}"}
    r = await client.get("/api/toolbox/admin/items", headers=headers)
    assert r.status_code == 403


@pytest.mark.asyncio
async def test_used_counter_counts_once_per_actor(client: AsyncClient, admin_user: dict) -> None:
    headers = {"Authorization": f"Bearer {admin_user['token']}"}
    created = await client.post(
        "/api/toolbox/admin/items",
        json={
            "slug": "used-test",
            "name": "计数测试",
            "url": "https://example.org/",
            "category": "tool",
            "summary": "一句用途。",
            "caveat": "一句代价。",
        },
        headers=headers,
    )
    assert created.status_code == 201, created.text
    item_id = created.json()["id"]

    first = await client.post(f"/api/toolbox/items/{item_id}/used", headers=headers)
    assert first.status_code == 200, first.text
    assert first.json() == {"used_count": 1, "already": False}

    again = await client.post(f"/api/toolbox/items/{item_id}/used", headers=headers)
    assert again.json() == {"used_count": 1, "already": True}

    listed = await client.get("/api/toolbox")
    row = next(i for i in listed.json()["items"] if i["slug"] == "used-test")
    assert row["used_count"] == 1
    assert row["used_by_me"] is False  # 这次请求是匿名视角

    listed_as_user = await client.get("/api/toolbox", headers=headers)
    row2 = next(i for i in listed_as_user.json()["items"] if i["slug"] == "used-test")
    assert row2["used_by_me"] is True


@pytest.mark.asyncio
async def test_toolbox_reports_recent_tool_board_threads(
    client: AsyncClient, test_user: dict, db_session
) -> None:
    # 测试库里板块按需落地，先显式保证默认板块存在
    from sqlalchemy import select

    from app.core.bootstrap import ensure_default_forum_boards
    from app.models import Tenant

    tenant = (await db_session.execute(select(Tenant))).scalars().first()
    assert tenant is not None
    await ensure_default_forum_boards(db_session, tenant.id)
    created = await client.post(
        "/api/forum/topics",
        json={
            "title": "[工具] 三个文献管理工具的实际取舍",
            "body": "Zotero 的那个坑，我先记一笔。",
            "board_slug": "tools",
        },
        headers={"Authorization": f"Bearer {test_user['token']}"},
    )
    assert created.status_code in (200, 201), created.text

    body = (await client.get("/api/toolbox")).json()
    titles = [d["title"] for d in body["discussions"]]
    assert "[工具] 三个文献管理工具的实际取舍" in titles
    assert len(titles) <= 3


@pytest.mark.asyncio
async def test_toolbox_detail_by_slug(client: AsyncClient, admin_user: dict) -> None:
    headers = {"Authorization": f"Bearer {admin_user['token']}"}
    created = await client.post(
        "/api/toolbox/admin/items",
        json={
            "slug": "detail-test",
            "name": "详情测试",
            "url": "https://example.org/",
            "category": "data",
            "summary": "一句用途。",
            "caveat": "一句代价。",
            "tags": "数据,测试",
        },
        headers=headers,
    )
    assert created.status_code == 201, created.text
    item_id = created.json()["id"]
    await client.post(f"/api/toolbox/items/{item_id}/used", headers=headers)

    detail = await client.get("/api/toolbox/detail-test")
    assert detail.status_code == 200, detail.text
    body = detail.json()
    assert body["item"]["slug"] == "detail-test"
    # 同类里给一条继续走的路，别让人看完就退站。
    await client.post(
        "/api/toolbox/admin/items",
        json={
            "slug": "detail-test-2",
            "name": "详情测试二号",
            "url": "https://example.org/",
            "category": "data",
            "summary": "另一句用途。",
            "caveat": "另一句代价。",
        },
        headers=headers,
    )
    body = (await client.get("/api/toolbox/detail-test")).json()
    assert [r["slug"] for r in body["related"]] == ["detail-test-2"]
    assert body["item"]["used_count"] == 1
    assert body["discussions"] == []
    # 「谁在用」只列登录过的人：admin 刚记过一次。
    assert [u["username"] for u in body["users"]] == ["adminuser"]

    missing = await client.get("/api/toolbox/no-such-tool")
    assert missing.status_code == 404


@pytest.mark.asyncio
async def test_tool_discussion_attaches_to_item(client: AsyncClient, admin_user: dict) -> None:
    headers = {"Authorization": f"Bearer {admin_user['token']}"}
    created = await client.post(
        "/api/toolbox/admin/items",
        json={
            "slug": "talk-test",
            "name": "讨论测试",
            "url": "https://example.org/",
            "category": "finder",
            "summary": "一句用途。",
            "caveat": "一句代价。",
        },
        headers=headers,
    )
    assert created.status_code == 201, created.text
    item_id = created.json()["id"]

    topic = await client.post(
        "/api/forum/topics",
        json={
            "title": "讨论测试 用起来怎么样",
            "body": "我先说一句：检索还行，导出很麻烦。",
            "toolbox_item_id": item_id,
        },
        headers=headers,
    )
    assert topic.status_code in (200, 201), topic.text
    payload = topic.json()
    assert payload["toolbox_item_id"] == item_id
    # 没选版块时落到「资源与工具」，而不是被自动归类到别处。
    assert payload["board_name"] == "资源与工具"

    listed = (await client.get("/api/toolbox")).json()
    row = next(i for i in listed["items"] if i["slug"] == "talk-test")
    assert row["discussion"] is not None
    assert row["discussion"]["id"] == payload["id"]

    detail = (await client.get("/api/toolbox/talk-test")).json()
    assert [d["id"] for d in detail["discussions"]] == [payload["id"]]

    # 帖子详情要认得自己挂在哪条工具上，读者才回得去。
    thread = (await client.get(f"/api/forum/topics/{payload['id']}")).json()
    assert thread["toolbox_item"] == {
        "slug": "talk-test",
        "name": "讨论测试",
        "category": "finder",
    }

    # 列表也带一条：论坛「资源与工具」板靠它给帖子上一颗类别色的点。
    board = (await client.get("/api/forum/topics", params={"board": "tools"})).json()
    row = next(t for t in board["data"] if t["id"] == payload["id"])
    assert row["toolbox_item"]["category"] == "finder"

    bad = await client.post(
        "/api/forum/topics",
        json={"title": "挂不存在的工具", "body": "应该被拒绝。", "toolbox_item_id": 999999},
        headers=headers,
    )
    assert bad.status_code == 404


@pytest.mark.asyncio
async def test_toolbox_items_are_in_sitemap(client: AsyncClient, admin_user: dict) -> None:
    headers = {"Authorization": f"Bearer {admin_user['token']}"}
    await client.post(
        "/api/toolbox/admin/items",
        json={
            "slug": "sitemap-test",
            "name": "检索试验工具",
            "url": "https://example.org/",
            "category": "tool",
            "summary": "一句用途。",
            "caveat": "一句代价。",
        },
        headers=headers,
    )
    board = (await client.get("/sitemap.xml")).text
    assert "/toolbox/sitemap-test" in board
    assert "/toolbox</loc>" in board


@pytest.mark.asyncio
async def test_related_prefers_shared_tags(client: AsyncClient, admin_user: dict) -> None:
    """同标签的排前面：45 条之后只按排序号取前三，会永远看到同类开头那几条。"""
    headers = {"Authorization": f"Bearer {admin_user['token']}"}

    async def _create(slug: str, tags: str | None, sort_order: int) -> None:
        resp = await client.post(
            "/api/toolbox/admin/items",
            json={
                "slug": slug,
                "name": slug,
                "url": "https://example.org/",
                "category": "finder",
                "summary": "一句用途。",
                "caveat": "一句代价。",
                "tags": tags,
                "sort_order": sort_order,
            },
            headers=headers,
        )
        assert resp.status_code == 201, resp.text

    await _create("tag-anchor", "专利,中文", 1)
    await _create("tag-plain", "课程", 2)
    await _create("tag-near", "专利,全球", 9)
    await _create("tag-far", "专利", 30)

    body = (await client.get("/api/toolbox/tag-anchor")).json()
    assert [r["slug"] for r in body["related"]] == ["tag-near", "tag-far", "tag-plain"]
