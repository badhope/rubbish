"""News published by the editorial desk, separate from first-visit announcements."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import (
    Boolean,
    DateTime,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.time import utcnow
from app.models import Base, TenantKeyMixin


class NewsStory(Base, TenantKeyMixin):
    __tablename__ = "news_stories"
    __table_args__ = (
        UniqueConstraint("tenant_id", "slug", name="uq_news_stories_tenant_slug"),
        Index("ix_news_stories_order", "tenant_id", "position", "id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    slug: Mapped[str] = mapped_column(String(64))
    destination: Mapped[str | None] = mapped_column(String(24))
    headline: Mapped[str] = mapped_column(String(48))
    headline_en: Mapped[str] = mapped_column(String(90), default="")
    dek: Mapped[str] = mapped_column(String(90), default="")
    dek_en: Mapped[str] = mapped_column(String(160), default="")
    body: Mapped[str] = mapped_column(Text, default="", deferred=True)
    body_en: Mapped[str] = mapped_column(Text, default="", deferred=True)
    source_url: Mapped[str] = mapped_column(String(500), default="")
    source_label: Mapped[str] = mapped_column(String(120), default="")
    # A bundled asset path, an image MIME type, or empty for an unfinished draft.
    cover_ref: Mapped[str] = mapped_column(String(64), default="")
    cover_alt: Mapped[str] = mapped_column(String(160), default="")
    cover_bytes: Mapped[bytes | None] = mapped_column(LargeBinary, deferred=True)
    byline: Mapped[str] = mapped_column(String(100))
    is_sample: Mapped[bool] = mapped_column(Boolean, default=False)
    position: Mapped[int] = mapped_column(Integer)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    revision: Mapped[int] = mapped_column(Integer, default=1)

    __mapper_args__ = {"version_id_col": revision}  # noqa: RUF012 - SQLAlchemy mapper configuration
