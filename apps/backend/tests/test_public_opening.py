"""Real public titles in the first document, with no additional read permissions."""

from __future__ import annotations

import asyncio
from collections.abc import Iterator
from datetime import timedelta
from urllib.parse import urlencode
from uuid import UUID, uuid4

import pytest
from fastapi import Request
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api import public_opening, seo
from app.core.config import settings
from app.core.tenant import TENANT_CONTEXT_VAR
from app.core.time import utcnow
from app.domain.catalog.models import Resource
from app.domain.inquiry.models import Inquiry
from app.domain.news.models import NewsStory
from app.models import Tenant

pytestmark = pytest.mark.asyncio
GATES = ("auth_wall_enabled", "region_access_enabled", "mainland_gate_enabled")
INDEX = (
    '<html lang="zh-CN"><head><title>Site</title></head><body><div id="root"></div></body></html>'
)


@pytest.fixture
def tenant(monkeypatch: pytest.MonkeyPatch) -> Iterator[UUID]:
    for gate in GATES:
        monkeypatch.setattr(settings, gate, False)
    current = uuid4()
    token = TENANT_CONTEXT_VAR.set(current)
    try:
        yield current
    finally:
        TENANT_CONTEXT_VAR.reset(token)


def request(params: str = "") -> Request:
    return Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/",
            "headers": [(b"host", b"example.org")],
            "query_string": params.encode(),
        }
    )


async def document(db: AsyncSession, path: str = "", params: str = "") -> str:
    rendered, status = await seo.build_index_html(INDEX, path, request(params), db)
    assert status == "200"
    return rendered


def paper(tenant: UUID, title: str) -> Resource:
    return Resource(
        tenant_id=tenant,
        type="paper",
        track="serious",
        content_track="paper",
        title=title,
        authors=[],
        year=2026,
        discipline="other",
        tags=[],
        abstract="unlisted abstract",
        preview="unlisted preview",
    )


def story(tenant: UUID, slug: str, position: int) -> NewsStory:
    return NewsStory(
        tenant_id=tenant,
        slug=slug,
        headline=slug,
        headline_en="Sharing <ideas>",
        byline="unlisted author",
        body="unlisted story",
        position=position,
        published_at=utcnow(),
    )


def concern(tenant: UUID, headline: str, resource_id: int | None = None) -> Inquiry:
    return Inquiry(
        tenant_id=tenant,
        headline=headline,
        resource_id=resource_id,
        search_text=headline.casefold(),
        state="published",
        published_at=utcnow(),
        paper={},
        observation="unlisted observation",
        location="unlisted notes",
        evidence=[],
        origin="reader",
        standing="open",
    )


async def test_only_visible_titles_and_first_editorial_story(
    db_session: AsyncSession,
    tenant: UUID,
) -> None:
    db = db_session
    other = uuid4()
    db.add_all(
        [
            Tenant(id=tenant, slug="here", name="This site"),
            Tenant(id=other, slug="other", name="Other site"),
        ]
    )
    await db.flush()
    lead = paper(tenant, 'Stars <em>and</em> "moon"')
    later = paper(tenant, "unlisted scheduled title")
    later.publish_at = utcnow() + timedelta(days=1)
    draft = paper(tenant, "unlisted draft")
    draft.publication_status = "draft"
    newest = paper(tenant, "unlisted non-research")
    newest.content_track = None
    pending = story(tenant, "unlisted-news", 200)
    pending.published_at = None
    db.add_all(
        [
            lead,
            later,
            draft,
            newest,
            paper(other, "unlisted tenant"),
            pending,
            story(tenant, "unlisted-lower", 1),
            story(tenant, "editor-pick", 2),
            story(other, "unlisted-other", 300),
        ]
    )
    await db.flush()
    html = await document(db)
    assert f'data-open-link="work" href="/catalog/{lead.id}"' in html
    assert "Stars &lt;em&gt;and&lt;/em&gt; &quot;moon&quot;" in html
    assert 'data-open-link="news" href="/news/editor-pick"' in html
    assert "Sharing &lt;ideas&gt;" in html
    assert "unlisted" not in html
    assert html.count('data-open-link="work"') == 1
    assert html.count('data-open-link="news"') == 1


async def test_search_visibility_escape_and_literal_matching(
    db_session: AsyncSession,
    tenant: UUID,
) -> None:
    db = db_session
    other = uuid4()
    db.add_all([Tenant(id=tenant, slug="a", name="A"), Tenant(id=other, slug="b", name="B")])
    await db.flush()
    draft = paper(tenant, "hidden resource")
    draft.publication_status = "draft"
    db.add(draft)
    await db.flush()
    visible = concern(tenant, "Part <1> + 10%_ ±")
    pending = concern(tenant, "unlisted review")
    pending.state = "pending"
    db.add_all(
        [
            visible,
            pending,
            concern(tenant, "unlisted hidden", draft.id),
            concern(other, "unlisted tenant"),
            concern(tenant, "Part 2"),
        ]
    )
    await db.flush()
    html = await document(db, "inquiry")
    assert '<form method="get" action="/inquiry" role="search">' in html
    assert f'href="/inquiry/{visible.id}"' in html and "Part &lt;1&gt;" in html
    assert "unlisted" not in html and html.count('data-open-link="concern"') == 2
    match = await document(db, "inquiry", urlencode({"q": "%_", "lang": "en"}))
    assert "Part &lt;1&gt;" in match and "Part 2" not in match
    assert 'type="hidden" name="lang" value="en"' in match
    text = await document(db, "inquiry", urlencode({"q": '"><b>text</b>'}))
    assert 'value="&quot;&gt;&lt;b&gt;text&lt;/b&gt;"' in text
    assert "<b>text</b>" not in text and "data-open-empty" in text


async def test_search_matches_doi_urls_and_limits_rows(
    db_session: AsyncSession, tenant: UUID
) -> None:
    db_session.add(Tenant(id=tenant, slug="a", name="A"))
    await db_session.flush()
    db_session.add_all(concern(tenant, f"Test {i} 10.1234/xyz") for i in range(6))
    await db_session.flush()
    params = urlencode({"q": "https://doi.org/10.1234/XYZ"})
    html = await document(db_session, "inquiry", params)
    assert "Test 5" in html and "Test 0" not in html
    assert html.count('data-open-link="concern"') == 4
    assert 'value="https://doi.org/10.1234/XYZ"' in html


@pytest.mark.parametrize("gate", GATES)
async def test_each_gate_disables_data_before_any_sql(
    gate: str,
    tenant: UUID,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, gate, True)
    assert await public_opening.read_opening("", request(), db_session) is None
    assert await public_opening.read_opening("inquiry", request(), db_session) is None
    assert not db_session.in_transaction()
    assert "data-inquiry " not in await document(db_session, "inquiry")
    assert 'data-open-link="' not in await document(db_session)


async def test_skip_private_or_filtered_views_and_unresolved_tenants(
    db_session: AsyncSession,
    tenant: UUID,
) -> None:
    for params in (
        "view=queue",
        "view=mine",
        "page=2",
        "standing=open",
        "resource=30",
        "q=two&q=terms",
        "q=x%00",
        "q=" + "x" * 201,
    ):
        assert await public_opening.read_opening("inquiry", request(params), db_session) is None
    assert await public_opening.read_opening("studio", request(), db_session) is None
    token = TENANT_CONTEXT_VAR.set(None)
    try:
        assert await public_opening.read_opening("", request(), db_session) is None
    finally:
        TENANT_CONTEXT_VAR.reset(token)
    assert not db_session.in_transaction()


async def test_failure_timeout_and_policy_change_return_only_navigation(
    db_session: AsyncSession,
    tenant: UUID,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def failed(*args: object) -> None:
        raise SQLAlchemyError("database unavailable")

    async def slow(*args: object) -> None:
        await asyncio.Event().wait()

    async def closed(*args: object) -> public_opening.Opening:
        monkeypatch.setattr(settings, "auth_wall_enabled", True)
        return public_opening.Opening(work=public_opening.PublicLink("/catalog/1", "stale title"))

    for reader in (failed, slow, closed):
        monkeypatch.setattr(public_opening, "_home", reader)
        async with asyncio.timeout(2):
            html = await document(db_session)
        assert 'href="/advances"' in html and "stale title" not in html
