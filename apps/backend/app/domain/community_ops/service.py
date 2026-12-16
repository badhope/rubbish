"""处罚生效检查。"""
from __future__ import annotations
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.time import utcnow
from app.domain.community_ops.models import UserSanction


async def assert_can_post(db: AsyncSession, tenant_id, user_id: int | None) -> None:
    if user_id is None:
        return
    now = utcnow()
    row = (await db.execute(select(UserSanction).where(
        UserSanction.tenant_id == tenant_id,
        UserSanction.user_id == user_id,
        UserSanction.kind.in_(("mute", "ban")),
        UserSanction.revoked_at.is_(None),
        or_(UserSanction.expires_at.is_(None), UserSanction.expires_at > now),
    ).limit(1))).scalar_one_or_none()
    if row is not None:
        from fastapi import HTTPException
        raise HTTPException(status_code=403, detail="你当前处于禁言/封禁状态，可以浏览和申诉，暂时不能发帖、回答或私信")
