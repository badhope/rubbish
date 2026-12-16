"""短动态（想法）—— 200 字以内、最多 3 张图的轻量分享。

- ``thoughts``        一句话或一小段想法，可带图
- ``thought_likes``   赞同（每人每条一次）
- ``thought_replies`` 评论（≤500 字）
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import (
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.time import utcnow
from app.models import Base, JSONBVariant, TenantScopedMixin


class Thought(Base, TenantScopedMixin):
    __tablename__ = "thoughts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    author_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    body: Mapped[str] = mapped_column(Text, nullable=False)
    images: Mapped[list[str] | None] = mapped_column(JSONBVariant, nullable=True)
    like_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    reply_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        Index("ix_thoughts_tenant_created", "tenant_id", "created_at"),
        Index("ix_thoughts_tenant_author", "tenant_id", "author_id"),
    )


class ThoughtLike(Base, TenantScopedMixin):
    __tablename__ = "thought_likes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    thought_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("thoughts.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    __table_args__ = (
        UniqueConstraint("tenant_id", "thought_id", "user_id", name="uq_thought_like_once"),
    )


class ThoughtReply(Base, TenantScopedMixin):
    __tablename__ = "thought_replies"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    thought_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("thoughts.id", ondelete="CASCADE"), nullable=False, index=True
    )
    author_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    body: Mapped[str] = mapped_column(String(500), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (Index("ix_thought_replies_thought_created", "thought_id", "created_at"),)
