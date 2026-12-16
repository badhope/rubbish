"""SQLAlchemy models for the comments module.

``comments`` — reader comments on published resources. Tenant-scoped
with RLS (migration 007). The user FK points at the core ``users``
table; the resource FK at the catalog ``resources`` table — both
inherit from the shared core ``Base`` so cross-module FKs resolve
without metadata gymnastics.

审核状态机（2026-11-07）：
    * ``status`` ∈ {pending, published, rejected}，新评论写入 pending；
    * 历史行默认 published（迁移 DDL 兜底）；
    * 前台 list 过滤 rejected（事后审核：pending 仍可见，被拒才下架）；
    * editor 及以上可在 ``/api/admin/comments`` 改判，留 moderated_by /
      moderated_at / moderation_note 审计痕迹。
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from sqlalchemy import DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.time import utcnow
from app.models import Base, TenantScopedMixin

CommentStatus = Literal["pending", "published", "rejected"]
CommentKind = Literal["note", "question", "supplement", "challenge"]


class Comment(Base, TenantScopedMixin):
    """A reader comment on a published resource.

    Deletion policy: hard delete (owner or admin), never edited —
    the timeline stays honest; audit log keeps the moderation trail.
    """

    __tablename__ = "comments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    resource_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("resources.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    body: Mapped[str] = mapped_column(Text, nullable=False)
    # 读者回应类型：提问 / 补充 / 反对；历史行与普通留言为 note。
    kind: Mapped[str] = mapped_column(
        String(16), nullable=False, default="note", server_default="note"
    )
    # 回复目标（一层楼）。2026-12-05：原来「不回帖、不盖楼」，结果所有追问
    # 都只能平铺在同一个列表里，谁在回谁看不出来。现在允许一层父子关系：
    # 顶层评论的 parent_id 为空，回复只能挂在顶层评论上（不允许无限盖楼，
    # 也不允许挂在另一条回复上），渲染与分页都还在可控范围。
    parent_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("comments.id", ondelete="CASCADE"), nullable=True, index=True
    )
    # 作者（或站务）对这条回应的一次性公开回答。
    author_response: Mapped[str | None] = mapped_column(Text, nullable=True)
    author_responded_by: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    author_responded_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
    # 作品作者/站务置顶一条读者回应（迁移 147）。
    pinned_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # --- 审核状态机（migration 20261107_comment_moderation） ---------------
    status: Mapped[str] = mapped_column(
        String(16), nullable=False, default="published", server_default="published"
    )
    moderated_by: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    moderated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    moderation_note: Mapped[str | None] = mapped_column(Text, nullable=True)

    __table_args__ = (
        Index("ix_comments_tenant_resource_created", "tenant_id", "resource_id", created_at.desc()),
        # 后台待审列表主查询：WHERE tenant_id=? AND status=? ORDER BY created_at DESC
        Index("ix_comments_tenant_status_created", "tenant_id", "status", created_at.desc()),
    )
