"""Tenant-local counters for the editor and site health dashboards."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import Select, func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.catalog.models import Resource
from app.domain.comments.models import Comment
from app.domain.forum.models import ForumReport, ForumTopic
from app.domain.gamification.models import PointEvent
from app.domain.notifications.models import EmailDigestRecord
from app.domain.submission.models import Submission
from app.models import User


def _queries(tenant_id: UUID) -> dict[str, Select[Any]]:
    cutoff = datetime.now(UTC) - timedelta(hours=24)
    users = select(func.count()).select_from(User).where(User.tenant_id == tenant_id)
    pending = (
        select(func.count())
        .select_from(ForumTopic)
        .where(
            ForumTopic.tenant_id == tenant_id,
            ForumTopic.moderation_status == "manual_review",
            ForumTopic.deleted_at.is_(None),
        )
    )
    emails = (
        select(func.count())
        .select_from(EmailDigestRecord)
        .where(
            EmailDigestRecord.tenant_id == tenant_id,
            EmailDigestRecord.created_at >= cutoff,
        )
    )
    return {
        "users": users,
        "resources": select(func.count())
        .select_from(Resource)
        .where(Resource.tenant_id == tenant_id),
        "submissions": select(func.count())
        .select_from(Submission)
        .where(Submission.tenant_id == tenant_id),
        "new_users_24h": users.where(User.created_at >= cutoff),
        "coin_issued_24h": select(func.coalesce(func.sum(PointEvent.delta), 0)).where(
            PointEvent.tenant_id == tenant_id,
            PointEvent.identity == "coin",
            PointEvent.delta > 0,
            PointEvent.created_at >= cutoff,
        ),
        "pending_reports": select(func.count())
        .select_from(ForumReport)
        .where(
            ForumReport.tenant_id == tenant_id,
            ForumReport.status == "open",
        ),
        "pending_comments": select(func.count())
        .select_from(Comment)
        .where(
            Comment.tenant_id == tenant_id,
            Comment.status == "pending",
        ),
        "forum_manual_review_pending": pending,
        "forum_sla_overdue": pending.where(ForumTopic.review_eta_at < func.now()),
        "notification_failures_24h": emails.where(EmailDigestRecord.status == "failed"),
        "notification_sent_24h": emails.where(EmailDigestRecord.status == "sent"),
    }


async def health_counts(db: AsyncSession, tenant_id: UUID) -> dict[str, int]:
    """A single consistent read on current schemas. Never cache tenant counts."""
    queries = _queries(tenant_id)
    snapshot = select(*(stmt.scalar_subquery().label(name) for name, stmt in queries.items()))
    try:
        async with db.begin_nested():
            row = (await db.execute(snapshot)).mappings().one()
            return {name: int(row[name]) for name in queries}
    except SQLAlchemyError:
        # An installation mid-upgrade can lack one of the tables. A savepoint
        # prevents that error from aborting the rest of a PostgreSQL request.
        counts: dict[str, int] = {}
        for name, stmt in queries.items():
            try:
                async with db.begin_nested():
                    counts[name] = int((await db.execute(stmt)).scalar_one())
            except SQLAlchemyError:
                counts[name] = -1
        return counts
