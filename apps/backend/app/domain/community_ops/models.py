"""社区治理与客户端发版。"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.time import utcnow
from app.models import Base, TenantKeyMixin


class UserSanction(Base, TenantKeyMixin):
    __tablename__ = "user_sanctions"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    kind: Mapped[str] = mapped_column(String(16), nullable=False)  # warn / limit / mute / ban
    reason: Mapped[str] = mapped_column(String(500), nullable=False)
    duration_days: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_by: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoke_note: Mapped[str | None] = mapped_column(String(500), nullable=True)
    acknowledged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
    __table_args__ = (
        Index(
            "ix_user_sanctions_tenant_user_active",
            "tenant_id",
            "user_id",
            "revoked_at",
            "expires_at",
        ),
    )


class ClientRelease(Base, TenantKeyMixin):
    __tablename__ = "client_releases"
    __table_args__ = (
        Index("ix_client_releases_tenant_channel", "tenant_id", "channel", "published_at"),
    )
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    channel: Mapped[str] = mapped_column(String(16), nullable=False)  # web/exe/apk/cli/mcp
    version: Mapped[str] = mapped_column(String(40), nullable=False)
    min_supported: Mapped[str | None] = mapped_column(String(40), nullable=True)
    download_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    checksum: Mapped[str | None] = mapped_column(String(128), nullable=True)
    release_notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    force_update: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    published_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
