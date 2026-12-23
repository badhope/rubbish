"""处罚生效检查。"""

from __future__ import annotations

from typing import Any

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.time import utcnow
from app.domain.community_ops.models import UserSanction


async def assert_can_post(db: AsyncSession, tenant_id: Any, user_id: int | None) -> None:
    if user_id is None:
        return
    now = utcnow()
    active = (
        UserSanction.tenant_id == tenant_id,
        UserSanction.user_id == user_id,
        UserSanction.revoked_at.is_(None),
        or_(UserSanction.expires_at.is_(None), UserSanction.expires_at > now),
    )
    row = (
        await db.execute(
            select(UserSanction).where(*active, UserSanction.kind.in_(("mute", "ban"))).limit(1)
        )
    ).scalar_one_or_none()
    if row is not None:
        from app.core.errors import DomainBlockedError

        raise DomainBlockedError(
            403, "你当前处于禁言/封禁状态，可以浏览和申诉，暂时不能发帖、回答或私信"
        )
    warn = (
        await db.execute(
            select(UserSanction)
            .where(*active, UserSanction.kind == "warn", UserSanction.acknowledged_at.is_(None))
            .limit(1)
        )
    ).scalar_one_or_none()
    if warn is not None:
        from app.core.errors import DomainBlockedError

        raise DomainBlockedError(
            403, "你有一条站内警告尚未确认，请先在弹窗中阅读并点击「我已知晓」后再发布"
        )
