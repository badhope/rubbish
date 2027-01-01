"""Persistent inquiry records and their moderation history."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.time import utcnow
from app.models import Base, TenantKeyMixin


class Inquiry(Base, TenantKeyMixin):
    __tablename__ = "inquiries"
    __table_args__ = (
        Index("ix_inquiries_feed", "tenant_id", "state", "published_at", "id"),
        Index("ix_inquiries_resource", "tenant_id", "resource_id"),
        Index("ix_inquiries_owner", "tenant_id", "user_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    resource_id: Mapped[int | None] = mapped_column(ForeignKey("resources.id", ondelete="CASCADE"))
    # Only bibliographic fields, never private contact details or original files.
    paper: Mapped[dict[str, str | int]] = mapped_column(JSON)
    search_text: Mapped[str] = mapped_column(Text)
    headline: Mapped[str] = mapped_column(String(300))
    observation: Mapped[str] = mapped_column(Text)
    location: Mapped[str] = mapped_column(String(300))
    evidence: Mapped[list[str]] = mapped_column(JSON)
    origin: Mapped[str] = mapped_column(String(16))
    report_source: Mapped[str] = mapped_column(String(300), default="")
    standing: Mapped[str] = mapped_column(String(20))
    standing_source: Mapped[str] = mapped_column(String(300), default="")
    # Independent from standing_source: a retraction is not a misconduct finding.
    retraction_reason: Mapped[str] = mapped_column(Text, default="")
    state: Mapped[str] = mapped_column(String(16), default="pending")
    reason: Mapped[str] = mapped_column(String(500), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revision: Mapped[int] = mapped_column(Integer, default=1)
    __mapper_args__ = {"version_id_col": revision}  # noqa: RUF012 - SQLAlchemy mapper configuration


class InquiryEntry(Base, TenantKeyMixin):
    __tablename__ = "inquiry_entries"
    __table_args__ = (
        Index("ix_inquiry_entries_thread", "tenant_id", "inquiry_id", "state"),
        Index("ix_inquiry_entries_queue", "tenant_id", "state", "id"),
        Index("ix_inquiry_entries_owner", "tenant_id", "user_id"),
        UniqueConstraint("tenant_id", "inquiry_id", "signal_user_id", name="uq_inquiry_signal"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    inquiry_id: Mapped[int] = mapped_column(ForeignKey("inquiries.id", ondelete="CASCADE"))
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    # A single active check OR report per account. Other entries get NULL.
    signal_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    kind: Mapped[str] = mapped_column(String(16))
    body: Mapped[str] = mapped_column(Text)
    note: Mapped[str] = mapped_column(Text, default="")
    previous: Mapped[str] = mapped_column(Text, default="")
    role: Mapped[str] = mapped_column(String(16), default="reader")
    state: Mapped[str] = mapped_column(String(16), default="pending")
    reason: Mapped[str] = mapped_column(String(500), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    revision: Mapped[int] = mapped_column(Integer, default=1)
    __mapper_args__ = {"version_id_col": revision}  # noqa: RUF012 - SQLAlchemy mapper configuration
