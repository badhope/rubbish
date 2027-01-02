"""Future Outlook: public daily issues/articles and the authenticated editorial desk.

Public readers only ever see the last published snapshot. Working drafts,
conflicts and revision history stay behind ``/api/studio/perspectives``.
"""

from __future__ import annotations

from datetime import UTC, date, datetime
from typing import Annotated, Any
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Response
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.exc import StaleDataError

from app.api.deps import require_admin, require_tenant_id
from app.core.db import get_db
from app.core.time import utcnow
from app.domain.perspective.models import PerspectivePost, PerspectivePostRevision
from app.interfaces.http.perspective.schemas import (
    CreateIn,
    DailyItem,
    EditIn,
    Kind,
    PublishIn,
    RestoreIn,
    VersionIn,
    item_payload,
    items_payload,
)
from app.models import AuditLog, User

PRIVATE = {"Cache-Control": "private, no-store"}
Database = Annotated[AsyncSession, Depends(get_db)]
Admin = Annotated[User, Depends(require_admin)]
PostId = Annotated[int, Path(ge=1, le=2147483647)]
SlugPath = Annotated[str, Path(pattern=r"^[a-z0-9][a-z0-9-]{0,159}$")]
DAILY_TITLE = "每日科研五条"
DEFAULT_DAILY_ITEMS = 5


def _no_cache(response: Response) -> None:
    response.headers.update(PRIVATE)


router = APIRouter(tags=["perspective"], dependencies=[Depends(_no_cache)])


def _not_found() -> HTTPException:
    return HTTPException(404, "perspective_not_found", headers=PRIVATE)


def _conflict(row: PerspectivePost | None = None) -> HTTPException:
    detail: dict[str, object] = {"code": "perspective_changed"}
    if row is not None:
        detail.update({"id": str(row.id), "revision": row.revision})
    return HTTPException(409, detail=detail, headers=PRIVATE)


def _date_conflict(existing: PerspectivePost, wanted: date) -> HTTPException:
    return HTTPException(
        409,
        detail={
            "code": "perspective_date_exists",
            "id": str(existing.id),
            "published": existing.status == "published",
            "issueDate": wanted.isoformat(),
        },
        headers=PRIVATE,
    )


def _iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    return value.replace(tzinfo=UTC).isoformat()


def _date_iso(value: date | None) -> str | None:
    return value.isoformat() if value else None


def _public_payload(row: PerspectivePost) -> dict[str, Any]:
    return row.published_payload or {}


def _public_items(payload: dict[str, Any]) -> list[dict[str, str]]:
    items = payload.get("items")
    if not isinstance(items, list):
        return []
    clean: list[dict[str, str]] = []
    for raw in items:
        if not isinstance(raw, dict):
            continue
        title = str(raw.get("title") or "").strip()
        summary = str(raw.get("summary") or "").strip()
        source = str(raw.get("source") or "").strip()
        if not (title or summary or source):
            continue
        entry: dict[str, str] = {"title": title, "summary": summary, "source": source}
        source_url = str(raw.get("sourceUrl") or "").strip()
        comment = str(raw.get("comment") or "").strip()
        if source_url:
            entry["sourceUrl"] = source_url
        if comment:
            entry["comment"] = comment
        clean.append(entry)
    return clean


def _working_items(row: PerspectivePost) -> list[dict[str, str]]:
    items: list[dict[str, str]] = []
    for raw in row.items or []:
        if not isinstance(raw, dict):
            continue
        items.append(
            {
                "title": str(raw.get("title") or ""),
                "summary": str(raw.get("summary") or ""),
                "source": str(raw.get("source") or ""),
                "sourceUrl": str(raw.get("sourceUrl") or ""),
                "comment": str(raw.get("comment") or ""),
            }
        )
    return items


def _summary(
    row: PerspectivePost, *, studio: bool = False, names: dict[int | None, str] | None = None
) -> dict[str, Any]:
    if studio:
        title = row.title
        summary = row.summary
        issue_date = _date_iso(row.issue_date)
        item_count = len(_working_items(row))
        status = row.status
    else:
        payload = _public_payload(row)
        title = str(payload.get("title") or row.title or "")
        summary = str(payload.get("summary") or "")
        issue_date = payload.get("issueDate") or _date_iso(row.issue_date)
        item_count = len(_public_items(payload))
        status = "published"
    editor = (names or {}).get(row.created_by, "")
    result = {
        "id": str(row.id),
        "kind": row.kind,
        "slug": row.slug,
        "issueDate": issue_date,
        "title": title or (DAILY_TITLE if row.kind == "daily" else ""),
        "summary": summary,
        "status": status,
        "revision": row.revision,
        "itemCount": item_count,
        "publishedAt": _iso(row.published_at),
        "createdAt": _iso(row.created_at),
        "updatedAt": _iso(row.updated_at),
        "by": "科情六处编辑部",
    }
    if editor:
        result["editor"] = editor
    return result


def _detail(
    row: PerspectivePost, *, studio: bool = False, names: dict[int | None, str] | None = None
) -> dict[str, Any]:
    base = _summary(row, studio=studio, names=names)
    if studio:
        body = row.body
        items = _working_items(row)
    else:
        payload = _public_payload(row)
        body = str(payload.get("body") or "")
        items = _public_items(payload)
    return {**base, "body": body, "items": items, "hasPublished": bool(row.published_payload)}


def _snapshot(row: PerspectivePost) -> dict[str, Any]:
    return {
        "issueDate": _date_iso(row.issue_date),
        "title": row.title,
        "summary": row.summary,
        "body": row.body,
        "items": _working_items(row),
    }


def _audit_payload(row: PerspectivePost, **extra: object) -> dict[str, object]:
    return {
        "kind": row.kind,
        "slug": row.slug,
        "issueDate": _date_iso(row.issue_date),
        "revision": row.revision,
        "published": row.status == "published",
        **extra,
    }


async def _names(db: AsyncSession, ids: set[int | None]) -> dict[int | None, str]:
    wanted = [i for i in ids if i is not None]
    if not wanted:
        return {}
    rows = await db.execute(
        select(User.id, User.display_name, User.username).where(
            User.tenant_id == require_tenant_id(),
            User.id.in_(wanted),
            User.deleted_at.is_(None),
        )
    )
    return {uid: (display or username) for uid, display, username in rows}


async def _find(
    db: AsyncSession, post_id: int, *, studio: bool = False, lock: bool = False
) -> PerspectivePost:
    query = select(PerspectivePost).where(
        PerspectivePost.tenant_id == require_tenant_id(), PerspectivePost.id == post_id
    )
    if not studio:
        query = query.where(
            PerspectivePost.status == "published", PerspectivePost.published_at.is_not(None)
        )
    if lock:
        query = query.with_for_update()
    row = await db.scalar(query)
    if row is None:
        raise _not_found()
    return row


async def _find_date(db: AsyncSession, day: date) -> PerspectivePost | None:
    row = await db.scalar(
        select(PerspectivePost).where(
            PerspectivePost.tenant_id == require_tenant_id(),
            PerspectivePost.kind == "daily",
            PerspectivePost.issue_date == day,
        )
    )
    return row if isinstance(row, PerspectivePost) else None


async def _commit(
    db: AsyncSession,
    row: PerspectivePost,
    actor: User,
    action: str,
    *,
    snapshot: bool = True,
) -> None:
    row.updated_at = utcnow()
    try:
        if snapshot:
            snapshot_data = _snapshot(row)
        await db.flush()
        if snapshot:
            db.add(
                PerspectivePostRevision(
                    tenant_id=row.tenant_id,
                    post_id=row.id,
                    revision=row.revision,
                    action=action,
                    payload=snapshot_data,
                    actor_id=actor.id,
                    created_at=utcnow(),
                )
            )
        db.add(
            AuditLog(
                tenant_id=row.tenant_id,
                actor_user_id=actor.id,
                action=f"perspective.{action}",
                target_type="perspective",
                target_id=str(row.id),
                payload=_audit_payload(row),
            )
        )
        await db.commit()
    except StaleDataError as exc:
        await db.rollback()
        raise _conflict() from exc
    except IntegrityError as exc:
        await db.rollback()
        raise exc


def _clean_date(value: date | None) -> date:
    if value is None:
        raise HTTPException(422, "perspective_date_required", headers=PRIVATE)
    try:
        return date.fromisoformat(value.isoformat())
    except ValueError as exc:
        raise HTTPException(422, "invalid_perspective_date", headers=PRIVATE) from exc


def _apply(
    row: PerspectivePost,
    *,
    issue_date: date | None,
    title: str,
    summary: str,
    body: str,
    items: list[DailyItem],
) -> None:
    if row.kind == "daily":
        row.issue_date = _clean_date(issue_date)
        row.slug = row.issue_date.isoformat()
    else:
        row.issue_date = None
    row.title = title.strip()
    row.summary = summary.strip()
    row.body = body.strip()
    row.items = items_payload(items)


async def _ensure_date_free(db: AsyncSession, day: date, *, exclude_id: int | None = None) -> None:
    query = select(PerspectivePost).where(
        PerspectivePost.tenant_id == require_tenant_id(),
        PerspectivePost.kind == "daily",
        PerspectivePost.issue_date == day,
    )
    if exclude_id is not None:
        query = query.where(PerspectivePost.id != exclude_id)
    existing = await db.scalar(query.limit(1))
    if existing is not None:
        raise _date_conflict(existing, day)


def _validate_publish(row: PerspectivePost) -> dict[str, Any]:
    if row.kind == "daily":
        day = _clean_date(row.issue_date)
        parsed: list[DailyItem] = []
        for raw in row.items or []:
            if not isinstance(raw, dict):
                continue
            try:
                parsed.append(DailyItem.model_validate(raw))
            except Exception as exc:
                raise HTTPException(422, "perspective_item_invalid", headers=PRIVATE) from exc
        kept = [item for item in parsed if not item.empty()]
        if not kept:
            raise HTTPException(422, "perspective_items_required", headers=PRIVATE)
        if any(not item.complete() for item in kept):
            raise HTTPException(422, "perspective_item_incomplete", headers=PRIVATE)
        title = row.title.strip() or DAILY_TITLE
        row.title = title
        row.items = [item_payload(item) for item in kept]
        return {
            "issueDate": day.isoformat(),
            "title": title,
            "summary": row.summary.strip(),
            "body": row.body.strip(),
            "items": [item_payload(item) for item in kept],
        }
    title = row.title.strip()
    body = row.body.strip()
    if not title or not body:
        raise HTTPException(422, "perspective_incomplete", headers=PRIVATE)
    return {
        "issueDate": None,
        "title": title,
        "summary": row.summary.strip(),
        "body": body,
        "items": [],
    }


# --- Public reading -----------------------------------------------------------------


@router.get("/perspective-issues")
async def public_issues(
    db: Database,
    offset: int = Query(0, ge=0, le=2147483647),
    limit: int = Query(20, ge=1, le=50),
) -> dict[str, Any]:
    clauses = (
        PerspectivePost.tenant_id == require_tenant_id(),
        PerspectivePost.kind == "daily",
        PerspectivePost.status == "published",
        PerspectivePost.published_at.is_not(None),
    )
    total = await db.scalar(select(func.count()).select_from(PerspectivePost).where(*clauses))
    rows = (
        await db.scalars(
            select(PerspectivePost)
            .where(*clauses)
            .order_by(PerspectivePost.issue_date.desc(), PerspectivePost.id.desc())
            .offset(offset)
            .limit(limit)
        )
    ).all()
    return {"items": [_summary(row) for row in rows], "total": total or 0}


@router.get("/perspective-issues/{issue_date}")
async def public_issue(issue_date: str, db: Database) -> dict[str, Any]:
    try:
        day = date.fromisoformat(issue_date)
    except ValueError as exc:
        raise _not_found() from exc
    row = await db.scalar(
        select(PerspectivePost).where(
            PerspectivePost.tenant_id == require_tenant_id(),
            PerspectivePost.kind == "daily",
            PerspectivePost.issue_date == day,
            PerspectivePost.status == "published",
            PerspectivePost.published_at.is_not(None),
        )
    )
    if row is None:
        raise _not_found()
    return _detail(row)


@router.get("/perspective-articles")
async def public_articles(
    db: Database,
    offset: int = Query(0, ge=0, le=2147483647),
    limit: int = Query(20, ge=1, le=50),
) -> dict[str, Any]:
    clauses = (
        PerspectivePost.tenant_id == require_tenant_id(),
        PerspectivePost.kind == "article",
        PerspectivePost.status == "published",
        PerspectivePost.published_at.is_not(None),
    )
    total = await db.scalar(select(func.count()).select_from(PerspectivePost).where(*clauses))
    rows = (
        await db.scalars(
            select(PerspectivePost)
            .where(*clauses)
            .order_by(PerspectivePost.published_at.desc(), PerspectivePost.id.desc())
            .offset(offset)
            .limit(limit)
        )
    ).all()
    return {"items": [_summary(row) for row in rows], "total": total or 0}


@router.get("/perspective-articles/{slug}")
async def public_article(slug: SlugPath, db: Database) -> dict[str, Any]:
    row = await db.scalar(
        select(PerspectivePost).where(
            PerspectivePost.tenant_id == require_tenant_id(),
            PerspectivePost.kind == "article",
            PerspectivePost.slug == slug,
            PerspectivePost.status == "published",
            PerspectivePost.published_at.is_not(None),
        )
    )
    if row is None:
        raise _not_found()
    return _detail(row)


# --- Editorial desk -----------------------------------------------------------------


async def _studio_names(db: AsyncSession, rows: list[PerspectivePost]) -> dict[int | None, str]:
    return await _names(db, {row.created_by for row in rows})


@router.get("/studio/perspectives")
async def desk(
    db: Database,
    _admin: Admin,
    kind: Kind | None = None,
    offset: int = Query(0, ge=0, le=2147483647),
    limit: int = Query(30, ge=1, le=100),
) -> dict[str, Any]:
    clauses = [PerspectivePost.tenant_id == require_tenant_id()]
    if kind:
        clauses.append(PerspectivePost.kind == kind)
    total = await db.scalar(select(func.count()).select_from(PerspectivePost).where(*clauses))
    rows = list(
        (
            await db.scalars(
                select(PerspectivePost)
                .where(*clauses)
                .order_by(PerspectivePost.updated_at.desc(), PerspectivePost.id.desc())
                .offset(offset)
                .limit(limit)
            )
        ).all()
    )
    names = await _studio_names(db, rows)
    return {"items": [_summary(row, studio=True, names=names) for row in rows], "total": total or 0}


@router.post("/studio/perspectives", status_code=201)
async def create_post(data: CreateIn, db: Database, admin: Admin) -> dict[str, Any]:
    tenant = require_tenant_id()
    if data.kind == "daily":
        day = _clean_date(data.issue_date)
        await _ensure_date_free(db, day)
        slug = day.isoformat()
        items = (
            data.items
            if data.items is not None
            else [DailyItem() for _ in range(DEFAULT_DAILY_ITEMS)]
        )
    else:
        day = None
        slug = "p-" + uuid4().hex[:12]
        items = data.items or []
    row = PerspectivePost(
        tenant_id=tenant,
        kind=data.kind,
        slug=slug,
        issue_date=day,
        title=data.title.strip(),
        summary=data.summary.strip(),
        body=data.body.strip(),
        items=items_payload(items),
        status="draft",
        created_by=admin.id,
        created_at=utcnow(),
        updated_at=utcnow(),
    )
    db.add(row)
    try:
        await _commit(db, row, admin, "create")
    except IntegrityError as exc:
        if data.kind == "daily" and data.issue_date is not None:
            existing = await _find_date(db, data.issue_date)
            if existing is not None:
                raise _date_conflict(existing, data.issue_date) from exc
        raise exc
    return _detail(row, studio=True, names={admin.id: admin.display_name or admin.username})


@router.get("/studio/perspectives/{post_id}")
async def edit_post(post_id: PostId, db: Database, admin: Admin) -> dict[str, Any]:
    row = await _find(db, post_id, studio=True)
    names = await _studio_names(db, [row])
    return _detail(row, studio=True, names=names)


@router.put("/studio/perspectives/{post_id}")
async def update_post(post_id: PostId, data: EditIn, db: Database, admin: Admin) -> dict[str, Any]:
    row = await _find(db, post_id, studio=True, lock=True)
    if row.revision != data.revision:
        raise _conflict(row)
    if row.kind == "daily":
        day = _clean_date(data.issue_date)
        if row.status == "published" and day != row.issue_date:
            raise HTTPException(422, "perspective_published_date_locked", headers=PRIVATE)
        if day != row.issue_date:
            await _ensure_date_free(db, day, exclude_id=row.id)
    _apply(
        row,
        issue_date=data.issue_date,
        title=data.title,
        summary=data.summary,
        body=data.body,
        items=data.items,
    )
    try:
        await _commit(db, row, admin, "save")
    except IntegrityError as exc:
        if row.kind == "daily" and row.issue_date is not None:
            existing = await _find_date(db, row.issue_date)
            if existing is not None and existing.id != row.id:
                raise _date_conflict(existing, row.issue_date) from exc
        raise _conflict(row) from exc
    names = await _studio_names(db, [row])
    return _detail(row, studio=True, names=names)


@router.post("/studio/perspectives/{post_id}/publish")
async def publish_post(
    post_id: PostId, data: PublishIn, db: Database, admin: Admin
) -> dict[str, Any]:
    row = await _find(db, post_id, studio=True, lock=True)
    if row.revision != data.revision:
        raise _conflict(row)
    payload = _validate_publish(row)
    row.published_payload = payload
    row.status = "published"
    row.published_at = row.published_at or utcnow()
    await _commit(db, row, admin, "publish")
    names = await _studio_names(db, [row])
    return _detail(row, studio=True, names=names)


@router.post("/studio/perspectives/{post_id}/withdraw")
async def withdraw_post(
    post_id: PostId, data: VersionIn, db: Database, admin: Admin
) -> dict[str, Any]:
    row = await _find(db, post_id, studio=True, lock=True)
    if row.revision != data.revision:
        raise _conflict(row)
    if row.status != "published":
        raise HTTPException(409, detail={"code": "perspective_not_published"}, headers=PRIVATE)
    row.status = "draft"
    row.published_at = None
    await _commit(db, row, admin, "withdraw")
    names = await _studio_names(db, [row])
    return _detail(row, studio=True, names=names)


@router.get("/studio/perspectives/{post_id}/revisions")
async def revisions(post_id: PostId, db: Database, _admin: Admin) -> dict[str, Any]:
    row = await _find(db, post_id, studio=True)
    rows = list(
        (
            await db.scalars(
                select(PerspectivePostRevision)
                .where(
                    PerspectivePostRevision.tenant_id == require_tenant_id(),
                    PerspectivePostRevision.post_id == row.id,
                )
                .order_by(PerspectivePostRevision.id.desc())
                .limit(50)
            )
        ).all()
    )
    names = await _names(db, {item.actor_id for item in rows})
    return {
        "items": [
            {
                "id": str(item.id),
                "revision": item.revision,
                "action": item.action,
                "actor": names.get(item.actor_id, ""),
                "createdAt": _iso(item.created_at),
                "payload": item.payload,
            }
            for item in rows
        ]
    }


@router.post("/studio/perspectives/{post_id}/revisions/{revision_id}/restore")
async def restore_revision(
    post_id: PostId,
    revision_id: PostId,
    data: RestoreIn,
    db: Database,
    admin: Admin,
) -> dict[str, Any]:
    row = await _find(db, post_id, studio=True, lock=True)
    if row.revision != data.revision:
        raise _conflict(row)
    old = await db.scalar(
        select(PerspectivePostRevision).where(
            PerspectivePostRevision.tenant_id == require_tenant_id(),
            PerspectivePostRevision.post_id == row.id,
            PerspectivePostRevision.id == revision_id,
        )
    )
    if old is None:
        raise HTTPException(404, "perspective_revision_not_found", headers=PRIVATE)
    payload = old.payload if isinstance(old.payload, dict) else {}
    try:
        day_value = payload.get("issueDate")
        day = date.fromisoformat(str(day_value)) if day_value else None
        raw_items = payload.get("items")
        if not isinstance(raw_items, list):
            raw_items = []
        items = [DailyItem.model_validate(raw) for raw in raw_items if isinstance(raw, dict)]
    except Exception as exc:
        raise HTTPException(422, "perspective_invalid_revision", headers=PRIVATE) from exc
    if row.kind == "daily":
        day = _clean_date(day)
        if row.status == "published" and day != row.issue_date:
            raise HTTPException(422, "perspective_published_date_locked", headers=PRIVATE)
        if day != row.issue_date:
            await _ensure_date_free(db, day, exclude_id=row.id)
    _apply(
        row,
        issue_date=day,
        title=str(payload.get("title") or ""),
        summary=str(payload.get("summary") or ""),
        body=str(payload.get("body") or ""),
        items=items,
    )
    try:
        await _commit(db, row, admin, "restore")
    except IntegrityError as exc:
        if row.kind == "daily" and row.issue_date is not None:
            existing = await _find_date(db, row.issue_date)
            if existing is not None and existing.id != row.id:
                raise _date_conflict(existing, row.issue_date) from exc
        raise _conflict(row) from exc
    names = await _studio_names(db, [row])
    return _detail(row, studio=True, names=names)
