"""在线书库：站方收录、自托管的整本在线书。

和「作品」不同，这里放的是已经编排成书、能从第一页读到最后一页的长内容；
和读者的个人书单（``reading_lists``）也不同，书库由站方维护，所有人可读。
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, DateTime, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.time import utcnow
from app.models import Base, TenantScopedMixin


class OnlineBook(Base, TenantScopedMixin):
    """一本书的展示信息与阅读入口；正文可以由站内静态书页或外部链接承载。"""

    __tablename__ = "online_books"
    __table_args__ = (
        UniqueConstraint("tenant_id", "slug", name="uq_online_books_tenant_slug"),
        Index("ix_online_books_category", "category"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    slug: Mapped[str] = mapped_column(String(40), nullable=False)
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    subtitle: Mapped[str | None] = mapped_column(String(120), nullable=True)
    author: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    # 自由分类，例如「古籍与文学」「科学史」「工具书」；列表页按实际出现过的分类聚合。
    category: Mapped[str] = mapped_column(String(24), nullable=False, default="文学")
    summary: Mapped[str] = mapped_column(String(360), nullable=False)
    # 段落之间用空行分隔；前端按段落排版。
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    # 一行体量说明，例如「600 条 · 九类 · 60 事年表」。
    meta: Mapped[str | None] = mapped_column(String(120), nullable=True)
    # 每行一条看点，详情页逐条列出。
    highlights: Mapped[str | None] = mapped_column(Text, nullable=True)
    # 书封配色：jade / indigo / vermilion / ochre / ink，由 CSS 书封组件使用。
    accent: Mapped[str] = mapped_column(String(16), nullable=False, default="jade")
    reader_url: Mapped[str] = mapped_column(String(300), nullable=False)
    source_url: Mapped[str | None] = mapped_column(String(300), nullable=True)
    is_featured: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )
