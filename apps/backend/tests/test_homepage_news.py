"""Published news and private desk must use the same ordering, never the same visibility."""

from __future__ import annotations

from base64 import b64encode
from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from alembic.script import ScriptDirectory
from conftest import auth_headers, register_user
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.domain.news.initial_v1 import INITIAL_STORIES
from app.domain.news.models import NewsStory
from app.models import AuditLog, Tenant

pytestmark = pytest.mark.asyncio
BACKEND = Path(__file__).resolve().parents[1]
DESK = "/api/studio/news"
NEWS = "/api/news"
STORY = {
    "headline": "新一期征稿",
    "headlineEn": "Call for papers",
    "dek": "面向全体作者",
    "dekEn": "For all authors",
    "body": "第一段。\n\n第二段。",
    "bodyEn": "First.\n\nSecond.",
    "cover": "/sec6/news-name.webp",
    "coverAlt": "浑仪",
}


def _cover() -> bytes:
    return (BACKEND.parent / "frontend/public/sec6/news-name.webp").read_bytes()


async def test_editorial_lifecycle(
    client: AsyncClient, admin_user: dict, db_session: AsyncSession
) -> None:
    auth = auth_headers(admin_user)
    assert (await client.get(NEWS)).json() == []
    created = await client.post(DESK, json={"headline": " 草稿 "}, headers=auth)
    assert created.status_code == 201, created.text
    draft = created.json()
    assert draft["status"] == "draft" and draft["headline"] == "草稿"
    assert draft["revision"] == 1 and draft["publishedAt"] is None
    editor = f"{DESK}/{draft['id']}"
    public = f"{NEWS}/{draft['id']}"
    assert (await client.get(public, headers=auth)).status_code == 404
    assert (await client.get(NEWS)).json() == []
    assert (await client.get(editor, headers=auth)).json()["body"] == ""
    incomplete = await client.post(
        editor + "/status", json={"revision": 1, "status": "published"}, headers=auth
    )
    assert incomplete.status_code == 422

    image = _cover()
    article = {**STORY, "cover": "data:image/webp;base64," + b64encode(image).decode()}
    changed = await client.put(editor, json={**article, "revision": 1}, headers=auth)
    assert changed.status_code == 200, changed.text[:200]
    assert changed.json()["revision"] == 2
    assert (await client.get(changed.json()["cover"], headers=auth)).content == image
    assert (await client.get(public + "/cover")).status_code == 404
    assert (await client.get(NEWS)).json() == []
    assert (
        await client.put(editor, json={**STORY, "revision": 1}, headers=auth)
    ).status_code == 409
    assert (
        await client.post(
            editor + "/status", json={"revision": 1, "status": "published"}, headers=auth
        )
    ).status_code == 409
    result = await client.post(
        editor + "/status", json={"revision": 2, "status": "published"}, headers=auth
    )
    assert result.status_code == 200
    live = result.json()
    assert live["revision"] == 3 and live["publishedAt"] and not live["isSample"]
    feed = await client.get(NEWS)
    assert "no-store" in feed.headers["cache-control"]
    [summary] = feed.json()
    assert not {"body", "bodyEn", "coverBytes"} & set(summary)
    assert summary["headlineEn"] == STORY["headlineEn"]
    assert summary["cover"].startswith(public + "/cover?")
    picture = await client.get(summary["cover"])
    assert picture.headers["content-type"] == "image/webp" and picture.content == image
    assert picture.headers["x-content-type-options"] == "nosniff"
    assert "no-store" in picture.headers["cache-control"]
    item = (await client.get(public)).json()
    assert item["bodyEn"] == STORY["bodyEn"] and item["body"] == STORY["body"]
    assert item["next"] is None
    replacement = {**STORY, "headline": "更正", "revision": 3, "status": "published"}
    del replacement["cover"]
    updated = await client.put(editor, json=replacement, headers=auth)
    assert updated.json()["publishedAt"] == live["publishedAt"]
    assert (await client.get(public)).json()["headline"] == "更正"
    assert (await client.get(summary["cover"])).status_code == 404
    cover = (await client.get(public)).json()["cover"]
    assert (await client.get(cover)).content == image
    hidden = await client.post(
        editor + "/status", json={"revision": 4, "status": "draft"}, headers=auth
    )
    assert hidden.json()["publishedAt"] is None
    assert (await client.get(NEWS)).json() == []
    for path in (public, cover, public + "/cover"):
        assert (await client.get(path)).status_code == 404
    assert (await client.get(hidden.json()["cover"], headers=auth)).content == image
    logs = (
        await db_session.scalars(
            sa.select(AuditLog).where(AuditLog.target_type == "news").order_by(AuditLog.id)
        )
    ).all()
    assert [log.action for log in logs] == [
        "news.create",
        "news.update",
        "news.publish",
        "news.update",
        "news.withdraw",
    ]
    assert all(log.target_id == draft["id"] and "body" not in log.payload for log in logs)


async def test_order_and_old_links(client: AsyncClient, admin_user: dict) -> None:
    auth = auth_headers(admin_user)
    ids = []
    for headline in ["first", "private", "second"]:
        created = await client.post(
            DESK,
            json={
                **STORY,
                "headline": headline,
                "status": "draft" if headline == "private" else "published",
            },
            headers=auth,
        )
        ids.append(created.json()["id"])
    first, draft, second = ids
    assert (await client.get(f"{NEWS}/{first}")).json()["next"]["id"] == second
    assert (await client.get(f"{NEWS}/{second}")).json()["next"]["id"] == first
    assert (await client.get(f"{NEWS}/{draft}")).status_code == 404
    page = (await client.get(DESK + "?offset=1&limit=1", headers=auth)).json()
    assert page["total"] == 3 and page["items"][0]["id"] == draft
    for revision in (1, 2):
        result = await client.post(
            f"{DESK}/{first}/move", json={"direction": -1, "revision": revision}, headers=auth
        )
        assert result.status_code == 200
    assert [x["id"] for x in (await client.get(NEWS)).json()] == [first, second]
    assert (
        await client.post(
            f"{DESK}/{second}/move", json={"direction": 1, "revision": 1}, headers=auth
        )
    ).status_code == 409
    assert (
        await client.post(
            f"{DESK}/{first}/move", json={"direction": -1, "revision": 3}, headers=auth
        )
    ).status_code == 409


async def test_validation_is_atomic(client: AsyncClient, admin_user: dict) -> None:
    auth = auth_headers(admin_user)
    bad = [
        {"headline": " "},
        {"headline": "字" * 49},
        {"body": "\x00"},
        {"headlineEn": "a" * 91},
        {"body": "   ", "status": "published"},
        {"cover": "", "status": "published"},
        {"cover": "https://example.org/external.webp"},
        {"cover": "/sec6/../bad"},
        {"cover": "data:image/svg+xml;base64,PHN2Zy8+"},
        {"cover": "data:image/jpeg;base64,%%"},
        {"cover": "data:image/webp;base64,PHN2Zy8+"},
        {"cover": "data:image/jpeg;base64," + b64encode(_cover()).decode()},
        {"by": "spoof"},
        {"publishedAt": "2000-01-01"},
        {"isSample": False},
    ]
    for change in bad:
        response = await client.post(DESK, json={**STORY, **change}, headers=auth)
        assert response.status_code == 422, response.text[:150]
    assert (await client.get(DESK, headers=auth)).json()["total"] == 0


@pytest.mark.parametrize("role", [None, "editor", "chief_editor", "deputy_editor"])
async def test_only_platform_admins_can_manage_news(
    client: AsyncClient, admin_user: dict, role: str | None
) -> None:
    admin = auth_headers(admin_user)
    user = await register_user(client, email="news-user@example.org", username="newsuser")
    if role:
        granted = await client.post(
            f"/api/admin/users/{user['user_id']}/roles", json={"role": role}, headers=admin
        )
        assert granted.status_code == 201, granted.text
    auth = auth_headers(user)
    draft = (await client.post(DESK, json=STORY, headers=admin)).json()
    article = (await client.post(DESK, json={**STORY, "status": "published"}, headers=admin)).json()
    hidden = f"{DESK}/{draft['id']}"
    live = f"{DESK}/{article['id']}"
    for path in (DESK, hidden, hidden + "/cover", live, live + "/cover"):
        assert (await client.get(path, headers=auth)).status_code == 403
    for status in ("draft", "published"):
        assert (
            await client.post(DESK, json={**STORY, "status": status}, headers=auth)
        ).status_code == 403
    for path, status in ((hidden, "published"), (live, "draft"), (live, "published")):
        data = {"revision": 1, "status": status}
        assert (
            await client.put(path, json={**STORY, **data, "headline": "更改"}, headers=auth)
        ).status_code == 403
        assert (await client.post(path + "/status", json=data, headers=auth)).status_code == 403
    assert (
        await client.post(live + "/move", json={"direction": 1, "revision": 1}, headers=auth)
    ).status_code == 403
    [visible] = (await client.get(NEWS, headers=auth)).json()
    assert visible["id"] == article["id"] and visible["headline"] == STORY["headline"]
    assert visible["revision"] == 1
    assert (await client.get(f"{NEWS}/{draft['id']}", headers=auth)).status_code == 404


async def test_news_respects_administrator_two_factor_setting(
    client: AsyncClient, admin_user: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    admin = auth_headers(admin_user)
    monkeypatch.setattr(settings, "require_2fa_for_admin", True)
    assert (await client.get(DESK, headers=admin)).status_code == 403
    assert (
        await client.post(DESK, json={**STORY, "status": "published"}, headers=admin)
    ).status_code == 403
    assert (await client.get(NEWS)).json() == []


async def test_region_boundaries(
    client: AsyncClient, admin_user: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    auth = auth_headers(admin_user)
    saved = await client.post(DESK, json={**STORY, "status": "published"}, headers=auth)
    assert saved.status_code == 201, saved.text
    slug = saved.json()["id"]
    monkeypatch.setattr(settings, "region_access_enabled", True)
    monkeypatch.setattr(settings, "trusted_proxies_count", 1)
    monkeypatch.setattr(settings, "auth_wall_enabled", True)
    restricted = {"x-forwarded-for": "1.0.1.1"}
    overseas = {"x-forwarded-for": "8.8.8.8"}
    for path in (NEWS, f"{NEWS}/{slug}", f"{NEWS}/{slug}/cover"):
        assert (await client.get(path, headers=restricted)).status_code == 403
        assert (await client.get(path, headers=overseas)).status_code == (
            404 if path.endswith("/cover") else 200
        )
    assert (await client.get(NEWS, headers={**restricted, **auth})).status_code == 200
    assert (await client.get(DESK, headers=overseas)).status_code in {401, 403}
    assert (await client.post(DESK, json=STORY, headers=overseas)).status_code in {401, 403}


async def test_tenants_do_not_share_news(
    client: AsyncClient, admin_user: dict, db_session: AsyncSession
) -> None:
    other = Tenant(slug="other-news", name="Other")
    db_session.add(other)
    await db_session.flush()
    db_session.add_all(NewsStory(tenant_id=other.id, **row) for row in INITIAL_STORIES)
    await db_session.commit()
    auth = auth_headers(admin_user)
    assert (await client.get(NEWS)).json() == []
    assert (await client.get(DESK, headers=auth)).json()["total"] == 0
    assert (await client.get(NEWS + "/a-new-name")).status_code == 404
    assert (await client.get(DESK + "/a-new-name", headers=auth)).status_code == 404
    assert (
        await client.post(
            DESK + "/a-new-name/status", json={"revision": 1, "status": "draft"}, headers=auth
        )
    ).status_code == 404


async def test_frozen_migration_roundtrip() -> None:
    from uuid import uuid4

    script = ScriptDirectory(str(BACKEND / "alembic")).get_revision("167_homepage_news")
    assert script is not None
    with sa.create_engine("sqlite://").begin() as conn:
        tenants = sa.Table("tenants", sa.MetaData(), sa.Column("id", sa.Uuid(), primary_key=True))
        tenants.create(conn)
        ids = [uuid4(), uuid4()]
        conn.execute(tenants.insert(), [{"id": tenant} for tenant in ids])
        with Operations.context(MigrationContext.configure(conn)):
            script.module.upgrade()
            for tenant in ids:
                rows = conn.execute(
                    sa.select(NewsStory.slug, NewsStory.is_sample)
                    .where(NewsStory.tenant_id == tenant)
                    .order_by(NewsStory.position.desc())
                ).all()
                assert rows == [
                    ("a-new-name", True),
                    ("inquiry-opens", True),
                    ("assistant-in-ai-lab", True),
                    ("whole-books", True),
                ]
            script.module.downgrade()
            assert not sa.inspect(conn).has_table("news_stories")


@pytest.mark.pg
@pytest.mark.skipif(
    not settings.database_url.startswith("postgresql"), reason="requires migrated PostgreSQL"
)
async def test_news_rls_applies_to_drafts_and_published_stories() -> None:
    """Two identical slugs stay isolated under the actual migration, even without ORM filters."""
    from uuid import uuid4

    from sqlalchemy.ext.asyncio import create_async_engine

    engine = create_async_engine(settings.database_url)
    try:
        async with engine.connect() as conn:
            # No commit. The tenants, their stories and the test role all roll back on close.
            a, b = uuid4(), uuid4()
            for tenant in (a, b):
                await conn.execute(
                    sa.insert(Tenant), {"id": tenant, "slug": f"news-{tenant.hex}", "name": "Test"}
                )
                rows = [dict(row, tenant_id=tenant) for row in INITIAL_STORIES[:2]]
                rows[0]["published_at"] = None
                await conn.execute(sa.insert(NewsStory), rows)
            role = f"news_reader_{uuid4().hex[:12]}"
            await conn.execute(sa.text(f"CREATE ROLE {role} NOLOGIN NOSUPERUSER NOBYPASSRLS"))
            await conn.execute(sa.text(f"GRANT USAGE ON SCHEMA public TO {role}"))
            await conn.execute(sa.text(f"GRANT SELECT ON news_stories TO {role}"))
            await conn.execute(sa.text(f"SET LOCAL ROLE {role}"))
            for current in (a, b, None):
                await conn.execute(
                    sa.text("SELECT set_config('app.current_tenant_id', :id, true)"),
                    {"id": str(current) if current else ""},
                )
                found = (await conn.scalars(sa.select(NewsStory.tenant_id))).all()
                assert found == ([current, current] if current else [])
    finally:
        await engine.dispose()


async def test_news_destination_is_internal_optional_and_admin_only(
    client: AsyncClient, admin_user: dict, test_user: dict
) -> None:
    admin = auth_headers(admin_user)
    member = auth_headers(test_user)
    payload = {**STORY, "status": "published", "destination": "inquiry"}
    assert (await client.post(DESK, headers=member, json=payload)).status_code == 403
    for key in [
        "https://example.org",
        "//example.org",
        "javascript:alert(0)",
        "../about",
        "studio",
        "inquiry?x=1",
    ]:
        response = await client.post(DESK, headers=admin, json={**payload, "destination": key})
        assert response.status_code == 422
    created = await client.post(DESK, headers=admin, json=payload)
    assert created.status_code == 201
    slug = created.json()["id"]
    public = f"{NEWS}/{slug}"
    editor = f"{DESK}/{slug}"
    assert (await client.get(public)).json()["destination"] == "inquiry"
    assert (await client.get(editor, headers=admin)).json()["destination"] == "inquiry"
    legacy = {**STORY, "status": "published", "headline": "Updated", "revision": 1}
    assert (await client.put(editor, headers=admin, json=legacy)).status_code == 200
    assert (await client.get(public)).json()["destination"] == "inquiry"
    clear = {**legacy, "destination": None, "revision": 2}
    assert (await client.put(editor, headers=member, json=clear)).status_code == 403
    assert (await client.put(editor, headers=admin, json=clear)).status_code == 200
    assert (await client.get(public)).json()["destination"] is None


async def test_destination_migration_keeps_original_news() -> None:
    version = ScriptDirectory(str(BACKEND / "alembic")).get_revision("171_news_destination")
    assert version is not None
    with sa.create_engine("sqlite://").begin() as conn:
        conn.exec_driver_sql("CREATE TABLE news_stories (id INTEGER PRIMARY KEY, headline TEXT)")
        conn.exec_driver_sql("INSERT INTO news_stories VALUES (3, 'Preserved')")
        with Operations.context(MigrationContext.configure(conn)):
            version.module.upgrade()
            assert conn.exec_driver_sql("SELECT * FROM news_stories").all() == [
                (3, "Preserved", None)
            ]
            version.module.downgrade()
            assert conn.exec_driver_sql("SELECT * FROM news_stories").all() == [(3, "Preserved")]


async def test_news_source_link_roundtrip(client: AsyncClient, admin_user: dict) -> None:
    auth = auth_headers(admin_user)
    draft = (await client.post(DESK, json={"headline": "来源测试"}, headers=auth)).json()
    image = _cover()
    payload = {
        **STORY,
        "sourceUrl": "https://example.org/bulletin",
        "sourceLabel": "所内公报",
        "cover": "data:image/webp;base64," + b64encode(image).decode(),
        "revision": draft["revision"],
    }
    saved = await client.put(f"{DESK}/{draft['id']}", json=payload, headers=auth)
    assert saved.status_code == 200, saved.text
    bad = await client.put(
        f"{DESK}/{draft['id']}",
        json={**payload, "sourceUrl": "not-a-link", "revision": saved.json()["revision"]},
        headers=auth,
    )
    assert bad.status_code == 422
    published = await client.post(
        f"{DESK}/{draft['id']}/status",
        json={"revision": saved.json()["revision"], "status": "published"},
        headers=auth,
    )
    assert published.status_code == 200, published.text
    public = (await client.get(f"{NEWS}/{saved.json()['id']}")).json()
    assert public["sourceUrl"] == "https://example.org/bulletin"
    assert public["sourceLabel"] == "所内公报"
