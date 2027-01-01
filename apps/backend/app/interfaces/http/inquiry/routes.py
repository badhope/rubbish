"""Published concerns, private submissions and an administrator moderation queue."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Response
from sqlalchemy import and_, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import load_only
from sqlalchemy.orm.exc import StaleDataError

from app.api.deps import (
    get_current_user,
    get_current_user_optional,
    require_admin,
    require_tenant_id,
)
from app.core.db import get_db
from app.core.moderation import rejection_detail
from app.core.time import utcnow
from app.domain.catalog.models import AuthorClaim, Resource
from app.domain.catalog.visibility import public_conditions
from app.domain.community_ops.service import assert_can_post
from app.domain.inquiry.models import Inquiry, InquiryEntry
from app.domain.inquiry.visibility import public_feed, visible_paper
from app.interfaces.http.inquiry.schemas import (
    Decision,
    EntryIn,
    InquiryEdit,
    SetStanding,
    Standing,
    Submit,
    Version,
)
from app.models import AuditLog, User

DB = Annotated[AsyncSession, Depends(get_db)]
Member = Annotated[User, Depends(get_current_user)]
Viewer = Annotated[User | None, Depends(get_current_user_optional)]
Admin = Annotated[User, Depends(require_admin)]
Doc = dict[str, Any]
ItemId = Annotated[int, Path(ge=1, le=2147483647)]


def _private(response: Response) -> None:
    response.headers["Cache-Control"] = "private, no-store"


router = APIRouter(tags=["inquiry"], dependencies=[Depends(_private)])


def _missing() -> HTTPException:
    return HTTPException(404, "inquiry_not_found", headers={"Cache-Control": "private, no-store"})


def _conflict() -> HTTPException:
    return HTTPException(409, "inquiry_changed")


def _time(at: datetime) -> str:
    return at.replace(tzinfo=UTC).isoformat()


async def _find(
    db: AsyncSession, inquiry_id: ItemId, *, lock: bool = False, published: bool = True
) -> Inquiry:
    stmt = select(Inquiry).where(Inquiry.tenant_id == require_tenant_id(), Inquiry.id == inquiry_id)
    if published:
        stmt = stmt.where(Inquiry.state == "published", visible_paper())
    if lock:
        stmt = stmt.with_for_update()
    row = await db.scalar(stmt)
    if row is None:
        raise _missing()
    return row


async def _site_paper(db: AsyncSession, resource_id: int) -> Resource:
    row = await db.scalar(
        select(Resource)
        .options(
            load_only(
                Resource.id,
                Resource.tenant_id,
                Resource.owner_id,
                Resource.title,
                Resource.authors,
                Resource.year,
                Resource.doi,
                Resource.venue,
                Resource.discipline,
            )
        )
        .where(
            Resource.tenant_id == require_tenant_id(),
            Resource.id == resource_id,
            *public_conditions(),
        )
    )
    if row is None:
        raise _missing()
    return row


async def _is_author(db: AsyncSession, resource_id: int | None, user_id: int | None) -> bool:
    if resource_id is None or user_id is None:
        return False
    resource = await _site_paper(db, resource_id)
    if resource.owner_id == user_id:
        return True
    return bool(
        await db.scalar(
            select(AuthorClaim.id)
            .where(
                AuthorClaim.resource_id == resource_id,
                AuthorClaim.tenant_id == resource.tenant_id,
                AuthorClaim.user_id == user_id,
                AuthorClaim.status == "approved",
            )
            .limit(1)
        )
    )


async def _names(db: AsyncSession, ids: set[int | None]) -> dict[int, str]:
    if not any(ids):
        return {}
    users = await db.execute(
        select(User.id, User.display_name, User.username).where(
            User.tenant_id == require_tenant_id(),
            User.id.in_([i for i in ids if i is not None]),
            User.deleted_at.is_(None),
        )
    )
    return {uid: (display or username) for uid, display, username in users}


def _summary(row: Inquiry) -> Doc:
    return {
        "id": str(row.id),
        "resourceId": row.resource_id,
        "paper": row.paper,
        "headline": row.headline,
        "standing": row.standing,
        "origin": row.origin,
        "at": _time(row.published_at or row.created_at),
        "state": row.state,
        "revision": row.revision,
    }


def _detail(row: Inquiry) -> Doc:
    return {
        **_summary(row),
        "observation": row.observation,
        "where": row.location,
        "evidence": row.evidence,
        "reportSource": row.report_source,
        "standingSource": row.standing_source,
        "retractionReason": row.retraction_reason,
    }


def _entry(item: InquiryEntry, names: dict[int, str], viewer: User | None) -> Doc:
    own = viewer is not None and item.user_id == viewer.id
    result = {
        "id": item.id,
        "kind": item.kind,
        "body": item.body,
        "note": item.note,
        "previous": item.previous,
        "role": item.role,
        "at": _time(item.created_at),
        "name": names.get(item.user_id or 0, ""),
        "mine": own,
        "state": item.state,
        "revision": item.revision,
    }
    if own and item.state != "published":
        result["reason"] = item.reason
    return result


async def _validate_text(db: AsyncSession, user: User, *parts: str) -> None:
    await assert_can_post(db, require_tenant_id(), user.id)
    blocked = rejection_detail("\n".join(parts))
    if blocked is not None:
        raise HTTPException(422, blocked)


async def _save(db: AsyncSession, actor: User, row: Inquiry | InquiryEntry, action: str) -> Doc:
    try:
        await db.flush()
        db.add(
            AuditLog(
                tenant_id=row.tenant_id,
                actor_user_id=actor.id,
                action="inquiry." + action,
                target_type="inquiry" if isinstance(row, Inquiry) else "inquiry_entry",
                target_id=str(row.id),
                payload={"state": row.state, "revision": row.revision},
            )
        )
        data = {"id": str(row.id), "revision": row.revision, "state": row.state}
        await db.commit()
        return data
    except StaleDataError as ex:
        await db.rollback()
        raise _conflict() from ex
    except IntegrityError as ex:
        await db.rollback()
        if "uq_inquiry_signal" in str(ex.orig) or "inquiry_entries.signal_user_id" in str(ex.orig):
            raise HTTPException(409, "signal_exists") from ex
        raise


@router.get("/inquiries")
async def feed(
    db: DB,
    q: str = Query("", max_length=200),
    standing: Standing | None = None,
    resource_id: int | None = Query(None, ge=1, le=2147483647),
    offset: int = Query(0, ge=0, le=2147483647),
    limit: int = Query(20, ge=1, le=50),
) -> Doc:
    if "\x00" in q:
        raise HTTPException(422, "invalid_query")
    clauses = public_feed(require_tenant_id(), q)
    if resource_id:
        clauses.append(Inquiry.resource_id == resource_id)
    grouped = await db.execute(
        select(Inquiry.standing, func.count()).where(*clauses).group_by(Inquiry.standing)
    )
    counts = {category: count for category, count in grouped}
    if standing:
        clauses.append(Inquiry.standing == standing)
    rows = (
        await db.scalars(
            select(Inquiry)
            .options(
                load_only(
                    Inquiry.id,
                    Inquiry.resource_id,
                    Inquiry.paper,
                    Inquiry.headline,
                    Inquiry.standing,
                    Inquiry.origin,
                    Inquiry.published_at,
                    Inquiry.created_at,
                    Inquiry.state,
                    Inquiry.revision,
                )
            )
            .where(*clauses)
            .order_by(Inquiry.published_at.desc(), Inquiry.id.desc())
            .limit(limit)
            .offset(offset)
        )
    ).all()
    items = {
        row.id: {**_summary(row), "checks": 0, "corrected": False, "authorReplied": False}
        for row in rows
    }
    if items:
        stats = await db.execute(
            select(InquiryEntry.inquiry_id, InquiryEntry.kind, InquiryEntry.role, func.count())
            .where(
                InquiryEntry.tenant_id == require_tenant_id(),
                InquiryEntry.inquiry_id.in_(list(items)),
                InquiryEntry.state == "published",
                InquiryEntry.kind != "report",
            )
            .group_by(InquiryEntry.inquiry_id, InquiryEntry.kind, InquiryEntry.role)
        )
        for post, kind, role, num in stats:
            if kind == "check":
                items[post]["checks"] = num
            if kind == "correction":
                items[post]["corrected"] = True
            if kind == "response" and role == "author":
                items[post]["authorReplied"] = True
    return {
        "items": list(items.values()),
        "counts": counts,
        "total": counts.get(standing, 0) if standing else sum(counts.values()),
    }


@router.post("/inquiries", status_code=201)
async def submit(data: Submit, db: DB, user: Member) -> Doc:
    if data.resource_id is not None:
        article = await _site_paper(db, data.resource_id)
        paper: dict[str, str | int] = {
            "title": article.title,
            "field": article.discipline or "",
            "journal": article.venue or "SI6",
            "doi": article.doi or "",
            "authors": ", ".join(str(a) for a in article.authors or []),
            "institution": "",
            "year": article.year or 0,
        }
    elif data.paper is not None:
        paper = data.paper.model_dump()
    else:
        raise HTTPException(422, "missing_paper")
    await _validate_text(
        db,
        user,
        data.headline,
        data.observation,
        data.where,
        *data.evidence,
        data.report_source,
        data.standing_source,
        data.retraction_reason,
        *(str(x) for x in paper.values()),
    )
    row = Inquiry(
        tenant_id=require_tenant_id(),
        user_id=user.id,
        resource_id=data.resource_id,
        paper=paper,
        search_text="\n".join([data.headline, *(str(x) for x in paper.values())]).casefold(),
        headline=data.headline,
        observation=data.observation,
        location=data.where,
        evidence=data.evidence,
        origin=data.origin,
        report_source=data.report_source,
        standing=data.standing,
        standing_source=data.standing_source,
        retraction_reason=data.retraction_reason if data.standing == "retraction" else "",
    )
    db.add(row)
    return await _save(db, user, row, "submit")


@router.get("/inquiries/{inquiry_id}")
async def detail(
    inquiry_id: ItemId,
    db: DB,
    user: Viewer,
    offset: int = Query(0, ge=0, le=2147483647),
    limit: int = Query(50, ge=1, le=100),
) -> Doc:
    row = await _find(db, inquiry_id)
    conditions = [
        InquiryEntry.tenant_id == row.tenant_id,
        InquiryEntry.inquiry_id == row.id,
        InquiryEntry.state == "published",
        InquiryEntry.kind != "report",
    ]
    rows = (
        await db.scalars(
            select(InquiryEntry)
            .where(*conditions)
            .order_by(InquiryEntry.id.desc())
            .offset(offset)
            .limit(limit + 1)
        )
    ).all()
    own = []
    if user:
        own = list(
            (
                await db.scalars(
                    select(InquiryEntry)
                    .where(
                        InquiryEntry.tenant_id == row.tenant_id,
                        InquiryEntry.inquiry_id == row.id,
                        InquiryEntry.user_id == user.id,
                        or_(
                            InquiryEntry.state == "pending", InquiryEntry.signal_user_id == user.id
                        ),
                    )
                    .order_by(InquiryEntry.id.desc())
                    .limit(100)
                )
            ).all()
        )
    names = await _names(db, {row.user_id, *(e.user_id for e in [*rows, *own])})
    return {
        **_detail(row),
        "mine": bool(user and row.user_id == user.id),
        "name": names.get(row.user_id or 0, ""),
        "entries": [_entry(e, names, user) for e in rows[:limit]],
        "hasMore": len(rows) > limit,
        "own": [_entry(e, names, user) for e in own],
    }


@router.post("/inquiries/{inquiry_id}/entries", status_code=201)
async def add_entry(inquiry_id: ItemId, data: EntryIn, db: DB, user: Member) -> Doc:
    await _validate_text(db, user, data.body, data.note)
    row = await _find(db, inquiry_id, lock=True)
    if row.revision != data.revision:
        raise _conflict()
    signal = data.kind in {"check", "report"}
    if signal and row.user_id == user.id:
        raise HTTPException(403, "own_inquiry")
    if data.kind == "correction":
        if row.user_id != user.id:
            raise HTTPException(403, "not_your_inquiry")
        if data.body == row.observation:
            raise HTTPException(422, "unchanged_correction")
    if signal or data.kind == "correction":
        match = (
            InquiryEntry.signal_user_id == user.id
            if signal
            else and_(InquiryEntry.kind == "correction", InquiryEntry.state == "pending")
        )
        if await db.scalar(
            select(InquiryEntry.id)
            .where(
                InquiryEntry.tenant_id == row.tenant_id, InquiryEntry.inquiry_id == row.id, match
            )
            .limit(1)
        ):
            raise HTTPException(409, "signal_exists" if signal else "correction_pending")
    paper_author = (
        await _is_author(db, row.resource_id, user.id)
        if data.kind in {"check", "response"}
        else False
    )
    if data.kind == "check" and paper_author:
        raise HTTPException(403, "independent_check_required")
    entry = InquiryEntry(
        tenant_id=row.tenant_id,
        user_id=user.id,
        inquiry_id=row.id,
        kind=data.kind,
        body=data.body,
        note=data.note,
        signal_user_id=user.id if signal else None,
        role="author" if paper_author else "reader",
        previous=row.observation if data.kind == "correction" else "",
    )
    db.add(entry)
    return await _save(db, user, entry, "submit." + data.kind)


async def _queue(
    db: AsyncSession,
    viewer: User,
    kind: Literal["inquiries", "entries"],
    offset: int,
    *,
    admin: bool,
) -> Doc:
    tenant = require_tenant_id()
    if kind == "inquiries":
        stmt = select(Inquiry).where(Inquiry.tenant_id == tenant)
        if admin:
            stmt = stmt.where(Inquiry.state == "pending")
        else:
            stmt = stmt.where(Inquiry.user_id == viewer.id)
        rows = (
            await db.scalars(
                stmt.order_by(Inquiry.id.asc() if admin else Inquiry.id.desc())
                .offset(offset)
                .limit(21)
            )
        ).all()
        names = await _names(db, {r.user_id for r in rows})
        items = [
            {
                **_detail(r),
                "reason": r.reason,
                "name": names.get(r.user_id or 0, ""),
                "mine": r.user_id == viewer.id,
            }
            for r in rows[:20]
        ]
        return {"items": items, "hasMore": len(rows) > 20}
    query = (
        select(InquiryEntry, Inquiry, visible_paper().label("paper_live"))
        .join(Inquiry, Inquiry.id == InquiryEntry.inquiry_id)
        .where(InquiryEntry.tenant_id == tenant, Inquiry.tenant_id == tenant)
    )
    if admin:
        # An administrator must not see a report about their own concern, even
        # in the queue. Receipts stay available to the reporting account only.
        query = query.where(
            InquiryEntry.state == "pending",
            Inquiry.state == "published",
            or_(
                InquiryEntry.kind != "report",
                and_(
                    Inquiry.user_id.is_distinct_from(viewer.id),
                    InquiryEntry.user_id.is_distinct_from(viewer.id),
                ),
            ),
        )
    else:
        query = query.where(InquiryEntry.user_id == viewer.id)
    pairs = (
        await db.execute(
            query.order_by(InquiryEntry.id.asc() if admin else InquiryEntry.id.desc())
            .offset(offset)
            .limit(21)
        )
    ).all()
    names = await _names(db, {e.user_id for e, _, _ in pairs})
    results = []
    for entry, post, visible in pairs[:20]:
        # A personal receipt never discloses the text of a withdrawn concern.
        result: Doc = {
            **_entry(entry, names, viewer),
            "inquiryId": str(post.id),
            "public": post.state == "published" and bool(visible),
        }
        if admin:
            result["inquiry"] = _detail(post)
        results.append(result)
    return {"items": results, "hasMore": len(pairs) > 20}


@router.get("/me/inquiries")
async def mine(
    db: DB,
    user: Member,
    kind: Literal["inquiries", "entries"] = "inquiries",
    offset: int = Query(0, ge=0, le=2147483647),
) -> Doc:
    return await _queue(db, user, kind, offset, admin=False)


@router.get("/studio/inquiries")
async def queue(
    db: DB,
    user: Admin,
    kind: Literal["inquiries", "entries"] = "inquiries",
    offset: int = Query(0, ge=0, le=2147483647),
) -> Doc:
    return await _queue(db, user, kind, offset, admin=True)


@router.post("/studio/inquiries/{inquiry_id}/review")
async def review(inquiry_id: ItemId, data: Decision, db: DB, user: Admin) -> Doc:
    row = await _find(db, inquiry_id, lock=True, published=False)
    if row.revision != data.revision:
        raise _conflict()
    if data.action == "withdraw":
        if row.state != "published":
            raise _conflict()
        row.state = "withdrawn"
    else:
        if row.state != "pending":
            raise _conflict()
        if data.action == "approve":
            if row.resource_id is not None:
                await _site_paper(db, row.resource_id)
            row.state = "published"
            row.published_at = utcnow()
        else:
            row.state = "declined"
    row.reason = data.reason
    return await _save(db, user, row, "review." + data.action)


@router.post("/studio/inquiries/{inquiry_id}/standing")
async def change_standing(inquiry_id: ItemId, data: SetStanding, db: DB, user: Admin) -> Doc:
    row = await _find(db, inquiry_id, lock=True)
    if row.revision != data.revision:
        raise _conflict()
    reason = data.retraction_reason if data.standing == "retraction" else ""
    if (
        row.standing == data.standing
        and row.standing_source == data.standing_source
        and row.retraction_reason == reason
    ):
        raise HTTPException(422, "unchanged_standing")
    await _validate_text(db, user, data.standing_source, data.retraction_reason)
    change = InquiryEntry(
        tenant_id=row.tenant_id,
        user_id=user.id,
        inquiry_id=row.id,
        kind="standing",
        previous=row.standing,
        body=data.standing,
        note=data.standing_source,
        state="published",
        role="admin",
    )
    db.add(change)
    row.standing = data.standing
    row.standing_source = data.standing_source
    row.retraction_reason = reason
    return await _save(db, user, row, "standing")


@router.post("/studio/inquiries/{inquiry_id}/edit")
async def edit_inquiry(inquiry_id: ItemId, data: InquiryEdit, db: DB, user: Admin) -> Doc:
    """Edit a published concern without losing its standing/timeline history."""

    row = await _find(db, inquiry_id, lock=True)
    if row.revision != data.revision:
        raise _conflict()
    paper = data.paper.model_dump()
    await _validate_text(
        db,
        user,
        data.headline,
        data.observation,
        data.where,
        *data.evidence,
        data.report_source,
        data.standing_source,
        data.retraction_reason,
        data.note,
        *(str(x) for x in paper.values()),
    )
    labels: list[str] = []
    if paper != row.paper:
        labels.append("论文信息")
    if data.headline != row.headline:
        labels.append("标题")
    if (
        data.observation != row.observation
        or data.where != row.location
        or list(data.evidence) != list(row.evidence)
    ):
        labels.append("观察与证据")
    if data.origin != row.origin or data.report_source != row.report_source:
        labels.append("来源说明")
    reason = data.retraction_reason if data.standing == "retraction" else ""
    standing_changed = (
        data.standing != row.standing
        or data.standing_source != row.standing_source
        or reason != row.retraction_reason
    )
    if not labels and not standing_changed and not data.note:
        raise HTTPException(422, "unchanged_inquiry")
    if labels or data.note:
        db.add(
            InquiryEntry(
                tenant_id=row.tenant_id,
                user_id=user.id,
                inquiry_id=row.id,
                kind="edit",
                body="管理员修订：" + ("、".join(labels) if labels else "补充说明"),
                note=data.note,
                state="published",
                role="admin",
            )
        )
    if standing_changed:
        db.add(
            InquiryEntry(
                tenant_id=row.tenant_id,
                user_id=user.id,
                inquiry_id=row.id,
                kind="standing",
                previous=row.standing,
                body=data.standing,
                note=data.standing_source,
                state="published",
                role="admin",
            )
        )
    row.paper = paper
    row.search_text = "\n".join([data.headline, *(str(x) for x in paper.values())]).casefold()
    row.headline = data.headline
    row.observation = data.observation
    row.location = data.where
    row.evidence = list(data.evidence)
    row.origin = data.origin
    row.report_source = data.report_source
    row.standing = data.standing
    row.standing_source = data.standing_source
    row.retraction_reason = reason
    return await _save(db, user, row, "edit")


async def _find_entry(db: DB, entry_id: ItemId) -> InquiryEntry:
    item = await db.scalar(
        select(InquiryEntry)
        .where(InquiryEntry.id == entry_id, InquiryEntry.tenant_id == require_tenant_id())
        .with_for_update()
    )
    if item is None:
        raise _missing()
    return item


@router.post("/studio/inquiry-entries/{entry_id}/review")
async def review_entry(entry_id: ItemId, data: Decision, db: DB, user: Admin) -> Doc:
    entry = await _find_entry(db, entry_id)
    if entry.revision != data.revision or entry.kind == "standing":
        raise _conflict()
    row = await _find(db, entry.inquiry_id, lock=True, published=False)
    if row.state != "published":
        raise _conflict()
    if entry.kind == "report" and user.id in {entry.user_id, row.user_id}:
        raise HTTPException(403, "independent_review_required")
    if data.action == "withdraw":
        if entry.state != "published" or entry.kind == "correction":
            raise _conflict()
        entry.state = "withdrawn"
        entry.signal_user_id = None
    elif entry.state != "pending":
        raise _conflict()
    elif data.action == "decline":
        entry.state = "declined"
        entry.signal_user_id = None
    elif entry.kind == "report":
        # Upheld reports remove the disputed material. The report itself and
        # the reporter's identity must never appear in the public conversation.
        if not data.reason:
            raise HTTPException(422, "review_reason_required")
        entry.state = "upheld"
        entry.signal_user_id = None
        row.state = "withdrawn"
        row.reason = "inquiry_report_upheld"
    else:
        if row.resource_id is not None and (entry.kind == "correction" or not entry.user_id):
            await _site_paper(db, row.resource_id)
        if entry.kind == "correction":
            if entry.previous != row.observation:
                raise _conflict()
            row.observation = entry.body
        # Ownership or an approved author claim may have changed since submission.
        if entry.kind in {"check", "response"}:
            author = await _is_author(db, row.resource_id, entry.user_id)
            if entry.kind == "check" and author:
                raise HTTPException(403, "independent_check_required")
            entry.role = "author" if author else "reader"
        entry.state = "published"
    entry.reason = data.reason
    return await _save(db, user, entry, "review." + entry.kind + "." + data.action)


@router.post("/me/inquiries/{inquiry_id}/withdraw")
async def withdraw(inquiry_id: ItemId, data: Version, db: DB, user: Member) -> Doc:
    row = await _find(db, inquiry_id, lock=True, published=False)
    if row.user_id != user.id:
        raise _missing()
    if row.revision != data.revision or row.state not in {"pending", "published"}:
        raise _conflict()
    row.state = "withdrawn"
    return await _save(db, user, row, "withdraw")


@router.post("/me/inquiry-entries/{entry_id}/withdraw")
async def withdraw_entry(entry_id: ItemId, data: Version, db: DB, user: Member) -> Doc:
    entry = await _find_entry(db, entry_id)
    if entry.user_id != user.id:
        raise _missing()
    if (
        entry.revision != data.revision
        or entry.state not in {"pending", "published"}
        or entry.kind == "standing"
        or (entry.kind == "correction" and entry.state == "published")
    ):
        raise _conflict()
    entry.state = "withdrawn"
    entry.signal_user_id = None
    return await _save(db, user, entry, "withdraw." + entry.kind)
