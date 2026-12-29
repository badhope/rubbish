"""合集收录申请 API。"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_editor, require_tenant_id
from app.core.db import get_db
from app.core.time import utcnow
from app.domain.catalog.models import Issue, Resource, Volume
from app.domain.collection_apps.models import CollectionApplication
from app.models import AuditLog, User

router = APIRouter(prefix="/collection-applications", tags=["collection-applications"])


class AppCreate(BaseModel):
    resource_id: int = Field(ge=1)
    volume: str = Field(min_length=1, max_length=50)
    issue: str = Field(min_length=1, max_length=50)
    note: str = Field(default="", max_length=500)


class ReviewIn(BaseModel):
    decision: str = Field(pattern="^(approve|reject)$")
    note: str | None = Field(default=None, max_length=500)


class AppOut(BaseModel):
    id: int
    resource_id: int
    issue_id: int
    title: str | None = None
    volume: str | None = None
    issue: str | None = None
    applicant_name: str | None = None
    note: str
    status: str
    review_note: str | None = None
    created_at: Any


async def _issue(db: AsyncSession, tenant_id: Any, volume: str, issue: str) -> Issue | None:
    return (
        await db.execute(
            select(Issue)
            .join(Volume, Volume.id == Issue.volume_id)
            .where(Volume.tenant_id == tenant_id, Volume.number == volume, Issue.number == issue)
        )
    ).scalar_one_or_none()


@router.post("", response_model=AppOut, status_code=status.HTTP_201_CREATED)
async def create_application(
    payload: AppCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AppOut:
    tenant_id = require_tenant_id()
    issue = await _issue(db, tenant_id, payload.volume, payload.issue)
    if issue is None:
        raise HTTPException(status_code=404, detail="合集不存在")
    resource = (
        await db.execute(
            select(Resource).where(
                Resource.id == payload.resource_id, Resource.tenant_id == tenant_id
            )
        )
    ).scalar_one_or_none()
    if resource is None:
        raise HTTPException(status_code=404, detail="作品不存在")
    # 作者校验：Resource.authors 是 JSON 名称列表，不能映射账号；用 submission 归属核对。
    from app.domain.submission.models import Submission

    owner_ok = (
        await db.execute(
            select(Submission.id).where(
                Submission.tenant_id == tenant_id,
                Submission.resource_id == resource.id,
                Submission.submitted_by == current_user.id,
            )
        )
    ).first() is not None
    if not owner_ok and not current_user.is_admin:
        raise HTTPException(status_code=403, detail="只能申请收录自己的作品")
    existing = (
        await db.execute(
            select(CollectionApplication).where(
                CollectionApplication.tenant_id == tenant_id,
                CollectionApplication.resource_id == resource.id,
                CollectionApplication.issue_id == issue.id,
                CollectionApplication.applicant_id == current_user.id,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(status_code=409, detail="这件作品已经申请过这个合集")
    row = CollectionApplication(
        tenant_id=tenant_id,
        resource_id=resource.id,
        issue_id=issue.id,
        applicant_id=current_user.id,
        note=payload.note.strip(),
        status="pending",
        created_at=utcnow(),
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return AppOut(
        id=row.id,
        resource_id=row.resource_id,
        issue_id=row.issue_id,
        title=resource.title,
        volume=payload.volume,
        issue=payload.issue,
        applicant_name=current_user.username,
        note=row.note,
        status=row.status,
        created_at=row.created_at,
    )


@router.get("/me", response_model=list[AppOut])
async def my_applications(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[AppOut]:
    tenant_id = require_tenant_id()
    rows = (
        (
            await db.execute(
                select(CollectionApplication)
                .where(
                    CollectionApplication.tenant_id == tenant_id,
                    CollectionApplication.applicant_id == current_user.id,
                )
                .order_by(CollectionApplication.created_at.desc())
                .limit(50)
            )
        )
        .scalars()
        .all()
    )
    return await _out_list(db, rows)


@router.get("/admin/list", response_model=list[AppOut])
async def admin_list(
    status_filter: str = Query(default="pending", alias="status"),
    _editor: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> list[AppOut]:
    tenant_id = require_tenant_id()
    stmt = select(CollectionApplication).where(CollectionApplication.tenant_id == tenant_id)
    if status_filter in ("pending", "approved", "rejected"):
        stmt = stmt.where(CollectionApplication.status == status_filter)
    rows = (
        (await db.execute(stmt.order_by(CollectionApplication.created_at.desc()).limit(100)))
        .scalars()
        .all()
    )
    return await _out_list(db, rows)


async def _out_list(db: AsyncSession, rows: Sequence[CollectionApplication]) -> list[AppOut]:
    rid = {r.resource_id for r in rows}
    uid = {r.applicant_id for r in rows}
    iid = {r.issue_id for r in rows}
    resources = (
        {
            r.id: r
            for r in (await db.execute(select(Resource).where(Resource.id.in_(rid))))
            .scalars()
            .all()
        }
        if rid
        else {}
    )
    users = (
        {
            u.id: u.username
            for u in (await db.execute(select(User).where(User.id.in_(uid)))).scalars().all()
        }
        if uid
        else {}
    )
    issues = {}
    if iid:
        issue_rows = (
            await db.execute(
                select(Issue, Volume)
                .join(Volume, Volume.id == Issue.volume_id)
                .where(Issue.id.in_(iid))
            )
        ).all()
        issues = {i.id: (v.number, i.number) for i, v in issue_rows}
    return [
        AppOut(
            id=a.id,
            resource_id=a.resource_id,
            issue_id=a.issue_id,
            title=(res.title if (res := resources.get(a.resource_id)) is not None else None),
            volume=(issues.get(a.issue_id) or (None, None))[0],
            issue=(issues.get(a.issue_id) or (None, None))[1],
            applicant_name=users.get(a.applicant_id),
            note=a.note,
            status=a.status,
            review_note=a.review_note,
            created_at=a.created_at,
        )
        for a in rows
    ]


@router.post("/admin/{app_id}/review", response_model=AppOut)
async def review_application(
    app_id: int,
    payload: ReviewIn,
    editor: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> AppOut:
    tenant_id = require_tenant_id()
    row = (
        await db.execute(
            select(CollectionApplication).where(
                CollectionApplication.id == app_id, CollectionApplication.tenant_id == tenant_id
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="申请不存在")
    if row.status != "pending":
        raise HTTPException(status_code=409, detail="该申请已处理")
    row.reviewer_id = editor.id
    row.review_note = (payload.note or "")[:500] or None
    row.reviewed_at = utcnow()
    if payload.decision == "approve":
        issue = (
            await db.execute(
                select(Issue).where(Issue.id == row.issue_id, Issue.tenant_id == tenant_id)
            )
        ).scalar_one_or_none()
        resource = (
            await db.execute(
                select(Resource).where(
                    Resource.id == row.resource_id, Resource.tenant_id == tenant_id
                )
            )
        ).scalar_one_or_none()
        if issue is None or resource is None:
            raise HTTPException(status_code=404, detail="作品或合集不存在")
        volume = (
            await db.execute(select(Volume).where(Volume.id == issue.volume_id))
        ).scalar_one_or_none()
        resource.issue_id = issue.id
        resource.issue = issue.number
        if volume is not None:
            resource.volume = volume.number
        row.status = "approved"
    else:
        row.status = "rejected"
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=editor.id,
            action=f"collection_application.{payload.decision}",
            target_type="collection_application",
            target_id=str(row.id),
            payload={
                "resource_id": row.resource_id,
                "issue_id": row.issue_id,
                "note": payload.note,
            },
        )
    )
    from app.domain.notifications import services as notifications

    await notifications.create(
        db,
        tenant_id=tenant_id,
        user_id=row.applicant_id,
        type_="collection_application.decision",
        title="合集收录申请：" + ("已收录" if payload.decision == "approve" else "未收录"),
        body=(payload.note or "")[:240] or None,
        related_type="resource",
        related_id=str(row.resource_id),
    )
    await db.commit()
    await db.refresh(row)
    return (await _out_list(db, [row]))[0]
