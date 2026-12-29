"""官方工具库：与论坛「资源与工具」板块分开维护的一张表。

板块里是读者提交的讨论（好不好用、替代方案、踩了什么坑），这里放站点
自己认账的推荐：一条一个用途，写清代价。两者不混：读者推荐可能今天就被
作者下线，官方条目由运营负责，改一次就是一次承诺。
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.time import utcnow
from app.models import Base, TenantScopedMixin


class ToolboxItem(Base, TenantScopedMixin):
    """工具库条目。``caveat`` 是必填的：不写代价的推荐不算推荐。"""

    __tablename__ = "toolbox_items"
    __table_args__ = (
        UniqueConstraint("tenant_id", "slug", name="uq_toolbox_items_tenant_slug"),
        Index("ix_toolbox_items_category", "category"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    slug: Mapped[str] = mapped_column(String(40), nullable=False)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    url: Mapped[str] = mapped_column(String(300), nullable=False)
    # finder / tool / ai / office / nav / practice / data / course / free / client；
    # 前端按这个分组，free 单列合法免费资源。
    category: Mapped[str] = mapped_column(String(16), nullable=False, default="tool")
    summary: Mapped[str] = mapped_column(String(200), nullable=False)
    caveat: Mapped[str] = mapped_column(String(200), nullable=False)
    tags: Mapped[str | None] = mapped_column(String(120), nullable=True)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )


class ToolboxItemUse(Base, TenantScopedMixin):
    """「我用了」的一次记录。

    只用来去重和计数，不存任何个人数据：``actor_key`` 登录时是
    ``u:<user_id>``，匿名时是 ``g:<访客短码>``。同一个人同一条目只算一次，
    所以这个数字是「有多少人真去用了」，不是点击次数。
    """

    __tablename__ = "toolbox_item_uses"
    __table_args__ = (
        UniqueConstraint("tenant_id", "item_id", "actor_key", name="uq_toolbox_item_use_actor"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    item_id: Mapped[int] = mapped_column(
        ForeignKey("toolbox_items.id", ondelete="CASCADE"), nullable=False, index=True
    )
    actor_key: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
