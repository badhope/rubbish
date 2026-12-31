"""Minimal, anonymous links for a slow first visit to an entirely public site."""

from __future__ import annotations

import asyncio
import logging
import re
from dataclasses import dataclass
from uuid import UUID

from fastapi import Request
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.datastructures import QueryParams

from app.core.site_settings import get_access_policy
from app.core.tenant import get_current_tenant_id
from app.domain.catalog.models import Resource
from app.domain.catalog.visibility import in_public_issue, public_conditions
from app.domain.inquiry.models import Inquiry
from app.domain.inquiry.visibility import public_feed
from app.domain.news.models import NewsStory

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class PublicLink:
    href: str
    title: str
    translation: str = ""


@dataclass(frozen=True)
class Opening:
    work: PublicLink | None = None
    paper: bool = False
    news: PublicLink | None = None
    concerns: tuple[PublicLink, ...] = ()
    query: str = ""


async def _home(db: AsyncSession, tenant: UUID) -> Opening:
    # Match LeadWork's first research paper in the public 24-title shelf.
    recent = (
        await db.execute(
            select(
                Resource.id,
                func.substr(Resource.title, 1, 500).label("title"),
                Resource.track,
                Resource.content_track,
            )
            .where(Resource.tenant_id == tenant, *public_conditions(), in_public_issue(tenant))
            .order_by(Resource.created_at.desc(), Resource.id.asc())
            .limit(24)
        )
    ).all()
    paper = next((r for r in recent if r.track == "serious" and r.content_track == "paper"), None)
    lead = paper or (recent[0] if recent else None)
    story = (
        await db.execute(
            select(NewsStory.slug, NewsStory.headline, NewsStory.headline_en)
            .where(NewsStory.tenant_id == tenant, NewsStory.published_at.is_not(None))
            .order_by(NewsStory.position.desc(), NewsStory.id.desc())
            .limit(1)
        )
    ).first()
    news = None
    if story and re.fullmatch(r"[a-z0-9][a-z0-9-]{0,63}", story.slug):
        news = PublicLink(f"/news/{story.slug}", story.headline, story.headline_en.strip())
    return Opening(
        work=PublicLink(f"/catalog/{lead.id}", lead.title) if lead else None,
        paper=paper is not None,
        news=news,
    )


async def _inquiry(db: AsyncSession, tenant: UUID, q: str) -> Opening:
    # useFeed() strips the link/prefix only for a complete DOI. The field keeps the original.
    bare = re.sub(r"^https?://(dx\.)?doi\.org/", "", q, flags=re.I)
    bare = re.sub(r"^doi:\s*", "", bare, flags=re.I)
    term = bare if re.fullmatch(r"10\.[0-9]{4,9}/[^\s<>]+", bare) else q
    stmt = select(Inquiry.id, Inquiry.headline).where(*public_feed(tenant, term))
    rows = await db.execute(stmt.order_by(Inquiry.published_at.desc(), Inquiry.id.desc()).limit(4))
    return Opening(
        concerns=tuple(PublicLink(f"/inquiry/{row.id}", row.headline) for row in rows),
        query=q,
    )


def _public() -> bool:
    policy = get_access_policy()
    return not (
        policy.auth_wall_enabled or policy.region_access_enabled or policy.mainland_gate_enabled
    )


async def read_opening(path: str, request: Request, db: AsyncSession) -> Opening | None:
    """Never use a viewer, staff lookup or fallback tenant to fill the shared opening."""
    if path not in ("", "inquiry") or db is None or not _public():
        return None
    tenant = get_current_tenant_id()
    if tenant is None:
        return None
    params = QueryParams(getattr(request, "query_params", {}))
    # Personal queues, filtering, pagination and ambiguous search terms belong to the app.
    if path == "inquiry" and (set(params) - {"q", "lang"} or len(params.getlist("q")) > 1):
        return None
    q = params.get("q", "") if path else ""
    if len(q) > 200 or any(ord(char) < 32 for char in q):
        return None
    try:
        # Slow or unavailable data must never hold the public shell hostage.
        async with asyncio.timeout(0.15):
            result = await (_home(db, tenant) if not path else _inquiry(db, tenant, q.strip()))
    except (TimeoutError, SQLAlchemyError) as exc:
        logger.debug("opening unavailable (%s)", type(exc).__name__)
        return None
    return result if _public() and get_current_tenant_id() == tenant else None
