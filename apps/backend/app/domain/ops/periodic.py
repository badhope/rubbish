"""Weekly / monthly / yearly operations reports.

The monthly report answers "what did the team do". This module answers the
broader operating question: "what happened on the site, and is it better or
worse than the period before". It deliberately uses the same source tables as
the rest of the admin console, plus the first-party page-view and product-event
tables, so a report never depends on a hand-maintained spreadsheet.

Periods are cut on ``Asia/Shanghai`` calendar boundaries:

- week: Monday 00:00 through next Monday 00:00
- month: first day through first day of the next month
- year: January 1 through January 1 of the next year

The current period is marked ``is_partial``; the previous period is always a
complete calendar period of the same kind (previous week / month / year).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal, cast
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.catalog.models import PageView, ProductEvent, Resource
from app.domain.comments.models import Comment
from app.domain.forum.models import (
    ForumModerationEvent,
    ForumReply,
    ForumReport,
    ForumTopic,
)
from app.domain.ops.monthly import (
    BACKLOG_SUBMISSION_STATUSES,
    LOCAL_TZ,
    MODERATION_DECISIONS,
    _count,
    _daily_counts,
)
from app.domain.submission.models import Submission
from app.models import AuditLog, User

PeriodKind = Literal["week", "month", "year"]

FUNNEL_STEPS = (
    ("visit", "访问"),
    ("read_work", "阅读作品"),
    ("read_complete", "读到文末"),
    ("search", "主动搜索"),
    ("submit_start", "开始投稿"),
    ("submit_success", "提交成功"),
)

COMPARISON_KEYS = (
    "new_users",
    "submissions",
    "resources",
    "forum_topics",
    "forum_replies",
    "comments",
    "reports",
    "page_views",
    "read_work",
    "read_complete",
    "searches",
    "submit_start",
    "submit_success",
    "moderation_events",
    "admin_actions",
    "active_admins",
    "active_moderators",
)

PRODUCT_TOTAL_KEYS = {
    "visit": "visits",
    "read_work": "read_work",
    "read_complete": "read_complete",
    "search": "searches",
    "submit_start": "submit_start",
    "submit_success": "submit_success",
}


@dataclass(frozen=True)
class Period:
    kind: PeriodKind
    anchor: str
    label: str
    start_local: datetime
    end_local: datetime
    previous_start_local: datetime
    previous_end_local: datetime
    is_partial: bool

    @property
    def start_utc(self) -> datetime:
        return self.start_local.astimezone(UTC)

    @property
    def end_utc(self) -> datetime:
        return self.end_local.astimezone(UTC)

    @property
    def previous_start_utc(self) -> datetime:
        return self.previous_start_local.astimezone(UTC)

    @property
    def previous_end_utc(self) -> datetime:
        return self.previous_end_local.astimezone(UTC)


def _local_midnight(value: date) -> datetime:
    return datetime(value.year, value.month, value.day, tzinfo=LOCAL_TZ)


def _previous_month_start(start_local: datetime) -> datetime:
    if start_local.month == 1:
        return start_local.replace(year=start_local.year - 1, month=12)
    return start_local.replace(month=start_local.month - 1)


def parse_period(kind: PeriodKind, anchor: str | None = None) -> Period:
    """Resolve an anchor to a concrete calendar period.

    ``anchor`` accepts one shape per kind:

    - week: any ``YYYY-MM-DD`` inside the week
    - month: ``YYYY-MM``
    - year: ``YYYY``

    Omitting it uses the current local period.
    """
    today = datetime.now(LOCAL_TZ).date()
    if kind == "week":
        raw = anchor or today.isoformat()
        try:
            day = date.fromisoformat(raw)
        except (TypeError, ValueError) as exc:
            raise ValueError("week anchor must be YYYY-MM-DD") from exc
        if day.year < 2000 or day.year > 2100:
            raise ValueError("week must be between 2000 and 2100")
        start_date = day - timedelta(days=day.weekday())
        start_local = _local_midnight(start_date)
        end_local = start_local + timedelta(days=7)
        previous_start_local = start_local - timedelta(days=7)
        previous_end_local = start_local
        label = f"{start_date.isoformat()} 至 {(end_local.date() - timedelta(days=1)).isoformat()}"
        normalized_anchor = start_date.isoformat()
    elif kind == "month":
        raw = anchor or today.strftime("%Y-%m")
        try:
            start_local = datetime.strptime(f"{raw}-01", "%Y-%m-%d").replace(tzinfo=LOCAL_TZ)
        except (TypeError, ValueError) as exc:
            raise ValueError("month anchor must be YYYY-MM") from exc
        if start_local.year < 2000 or start_local.year > 2100:
            raise ValueError("month must be between 2000-01 and 2100-12")
        if start_local.month == 12:
            end_local = start_local.replace(year=start_local.year + 1, month=1)
        else:
            end_local = start_local.replace(month=start_local.month + 1)
        previous_start_local = _previous_month_start(start_local)
        previous_end_local = start_local
        label = start_local.strftime("%Y-%m")
        normalized_anchor = label
    elif kind == "year":
        raw = anchor or str(today.year)
        try:
            year = int(raw)
        except (TypeError, ValueError) as exc:
            raise ValueError("year anchor must be YYYY") from exc
        if year < 2000 or year > 2100:
            raise ValueError("year must be between 2000 and 2100")
        start_local = datetime(year, 1, 1, tzinfo=LOCAL_TZ)
        end_local = datetime(year + 1, 1, 1, tzinfo=LOCAL_TZ)
        previous_start_local = datetime(year - 1, 1, 1, tzinfo=LOCAL_TZ)
        previous_end_local = start_local
        label = str(year)
        normalized_anchor = label
    else:  # pragma: no cover - guarded by the Literal type at the API boundary
        raise ValueError("kind must be week, month or year")

    return Period(
        kind=kind,
        anchor=normalized_anchor,
        label=label,
        start_local=start_local,
        end_local=end_local,
        previous_start_local=previous_start_local,
        previous_end_local=previous_end_local,
        is_partial=end_local.astimezone(UTC) > datetime.now(UTC),
    )


async def _product_event_rows(
    db: AsyncSession,
    tenant_id: UUID,
    start_utc: datetime,
    end_utc: datetime,
) -> dict[str, int]:
    rows = (
        await db.execute(
            select(ProductEvent.event, func.count(ProductEvent.id).label("n"))
            .where(
                ProductEvent.tenant_id == tenant_id,
                ProductEvent.created_at >= start_utc,
                ProductEvent.created_at < end_utc,
            )
            .group_by(ProductEvent.event)
        )
    ).all()
    return {str(event): int(cast("int", count)) for event, count in rows}


async def _range_totals(
    db: AsyncSession,
    tenant_id: UUID,
    start_utc: datetime,
    end_utc: datetime,
) -> dict[str, int]:
    """All report totals for one half-open UTC range."""
    event_counts = await _product_event_rows(db, tenant_id, start_utc, end_utc)
    totals = {
        "new_users": await _count(
            db,
            select(func.count(User.id)).where(
                User.tenant_id == tenant_id,
                User.created_at >= start_utc,
                User.created_at < end_utc,
            ),
        ),
        "submissions": await _count(
            db,
            select(func.count(Submission.id)).where(
                Submission.tenant_id == tenant_id,
                Submission.submitted_at >= start_utc,
                Submission.submitted_at < end_utc,
            ),
        ),
        "resources": await _count(
            db,
            select(func.count(Resource.id)).where(
                Resource.tenant_id == tenant_id,
                Resource.created_at >= start_utc,
                Resource.created_at < end_utc,
            ),
        ),
        "forum_topics": await _count(
            db,
            select(func.count(ForumTopic.id)).where(
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.deleted_at.is_(None),
                ForumTopic.created_at >= start_utc,
                ForumTopic.created_at < end_utc,
            ),
        ),
        "forum_replies": await _count(
            db,
            select(func.count(ForumReply.id)).where(
                ForumReply.tenant_id == tenant_id,
                ForumReply.deleted_at.is_(None),
                ForumReply.created_at >= start_utc,
                ForumReply.created_at < end_utc,
            ),
        ),
        "comments": await _count(
            db,
            select(func.count(Comment.id)).where(
                Comment.tenant_id == tenant_id,
                Comment.created_at >= start_utc,
                Comment.created_at < end_utc,
            ),
        ),
        "reports": await _count(
            db,
            select(func.count(ForumReport.id)).where(
                ForumReport.tenant_id == tenant_id,
                ForumReport.created_at >= start_utc,
                ForumReport.created_at < end_utc,
            ),
        ),
        "page_views": await _count(
            db,
            select(func.count(PageView.id)).where(
                PageView.tenant_id == tenant_id,
                PageView.created_at >= start_utc,
                PageView.created_at < end_utc,
            ),
        ),
        "moderation_events": await _count(
            db,
            select(func.count(ForumModerationEvent.id)).where(
                ForumModerationEvent.tenant_id == tenant_id,
                ForumModerationEvent.created_at >= start_utc,
                ForumModerationEvent.created_at < end_utc,
            ),
        ),
        "admin_actions": await _count(
            db,
            select(func.count(AuditLog.id)).where(
                AuditLog.tenant_id == tenant_id,
                AuditLog.created_at >= start_utc,
                AuditLog.created_at < end_utc,
            ),
        ),
        "active_admins": await _count(
            db,
            select(func.count(func.distinct(AuditLog.actor_user_id))).where(
                AuditLog.tenant_id == tenant_id,
                AuditLog.created_at >= start_utc,
                AuditLog.created_at < end_utc,
                AuditLog.actor_user_id.is_not(None),
            ),
        ),
        "active_moderators": await _count(
            db,
            select(func.count(func.distinct(ForumModerationEvent.actor_id))).where(
                ForumModerationEvent.tenant_id == tenant_id,
                ForumModerationEvent.created_at >= start_utc,
                ForumModerationEvent.created_at < end_utc,
                ForumModerationEvent.actor_id.is_not(None),
            ),
        ),
    }
    for event, key in PRODUCT_TOTAL_KEYS.items():
        totals[key] = event_counts.get(event, 0)
    totals["visits"] = totals.get("visits", 0)
    return totals


async def _daily_event_counts(
    db: AsyncSession,
    tenant_id: UUID,
    start_utc: datetime,
    end_utc: datetime,
) -> dict[str, dict[str, int]]:
    from app.domain.ops.monthly import _day_expr

    day = _day_expr(db, ProductEvent.created_at).label("day")
    rows = (
        await db.execute(
            select(ProductEvent.event, day, func.count(ProductEvent.id).label("n"))
            .where(
                ProductEvent.tenant_id == tenant_id,
                ProductEvent.created_at >= start_utc,
                ProductEvent.created_at < end_utc,
            )
            .group_by(ProductEvent.event, day)
        )
    ).all()
    result: dict[str, dict[str, int]] = {}
    for event, bucket, count in rows:
        result.setdefault(str(event), {})[str(bucket)] = int(cast("int", count))
    return result


def _trend_from_daily(daily: list[dict[str, Any]], kind: PeriodKind) -> list[dict[str, Any]]:
    if kind != "year":
        return daily
    buckets: dict[str, dict[str, Any]] = {}
    for row in daily:
        key = str(row["date"])[:7]
        bucket = buckets.setdefault(key, {"date": key})
        for field, value in row.items():
            if field == "date":
                continue
            bucket[field] = int(bucket.get(field, 0)) + int(value or 0)
    return [buckets[key] for key in sorted(buckets)]


async def _top_resources(
    db: AsyncSession,
    tenant_id: UUID,
    start_utc: datetime,
    end_utc: datetime,
) -> list[dict[str, Any]]:
    rows = (
        await db.execute(
            select(ProductEvent.resource_id, func.count(ProductEvent.id).label("n"))
            .where(
                ProductEvent.tenant_id == tenant_id,
                ProductEvent.event == "read_work",
                ProductEvent.resource_id.is_not(None),
                ProductEvent.created_at >= start_utc,
                ProductEvent.created_at < end_utc,
            )
            .group_by(ProductEvent.resource_id)
            .order_by(func.count(ProductEvent.id).desc(), ProductEvent.resource_id)
            .limit(5)
        )
    ).all()
    ids = [int(cast("int", row[0])) for row in rows if row[0] is not None]
    if not ids:
        return []
    titles = {
        row.id: (row.short_title or row.title)
        for row in (
            await db.execute(
                select(Resource.id, Resource.title, Resource.short_title).where(
                    Resource.tenant_id == tenant_id, Resource.id.in_(ids)
                )
            )
        ).all()
    }
    return [
        {
            "resource_id": int(cast("int", resource_id)),
            "title": titles.get(int(cast("int", resource_id)), f"作品 #{resource_id}"),
            "reads": int(cast("int", count)),
        }
        for resource_id, count in rows
    ]


async def _top_pages(
    db: AsyncSession,
    tenant_id: UUID,
    start_utc: datetime,
    end_utc: datetime,
) -> list[dict[str, Any]]:
    rows = (
        await db.execute(
            select(PageView.path, func.count(PageView.id).label("n"))
            .where(
                PageView.tenant_id == tenant_id,
                PageView.created_at >= start_utc,
                PageView.created_at < end_utc,
            )
            .group_by(PageView.path)
            .order_by(func.count(PageView.id).desc(), PageView.path)
            .limit(5)
        )
    ).all()
    return [{"path": str(path), "views": int(cast("int", count))} for path, count in rows]


async def _funnel(
    db: AsyncSession,
    tenant_id: UUID,
    start_utc: datetime,
    end_utc: datetime,
) -> list[dict[str, Any]]:
    rows = (
        await db.execute(
            select(
                ProductEvent.event,
                func.count(func.distinct(ProductEvent.session_id)).label("sessions"),
                func.count(ProductEvent.id).label("total"),
            )
            .where(
                ProductEvent.tenant_id == tenant_id,
                ProductEvent.created_at >= start_utc,
                ProductEvent.created_at < end_utc,
            )
            .group_by(ProductEvent.event)
        )
    ).all()
    funnel_map = {
        str(event): (int(cast("int", sessions)), int(cast("int", total)))
        for event, sessions, total in rows
    }
    return [
        {
            "key": key,
            "label": label,
            "sessions": funnel_map.get(key, (0, 0))[0],
            "total": funnel_map.get(key, (0, 0))[1],
        }
        for key, label in FUNNEL_STEPS
    ]


async def _backlog(db: AsyncSession, tenant_id: UUID) -> dict[str, int]:
    return {
        "open_reports": await _count(
            db,
            select(func.count(ForumReport.id)).where(
                ForumReport.tenant_id == tenant_id, ForumReport.status == "open"
            ),
        ),
        "manual_review_topics": await _count(
            db,
            select(func.count(ForumTopic.id)).where(
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.deleted_at.is_(None),
                ForumTopic.moderation_status == "manual_review",
            ),
        ),
        "pending_comments": await _count(
            db,
            select(func.count(Comment.id)).where(
                Comment.tenant_id == tenant_id, Comment.status == "pending"
            ),
        ),
        "pending_submissions": await _count(
            db,
            select(func.count(Submission.id)).where(
                Submission.tenant_id == tenant_id,
                Submission.status.in_(BACKLOG_SUBMISSION_STATUSES),
                Submission.withdrawn_at.is_(None),
            ),
        ),
    }


def _comparison(current: dict[str, int], previous: dict[str, int]) -> dict[str, dict[str, Any]]:
    result: dict[str, dict[str, Any]] = {}
    for key in COMPARISON_KEYS:
        current_value = int(current.get(key, 0))
        previous_value = int(previous.get(key, 0))
        delta = current_value - previous_value
        result[key] = {
            "current": current_value,
            "previous": previous_value,
            "delta": delta,
            "delta_pct": round(delta / previous_value * 100, 1) if previous_value else None,
        }
    return result


async def build_period_report(
    db: AsyncSession,
    tenant_id: UUID,
    kind: PeriodKind,
    anchor: str | None = None,
) -> dict[str, Any]:
    period = parse_period(kind, anchor)
    dates = [
        (period.start_local.date() + timedelta(days=offset)).isoformat()
        for offset in range((period.end_local.date() - period.start_local.date()).days)
    ]

    current_totals = await _range_totals(db, tenant_id, period.start_utc, period.end_utc)
    previous_totals = await _range_totals(
        db, tenant_id, period.previous_start_utc, period.previous_end_utc
    )

    daily_new_users = await _daily_counts(
        db,
        User.created_at,
        tenant_id,
        period.start_utc,
        period.end_utc,
        [User.tenant_id == tenant_id],
    )
    daily_submissions = await _daily_counts(
        db,
        Submission.submitted_at,
        tenant_id,
        period.start_utc,
        period.end_utc,
        [Submission.tenant_id == tenant_id],
    )
    daily_products = await _daily_counts(
        db,
        Resource.created_at,
        tenant_id,
        period.start_utc,
        period.end_utc,
        [Resource.tenant_id == tenant_id],
    )
    daily_topics = await _daily_counts(
        db,
        ForumTopic.created_at,
        tenant_id,
        period.start_utc,
        period.end_utc,
        [ForumTopic.tenant_id == tenant_id, ForumTopic.deleted_at.is_(None)],
    )
    daily_replies = await _daily_counts(
        db,
        ForumReply.created_at,
        tenant_id,
        period.start_utc,
        period.end_utc,
        [ForumReply.tenant_id == tenant_id, ForumReply.deleted_at.is_(None)],
    )
    daily_comments = await _daily_counts(
        db,
        Comment.created_at,
        tenant_id,
        period.start_utc,
        period.end_utc,
        [Comment.tenant_id == tenant_id],
    )
    daily_actions = await _daily_counts(
        db,
        AuditLog.created_at,
        tenant_id,
        period.start_utc,
        period.end_utc,
        [AuditLog.tenant_id == tenant_id],
    )
    daily_page_views = await _daily_counts(
        db,
        PageView.created_at,
        tenant_id,
        period.start_utc,
        period.end_utc,
        [PageView.tenant_id == tenant_id],
    )
    daily_events = await _daily_event_counts(db, tenant_id, period.start_utc, period.end_utc)

    daily = [
        {
            "date": day,
            "new_users": daily_new_users.get(day, 0),
            "submissions": daily_submissions.get(day, 0),
            "resources": daily_products.get(day, 0),
            "forum_topics": daily_topics.get(day, 0),
            "forum_replies": daily_replies.get(day, 0),
            "comments": daily_comments.get(day, 0),
            "admin_actions": daily_actions.get(day, 0),
            "page_views": daily_page_views.get(day, 0),
            "read_work": daily_events.get("read_work", {}).get(day, 0),
            "read_complete": daily_events.get("read_complete", {}).get(day, 0),
            "searches": daily_events.get("search", {}).get(day, 0),
            "submit_start": daily_events.get("submit_start", {}).get(day, 0),
            "submit_success": daily_events.get("submit_success", {}).get(day, 0),
        }
        for day in dates
    ]

    moderation_rows = (
        await db.execute(
            select(ForumModerationEvent.action, func.count(ForumModerationEvent.id).label("n"))
            .where(
                ForumModerationEvent.tenant_id == tenant_id,
                ForumModerationEvent.created_at >= period.start_utc,
                ForumModerationEvent.created_at < period.end_utc,
            )
            .group_by(ForumModerationEvent.action)
        )
    ).all()
    moderation_map = {str(action): int(cast("int", count)) for action, count in moderation_rows}
    breakdown = {key: moderation_map.get(key, 0) for key in MODERATION_DECISIONS}
    breakdown["feedback"] = moderation_map.get("feedback", 0)

    action_rows = (
        await db.execute(
            select(AuditLog.action, func.count(AuditLog.id).label("n"))
            .where(
                AuditLog.tenant_id == tenant_id,
                AuditLog.created_at >= period.start_utc,
                AuditLog.created_at < period.end_utc,
            )
            .group_by(AuditLog.action)
            .order_by(func.count(AuditLog.id).desc(), AuditLog.action)
            .limit(10)
        )
    ).all()

    moderator_rows = (
        await db.execute(
            select(ForumModerationEvent.actor_id, func.count(ForumModerationEvent.id).label("n"))
            .where(
                ForumModerationEvent.tenant_id == tenant_id,
                ForumModerationEvent.created_at >= period.start_utc,
                ForumModerationEvent.created_at < period.end_utc,
                ForumModerationEvent.actor_id.is_not(None),
            )
            .group_by(ForumModerationEvent.actor_id)
            .order_by(func.count(ForumModerationEvent.id).desc())
            .limit(5)
        )
    ).all()
    moderator_ids = {row[0] for row in moderator_rows}
    moderator_names: dict[int, str] = {}
    if moderator_ids:
        users = (
            await db.execute(
                select(User.id, User.username, User.display_name).where(User.id.in_(moderator_ids))
            )
        ).all()
        moderator_names = {row.id: (row.display_name or row.username) for row in users}
    top_moderators = [
        {
            "user_id": int(uid or 0),
            "name": moderator_names.get(int(uid or 0), f"成员 #{uid}"),
            "count": int(n or 0),
        }
        for uid, n in moderator_rows
    ]

    return {
        "kind": kind,
        "anchor": period.anchor,
        "label": period.label,
        "is_partial": period.is_partial,
        "period": {
            "start": period.start_local.isoformat(),
            "end": period.end_local.isoformat(),
        },
        "previous_period": {
            "start": period.previous_start_local.isoformat(),
            "end": period.previous_end_local.isoformat(),
        },
        "totals": current_totals,
        "comparison": _comparison(current_totals, previous_totals),
        "daily": daily,
        "trend": _trend_from_daily(daily, kind),
        "trend_granularity": "month" if kind == "year" else "day",
        "moderation_breakdown": breakdown,
        "top_actions": [
            {"action": str(action), "count": int(cast("int", count))}
            for action, count in action_rows
        ],
        "top_moderators": top_moderators,
        "top_resources": await _top_resources(db, tenant_id, period.start_utc, period.end_utc),
        "top_pages": await _top_pages(db, tenant_id, period.start_utc, period.end_utc),
        "funnel": await _funnel(db, tenant_id, period.start_utc, period.end_utc),
        "backlog": await _backlog(db, tenant_id),
        "generated_at": datetime.now(LOCAL_TZ).isoformat(),
    }


__all__ = [
    "COMPARISON_KEYS",
    "FUNNEL_STEPS",
    "PeriodKind",
    "build_period_report",
    "parse_period",
]
