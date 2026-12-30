"""Email outbox delivery and retry.

The business transaction only writes an ``EmailDigestRecord`` row. Automatic review
invitations are sent by the workflow scheduler. Other mail can be sent inline
and retried by the same worker on failure. Editors can also
trigger one manually from the workbench.
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.email import (
    EmailSender,
    configured_accounts,
    get_congrat_sender,
    get_email_sender,
    smtp_configured,
)
from app.core.logging import get_logger
from app.core.time import utcnow
from app.domain.notifications.models import EmailDigestRecord
from app.domain.notifications.services import recently_delivered, wants
from app.domain.review.invitations import oversized_auto_rounds
from app.domain.review.models import ReviewAssignment
from app.domain.submission.models import Submission
from app.models import Role, User, UserRole

logger = get_logger("rubbish.email_outbox")

MAX_ATTEMPTS = 5
RETRY_BASE_MINUTES = 5


class EmailOutboxConflict(Exception):
    """The row exists but its current state forbids another delivery."""


def _sender(channel: str) -> EmailSender:
    if channel == "congrat":
        return get_congrat_sender()
    return get_email_sender()


def _retry_delay(attempts: int) -> timedelta:
    return timedelta(minutes=min(60, RETRY_BASE_MINUTES * max(1, 2 ** (attempts - 1))))


def _task_id(record: EmailDigestRecord) -> int | None:
    assignment_id = record.related_id or ""
    if (
        record.related_type != "review_assignment"
        or not assignment_id.isascii()
        or not assignment_id.isdecimal()
        or len(assignment_id) > 10
        or int(assignment_id) > 2147483647
    ):
        return None
    return int(assignment_id)


async def _paused_reminder(db: AsyncSession, record: EmailDigestRecord) -> bool:
    # Only individually addressed reminders have a task reference. Scheduled
    # digests already omit paused items before grouping them by recipient.
    assignment_id = _task_id(record)
    if assignment_id is None:
        return False
    return bool(
        await db.scalar(
            select(ReviewAssignment.pending_reminder_email_paused).where(
                ReviewAssignment.tenant_id == record.tenant_id,
                ReviewAssignment.id == assignment_id,
                ReviewAssignment.reviewer_id == record.user_id,
                ReviewAssignment.status == "pending",
            )
        )
    )


async def _invitation_skip_reason(db: AsyncSession, record: EmailDigestRecord) -> str | None:
    """Re-check a delayed invitation without trusting a stale recipient or task."""
    assignment_id = _task_id(record)
    if assignment_id is None:
        return "skipped_obsolete"

    if db.get_bind().dialect.name == "postgresql":
        # Two distinct letters can be claimed by different workers for the same
        # reviewer. Serialize only invitation delivery, never lock the user row
        # during SMTP. Each transaction below handles at most one letter.
        await db.execute(
            text("SELECT pg_advisory_xact_lock(1936266801, CAST(:recipient AS integer))"),
            {"recipient": record.user_id},
        )
    reviewer = await db.scalar(
        select(User)
        .join(UserRole, UserRole.user_id == User.id)
        .join(Role, Role.id == UserRole.role_id)
        .where(
            User.tenant_id == record.tenant_id,
            UserRole.tenant_id == record.tenant_id,
            Role.tenant_id == record.tenant_id,
            Role.name.in_(("reviewer", "senior_reviewer")),
            User.id == record.user_id,
            User.is_active.is_(True),
        )
        .execution_options(populate_existing=True)
        .limit(1)
    )
    if reviewer is None or reviewer.email != record.recipient_email:
        return "skipped_obsolete"
    if not wants(reviewer, "email_review"):
        return "skipped_user_pref"
    pending = await db.scalar(
        select(ReviewAssignment)
        .join(Submission, Submission.id == ReviewAssignment.submission_id)
        .where(
            ReviewAssignment.tenant_id == record.tenant_id,
            Submission.tenant_id == record.tenant_id,
            ReviewAssignment.id == assignment_id,
            ReviewAssignment.reviewer_id == record.user_id,
            ReviewAssignment.status == "pending",
            Submission.status.in_(("pending", "under_review", "resubmitted")),
        )
    )
    if pending is None:
        return "skipped_obsolete"
    if (
        pending.assigned_by is None
        and await db.scalar(
            oversized_auto_rounds(record.tenant_id).where(
                ReviewAssignment.submission_id == pending.submission_id,
                ReviewAssignment.round == pending.round,
            )
        )
        is not None
    ):
        return "skipped_obsolete"
    if await recently_delivered(db, record):
        return "skipped_duplicate"
    return None


async def deliver_record(
    db: AsyncSession,
    record: EmailDigestRecord,
    *,
    manual: bool = False,
) -> str:
    """Attempt one delivery and update the outbox row in place."""
    now = utcnow()
    if not manual and (record.attempts or 0) >= MAX_ATTEMPTS:
        record.next_retry_at = None
        record.updated_at = now
        await db.flush()
        return record.status

    reason = None
    if record.event_type in ("assigned", "review_assignment"):
        reason = await _invitation_skip_reason(db, record)
    elif record.event_type == "reminder" and await _paused_reminder(db, record):
        reason = "skipped_obsolete"
    if reason:
        record.status = reason
        record.next_retry_at = None
        record.updated_at = utcnow()
        record.last_error = None
        await db.flush()
        return reason

    if record.channel != "congrat" and not settings.email_review_digest_enabled:
        # 总闸关闭属于“暂时不可发”，不是这封邮件的失败：不消耗 attempts，
        # 等运营重新打开后继续由调度器投递。
        record.status = "skipped_disabled"
        record.last_error = "Email review digest is disabled"
        record.next_retry_at = now + timedelta(minutes=RETRY_BASE_MINUTES)
        record.updated_at = now
        await db.flush()
        return record.status
    if record.channel == "congrat" and not configured_accounts():
        record.status = "skipped_no_smtp"
        record.last_error = "No configured SMTP account"
        record.next_retry_at = now + timedelta(minutes=RETRY_BASE_MINUTES)
        record.updated_at = now
        await db.flush()
        return record.status
    if record.channel != "congrat" and not smtp_configured():
        # SMTP 未配置同理：保持可重试的 skipped 状态，等配置恢复后再发。
        record.status = "skipped_no_smtp"
        record.last_error = "SMTP is not configured or disabled"
        record.next_retry_at = now + timedelta(minutes=RETRY_BASE_MINUTES)
        record.updated_at = now
        await db.flush()
        return record.status

    record.attempts = (record.attempts or 0) + 1
    record.updated_at = now
    try:
        await _sender(record.channel).send(
            to=record.recipient_email,
            subject=record.subject,
            body=record.body or "",
            html=record.html,
        )
        record.status = "sent"
        record.sent_at = utcnow()
        record.next_retry_at = None
        record.last_error = None
        return "sent"
    except Exception as exc:  # SMTP must never break the request
        record.status = "failed"
        record.last_error = str(exc)[:1000]
        record.next_retry_at = None if manual else now + _retry_delay(record.attempts)
        logger.warning(
            "email_outbox_delivery_failed",
            record_id=record.id,
            attempts=record.attempts,
            exc_info=True,
        )
        return "failed"
    finally:
        await db.flush()


async def retry_due_emails(db: AsyncSession, *, tenant_id: Any, limit: int = 20) -> dict[str, int]:
    """Deliver pending mail and retry transient failures, one committed row at a time."""
    now = utcnow()
    stmt = (
        select(EmailDigestRecord)
        .where(
            EmailDigestRecord.tenant_id == tenant_id,
            EmailDigestRecord.status.in_(
                ("queued", "failed", "skipped_no_smtp", "skipped_disabled")
            ),
            EmailDigestRecord.attempts < MAX_ATTEMPTS,
            EmailDigestRecord.next_retry_at.is_not(None),
            EmailDigestRecord.next_retry_at <= now,
        )
        .order_by(EmailDigestRecord.next_retry_at, EmailDigestRecord.id)
        .execution_options(populate_existing=True)
        .limit(1)
    )
    # 多进程/人工重试同时选中同一行时，只让一个投递者拿到行锁。
    if db.get_bind().dialect.name == "postgresql":
        stmt = stmt.with_for_update(skip_locked=True)
    stats = {"checked": 0, "sent": 0, "failed": 0, "skipped": 0}
    # Commit each delivery before waiting for the next SMTP rate-limit slot.
    # A shutdown midway must not requeue already confirmed recipients.
    for _ in range(limit):
        record = await db.scalar(stmt)
        if record is None:
            await db.commit()
            break
        status = await deliver_record(db, record)
        await db.commit()
        stats["checked"] += 1
        if status == "sent":
            stats["sent"] += 1
        elif status.startswith("skipped_"):
            stats["skipped"] += 1
        else:
            stats["failed"] += 1
    return stats


async def retry_record(db: AsyncSession, *, tenant_id: Any, record_id: int) -> EmailDigestRecord:
    stmt = select(EmailDigestRecord).where(
        EmailDigestRecord.id == record_id,
        EmailDigestRecord.tenant_id == tenant_id,
    )
    if db.get_bind().dialect.name == "postgresql":
        stmt = stmt.with_for_update()
    row = (await db.execute(stmt)).scalar_one_or_none()
    if row is None:
        raise LookupError("email record not found")
    if row.status == "sent":
        raise EmailOutboxConflict("这封邮件已经投递成功，不重复发送")
    if row.status == "queued":
        raise EmailOutboxConflict("这封邮件正在等待投递")
    if row.status in ("skipped_duplicate", "skipped_obsolete"):
        raise EmailOutboxConflict("重复通知或已失效的邀请不能重新发送")
    if row.status == "skipped_user_pref":
        raise EmailOutboxConflict("收件人已关闭这类邮件，不能由运营代发")
    await deliver_record(db, row, manual=True)
    await db.commit()
    await db.refresh(row)
    return row


__all__ = [
    "MAX_ATTEMPTS",
    "EmailOutboxConflict",
    "deliver_record",
    "retry_due_emails",
    "retry_record",
]
