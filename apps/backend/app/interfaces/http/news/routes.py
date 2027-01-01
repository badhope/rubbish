"""Read published news through the normal reading gate. All draft access goes through the desk."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Response
from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import undefer
from sqlalchemy.orm.exc import StaleDataError

from app.api.deps import require_admin, require_tenant_id
from app.core.db import get_db
from app.core.time import utcnow
from app.domain.news.covers import parse_cover
from app.domain.news.models import NewsStory
from app.interfaces.http.news.schemas import (
    DeskPage,
    Move,
    StatusChange,
    StoryDetail,
    StoryEdit,
    StoryIn,
    StorySummary,
    detail,
    summary,
)
from app.models import AuditLog, Tenant, User

PRIVATE = {"Cache-Control": "private, no-store"}
Slug = Annotated[str, Path(pattern=r"^[a-z0-9][a-z0-9-]{0,63}$")]
Database = Annotated[AsyncSession, Depends(get_db)]
Admin = Annotated[User, Depends(require_admin)]


def _no_cache(response: Response) -> None:
    response.headers.update(PRIVATE)


router = APIRouter(tags=["news"], dependencies=[Depends(_no_cache)])


def _not_found() -> HTTPException:
    return HTTPException(404, "news_not_found", headers=PRIVATE)


def _conflict() -> HTTPException:
    return HTTPException(409, "news_changed", headers=PRIVATE)


def _published() -> Select[tuple[NewsStory]]:
    return (
        select(NewsStory)
        .where(NewsStory.tenant_id == require_tenant_id(), NewsStory.published_at.is_not(None))
        .order_by(NewsStory.position.desc(), NewsStory.id.desc())
    )


async def _find(db: AsyncSession, slug: str, *, studio: bool = False) -> NewsStory:
    query = (
        select(NewsStory).where(NewsStory.tenant_id == require_tenant_id())
        if studio
        else _published()
    )
    row = await db.scalar(
        query.where(NewsStory.slug == slug).options(
            undefer(NewsStory.body), undefer(NewsStory.body_en)
        )
    )
    if row is None:
        raise _not_found()
    return row


@router.get("/news")
async def homepage(db: Database) -> list[StorySummary]:
    rows = await db.scalars(_published().limit(16))
    return [summary(row) for row in rows]


@router.get("/news/{slug}")
async def story(slug: Slug, db: Database) -> StoryDetail:
    row = await _find(db, slug)
    following = await db.scalar(_published().where(NewsStory.position < row.position).limit(1))
    if following is None:
        following = await db.scalar(_published().where(NewsStory.position > row.position).limit(1))
    return detail(row, following=following)


async def _cover(
    db: AsyncSession, slug: str, revision: int | None, *, studio: bool = False
) -> Response:
    query = select(NewsStory.cover_ref, NewsStory.cover_bytes).where(
        NewsStory.tenant_id == require_tenant_id(), NewsStory.slug == slug
    )
    if not studio:
        query = query.where(NewsStory.published_at.is_not(None))
    if revision is not None:
        query = query.where(NewsStory.revision == revision)
    record = (await db.execute(query)).one_or_none()
    if record is None or record.cover_bytes is None:
        raise _not_found()
    return Response(
        content=record.cover_bytes,
        media_type=record.cover_ref,
        headers=PRIVATE,
    )


@router.get("/news/{slug}/cover")
async def published_cover(slug: Slug, db: Database, v: int | None = None) -> Response:
    return await _cover(db, slug, v)


@router.get("/studio/news")
async def desk(
    db: Database, _admin: Admin, offset: int = Query(0, ge=0), limit: int = Query(30, ge=1, le=100)
) -> DeskPage:
    tenant = NewsStory.tenant_id == require_tenant_id()
    rows = await db.scalars(
        select(NewsStory)
        .where(tenant)
        .order_by(NewsStory.position.desc(), NewsStory.id.desc())
        .offset(offset)
        .limit(limit)
    )
    total = await db.scalar(select(func.count()).select_from(NewsStory).where(tenant))
    return DeskPage(items=[summary(row, studio=True) for row in rows], total=total or 0)


@router.get("/studio/news/{slug}")
async def edit_story(slug: Slug, db: Database, _admin: Admin) -> StoryDetail:
    return detail(await _find(db, slug, studio=True), studio=True)


@router.get("/studio/news/{slug}/cover")
async def draft_cover(slug: Slug, db: Database, _admin: Admin, v: int | None = None) -> Response:
    return await _cover(db, slug, v, studio=True)


async def _lock_desk(db: AsyncSession) -> UUID:
    # Serialize position allocation and swaps only within this tenant. NO KEY UPDATE
    # is compatible with other tables checking their foreign key to the same tenant.
    tenant_id = require_tenant_id()
    await db.execute(
        select(Tenant.id).where(Tenant.id == tenant_id).with_for_update(key_share=True)
    )
    return tenant_id


async def _current(db: AsyncSession, slug: str, revision: int) -> NewsStory:
    await _lock_desk(db)
    row = await _find(db, slug, studio=True)
    if row.revision != revision:
        raise _conflict()
    return row


def _visibility(row: NewsStory, status: str) -> None:
    if status == "published":
        if not row.headline.strip() or not row.body.strip() or not row.cover_ref:
            raise HTTPException(422, "news_incomplete")
        row.published_at = row.published_at or utcnow()
    else:
        row.published_at = None


def _apply(row: NewsStory, data: StoryIn, actor: User) -> None:
    if data.cover is not None:
        try:
            row.cover_ref, row.cover_bytes = parse_cover(data.cover)
        except ValueError as exc:
            raise HTTPException(422, "invalid_news_cover") from exc
    if row.is_sample or not row.byline:
        row.byline = (actor.display_name or "").strip() or "科情六处编辑部"
    # Previous clients do not send this field. Explicit null removes the link.
    if "destination" in data.model_fields_set:
        row.destination = data.destination
    row.is_sample = False
    row.headline, row.headline_en = data.headline, data.headline_en
    row.dek, row.dek_en = data.dek, data.dek_en
    row.body, row.body_en = data.body, data.body_en
    row.cover_alt = data.cover_alt
    row.source_url, row.source_label = data.source_url, data.source_label
    _visibility(row, data.status)


async def _save(
    db: AsyncSession, row: NewsStory, actor: User, action: str, other: NewsStory | None = None
) -> StorySummary:
    row.updated_at = utcnow()
    try:
        await db.flush()
        db.add(
            AuditLog(
                tenant_id=row.tenant_id,
                actor_user_id=actor.id,
                action=f"news.{action}",
                target_type="news",
                target_id=row.slug,
                payload={
                    "revision": row.revision,
                    "published": row.published_at is not None,
                    "swapped_with": other.slug if other else None,
                },
            )
        )
        await db.commit()
    except StaleDataError as exc:
        await db.rollback()
        raise _conflict() from exc
    return summary(row, studio=True)


@router.post("/studio/news", status_code=201)
async def create_story(data: StoryIn, db: Database, admin: Admin) -> StorySummary:
    tenant_id = await _lock_desk(db)
    highest = await db.scalar(
        select(func.max(NewsStory.position)).where(NewsStory.tenant_id == tenant_id)
    )
    row = NewsStory(tenant_id=tenant_id, slug=uuid4().hex, position=(highest or 0) + 1)
    _apply(row, data, admin)
    db.add(row)
    return await _save(db, row, admin, "create")


@router.put("/studio/news/{slug}")
async def update_story(slug: Slug, data: StoryEdit, db: Database, admin: Admin) -> StorySummary:
    row = await _current(db, slug, data.revision)
    _apply(row, data, admin)
    return await _save(db, row, admin, "update")


@router.post("/studio/news/{slug}/status")
async def change_status(slug: Slug, data: StatusChange, db: Database, admin: Admin) -> StorySummary:
    row = await _current(db, slug, data.revision)
    _visibility(row, data.status)
    return await _save(db, row, admin, "publish" if row.published_at else "withdraw")


@router.post("/studio/news/{slug}/move")
async def move_story(slug: Slug, data: Move, db: Database, admin: Admin) -> StorySummary:
    row = await _current(db, slug, data.revision)
    above = data.direction == -1
    pos = NewsStory.position
    other = await db.scalar(
        select(NewsStory)
        .where(
            NewsStory.tenant_id == row.tenant_id,
            pos > row.position if above else pos < row.position,
        )
        .order_by(pos.asc() if above else pos.desc())
        .limit(1)
    )
    if other is None:
        raise _conflict()
    row.position, other.position = other.position, row.position
    other.updated_at = utcnow()
    return await _save(db, row, admin, "move", other)
