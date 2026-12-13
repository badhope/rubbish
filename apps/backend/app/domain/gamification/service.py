"""Gamification service — XP awarding, badge evaluation, profile payload.

All functions take an ``AsyncSession`` and a ``User``; tenant scoping is
explicit on every query (RLS is the second layer in production).
"""

from __future__ import annotations

import itertools
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.time import utcnow
from app.domain.gamification.badges import BADGES, badge_payload
from app.domain.gamification.ladder import (
    IDENTITY_RANK,
    identities_payload,
    identity_for_roles,
    identity_payload,
    is_author_eligible,
)
from app.domain.gamification.models import UserAchievement, UserXpEvent
from app.domain.gamification.showcase import preferences
from app.domain.gamification.xp import DAILY_COMMENT_XP_CAP, XP_RULES
from app.models import Role, User, UserRole

# Imported lazily inside functions to avoid a module import cycle:
# comments/reader/submission all depend on the core models only, but the
# catalog module imports deps which imports gamification in route guards.


async def _user_role_names(db: AsyncSession, user: User) -> list[str]:
    result = await db.execute(
        select(Role.name)
        .join(UserRole, UserRole.role_id == Role.id)
        .where(
            UserRole.user_id == user.id,
            UserRole.tenant_id == user.tenant_id,
            Role.tenant_id == user.tenant_id,
        )
    )
    return sorted({r for r in result.scalars() if r})


async def award(
    db: AsyncSession,
    user: User,
    action: str,
    *,
    ref_type: str = "",
    ref_id: str = "",
    points: int | None = None,
    note: str | None = None,
    commit: bool = False,
) -> bool:
    """Append an XP event (idempotent per action+ref). Returns True if new.

    The caller decides the transaction boundary: ``commit=False`` (default)
    lets the caller fold the award into its own transaction so a failed
    business operation never leaves stray points behind.
    """
    value = XP_RULES.get(action, 0) if points is None else points
    if value <= 0 and action != "admin.grant":
        return False
    if action == "comment.create":
        day_start = utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
        earned_today = (
            await db.execute(
                select(func.coalesce(func.sum(UserXpEvent.points), 0)).where(
                    UserXpEvent.tenant_id == user.tenant_id,
                    UserXpEvent.user_id == user.id,
                    UserXpEvent.action == action,
                    UserXpEvent.created_at >= day_start,
                )
            )
        ).scalar_one()
        if int(earned_today) >= DAILY_COMMENT_XP_CAP:
            return False
    exists = (
        await db.execute(
            select(UserXpEvent.id).where(
                UserXpEvent.tenant_id == user.tenant_id,
                UserXpEvent.user_id == user.id,
                UserXpEvent.action == action,
                UserXpEvent.ref_type == ref_type,
                UserXpEvent.ref_id == ref_id,
            )
        )
    ).scalar_one_or_none()
    if exists is not None:
        return False
    db.add(
        UserXpEvent(
            tenant_id=user.tenant_id,
            user_id=user.id,
            action=action,
            points=value,
            ref_type=ref_type,
            ref_id=ref_id,
            note=note,
        )
    )
    user.xp = (user.xp or 0) + value
    if commit:
        await db.commit()
    return True


async def collect_metrics(db: AsyncSession, user: User) -> dict[str, int]:
    """Aggregate the numbers every badge criterion reads."""
    from app.domain.comments.models import Comment
    from app.domain.follows.models import AuthorFollow, DisciplineSubscription
    from app.domain.library.models import ReadingList, ReadingListItem
    from app.domain.reader.models import ReadingHistory
    from app.domain.review.models import ReviewReport
    from app.domain.submission.models import Submission

    tid = user.tenant_id
    uid = user.id

    async def count(stmt: Any) -> int:
        return int((await db.execute(stmt)).scalar_one() or 0)

    completed_reads = await count(
        select(func.count(ReadingHistory.id)).where(
            ReadingHistory.tenant_id == tid,
            ReadingHistory.user_id == uid,
            ReadingHistory.completed.is_(True),
        )
    )
    comments = await count(
        select(func.count(Comment.id)).where(Comment.tenant_id == tid, Comment.user_id == uid)
    )
    reading_lists = await count(
        select(func.count(ReadingList.id)).where(
            ReadingList.tenant_id == tid, ReadingList.user_id == uid
        )
    )
    saved_items = await count(
        select(func.count(ReadingListItem.id))
        .join(ReadingList, ReadingList.id == ReadingListItem.reading_list_id)
        .where(
            ReadingListItem.tenant_id == tid,
            ReadingList.user_id == uid,
        )
    )
    followed_authors = await count(
        select(func.count(AuthorFollow.id)).where(
            AuthorFollow.tenant_id == tid, AuthorFollow.user_id == uid
        )
    )
    subscribed = await count(
        select(func.count(DisciplineSubscription.id)).where(
            DisciplineSubscription.tenant_id == tid,
            DisciplineSubscription.user_id == uid,
        )
    )
    submissions = await count(
        select(func.count(Submission.id)).where(
            Submission.tenant_id == tid, Submission.submitted_by == uid
        )
    )
    accepted = await count(
        select(func.count(Submission.id)).where(
            Submission.tenant_id == tid,
            Submission.submitted_by == uid,
            Submission.status.in_(("accepted",)),
        )
    )
    rejected = await count(
        select(func.count(Submission.id)).where(
            Submission.tenant_id == tid,
            Submission.submitted_by == uid,
            Submission.status == "rejected",
        )
    )
    from app.domain.review.models import ReviewAssignment

    reviews_completed = await count(
        select(func.count(ReviewReport.id))
        .join(ReviewAssignment, ReviewAssignment.id == ReviewReport.assignment_id)
        .where(
            ReviewReport.tenant_id == tid,
            ReviewAssignment.reviewer_id == uid,
        )
    )
    from app.models import AuditLog

    decisions_made = await count(
        select(func.count(AuditLog.id)).where(
            AuditLog.tenant_id == tid,
            AuditLog.actor_user_id == uid,
            AuditLog.action == "submission.decision",
        )
    )

    history_rows = (
        await db.execute(
            select(
                ReadingHistory.last_read_at,
                ReadingHistory.viewed_at,
                ReadingHistory.duration_sec,
                ReadingHistory.page,
                ReadingHistory.progress_percent,
                ReadingHistory.completed,
                ReadingHistory.resource_id,
            ).where(ReadingHistory.tenant_id == tid, ReadingHistory.user_id == uid)
        )
    ).all()
    per_day: dict[str, int] = defaultdict(int)
    night_reads = 0
    early_reads = 0
    for row in history_rows:
        stamp = row[0] or row[1]
        if stamp is None:
            continue
        day = stamp.date().isoformat()
        per_day[day] += int(row[2] or 0)
        if row[5]:
            hour = stamp.hour
            if 2 <= hour < 5:
                night_reads += 1
            if 5 <= hour < 7:
                early_reads += 1
    best_streak = _best_streak(sorted(per_day.keys()))
    max_daily_minutes = max((v // 60 for v in per_day.values()), default=0)

    read_disciplines = await _distinct_disciplines_read(db, user)
    today = utcnow().date()
    joined = user.created_at.date() if user.created_at else today
    years = today.year - joined.year - ((today.month, today.day) < (joined.month, joined.day))

    return {
        "membership_years": max(0, years),
        "completed_reads": completed_reads,
        "comments": comments,
        "reading_lists": reading_lists,
        "saved_items": saved_items,
        "followed_authors": followed_authors,
        "subscribed_disciplines": subscribed,
        "submissions": submissions,
        "accepted_submissions": accepted,
        "rejections_then_resubmit": 1 if (rejected > 0 and submissions > rejected) else 0,
        "reviews_completed": reviews_completed,
        "decisions_made": decisions_made,
        "best_streak_days": best_streak,
        "max_daily_minutes": max_daily_minutes,
        "distinct_disciplines_read": read_disciplines,
        "night_reads": night_reads,
        "early_reads": early_reads,
    }


def _best_streak(days: list[str]) -> int:
    if not days:
        return 0
    best = 1
    run = 1
    parsed = [datetime.fromisoformat(d).date() for d in days]
    for prev, cur in itertools.pairwise(parsed):
        if (cur - prev).days == 1:
            run += 1
            best = max(best, run)
        elif (cur - prev).days > 1:
            run = 1
    return best


async def _distinct_disciplines_read(db: AsyncSession, user: User) -> int:
    from app.domain.catalog.models import Resource
    from app.domain.reader.models import ReadingHistory

    rows = (
        await db.execute(
            select(Resource.discipline)
            .join(ReadingHistory, ReadingHistory.resource_id == Resource.id)
            .where(
                ReadingHistory.tenant_id == user.tenant_id,
                ReadingHistory.user_id == user.id,
                ReadingHistory.completed.is_(True),
            )
            .distinct()
        )
    ).scalars()
    return len({r for r in rows if r})


async def evaluate_badges(
    db: AsyncSession, user: User, *, metrics: dict[str, int] | None = None
) -> list[UserAchievement]:
    """Unlock every badge whose criterion now holds. Returns newly unlocked."""
    if metrics is None:
        metrics = await collect_metrics(db, user)
    owned = set(
        (
            await db.execute(
                select(UserAchievement.badge_key).where(
                    UserAchievement.tenant_id == user.tenant_id,
                    UserAchievement.user_id == user.id,
                )
            )
        ).scalars()
    )
    missing = [
        spec.key
        for spec in BADGES
        if spec.key not in owned and metrics.get(spec.metric, 0) >= spec.threshold
    ]
    if not missing:
        return []
    # Two profile reads can observe the same missing badges. Let their unique key choose
    # the winner without rolling back the rest of either request's transaction.
    now = utcnow()
    values = [
        {"tenant_id": user.tenant_id, "user_id": user.id, "badge_key": key, "unlocked_at": now}
        for key in missing
    ]
    insert = sqlite_insert if db.get_bind().dialect.name == "sqlite" else pg_insert
    statement = (
        insert(UserAchievement)
        .values(values)
        .on_conflict_do_nothing(index_elements=["tenant_id", "user_id", "badge_key"])
        .returning(UserAchievement)
    )
    inserted = {row.badge_key: row for row in (await db.scalars(statement)).all()}
    return [inserted[key] for key in missing if key in inserted]


async def level_snapshot(db: AsyncSession, user: User, roles: list[str]) -> dict[str, Any]:
    """身份 + 全站活跃等级快照。

    ``level`` 现在只表示活跃等级（1–10）；身份用 ``identity`` /
    ``identity_level`` 单独给出。两者不再混用。
    """
    from app.domain.gamification.activity import activity_snapshot
    from app.domain.gamification.levels_axis import CURRENT_RULES_VERSION

    xp = int(user.xp or 0)
    slug = identity_for_roles(roles, is_admin=bool(user.is_admin))
    # 作者身份是合规状态而非角色：已确认当版规范 = 可发布。
    author_ok = is_author_eligible(user.rules_ack_version, CURRENT_RULES_VERSION)
    # 有互评/编辑角色的人天然也是作者（他们当然可以发布）。
    if IDENTITY_RANK[slug] >= IDENTITY_RANK["author"]:
        author_ok = True
    # 读者 + 已确认规范 = 作者身份。不提升 slug 的话，作者会永远显示为
    # "读者"，而 next_identity 又会说"去确认规范"——明明已经确认过了。
    if slug == "reader" and author_ok:
        slug = "author"
    payload = identity_payload(slug)
    activity = activity_snapshot(xp)
    payload.update(
        {
            # 活跃等级：全站统一，只由 XP 推进。
            "level": activity["level"],
            "activity": activity,
            # 身份：由角色授予，和等级完全分开。
            "identity_level": IDENTITY_RANK[slug] + 1,
            "identity_slug": slug,
            "xp": xp,
            "roles": roles,
            "author_eligible": author_ok,
            # 下一个可争取的身份（读者→作者→互评成员），没有则 None。
            "next_identity": _next_identity(slug, author_ok),
        }
    )
    return payload


def _next_identity(slug: str, author_ok: bool) -> dict[str, str] | None:
    """下一个可争取的身份 + 怎么拿到（前端展示"如何升级"的唯一来源）。"""
    if slug == "reader" and not author_ok:
        return {
            "slug": "author",
            "name": "作者",
            "how": "阅读并确认《写作与发布规范》，即可发布",
        }
    if slug in ("reader", "author"):
        return {
            "slug": "reviewer",
            "name": "互评成员",
            "how": "至少 1 篇作品通过，质量分不低于 60，然后在「身份」页申请",
        }
    if slug == "reviewer":
        return {
            "slug": "editor",
            "name": "内容整理",
            "how": "由站务组按贡献邀请，不开放申请",
        }
    return None


async def profile(
    db: AsyncSession, user: User, *, include_secret: bool, metrics: dict[str, int] | None = None
) -> dict[str, Any]:
    roles = await _user_role_names(db, user)
    if metrics is None:
        metrics = await collect_metrics(db, user)
    owned_rows = (
        (
            await db.execute(
                select(UserAchievement).where(
                    UserAchievement.tenant_id == user.tenant_id,
                    UserAchievement.user_id == user.id,
                )
            )
        )
        .scalars()
        .all()
    )
    owned = {row.badge_key: row.unlocked_at for row in owned_rows}
    badges = []
    for spec in BADGES:
        if spec.secret and not include_secret and spec.key not in owned:
            continue
        payload = badge_payload(spec)
        payload["unlocked"] = spec.key in owned
        payload["unlocked_at"] = owned[spec.key].isoformat() if spec.key in owned else None
        payload["current"] = metrics.get(spec.metric, 0)
        badges.append(payload)
    badges.sort(key=lambda b: (not b["unlocked"], b["category"], b["threshold"]))
    recent = (
        (
            await db.execute(
                select(UserXpEvent)
                .where(UserXpEvent.tenant_id == user.tenant_id, UserXpEvent.user_id == user.id)
                .order_by(UserXpEvent.created_at.desc(), UserXpEvent.id.desc())
                .limit(20)
            )
        )
        .scalars()
        .all()
    )
    level_payload = await level_snapshot(db, user, roles)
    activity = level_payload.get("activity") if isinstance(level_payload, dict) else None
    return {
        "user_id": user.id,
        "username": user.username,
        "xp": user.xp or 0,
        "level": level_payload,
        # 展示称号：自定义称号优先，否则按活跃等级自动给一个。
        # 两者都只是展示，不进入任何 require_role 判断。
        "title_key": activity.get("title_key") if isinstance(activity, dict) else None,
        "custom_title": (user.custom_title or "").strip() or None,
        "profile_frame": (user.profile_frame or "").strip() or None,
        "owned_frames": list(user.owned_frames or []),
        "owned_titles": list(user.owned_titles or []),
        "identities": identities_payload(),
        # 旧键名保留一版：前端/第三方按 ladder 读取的地方不立刻断。
        "ladder": identities_payload(),
        "showcase": preferences(user.badge_showcase, set(owned)),
        "xp_sources": {
            key: XP_RULES[key]
            for key in (
                "register",
                "onboarding.ack_rules",
                "onboarding.author",
                "read.article",
                "checkin.daily",
                "checkin.weekly_bonus",
                "comment.create",
                "forum.topic",
                "forum.reply",
                "library.create",
                "submission.create",
                "submission.accepted",
                "submission.rejected",
                "review.completed",
                "editor.decision",
                "forum.newbie_complete",
                "github.star",
            )
        },
        "comment_xp_cap": DAILY_COMMENT_XP_CAP,
        "badges": badges,
        "unlocked_count": len(owned),
        # 可见勋章总数：管理员看全部；普通用户看非隐藏 + 自己已解锁的隐藏款。
        # 不能把隐藏款重复加一次，否则 27 枚会显示成 31。
        "total_badges": len(
            [b for b in BADGES if include_secret or not b.secret or b.key in owned]
        ),
        "metrics": metrics,
        "recent_xp": [
            {
                "action": e.action,
                "points": e.points,
                "note": e.note,
                "created_at": e.created_at.isoformat(),
            }
            for e in recent
        ],
    }


async def grant_admin_xp(
    db: AsyncSession, *, actor: User, target: User, points: int, note: str
) -> None:
    """Manual grant by the admin group; ref id keeps repeated grants distinct."""
    stamp = utcnow().strftime("%Y%m%d%H%M%S%f")
    await award(
        db,
        target,
        "admin.grant",
        ref_type="manual",
        ref_id=f"{actor.id}:{stamp}",
        points=points,
        note=note,
        commit=True,
    )


def streak_preview(days: Counter[str]) -> int:  # pragma: no cover - small helper
    return _best_streak(sorted(days))


def window_start(days: int = 30) -> datetime:
    return utcnow() - timedelta(days=days)


# ---------------------------------------------------------------------------
# 每日签到（积分/激励体系的一部分）
# 口径：每天一次 checkin.daily（ref_id=UTC 日期，台账唯一约束天然幂等）；
# 连续天数按「今天或昨天收尾的连续日」计；每满 7 天额外发 checkin.weekly_bonus。
# ---------------------------------------------------------------------------

_CHECKIN_ACTION = "checkin.daily"
_CHECKIN_BONUS_ACTION = "checkin.weekly_bonus"


def _today_str(now: datetime | None = None) -> str:
    return (now or utcnow()).date().isoformat()


def _current_streak(dates: set[str], today: str) -> int:
    """以 today（已签）或 today-1（未签）收尾的连续签到天数。"""
    from datetime import date as _date

    cur = _date.fromisoformat(today)
    if today not in dates:
        cur = cur - timedelta(days=1)
        if cur.isoformat() not in dates:
            return 0
    streak = 0
    while cur.isoformat() in dates:
        streak += 1
        cur -= timedelta(days=1)
    return streak


async def _checkin_dates(db: AsyncSession, user: User) -> set[str]:
    rows = await db.execute(
        select(UserXpEvent.ref_id).where(
            UserXpEvent.tenant_id == user.tenant_id,
            UserXpEvent.user_id == user.id,
            UserXpEvent.action == _CHECKIN_ACTION,
        )
    )
    return {r for r in rows.scalars() if r}


async def daily_checkin(db: AsyncSession, user: User) -> dict[str, object]:
    """执行每日签到。重复签到不是错误：返回当前状态（awarded=False）。"""
    today = _today_str()
    awarded = await award(db, user, _CHECKIN_ACTION, ref_type="checkin", ref_id=today, commit=False)
    bonus_awarded = False
    if awarded:
        dates = await _checkin_dates(db, user)
        streak = _current_streak(dates, today)
        # 积分签到收入：与 XP 同一事务，签到成功才发。
        from app.domain.gamification import currency

        await currency.award(
            db,
            user,
            "checkin.daily",
            ref_type="checkin",
            ref_id=today,
            commit=False,
        )
        if streak > 0 and streak % 7 == 0:
            bonus_awarded = await award(
                db,
                user,
                _CHECKIN_BONUS_ACTION,
                ref_type="checkin",
                ref_id=today,
                commit=False,
                note=f"连续签到 {streak} 天奖励",
            )
            await currency.award(
                db,
                user,
                "checkin.weekly_bonus",
                ref_type="checkin",
                ref_id=today,
                commit=False,
            )
    await db.commit()
    dates = await _checkin_dates(db, user)
    return {
        "awarded": awarded,
        "bonus_awarded": bonus_awarded,
        "checked_in_today": True,
        "streak": _current_streak(dates, today),
        "total": len(dates),
        "daily_xp": XP_RULES.get(_CHECKIN_ACTION, 0),
        "weekly_bonus_xp": XP_RULES.get(_CHECKIN_BONUS_ACTION, 0),
    }


__all__ = [
    "award",
    "collect_metrics",
    "daily_checkin",
    "evaluate_badges",
    "grant_admin_xp",
    "level_snapshot",
    "profile",
    "window_start",
]
