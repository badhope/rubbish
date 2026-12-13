"""一朵人的社区贡献足迹。

只统计“公开可见、还能点回去”的动作，避免把已删除、待核验或下架内容
算成贡献。五个数字对应读者能理解的最低门槛动作：

- 问过：自己提出的问题；
- 同问：在别人的问题上按过「同问」；
- 认领：在问题上按过「我来写」；
- 补过：在问题下留下以「补一条证据」开头的回答；
- 写过：已经公开的目录作品。

这些数字不是等级，也不换权限；它们只让参与者看见自己走过的路。
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.time import utcnow
from app.domain.catalog.models import Resource
from app.domain.forum.models import ForumReaction, ForumReply, ForumTopic
from app.domain.submission.models import Submission


async def contribution_counts(
    db: AsyncSession, *, tenant_id: UUID, user_id: int
) -> dict[str, int]:
    """一次查询取齐五项计数，供公开主页与「我的空间」共用。"""
    visible_question = and_(
        ForumTopic.tenant_id == tenant_id,
        ForumTopic.deleted_at.is_(None),
        ForumTopic.moderation_status == "published",
        ForumTopic.kind == "question",
    )

    asked = (
        select(func.count(ForumTopic.id))
        .where(
            visible_question,
            ForumTopic.author_id == user_id,
        )
        .scalar_subquery()
    )

    def reaction_count(kind: str) -> Any:
        return (
            select(func.count(ForumReaction.id))
            .join(
                ForumTopic,
                and_(
                    ForumTopic.id == ForumReaction.target_id,
                    ForumTopic.tenant_id == ForumReaction.tenant_id,
                ),
            )
            .where(
                visible_question,
                ForumReaction.tenant_id == tenant_id,
                ForumReaction.user_id == user_id,
                ForumReaction.target_type == "topic",
                ForumReaction.kind == kind,
            )
            .scalar_subquery()
        )

    wanted = reaction_count("want")
    claimed = reaction_count("claim")

    supplemented = (
        select(func.count(ForumReply.id))
        .join(
            ForumTopic,
            and_(
                ForumTopic.id == ForumReply.topic_id,
                ForumTopic.tenant_id == ForumReply.tenant_id,
            ),
        )
        .where(
            visible_question,
            ForumReply.tenant_id == tenant_id,
            ForumReply.author_id == user_id,
            ForumReply.deleted_at.is_(None),
            func.ltrim(ForumReply.body).like("补一条证据%"),
        )
        .scalar_subquery()
    )

    written = (
        select(func.count(Submission.id))
        .join(
            Resource,
            and_(
                Resource.id == Submission.resource_id,
                Resource.tenant_id == Submission.tenant_id,
            ),
        )
        .where(
            Submission.tenant_id == tenant_id,
            Submission.submitted_by == user_id,
            Submission.status == "accepted",
            Resource.tenant_id == tenant_id,
            Resource.publication_status == "published",
            or_(Resource.publish_at.is_(None), Resource.publish_at <= utcnow()),
        )
        .scalar_subquery()
    )

    row = (await db.execute(select(asked, wanted, claimed, supplemented, written))).one()
    values = [int(value or 0) for value in row]
    return {
        "asked": values[0],
        "wanted": values[1],
        "claimed": values[2],
        "supplemented": values[3],
        "written": values[4],
    }
