"""Future Outlook editorial posts: 每日科研五条 issues and ordinary articles."""

from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import (
    Date,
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
from app.models import Base, JSONBVariant, TenantKeyMixin


class PerspectivePost(Base, TenantKeyMixin):
    __tablename__ = "perspective_posts"
    __table_args__ = (
        UniqueConstraint("tenant_id", "slug", name="uq_perspective_posts_tenant_slug"),
        UniqueConstraint("tenant_id", "kind", "issue_date", name="uq_perspective_posts_issue_date"),
        Index(
            "ix_perspective_posts_public_daily",
            "tenant_id",
            "kind",
            "status",
            "issue_date",
        ),
        Index(
            "ix_perspective_posts_public_articles",
            "tenant_id",
            "kind",
            "status",
            "published_at",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    kind: Mapped[str] = mapped_column(String(16))
    slug: Mapped[str] = mapped_column(String(160))
    issue_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    # Working draft — public readers only ever see ``published_payload``.
    title: Mapped[str] = mapped_column(String(200), default="")
    summary: Mapped[str] = mapped_column(String(600), default="")
    body: Mapped[str] = mapped_column(Text, default="")
    items: Mapped[list[dict[str, str]]] = mapped_column(JSONBVariant, default=list)
    status: Mapped[str] = mapped_column(String(16), default="draft")
    published_payload: Mapped[dict[str, object] | None] = mapped_column(JSONBVariant, nullable=True)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    revision: Mapped[int] = mapped_column(Integer, default=1)

    __mapper_args__ = {"version_id_col": revision}  # noqa: RUF012 - SQLAlchemy mapper configuration


class PerspectivePostRevision(Base, TenantKeyMixin):
    __tablename__ = "perspective_post_revisions"
    __table_args__ = (
        Index("ix_perspective_revisions_post", "tenant_id", "post_id", "id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    post_id: Mapped[int] = mapped_column(ForeignKey("perspective_posts.id", ondelete="CASCADE"))
    revision: Mapped[int] = mapped_column(Integer)
    action: Mapped[str] = mapped_column(String(24))
    payload: Mapped[dict[str, object]] = mapped_column(JSONBVariant)
    actor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
