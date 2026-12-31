"""Notification API routes — per-user in-app notification stream.

All endpoints require authentication; every user sees only their own
notifications. Read state is per-user and per-notification — there is no
shared stream.

Endpoints:
  GET   /notifications                — list (paginated, newest first; ?type= / ?category=)
  GET   /notifications/unread-count    — unread count
  PATCH /notifications/read-all        — mark all unread as read
  PATCH /notifications/{id}/read       — mark one as read
  DELETE /notifications/{id}           — delete one

Category mapping (``?category=``):
  review      -> 互评邀请/回应/提交/裁决与补审通知
  submission  -> 投稿处理、初筛、返修与撤稿结果
  claim       -> 认领申请与认领结果
  feedback    -> 站内反馈进展
  community   -> 评论/回帖/回答互动
  mention     -> @ 提及
  system      -> 系统、申诉、处罚、发布与公开通知
  assigned / reminder / decision -> 旧版工作台聚合筛选，保留兼容
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import desc, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_tenant_id
from app.core.db import get_db, paginate
from app.domain.notifications.models import Notification
from app.interfaces.http.notifications.schemas import (
    MessageResponse,
    NotificationListResponse,
    NotificationResponse,
    ReadAllResponse,
    UnreadCountResponse,
)
from app.models import User

router = APIRouter(prefix="/notifications", tags=["notifications"])

DEFAULT_PAGE_SIZE = 20
MAX_PAGE_SIZE = 100

# 工作台四类事件的聚合筛选（前端 tab：催审/裁决/认领结果）。
_REVIEW_TYPES: tuple[str, ...] = (
    "review.invited",
    "review.reminder",
    "review.accepted",
    "review.submitted",
    "review.declined",
    "review.interest",
    "review.adjudicator_invited",
    "review.assignment_cancelled",
    "review.rework_needs_assignment",
    "review.rework_requested",
)

_SUBMISSION_TYPES: tuple[str, ...] = (
    "submission.decision",
    "submission.resubmitted",
    "submission.rework_requested",
    "submission.triage_rework",
    "submission.triage_materials",
    "submission.triage_rejected",
    "submission.triage_review",
    "submission.triage_overdue",
    "submission.withdrawn",
    "submission.file_infected",
)

_PUBLICATION_TYPES: tuple[str, ...] = tuple(
    f"publication.{audience}_{event}"
    for audience in ("author", "follower")
    for event in ("published", "correction", "retraction", "byline")
)

_CATEGORY_TYPES: dict[str, tuple[str, ...]] = {
    # 旧版工作台聚合筛选；保留兼容，别让已写进 API 文档的分类变成 500。
    "assigned": ("review.invited", "review.adjudicator_invited"),
    "reminder": ("review.reminder",),
    "decision": _SUBMISSION_TYPES,
    # 新分组：通知页按工作流分开，不再全部倒进「全部」。
    "review": _REVIEW_TYPES,
    "submission": _SUBMISSION_TYPES,
    "claim": ("claim.created", "claim.decision"),
    "feedback": ("site.feedback",),
    "community": (
        "comment.new",
        "comment.response",
        "forum.reply",
        "forum.reaction",
        "forum.answer_accepted",
        "forum.answer_invite",
        "forum.project_feedback_accepted",
        "forum.question_merged",
        "forum.report_result",
        "dm.message",
    ),
    # @提及单独一类：被点名和被「有人回复本帖」是两种不同的注意力请求。
    "mention": ("forum.mention",),
    "system": (
        "system",
        "gamification.role_application",
        "series.update",
        "forum.moderation",
        "forum.moderation_sla",
        "appeal.created",
        "appeal.decision",
        "sanction.created",
        "collection_application.decision",
        "topic_host.decision",
        "release.scheduled_failed",
        *_PUBLICATION_TYPES,
    ),
}


_UI_CATEGORIES: tuple[str, ...] = (
    "review",
    "mention",
    "submission",
    "claim",
    "feedback",
    "community",
    "system",
)


def _tenant_filter(user: User) -> tuple[UUID, int]:
    """Resolve (tenant_id, user_id) for scoping queries.

    tenant_id 是 RLS 作用域的必需条件；缺上下文即请求非法（400），
    语义与 require_tenant_id() 一致，直接复用而不是各写一遍。
    """
    return require_tenant_id(), user.id


@router.get("", response_model=NotificationListResponse)
async def list_notifications(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    type: str | None = Query(default=None, description="精确 type 过滤"),
    unread: bool | None = Query(
        default=None,
        description="true 只看未读；false 只看已读；不传则全部",
    ),
    category: str | None = Query(
        default=None,
        pattern=r"^(assigned|reminder|decision|claim|review|submission|feedback|community|mention|system)$",
        description="聚合分类：互评/发布/认领/反馈/系统",
    ),
    q: str | None = Query(
        default=None,
        max_length=100,
        description="按标题或正文关键词搜索（大小写不敏感）",
    ),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> NotificationListResponse:
    """List the current user's notifications, newest first."""
    tenant_id, user_id = _tenant_filter(current_user)
    base = select(Notification).where(
        Notification.tenant_id == tenant_id,
        Notification.user_id == user_id,
    )
    if type is not None:
        base = base.where(Notification.type == type)
    if category is not None:
        base = base.where(Notification.type.in_(_CATEGORY_TYPES[category]))
    if unread is not None:
        # 处理消息时最常问的不是「有哪些」，而是「还有哪些没看」——分页里混着
        # 已读会把待处理项挤到第二页。false 是另一个方向的筛选，一并给。
        base = base.where(Notification.is_read.is_(not unread))
    keyword = (q or "").strip()
    if keyword:
        # 消息多起来以后只能一页页翻太费劲：标题和正文都支持关键词检索。
        base = base.where(
            or_(
                Notification.title.icontains(keyword, autoescape=True),
                Notification.body.icontains(keyword, autoescape=True),
            )
        )
    rows, meta = await paginate(
        db,
        base,
        page=page,
        page_size=page_size,
        # id 决胜（desc）：同 tick 插入的行 created_at 相同，asc 会把先插入的
        # 排到「最新在前」列表的最前 —— 与语义相反（test_notifications 抓到过）。
        order_by=(desc(Notification.created_at), Notification.id.desc()),
    )
    return NotificationListResponse(
        data=[NotificationResponse.model_validate(r) for r in rows],
        meta=meta,
    )


@router.get("/unread-count", response_model=UnreadCountResponse)
async def unread_count(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> UnreadCountResponse:
    """Count the current user's unread notifications."""
    tenant_id, user_id = _tenant_filter(current_user)
    rows = (
        await db.execute(
            select(Notification.type, func.count())
            .select_from(Notification)
            .where(
                Notification.tenant_id == tenant_id,
                Notification.user_id == user_id,
                Notification.is_read.is_(False),
            )
            .group_by(Notification.type)
        )
    ).all()
    by_category = {category: 0 for category in _UI_CATEGORIES}
    for notification_type, count in rows:
        for category in _UI_CATEGORIES:
            if notification_type in _CATEGORY_TYPES[category]:
                by_category[category] += int(count)
    return UnreadCountResponse(
        unread=sum(int(count) for _, count in rows),
        by_category=by_category,
    )


@router.patch("/read-all", response_model=ReadAllResponse)
async def mark_all_read(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReadAllResponse:
    """Mark every unread notification of the current user as read."""
    tenant_id, user_id = _tenant_filter(current_user)
    result: Any = await db.execute(
        update(Notification)
        .where(
            Notification.tenant_id == tenant_id,
            Notification.user_id == user_id,
            Notification.is_read.is_(False),
        )
        .values(is_read=True)
    )
    await db.commit()
    return ReadAllResponse(updated=result.rowcount or 0)


@router.patch("/{notification_id}/read", response_model=NotificationResponse)
async def mark_read(
    notification_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> NotificationResponse:
    """Mark one notification as read (must belong to the current user)."""
    tenant_id, user_id = _tenant_filter(current_user)
    entry = (
        await db.execute(
            select(Notification).where(
                Notification.tenant_id == tenant_id,
                Notification.id == notification_id,
                Notification.user_id == user_id,
            )
        )
    ).scalar_one_or_none()
    if entry is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Notification not found",
        )
    entry.is_read = True
    await db.commit()
    await db.refresh(entry)
    return NotificationResponse.model_validate(entry)


@router.delete(
    "/{notification_id}",
    response_model=MessageResponse,
    status_code=status.HTTP_200_OK,
)
async def delete_notification(
    notification_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    """Delete one notification (must belong to the current user)."""
    tenant_id, user_id = _tenant_filter(current_user)
    entry = (
        await db.execute(
            select(Notification).where(
                Notification.tenant_id == tenant_id,
                Notification.id == notification_id,
                Notification.user_id == user_id,
            )
        )
    ).scalar_one_or_none()
    if entry is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Notification not found",
        )
    await db.delete(entry)
    await db.commit()
    return MessageResponse(message="Notification deleted")
