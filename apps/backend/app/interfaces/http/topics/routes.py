"""话题主持人 API：查看话题信息、申请主持、站务审核、主持人编辑简介。"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import (
    get_current_user,
    get_current_user_optional,
    require_chief_editor,
    require_tenant_id,
)
from app.core.db import get_db
from app.core.moderation import rejection_detail
from app.core.time import utcnow
from app.domain.topics.models import TopicHost
from app.models import AuditLog, User

router = APIRouter(prefix="/topics", tags=["topics"])


class HostApply(BaseModel):
    statement: str = Field(min_length=20, max_length=1000)


class HostIntro(BaseModel):
    intro: str = Field(min_length=5, max_length=1000)


class HostOut(BaseModel):
    id: int | None = None
    tag: str
    status: str | None = None
    intro: str | None = None
    host_name: str | None = None
    host_username: str | None = None
    statement: str | None = None
    review_note: str | None = None
    created_at: Any = None


@router.get("/{tag}", response_model=HostOut)
async def get_topic(
    tag: str,
    current_user: User | None = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
) -> HostOut:
    tenant_id = require_tenant_id()
    row = (
        await db.execute(
            select(TopicHost)
            .where(
                TopicHost.tenant_id == tenant_id,
                TopicHost.tag == tag,
                TopicHost.status == "approved",
            )
            .order_by(TopicHost.reviewed_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    mine = None
    if row is None and current_user is not None:
        mine = (
            await db.execute(
                select(TopicHost)
                .where(
                    TopicHost.tenant_id == tenant_id,
                    TopicHost.tag == tag,
                    TopicHost.user_id == current_user.id,
                )
                .order_by(TopicHost.created_at.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
    show = row or mine
    if show is None:
        return HostOut(tag=tag)
    host = (await db.execute(select(User).where(User.id == show.user_id))).scalar_one_or_none()
    return HostOut(
        id=show.id,
        tag=tag,
        status=show.status,
        intro=show.intro,
        host_name=(host.display_name or host.username) if host else None,
        host_username=host.username if host else None,
        statement=show.statement if mine is not None and mine.id == show.id else None,
        review_note=show.review_note if mine is not None and mine.id == show.id else None,
        created_at=show.created_at,
    )


@router.post("/{tag}/apply", response_model=HostOut, status_code=status.HTTP_201_CREATED)
async def apply_host(
    tag: str,
    payload: HostApply,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> HostOut:
    tenant_id = require_tenant_id()
    blocked = rejection_detail(payload.statement)
    if blocked is not None:
        raise HTTPException(status_code=422, detail=blocked)
    existing = (
        await db.execute(
            select(TopicHost).where(
                TopicHost.tenant_id == tenant_id,
                TopicHost.tag == tag,
                TopicHost.status.in_(("pending", "approved")),
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(status_code=409, detail="这个话题已有主持人或待审核申请")
    row = TopicHost(
        tenant_id=tenant_id,
        tag=tag,
        user_id=current_user.id,
        statement=payload.statement.strip(),
        status="pending",
        created_at=utcnow(),
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return HostOut(
        id=row.id,
        tag=tag,
        status=row.status,
        intro=row.intro,
        host_name=current_user.display_name or current_user.username,
        host_username=current_user.username,
        statement=row.statement,
        created_at=row.created_at,
    )


@router.put("/{tag}/intro", response_model=HostOut)
async def update_intro(
    tag: str,
    payload: HostIntro,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> HostOut:
    tenant_id = require_tenant_id()
    row = (
        await db.execute(
            select(TopicHost).where(
                TopicHost.tenant_id == tenant_id,
                TopicHost.tag == tag,
                TopicHost.status == "approved",
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="这个话题还没有主持人")
    if row.user_id != current_user.id and not current_user.is_admin:
        raise HTTPException(status_code=403, detail="只有话题主持人或站务可以编辑简介")
    blocked = rejection_detail(payload.intro)
    if blocked is not None:
        raise HTTPException(status_code=422, detail=blocked)
    row.intro = payload.intro.strip()
    await db.commit()
    await db.refresh(row)
    host = (await db.execute(select(User).where(User.id == row.user_id))).scalar_one_or_none()
    return HostOut(
        id=row.id,
        tag=tag,
        status=row.status,
        intro=row.intro,
        host_name=(host.display_name or host.username) if host else None,
        host_username=host.username if host else None,
        created_at=row.created_at,
    )


@router.get("/admin/list", response_model=list[HostOut])
async def admin_list(
    status_filter: str = "pending",
    _admin: User = Depends(require_chief_editor),
    db: AsyncSession = Depends(get_db),
) -> list[HostOut]:
    tenant_id = require_tenant_id()
    stmt = select(TopicHost).where(TopicHost.tenant_id == tenant_id)
    if status_filter in ("pending", "approved", "rejected"):
        stmt = stmt.where(TopicHost.status == status_filter)
    rows = (await db.execute(stmt.order_by(TopicHost.created_at.desc()).limit(100))).scalars().all()
    names = {}
    ids = {r.user_id for r in rows}
    if ids:
        names = {
            u.id: (u.display_name or u.username)
            for u in (await db.execute(select(User).where(User.id.in_(ids)))).scalars().all()
        }
    return [
        HostOut(
            id=r.id,
            tag=r.tag,
            status=r.status,
            intro=r.intro,
            host_name=names.get(r.user_id),
            statement=r.statement,
            created_at=r.created_at,
        )
        for r in rows
    ]


@router.post("/admin/{host_id}/review", response_model=HostOut)
async def review_host(
    host_id: int,
    decision: str,
    note: str | None = None,
    admin: User = Depends(require_chief_editor),
    db: AsyncSession = Depends(get_db),
) -> HostOut:
    tenant_id = require_tenant_id()
    if decision not in ("approve", "reject"):
        raise HTTPException(status_code=422, detail="decision 只能是 approve 或 reject")
    row = (
        await db.execute(
            select(TopicHost).where(TopicHost.id == host_id, TopicHost.tenant_id == tenant_id)
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="申请不存在")
    if row.status != "pending":
        raise HTTPException(status_code=409, detail="该申请已处理")
    row.status = "approved" if decision == "approve" else "rejected"
    row.reviewer_id = admin.id
    row.review_note = (note or "")[:300] or None
    row.reviewed_at = utcnow()
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=admin.id,
            action=f"topic_host.{decision}",
            target_type="topic_host",
            target_id=str(row.id),
            payload={"tag": row.tag, "user_id": row.user_id, "note": note},
        )
    )
    from app.domain.notifications import services as notifications

    await notifications.create(
        db,
        tenant_id=tenant_id,
        user_id=row.user_id,
        type_="topic_host.decision",
        title=f"话题主持人申请：{'已通过' if decision == 'approve' else '未通过'}（{row.tag}）",
        body=(note or "")[:240] or None,
        related_type="tag",
        related_id=row.tag,
    )
    await db.commit()
    await db.refresh(row)
    return HostOut(
        id=row.id,
        tag=row.tag,
        status=row.status,
        intro=row.intro,
        statement=row.statement,
        review_note=row.review_note,
        created_at=row.created_at,
    )
