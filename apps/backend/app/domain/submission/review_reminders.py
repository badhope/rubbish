"""Review reminders and workflow email notifications.

Two responsibilities:

1. ``send_assignment_email`` / ``send_decision_email`` — best-effort email
   side-channels for events that already produce in-app notifications. Every
   call is wrapped so a broken/unconfigured SMTP never breaks the business
   transaction (the in-app notification is the source of truth).

2. ``run_overdue_reminders`` — periodic sweep: assignments that are still
   ``pending`` (invited but not accepted) or ``accepted`` but not completed
   past the reminder window get an in-app notification (and email when
   configured). Idempotent per assignment per window via
   ``last_reminded_at``, and always writes an audit row so editors can see
   what the system chased.

Both are safe to call with the console email backend: they log and move on.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.email import get_email_sender, smtp_configured
from app.core.email_templates import (
    decision_notice,
    review_assigned,
    review_reminder_digest,
)
from app.core.logging import get_logger
from app.domain.notifications import services as notifications
from app.domain.review.invitations import oversized_auto_rounds
from app.domain.review.models import ReviewAssignment
from app.domain.submission.models import Submission
from app.models import AuditLog, User

logger = get_logger("rubbish.review_reminders")

# 指派后多久未接受 → 第一次催办；之后每隔这么久再催一次。
REMIND_AFTER_DAYS = 3
REMIND_EVERY_DAYS = 3
# 已接受但超过这个天数仍未提交 → 催办。
REVIEW_DUE_DAYS = 14

_DECISION_LABELS = {
    "accept": "通过",
    "accepted": "通过",
    "minor_revision": "小改",
    "major_revision": "大改",
    "rework_requested": "退回修改",
    "triage_rework": "退回修改",
    "triage_materials": "补充材料",
    "reject": "不通过",
    "rejected": "不通过",
}


def decision_label(value: str) -> str:
    return _DECISION_LABELS.get(value, value)


async def send_assignment_email(
    reviewer: User,
    *,
    submission_title: str,
    assignment_id: int,
    db: AsyncSession | None = None,
    tenant_id: Any | None = None,
) -> None:
    """Best-effort 'you have a paper to review' email via the email outbox."""
    if not notifications.wants(reviewer, "email_review"):
        return
    base = settings.frontend_base_url.rstrip("/")
    link = f"{base}/studio/review?tab=assignments&assignment={assignment_id}"
    subject, text, html = review_assigned(
        reviewer.username, submission_title, link, REVIEW_DUE_DAYS
    )
    if db is not None and tenant_id is not None:
        await notifications.record_email_digest(
            db,
            tenant_id=tenant_id,
            user_id=reviewer.id,
            event_type="review_assignment",
            recipient_email=reviewer.email,
            subject=subject,
            text=text,
            html=html,
            related_type="review_assignment",
            related_id=str(assignment_id),
        )
        return
    if not smtp_configured():
        return
    try:
        await get_email_sender().send(to=reviewer.email, subject=subject, body=text, html=html)
    except Exception:
        logger.warning("review_assignment_email_failed", reviewer_id=reviewer.id, exc_info=True)


async def send_decision_email(
    author: User,
    *,
    submission_title: str,
    decision: str,
    note: str | None,
    submission_id: int | None = None,
    db: AsyncSession | None = None,
    tenant_id: Any | None = None,
    event_type: str = "decision",
) -> None:
    """Decision email to the author, recorded in the email outbox when possible.

    When ``db``/``tenant_id`` are supplied (production paths), the message is
    written to ``email_digest_records`` first and retried by the workflow
    scheduler if SMTP fails. The legacy direct-send path remains for unit tests
    and one-off scripts.
    """
    if not notifications.wants(author, "email_submission"):
        return
    base = settings.frontend_base_url.rstrip("/")
    is_accept = decision == "accept"
    link = (
        f"{base}/studio/works?submission={submission_id}"
        if submission_id
        else f"{base}/studio/works"
    )
    subject, text, html = decision_notice(
        author.username,
        submission_title,
        decision_label(decision),
        note,
        link,
    )
    if is_accept:
        subject = f"🎉 你的作品《{submission_title[:60]}》已经公开"

    if db is not None and tenant_id is not None:
        await notifications.record_email_digest(
            db,
            tenant_id=tenant_id,
            user_id=author.id,
            event_type=event_type,
            recipient_email=author.email,
            subject=subject,
            text=text,
            html=html,
            channel="congrat" if is_accept else "default",
            related_type="submission",
            related_id=str(submission_id) if submission_id else None,
        )
        return

    if not smtp_configured():
        from app.core.email import configured_accounts

        if not is_accept or not configured_accounts():
            return
    try:
        if is_accept:
            from app.core.email import get_congrat_sender

            await get_congrat_sender().send(to=author.email, subject=subject, body=text, html=html)
        else:
            await get_email_sender().send(to=author.email, subject=subject, body=text, html=html)
    except Exception:
        logger.warning("decision_email_failed", author_id=author.id, exc_info=True)


async def run_overdue_reminders(db: AsyncSession, *, tenant_id: Any) -> dict[str, int]:
    """Sweep stale assignments and nudge reviewers.

    Returns a small stats dict for logging/monitoring. Idempotent: an
    assignment is reminded at most once per ``REMIND_EVERY_DAYS`` window.
    """
    now = datetime.now(UTC)
    stats = {"checked": 0, "reminded": 0, "emailed": 0}
    # 同一互评成员可能同时持有多个 assignment；逐篇发信会在几秒内连发多封。
    # 这里按人聚合，循环结束后每人只发一封摘要邮件。
    digests: dict[int, dict[str, Any]] = {}

    rows = list(
        (
            await db.execute(
                select(ReviewAssignment, Submission, User)
                .join(Submission, Submission.id == ReviewAssignment.submission_id)
                .join(User, User.id == ReviewAssignment.reviewer_id)
                .where(
                    ReviewAssignment.tenant_id == tenant_id,
                    ReviewAssignment.status.in_(("pending", "accepted")),
                )
            )
        ).all()
    )
    stats["checked"] = len(rows)
    # Legacy mass invitations remain visible in the workbench. Do not chase
    # unaccepted invitations by email, even once only a few remain unanswered.
    oversized = set((await db.execute(oversized_auto_rounds(tenant_id))).tuples().all())

    for assignment, submission, reviewer in rows:
        age_days = _age_days(assignment, now)
        threshold = REMIND_AFTER_DAYS if assignment.status == "pending" else 0
        if assignment.status == "accepted":
            threshold = REVIEW_DUE_DAYS
        if age_days < threshold:
            continue
        last = assignment.last_reminded_at
        if last is not None:
            last_aware = last if last.tzinfo else last.replace(tzinfo=UTC)
            if (now - last_aware).days < REMIND_EVERY_DAYS:
                continue

        days_pending = age_days
        stage = "接受邀请" if assignment.status == "pending" else "提交互评意见"
        await notifications.create(
            db,
            tenant_id=tenant_id,
            user_id=reviewer.id,
            type_="review.reminder",
            title=f"互评提醒：{submission.title}",
            body=f"这份互评已经等了 {days_pending} 天。{stage}，不用写长，把判断说清楚就好。",
            related_type="review_assignment",
            related_id=str(assignment.id),
        )
        assignment.last_reminded_at = now
        reminder_count = (assignment.reminder_count or 0) + 1
        assignment.reminder_count = reminder_count

        suppress_invite_email = (
            assignment.status == "pending"
            and assignment.assigned_by is None
            and (assignment.submission_id, assignment.round) in oversized
        )
        if not suppress_invite_email:
            digest = digests.setdefault(reviewer.id, {"reviewer": reviewer, "items": []})
            digest["items"].append((submission.title, days_pending))

        db.add(
            AuditLog(
                tenant_id=tenant_id,
                actor_user_id=None,
                action="review.reminder_sent",
                target_type="review_assignment",
                target_id=str(assignment.id),
                payload={
                    "days_pending": days_pending,
                    "reminder_count": reminder_count,
                    "stage": assignment.status,
                    "oversized_invitation_email_suppressed": suppress_invite_email,
                },
            )
        )
        stats["reminded"] += 1

    base = settings.frontend_base_url.rstrip("/")
    for digest in digests.values():
        reviewer = digest["reviewer"]
        if not notifications.wants(reviewer, "email_review"):
            continue
        subject, text, html = review_reminder_digest(
            reviewer.username,
            digest["items"][:10],
            f"{base}/studio/review?tab=assignments",
        )
        status = await notifications.record_email_digest(
            db,
            tenant_id=tenant_id,
            user_id=reviewer.id,
            event_type="review_reminder",
            recipient_email=reviewer.email,
            subject=subject,
            text=text,
            html=html,
            related_type="review_assignment",
            related_id=None,
        )
        if status == "sent":
            stats["emailed"] += 1

    await db.commit()
    return stats


async def run_rework_reminders(db: AsyncSession, *, tenant_id: Any) -> dict[str, int]:
    """Nudge authors before/at the revision deadline; never auto-reject."""
    now = datetime.now(UTC)
    stats = {"checked": 0, "due_soon": 0, "overdue": 0, "emailed": 0}
    rows = list(
        (
            await db.execute(
                select(Submission, User)
                .join(User, User.id == Submission.submitted_by)
                .where(
                    Submission.tenant_id == tenant_id,
                    Submission.status == "rework_requested",
                    Submission.rework_due_at.is_not(None),
                )
            )
        ).all()
    )
    stats["checked"] = len(rows)
    for submission, author in rows:
        due = submission.rework_due_at
        if due is None:
            continue
        if due.tzinfo is None:
            due = due.replace(tzinfo=UTC)
        remaining = due - now
        stage = None
        if remaining.total_seconds() <= 0:
            stage = "overdue"
        elif remaining <= timedelta(days=3):
            stage = "due_soon"
        if stage is None:
            continue

        # 同一截止日只提醒一次：重投/改期后 due_at 变化，会重新提醒。
        marker_action = f"submission.rework_{stage}"
        prior = (
            (
                await db.execute(
                    select(AuditLog).where(
                        AuditLog.tenant_id == tenant_id,
                        AuditLog.action == marker_action,
                        AuditLog.target_type == "submission",
                        AuditLog.target_id == str(submission.id),
                    )
                )
            )
            .scalars()
            .all()
        )
        if any((row.payload or {}).get("due_at") == due.isoformat() for row in prior):
            continue

        if stage == "overdue":
            days = max(0, (now - due).days)
            title = f"修回已逾期：{submission.title}"
            body = (
                f"作品 #{submission.id} 的修回截止已过 {days} 天。\n"
                "如果还需要修改，请尽快保存并点「重新提交修改稿」；"
                "如果决定放弃，可以在作品详情里主动撤稿。"
            )
            stats["overdue"] += 1
        else:
            days = max(0, remaining.days)
            title = f"修回即将到期：{submission.title}"
            body = (
                f"作品 #{submission.id} 的修回截止还有约 {days} 天（{due.date().isoformat()}）。\n"
                "改完后记得在详情页点「重新提交修改稿」，否则不会自动进入下一轮。"
            )
            stats["due_soon"] += 1

        await notifications.create(
            db,
            tenant_id=tenant_id,
            user_id=author.id,
            type_=f"submission.rework_{stage}",
            title=title,
            body=body,
            related_type="submission",
            related_id=str(submission.id),
        )
        db.add(
            AuditLog(
                tenant_id=tenant_id,
                actor_user_id=None,
                action=marker_action,
                target_type="submission",
                target_id=str(submission.id),
                payload={"due_at": due.isoformat(), "stage": stage},
            )
        )
        # 邮件也走发件箱，失败由调度器重试；邮件偏好由 record_email_digest 兜底。
        status = await notifications.record_email_digest(
            db,
            tenant_id=tenant_id,
            user_id=author.id,
            event_type="rework_reminder",
            recipient_email=author.email,
            subject=title,
            text=body,
            related_type="submission",
            related_id=str(submission.id),
        )
        if status == "sent":
            stats["emailed"] += 1

    await db.commit()
    return stats


def _age_days(assignment: ReviewAssignment, now: datetime) -> int:
    """Days since the relevant clock started (invite or acceptance)."""
    anchor = assignment.invited_at
    if assignment.status == "accepted" and assignment.responded_at is not None:
        anchor = assignment.responded_at
    if anchor is None:
        return 0
    if anchor.tzinfo is None:
        anchor = anchor.replace(tzinfo=UTC)
    return max(0, (now - anchor).days)


__all__ = [
    "REMIND_AFTER_DAYS",
    "REMIND_EVERY_DAYS",
    "REVIEW_DUE_DAYS",
    "decision_label",
    "run_overdue_reminders",
    "run_rework_reminders",
    "send_assignment_email",
    "send_decision_email",
]


def _unused_timedelta_marker() -> timedelta:  # pragma: no cover - keeps import honest
    return timedelta(days=1)
