"""每日发布限额：新人基础值 + 活跃等级加成 + 后台可调。

基础值（新人 Level 1）：提问 5、回答 20、短动态 10、帖子 5、评论 50。
每升 1 级各项 +20%，封顶为新人 5 倍（Level 10 达到 2.8 倍后再由上限兜底，
当前按 min(5, 1 + 0.2 * (level - 1)) 计算）。
后台可在 tenants.settings["daily_quota_base"] 覆盖任一项基础值。
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Literal
from uuid import UUID

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import DomainBlockedError
from app.domain.comments.models import Comment
from app.domain.forum.models import ForumReply, ForumTopic
from app.domain.gamification.activity import level_for_xp
from app.domain.thoughts.models import Thought
from app.models import Tenant, User

QuotaAction = Literal["question", "answer", "thought", "topic", "comment"]

BASE_QUOTAS: dict[str, int] = {
    "question": 5,
    "answer": 20,
    "thought": 10,
    "topic": 5,
    "comment": 50,
}

QUOTA_LABELS: dict[str, str] = {
    "question": "提问",
    "answer": "回答",
    "thought": "短动态",
    "topic": "帖子",
    "comment": "评论",
}

MAX_LEVEL_MULTIPLIER = 5.0


def level_multiplier(level: int) -> float:
    return min(MAX_LEVEL_MULTIPLIER, 1.0 + 0.2 * (max(1, int(level or 1)) - 1))


async def quota_base(db: AsyncSession, tenant_id: UUID) -> dict[str, int]:
    tenant = (await db.execute(select(Tenant).where(Tenant.id == tenant_id))).scalar_one_or_none()
    base = dict(BASE_QUOTAS)
    if tenant is not None and isinstance(tenant.settings, dict):
        override = tenant.settings.get("daily_quota_base")
        if isinstance(override, dict):
            for key in base:
                try:
                    value = int(override.get(key, base[key]))
                except (TypeError, ValueError):
                    continue
                if 1 <= value <= 1000:
                    base[key] = value
    return base


async def quota_limit(db: AsyncSession, user: User, action: str) -> int:
    base = (await quota_base(db, user.tenant_id)).get(action, 0)
    if base <= 0:
        return 0
    level = level_for_xp(int(user.xp or 0))
    return max(1, round(base * level_multiplier(level)))


async def _today_count(db: AsyncSession, user: User, action: str, day_start: datetime) -> int:
    tenant_id = user.tenant_id
    if action in ("question", "topic"):
        kind = "question" if action == "question" else "discussion"
        return int(
            (
                await db.execute(
                    select(func.count(ForumTopic.id)).where(
                        ForumTopic.tenant_id == tenant_id,
                        ForumTopic.author_id == user.id,
                        ForumTopic.kind == kind,
                        ForumTopic.deleted_at.is_(None),
                        ForumTopic.created_at >= day_start,
                    )
                )
            ).scalar_one()
        )
    if action == "answer":
        return int(
            (
                await db.execute(
                    select(func.count(ForumReply.id))
                    .join(ForumTopic, ForumTopic.id == ForumReply.topic_id)
                    .where(
                        ForumReply.tenant_id == tenant_id,
                        ForumReply.author_id == user.id,
                        ForumReply.parent_id.is_(None),
                        ForumReply.deleted_at.is_(None),
                        ForumReply.created_at >= day_start,
                        ForumTopic.kind == "question",
                    )
                )
            ).scalar_one()
        )
    if action == "thought":
        return int(
            (
                await db.execute(
                    select(func.count(Thought.id)).where(
                        Thought.tenant_id == tenant_id,
                        Thought.author_id == user.id,
                        Thought.deleted_at.is_(None),
                        Thought.created_at >= day_start,
                    )
                )
            ).scalar_one()
        )
    if action == "comment":
        return int(
            (
                await db.execute(
                    select(func.count(Comment.id)).where(
                        Comment.tenant_id == tenant_id,
                        Comment.user_id == user.id,
                        Comment.created_at >= day_start,
                    )
                )
            ).scalar_one()
        )
    return 0


async def enforce_daily_quota(db: AsyncSession, user: User, action: QuotaAction) -> None:
    """超限时抛 429，文案明确写出今日上限与升级提示。"""
    day_start = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    limit = await quota_limit(db, user, action)
    # 限流处罚：每天最多发 1 条（按动作分别计算），到期或撤销后自动恢复。
    from app.domain.community_ops.models import UserSanction

    now = datetime.now(UTC)
    limited = (
        await db.execute(
            select(UserSanction.id)
            .where(
                UserSanction.tenant_id == user.tenant_id,
                UserSanction.user_id == user.id,
                UserSanction.kind == "limit",
                UserSanction.revoked_at.is_(None),
                or_(UserSanction.expires_at.is_(None), UserSanction.expires_at > now),
            )
            .limit(1)
        )
    ).scalar_one_or_none()
    if limited is not None:
        limit = min(limit, 1)
    used = await _today_count(db, user, action, day_start)
    if used >= limit:
        label = QUOTA_LABELS.get(action, action)
        raise DomainBlockedError(
            429,
            (
                f"今日{label}已达上限（{limit} 条）。明天再来，或先去写长文；"
                "参与社区提升活跃等级后每日额度会更高。"
            ),
        )


__all__ = [
    "BASE_QUOTAS",
    "QUOTA_LABELS",
    "enforce_daily_quota",
    "level_multiplier",
    "quota_base",
    "quota_limit",
]
