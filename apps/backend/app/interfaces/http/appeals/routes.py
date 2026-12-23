"""申诉 API：作者提交一次申诉；站务复核（维持/撤销原处理）。"""

from __future__ import annotations

from datetime import timedelta
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_chief_editor, require_tenant_id
from app.core.db import get_db
from app.core.time import utcnow
from app.domain.appeals.models import ModerationAppeal
from app.domain.comments.models import Comment
from app.domain.forum.models import ForumReply, ForumTopic
from app.domain.submission.models import Submission
from app.models import AuditLog, User

router = APIRouter(prefix="/appeals", tags=["appeals"])

TargetType = Literal["topic", "reply", "comment", "submission"]


class AppealCreate(BaseModel):
    target_type: TargetType
    target_id: int = Field(ge=1)
    reason: str = Field(min_length=10, max_length=1000)


class AppealReview(BaseModel):
    decision: Literal["uphold", "overturn"]
    note: str = Field(min_length=2, max_length=500)


class AppealOut(BaseModel):
    id: int
    target_type: str
    target_id: int
    reason: str
    status: str
    decision_note: str | None = None
    created_at: Any
    reviewed_at: Any = None
    username: str | None = None


def _out(a: ModerationAppeal, username: str | None = None) -> AppealOut:
    return AppealOut(
        id=a.id,
        target_type=a.target_type,
        target_id=a.target_id,
        reason=a.reason,
        status=a.status,
        decision_note=a.decision_note,
        created_at=a.created_at,
        reviewed_at=a.reviewed_at,
        username=username,
    )


async def _check_target_removed(
    db: AsyncSession, tenant_id: Any, target_type: str, target_id: int
) -> int | None:
    """内容必须已被处理且在 7 天内。返回内容作者 id，不合规抛 4xx。"""
    row: Any = None
    removed_at = None
    if target_type == "topic":
        row = (
            await db.execute(
                select(ForumTopic).where(
                    ForumTopic.id == target_id, ForumTopic.tenant_id == tenant_id
                )
            )
        ).scalar_one_or_none()
        removed_at = row.deleted_at if row else None
    elif target_type == "reply":
        row = (
            await db.execute(
                select(ForumReply).where(
                    ForumReply.id == target_id, ForumReply.tenant_id == tenant_id
                )
            )
        ).scalar_one_or_none()
        removed_at = row.deleted_at if row else None
    elif target_type == "comment":
        row = (
            await db.execute(
                select(Comment).where(Comment.id == target_id, Comment.tenant_id == tenant_id)
            )
        ).scalar_one_or_none()
        removed_at = row.moderated_at if (row and row.status == "rejected") else None
    else:
        row = (
            await db.execute(
                select(Submission).where(
                    Submission.id == target_id, Submission.tenant_id == tenant_id
                )
            )
        ).scalar_one_or_none()
        removed_at = row.reviewed_at if (row and row.status in ("rejected", "withdrawn")) else None
    if row is None:
        raise HTTPException(status_code=404, detail="内容不存在")
    if removed_at is None:
        raise HTTPException(status_code=400, detail="这条内容没有被处理，无需申诉")
    if removed_at.tzinfo is None:
        removed_at = removed_at.replace(tzinfo=utcnow().tzinfo)
    if utcnow() - removed_at > timedelta(days=7):
        raise HTTPException(status_code=400, detail="申诉期限已过（处理之日起 7 天内）")
    owner_id = (
        getattr(row, "author_id", None)
        if target_type in ("topic", "reply")
        else getattr(row, "user_id", getattr(row, "submitted_by", None))
    )
    return owner_id


@router.post("", response_model=AppealOut, status_code=status.HTTP_201_CREATED)
async def create_appeal(
    payload: AppealCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AppealOut:
    tenant_id = require_tenant_id()
    owner_id = await _check_target_removed(db, tenant_id, payload.target_type, payload.target_id)
    if owner_id != current_user.id and not current_user.is_admin:
        raise HTTPException(status_code=403, detail="只能对自己的内容发起申诉")
    existing = (
        await db.execute(
            select(ModerationAppeal).where(
                ModerationAppeal.tenant_id == tenant_id,
                ModerationAppeal.target_type == payload.target_type,
                ModerationAppeal.target_id == payload.target_id,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(
            status_code=409, detail="该内容已经提交过申诉，每个处理结果只能申诉一次"
        )
    appeal = ModerationAppeal(
        tenant_id=tenant_id,
        user_id=current_user.id,
        target_type=payload.target_type,
        target_id=payload.target_id,
        reason=payload.reason.strip(),
        status="pending",
        created_at=utcnow(),
    )
    db.add(appeal)
    await db.commit()
    await db.refresh(appeal)
    return _out(appeal, current_user.username)


@router.get("/me", response_model=list[AppealOut])
async def my_appeals(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[AppealOut]:
    tenant_id = require_tenant_id()
    rows = (
        (
            await db.execute(
                select(ModerationAppeal)
                .where(
                    ModerationAppeal.tenant_id == tenant_id,
                    ModerationAppeal.user_id == current_user.id,
                )
                .order_by(ModerationAppeal.created_at.desc())
                .limit(50)
            )
        )
        .scalars()
        .all()
    )
    return [_out(a, current_user.username) for a in rows]


@router.get("/admin/list", response_model=list[AppealOut])
async def admin_list(
    status_filter: str = Query(default="pending", alias="status"),
    _admin: User = Depends(require_chief_editor),
    db: AsyncSession = Depends(get_db),
) -> list[AppealOut]:
    tenant_id = require_tenant_id()
    stmt = select(ModerationAppeal).where(ModerationAppeal.tenant_id == tenant_id)
    if status_filter in ("pending", "upheld", "overturned"):
        stmt = stmt.where(ModerationAppeal.status == status_filter)
    rows = (
        (await db.execute(stmt.order_by(ModerationAppeal.created_at.desc()).limit(100)))
        .scalars()
        .all()
    )
    names = {}
    ids = {a.user_id for a in rows}
    if ids:
        names = {
            u.id: u.username
            for u in (await db.execute(select(User).where(User.id.in_(ids)))).scalars().all()
        }
    return [_out(a, names.get(a.user_id)) for a in rows]


@router.post("/admin/{appeal_id}/review", response_model=AppealOut)
async def review_appeal(
    appeal_id: int,
    payload: AppealReview,
    admin: User = Depends(require_chief_editor),
    db: AsyncSession = Depends(get_db),
) -> AppealOut:
    tenant_id = require_tenant_id()
    appeal = (
        await db.execute(
            select(ModerationAppeal).where(
                ModerationAppeal.id == appeal_id, ModerationAppeal.tenant_id == tenant_id
            )
        )
    ).scalar_one_or_none()
    if appeal is None:
        raise HTTPException(status_code=404, detail="申诉不存在")
    if appeal.status != "pending":
        raise HTTPException(status_code=409, detail="该申诉已复核")
    # 原判站务不能复核自己的处理：查这条内容的处置审计。
    original = (
        await db.execute(
            select(AuditLog)
            .where(
                AuditLog.tenant_id == tenant_id,
                AuditLog.target_id == str(appeal.target_id),
                AuditLog.action.like("forum.report.%"),
            )
            .order_by(AuditLog.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if original is not None and original.actor_user_id == admin.id:
        raise HTTPException(status_code=403, detail="不能复核自己做出的处理，请由另一位站务复核")
    if appeal.target_type == "sanction":
        from app.domain.community_ops.models import UserSanction

        sanction = (
            await db.execute(
                select(UserSanction).where(
                    UserSanction.id == appeal.target_id, UserSanction.tenant_id == tenant_id
                )
            )
        ).scalar_one_or_none()
        if sanction is not None and sanction.created_by == admin.id:
            raise HTTPException(
                status_code=403, detail="不能复核自己做出的处罚，请由另一位站务复核"
            )
    now = utcnow()
    if payload.decision == "overturn":
        await _restore_target(db, tenant_id, appeal.target_type, appeal.target_id)
        appeal.status = "overturned"
    else:
        appeal.status = "upheld"
    appeal.reviewer_id = admin.id
    appeal.decision_note = payload.note
    appeal.reviewed_at = now
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=admin.id,
            action=f"appeal.{payload.decision}",
            target_type="moderation_appeal",
            target_id=str(appeal.id),
            payload={
                "content_type": appeal.target_type,
                "content_id": appeal.target_id,
                "note": payload.note,
            },
        )
    )
    from app.domain.notifications import services as notifications

    await notifications.create(
        db,
        tenant_id=tenant_id,
        user_id=appeal.user_id,
        type_="appeal.decision",
        title="申诉复核结果："
        + ("已撤销原处理" if payload.decision == "overturn" else "维持原处理"),
        body=payload.note[:300],
    )
    await db.commit()
    await db.refresh(appeal)
    user = (await db.execute(select(User).where(User.id == appeal.user_id))).scalar_one_or_none()
    return _out(appeal, user.username if user else None)


async def _restore_target(
    db: AsyncSession, tenant_id: Any, target_type: str, target_id: int
) -> None:
    row: Any = None
    if target_type == "sanction":
        from app.domain.community_ops.models import UserSanction

        row = (
            await db.execute(
                select(UserSanction).where(
                    UserSanction.id == target_id, UserSanction.tenant_id == tenant_id
                )
            )
        ).scalar_one_or_none()
        if row is not None and row.revoked_at is None:
            row.revoked_at = utcnow()
            row.revoke_note = "申诉撤销"
        return
    if target_type == "topic":
        row = (
            await db.execute(
                select(ForumTopic).where(
                    ForumTopic.id == target_id, ForumTopic.tenant_id == tenant_id
                )
            )
        ).scalar_one_or_none()
        if row is not None:
            row.deleted_at = None
    elif target_type == "reply":
        row = (
            await db.execute(
                select(ForumReply).where(
                    ForumReply.id == target_id, ForumReply.tenant_id == tenant_id
                )
            )
        ).scalar_one_or_none()
        if row is not None:
            row.deleted_at = None
    elif target_type == "comment":
        row = (
            await db.execute(
                select(Comment).where(Comment.id == target_id, Comment.tenant_id == tenant_id)
            )
        ).scalar_one_or_none()
        if row is not None:
            row.status = "published"
    else:
        row = (
            await db.execute(
                select(Submission).where(
                    Submission.id == target_id, Submission.tenant_id == tenant_id
                )
            )
        ).scalar_one_or_none()
        if row is not None and row.status == "rejected":
            row.status = "under_review"
