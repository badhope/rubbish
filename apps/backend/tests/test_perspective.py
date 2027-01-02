"""Future Outlook daily issues, articles, revisions and public snapshots."""

from __future__ import annotations

from pathlib import Path

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from alembic.script import ScriptDirectory
from conftest import auth_headers
from httpx import AsyncClient

pytestmark = pytest.mark.asyncio
BACKEND = Path(__file__).resolve().parents[1]
DESK = "/api/studio/perspectives"
PUBLIC = "/api/perspective-issues"
ARTICLES = "/api/perspective-articles"
ITEM = {
    "title": "睡眠与记忆",
    "summary": "摘要",
    "source": "某期刊",
    "sourceUrl": "https://example.org/paper",
    "comment": "值得一读",
}


async def test_daily_draft_publish_withdraw_and_restore(
    client: AsyncClient, admin_user: dict, test_user: dict
) -> None:
    admin = auth_headers(admin_user)
    member = auth_headers(test_user)
    assert (await client.get(DESK, headers=member)).status_code == 403
    assert (
        await client.post(
            DESK,
            json={"kind": "daily", "issueDate": "2027-02-01"},
            headers=member,
        )
    ).status_code == 403
    created = await client.post(
        DESK, json={"kind": "daily", "issueDate": "2027-02-01"}, headers=admin
    )
    assert created.status_code == 201, created.text
    draft = created.json()
    assert draft["issueDate"] == "2027-02-01"
    assert draft["status"] == "draft"
    assert len(draft["items"]) == 5
    pid = draft["id"]
    duplicate = await client.post(
        DESK, json={"kind": "daily", "issueDate": "2027-02-01"}, headers=admin
    )
    assert duplicate.status_code == 409
    assert duplicate.json()["detail"]["code"] == "perspective_date_exists"
    assert duplicate.json()["detail"]["id"] == pid

    assert (await client.get(f"{PUBLIC}/2027-02-01")).status_code == 404
    blank_publish = await client.post(
        f"{DESK}/{pid}/publish", json={"revision": draft["revision"]}, headers=admin
    )
    assert blank_publish.status_code == 422
    assert blank_publish.json()["detail"] == "perspective_items_required"

    draft["items"][0] = ITEM
    draft["summary"] = "今日导语"
    saved = await client.put(
        DESK + "/" + pid,
        json={
            "revision": draft["revision"],
            "issueDate": "2027-02-01",
            "title": "",
            "summary": draft["summary"],
            "body": "",
            "items": draft["items"],
        },
        headers=admin,
    )
    assert saved.status_code == 200, saved.text
    saved_body = saved.json()
    assert saved_body["revision"] == draft["revision"] + 1
    assert saved_body["items"][0]["sourceUrl"] == ITEM["sourceUrl"]
    stale = await client.put(
        DESK + "/" + pid,
        json={
            "revision": draft["revision"],
            "issueDate": "2027-02-01",
            "summary": "stale",
            "items": draft["items"],
        },
        headers=admin,
    )
    assert stale.status_code == 409

    published = await client.post(
        f"{DESK}/{pid}/publish", json={"revision": saved_body["revision"]}, headers=admin
    )
    assert published.status_code == 200, published.text
    pub = published.json()
    assert pub["status"] == "published"
    assert pub["title"] == "每日科研五条"
    assert pub["itemCount"] == 1

    feed = await client.get(PUBLIC)
    assert feed.status_code == 200
    assert feed.json()["total"] == 1
    detail = await client.get(f"{PUBLIC}/2027-02-01")
    assert detail.status_code == 200
    public_body = detail.json()
    assert public_body["items"] == [
        {
            "title": ITEM["title"],
            "summary": ITEM["summary"],
            "source": ITEM["source"],
            "sourceUrl": ITEM["sourceUrl"],
            "comment": ITEM["comment"],
        }
    ]
    # Draft edits after publishing never leak to the public snapshot.
    edited = await client.put(
        DESK + "/" + pid,
        json={
            "revision": pub["revision"],
            "issueDate": "2027-02-01",
            "title": "updated draft title",
            "summary": "draft only",
            "items": [ITEM],
        },
        headers=admin,
    )
    assert edited.status_code == 200
    edited_body = edited.json()
    assert (await client.get(f"{PUBLIC}/2027-02-01")).json()["summary"] == "今日导语"
    assert (await client.get(f"{PUBLIC}/2027-02-01")).json()["title"] == "每日科研五条"

    withdrawn = await client.post(
        f"{DESK}/{pid}/withdraw", json={"revision": edited_body["revision"]}, headers=admin
    )
    assert withdrawn.status_code == 200
    assert withdrawn.json()["status"] == "draft"
    assert (await client.get(f"{PUBLIC}/2027-02-01")).status_code == 404
    assert (await client.get(PUBLIC)).json()["total"] == 0

    history = await client.get(f"{DESK}/{pid}/revisions", headers=admin)
    assert history.status_code == 200
    actions = [item["action"] for item in history.json()["items"]]
    assert actions[-1] == "create"
    assert "publish" in actions and "withdraw" in actions and "save" in actions
    created_rev = history.json()["items"][-1]
    restored = await client.post(
        f"{DESK}/{pid}/revisions/{created_rev['id']}/restore",
        json={"revision": withdrawn.json()["revision"]},
        headers=admin,
    )
    assert restored.status_code == 200, restored.text
    assert restored.json()["summary"] == ""
    assert restored.json()["status"] == "draft"
    assert (await client.get(f"{PUBLIC}/2027-02-01")).status_code == 404


async def test_article_publish_validation_and_source_url(
    client: AsyncClient, admin_user: dict
) -> None:
    admin = auth_headers(admin_user)
    created = await client.post(
        DESK, json={"kind": "article", "title": "展望文章", "summary": "摘要"}, headers=admin
    )
    assert created.status_code == 201, created.text
    post = created.json()
    assert post["slug"].startswith("p-")
    assert post["issueDate"] is None
    pid = post["id"]
    bad = await client.post(
        f"{DESK}/{pid}/publish", json={"revision": post["revision"]}, headers=admin
    )
    assert bad.status_code == 422
    assert bad.json()["detail"] == "perspective_incomplete"
    saved = await client.put(
        DESK + "/" + pid,
        json={
            "revision": post["revision"],
            "title": "展望文章",
            "summary": "摘要",
            "body": "第一段\n\n第二段",
            "items": [],
        },
        headers=admin,
    )
    assert saved.status_code == 200, saved.text
    published = await client.post(
        f"{DESK}/{pid}/publish", json={"revision": saved.json()["revision"]}, headers=admin
    )
    assert published.status_code == 200, published.text
    slug = published.json()["slug"]
    assert (await client.get(f"{ARTICLES}/{slug}")).json()["body"] == "第一段\n\n第二段"
    listing = await client.get(ARTICLES)
    assert listing.json()["total"] == 1
    assert listing.json()["items"][0]["slug"] == slug


async def test_duplicate_date_on_draft_move(client: AsyncClient, admin_user: dict) -> None:
    admin = auth_headers(admin_user)
    first = await client.post(
        DESK, json={"kind": "daily", "issueDate": "2027-02-02"}, headers=admin
    )
    second = await client.post(
        DESK, json={"kind": "daily", "issueDate": "2027-02-03"}, headers=admin
    )
    assert first.status_code == second.status_code == 201
    conflict = await client.put(
        DESK + "/" + second.json()["id"],
        json={
            "revision": second.json()["revision"],
            "issueDate": "2027-02-02",
            "title": "x",
            "summary": "",
            "body": "",
            "items": [],
        },
        headers=admin,
    )
    assert conflict.status_code == 409
    assert conflict.json()["detail"]["code"] == "perspective_date_exists"
    assert conflict.json()["detail"]["id"] == first.json()["id"]


async def test_invalid_item_url_rejected(client: AsyncClient, admin_user: dict) -> None:
    admin = auth_headers(admin_user)
    res = await client.post(
        DESK,
        json={
            "kind": "daily",
            "issueDate": "2027-02-04",
            "items": [{**ITEM, "sourceUrl": "javascript:alert(1)"}],
        },
        headers=admin,
    )
    assert res.status_code == 422


async def test_migration_178_upgrade_downgrade() -> None:
    import importlib.util

    from sqlalchemy import create_engine, inspect

    script = ScriptDirectory(str(BACKEND / "alembic")).get_revision("178_perspective_posts")
    assert script is not None
    assert script.down_revision == "177_fk_rls_followup"
    spec = importlib.util.spec_from_file_location("migration_178", script.path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)

    engine = create_engine("sqlite://")
    with engine.begin() as conn:
        conn.exec_driver_sql("CREATE TABLE tenants (id CHAR(32) PRIMARY KEY)")
        conn.exec_driver_sql("CREATE TABLE users (id INTEGER PRIMARY KEY)")
        conn.exec_driver_sql("CREATE TABLE news_stories (id INTEGER PRIMARY KEY)")
        conn.exec_driver_sql("CREATE TABLE inquiries (id INTEGER PRIMARY KEY)")
        ctx = MigrationContext.configure(conn)
        with Operations.context(ctx):
            module.upgrade()
        tables = set(inspect(conn).get_table_names())
        assert {"perspective_posts", "perspective_post_revisions"} <= tables
        assert {"source_url", "source_label"} <= {
            c["name"] for c in inspect(conn).get_columns("news_stories")
        }
        assert "retraction_reason" in {c["name"] for c in inspect(conn).get_columns("inquiries")}
        with Operations.context(ctx):
            module.downgrade()
        tables = set(inspect(conn).get_table_names())
        assert "perspective_posts" not in tables
        assert "perspective_post_revisions" not in tables
        assert not {"source_url", "source_label"} & {
            c["name"] for c in inspect(conn).get_columns("news_stories")
        }
        assert "retraction_reason" not in {
            c["name"] for c in inspect(conn).get_columns("inquiries")
        }
