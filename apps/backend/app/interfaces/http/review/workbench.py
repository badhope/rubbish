# mypy: ignore-errors
"""Separate workbenches: reviewer vs editor-in-chief / section editor.

The two workbenches are intentionally *not* the same list component:

- **Reviewer workbench** (``GET /review/workbench``): only two columns —
  ``待审`` (pending/accepted) and ``已审`` (completed). No assign actions,
  no editor queue. Each row carries a human due-date countdown and an
  overdue flag.

- **Editor workbench** (``GET /editor/workbench``): a four-stage
  pipeline ``待指派 → 评审中 → 待裁决 → 已决定`` with per-column
  counts, plus batch-assign / conflict-check / manual-remind endpoints.

Routing is split so a reviewer can never reach the editor queue by
accident (``require_reviewer`` vs ``require_editor`` on separate paths).
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import desc, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.deps import (
    ROLE_REVIEWER,
    ROLE_SENIOR_REVIEWER,
    require_editor,
    require_reviewer,
    require_tenant_id,
    user_has_role,
)
from app.core.db import get_db
from app.core.time import utcnow
from app.domain.notifications import services as notifications
from app.domain.notifications.models import EmailDigestRecord
from app.domain.review.models import ReviewAssignment, ReviewReport
from app.domain.submission.models import Submission, SubmissionVersion
from app.interfaces.http.review.coi import (
    ensure_no_declared_conflict,
    name_matches_author,
    reviewer_conflict_matches,
)
from app.models import AuditLog, User

router = APIRouter(tags=["workbench"])

DECIDED_STATUSES = ("accepted", "rejected")
ACTIVE_ASSIGNMENT_STATUSES = ("pending", "accepted")


async def _latest_version_map(db: AsyncSession, tenant_id: Any, ids: list[int]) -> dict[int, int]:
    """批量取每篇投稿的最大版本号，避免工作台逐条查版本表。"""
    if not ids:
        return {}
    rows = (
        await db.execute(
            select(SubmissionVersion.submission_id, func.max(SubmissionVersion.version))
            .where(
                SubmissionVersion.tenant_id == tenant_id,
                SubmissionVersion.submission_id.in_(ids),
            )
            .group_by(SubmissionVersion.submission_id)
        )
    ).all()
    return {
        int(submission_id): int(version)
        for submission_id, version in rows
        if submission_id is not None and version is not None
    }


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is not None and dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt


def _due_label(due_date: datetime | None, now: datetime) -> tuple[str | None, bool]:
    """Human countdown / overdue label for a due_date.

    Returns ``(label, is_overdue)``. ``(None, False)`` when no due date.
    Examples: "剩 2 天 6 小时" / "剩 3 小时" / "已超期 1 天".
    """
    if due_date is None:
        return None, False
    due_date = _as_utc(due_date) or due_date
    delta = due_date - now
    is_overdue = delta.total_seconds() < 0
    abs_seconds = abs(delta.total_seconds())
    days = int(abs_seconds // 86400)
    hours = int((abs_seconds % 86400) // 3600)
    if is_overdue:
        label = f"已超期 {days} 天" if days else "已超期"
    else:
        label = f"剩 {days} 天 {hours} 小时" if days else f"剩 {hours} 小时"
    return label, is_overdue


def _assignment_row(a: ReviewAssignment, now: datetime) -> dict[str, Any]:
    title = a.submission.title if a.submission else None
    atype = a.submission.type if a.submission else None
    due_label, is_overdue = _due_label(a.due_date, now)
    return {
        "assignment_id": a.id,
        "submission_id": a.submission_id,
        "title": title,
        "type": atype,
        "reviewer_id": a.reviewer_id,
        "reviewer_username": a.reviewer.username if a.reviewer else None,
        "status": a.status,
        "invited_at": a.invited_at,
        "due_date": a.due_date,
        "due_label": due_label,
        "is_overdue": is_overdue,
        "completed_at": a.completed_at,
        "reminder_count": a.reminder_count or 0,
        "report_id": a.report[0].id if a.report else None,
        "attachments": (a.report[0].attachments or []) if a.report else [],
    }


ASSIGNMENT_STATUS_LABELS = {
    "pending": "待回应",
    "accepted": "已接受",
    "declined": "已拒审",
    "completed": "已交报告",
    "cancelled": "已撤销",
}


def _current_round(assignments: list[ReviewAssignment]) -> int:
    rounds = [a.round or 1 for a in assignments]
    return max(rounds) if rounds else 1


def _assignment_row_editor(a: ReviewAssignment, now: datetime) -> dict[str, Any]:
    row = _assignment_row(a, now)
    row["status_label"] = ASSIGNMENT_STATUS_LABELS.get(a.status, a.status)
    row["round"] = a.round or 1
    row["slot"] = a.slot
    row["is_current"] = True
    return row


# ---------------------------------------------------------------------------
# Email digest side-channel status (honest "did it actually send?" summary)
# ---------------------------------------------------------------------------


def _smtp_fields_configured() -> bool:
    """True when the four SMTP credentials are all present.

    Deliberately *not* the same as ``core.email.smtp_configured()``: that
    function also requires ``email_outbound_enabled=True`` and
    ``email_backend=="smtp"``. The workbench banner answers a different
    question — "has the operator filled in host/port/user/password?" —
    so a half-configured box (credentials present but outbound switch
    off) still shows up as "configured" instead of silently looking
    identical to "never filled in".
    """
    return bool(
        settings.email_smtp_host
        and settings.email_smtp_port
        and settings.email_smtp_username
        and settings.email_smtp_password
    )


async def _email_digest_summary(db: AsyncSession, tenant_id: Any, now: datetime) -> dict[str, Any]:
    """Honest email-digest side-channel summary for the workbench banner.

    - ``enabled``         — operator switch ``email_review_digest_enabled``.
    - ``smtp_configured`` — host/port/user/password all filled (see above).
    - ``last_status``     — outcome of the most recent attempt, or null.
    - ``skipped_count``   — last-30d rows with status skipped_no_smtp / skipped_disabled
      (user-disabled copies are not counted as a system delivery problem).
    - ``failed_count``    — last-30d rows with status failed.
    - ``last_attempt_at`` — created_at of the most recent attempt, or null.

    Counts are tenant-scoped and windowed to the last 30 days so the
    banner stays current; the per-row audit trail lives behind
    ``GET /editor/workbench/email-digest/records``.
    """
    window = now - timedelta(days=30)

    skipped_count = int(
        (
            await db.execute(
                select(func.count(EmailDigestRecord.id)).where(
                    EmailDigestRecord.tenant_id == tenant_id,
                    EmailDigestRecord.created_at >= window,
                    EmailDigestRecord.status.in_(("skipped_no_smtp", "skipped_disabled")),
                )
            )
        ).scalar()
        or 0
    )
    failed_count = int(
        (
            await db.execute(
                select(func.count(EmailDigestRecord.id)).where(
                    EmailDigestRecord.tenant_id == tenant_id,
                    EmailDigestRecord.created_at >= window,
                    EmailDigestRecord.status == "failed",
                )
            )
        ).scalar()
        or 0
    )

    last = (
        await db.execute(
            select(EmailDigestRecord.status, EmailDigestRecord.created_at)
            .where(EmailDigestRecord.tenant_id == tenant_id)
            .order_by(desc(EmailDigestRecord.created_at))
            .limit(1)
        )
    ).first()

    return {
        "enabled": bool(settings.email_review_digest_enabled),
        "smtp_configured": _smtp_fields_configured(),
        "last_status": last[0] if last else None,
        "skipped_count": skipped_count,
        "failed_count": failed_count,
        "last_attempt_at": last[1] if last else None,
    }


# ---------------------------------------------------------------------------
# Reviewer workbench — two columns only
# ---------------------------------------------------------------------------


@router.get("/review/workbench")
async def reviewer_workbench(
    current_user: User = Depends(require_reviewer),
    db: AsyncSession = Depends(get_db),
    pending_preview: int | None = Query(default=None, ge=1, le=50),
) -> dict[str, Any]:
    """互评成员工作台：只有「待审」「已审」两栏。

    待审 = pending/accepted（待回应 + 已接受未交报告）；
    已审 = completed（已提交报告）。
    互评成员看不到主编的四栏与任何指派/裁决操作。
    pending_preview 只取最近几条待审用于工作台摘要，两栏仍返回完整数量。
    """
    now = utcnow()
    visible = (
        ReviewAssignment.reviewer_id == current_user.id,
        ReviewAssignment.tenant_id == current_user.tenant_id,
        ReviewAssignment.status.in_((*ACTIVE_ASSIGNMENT_STATUSES, "completed")),
    )
    query = (
        select(ReviewAssignment)
        .where(*visible)
        .options(
            selectinload(ReviewAssignment.submission).load_only(Submission.title, Submission.type),
            selectinload(ReviewAssignment.reviewer).load_only(User.username),
            selectinload(ReviewAssignment.report).load_only(
                ReviewReport.recommendation, ReviewReport.attachments
            ),
        )
        .order_by(desc(ReviewAssignment.invited_at), desc(ReviewAssignment.id))
    )
    counts: dict[str, int] | None = None
    if pending_preview is not None:
        counts = dict(
            (
                await db.execute(
                    select(ReviewAssignment.status, func.count())
                    .where(*visible)
                    .group_by(ReviewAssignment.status)
                )
            ).all()
        )
        query = query.where(ReviewAssignment.status.in_(ACTIVE_ASSIGNMENT_STATUSES)).limit(
            pending_preview
        )
    rows = (await db.scalars(query)).all()

    pending: list[dict[str, Any]] = []
    completed: list[dict[str, Any]] = []
    for a in rows:
        if a.status in ACTIVE_ASSIGNMENT_STATUSES:
            pending.append(_assignment_row(a, now))
        elif a.status == "completed":
            row = _assignment_row(a, now)
            # 已审栏附带推荐结论，便于互评成员自查
            rec = None
            if a.report:
                rec = a.report[0].recommendation
            row["recommendation"] = rec
            completed.append(row)

    return {
        "pending": {
            "count": len(pending)
            if counts is None
            else sum(counts.get(s, 0) for s in ACTIVE_ASSIGNMENT_STATUSES),
            "items": pending,
        },
        "completed": {
            "count": len(completed) if counts is None else counts.get("completed", 0),
            "items": completed,
        },
    }


# ---------------------------------------------------------------------------
# Editor workbench — four columns
# ---------------------------------------------------------------------------


@router.get("/editor/workbench")
async def editor_workbench(
    current_user: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """主编/分区整理工作台四栏：待指派 → 评审中 → 待裁决 → 已决定。

    每栏带计数。``评审中`` 展开每位互评成员的状态与剩余时间（超期整行高亮）；
    ``待裁决`` 汇总各互评意见。两栏互斥按当前阶段归位。
    """
    now = utcnow()
    tenant_id = require_tenant_id()

    # 互评广场的申请意愿只对“在途作品”有意义；先留空，等稿件查出来
    # 再按 submission_id 收窄审计日志，避免把多年历史审计整段读进内存。
    interest_by_sub: dict[int, list[str]] = {}

    latest_versions: dict[int, int] = {}

    def _base_row(s: Submission) -> dict[str, Any]:
        # 只认当前轮：重投后旧轮 assignment 保留追溯，但绝不能继续出现在
        # 评审中或「未交」状态里，否则拒审/旧轮会把主编误导成还在审。
        current_round = _current_round(s.review_assignments)
        round_rows = [a for a in s.review_assignments if (a.round or 1) == current_round]
        active = [a for a in round_rows if a.status in ACTIVE_ASSIGNMENT_STATUSES]
        done = [a for a in round_rows if a.status == "completed"]
        declined = [a for a in round_rows if a.status == "declined"]
        return {
            "submission_id": s.id,
            "title": s.title,
            "type": s.type,
            "discipline": s.discipline,
            "submitted_by": s.submitted_by,
            "status": s.status,
            "submitted_at": s.submitted_at,
            "current_round": current_round,
            "editor_note": s.editor_note,
            "author_response": s.author_response,
            "author_response_at": s.author_response_at,
            "rework_due_at": s.rework_due_at,
            "interest_count": len(interest_by_sub.get(s.id, [])),
            "interesters": interest_by_sub.get(s.id, [])[:5],
            "active_count": len(active),
            "completed_count": len(done),
            "declined_count": len(declined),
            "latest_version": latest_versions.get(s.id, 1),
        }

    # 在途作品（非已决定）才需要展开 assignment 做归位；状态下推到 SQL，
    # 避免把不断增长的「已决定」历史库整表加载进内存。
    submissions = (
        (
            await db.execute(
                select(Submission)
                .where(
                    Submission.tenant_id == tenant_id,
                    Submission.status.in_(
                        (
                            "pending",
                            "under_review",
                            "major_revision",
                            "minor_revision",
                            "rework_requested",
                            "resubmitted",
                        )
                    ),
                )
                .options(
                    selectinload(Submission.review_assignments).selectinload(
                        ReviewAssignment.reviewer
                    ),
                    selectinload(Submission.review_assignments).selectinload(
                        ReviewAssignment.report
                    ),
                )
                .order_by(desc(Submission.submitted_at), desc(Submission.id))
            )
        )
        .scalars()
        .all()
    )
    latest_versions.update(await _latest_version_map(db, tenant_id, [s.id for s in submissions]))

    in_flight_ids = [str(s.id) for s in submissions]
    if in_flight_ids:
        interest_rows = (
            await db.execute(
                select(AuditLog.target_id, AuditLog.payload, AuditLog.actor_user_id).where(
                    AuditLog.tenant_id == tenant_id,
                    AuditLog.action == "review.interest",
                    AuditLog.target_type == "submission",
                    AuditLog.target_id.in_(in_flight_ids),
                )
            )
        ).all()
        for row in interest_rows:
            try:
                submission_id = int(row.target_id or "")
            except (TypeError, ValueError):
                continue
            payload = row.payload if isinstance(row.payload, dict) else {}
            username = payload.get("reviewer_username") or f"#{row.actor_user_id}"
            interest_by_sub.setdefault(submission_id, []).append(username)

    to_assign: list[dict[str, Any]] = []
    in_review: list[dict[str, Any]] = []
    rework: list[dict[str, Any]] = []
    to_decide: list[dict[str, Any]] = []

    for s in submissions:
        current_round = _current_round(s.review_assignments)
        round_rows = [a for a in s.review_assignments if (a.round or 1) == current_round]
        active = [a for a in round_rows if a.status in ACTIVE_ASSIGNMENT_STATUSES]
        done = [a for a in round_rows if a.status == "completed"]
        declined = [a for a in round_rows if a.status == "declined"]
        distinct_done = {a.reviewer_id for a in done}

        base = _base_row(s)

        if s.status == "pending" and not active and not done:
            to_assign.append(base)
            continue

        if s.status == "under_review":
            assignment_items = [_assignment_row_editor(a, now) for a in round_rows]
            has_overdue = any(row["is_overdue"] for row in assignment_items)
            bucket = dict(base)
            bucket["assignments"] = assignment_items
            bucket["is_overdue"] = has_overdue
            # 拒审/撤销后没有任何在途互评成员：必须回到「待指派」，并明确
            # 告诉主编是改派还是补派，而不是继续挂在「评审中/未交」。
            if not active and len(distinct_done) < 1:
                bucket["needs_reassign"] = True
                bucket["reassign_reason"] = (
                    "互评成员拒绝了，换一位" if declined else "还没人接，补一位"
                )
                to_assign.append(bucket)
                continue
            if len(distinct_done) >= 1:
                recs = [
                    {
                        "reviewer_id": a.reviewer_id,
                        "reviewer_username": a.reviewer.username if a.reviewer else None,
                        "recommendation": _rec_of(a),
                        "report_id": a.report[0].id if a.report else None,
                    }
                    for a in done
                ]
                bucket["recommendations"] = recs
                to_decide.append(bucket)
            else:
                in_review.append(bucket)
            continue

        # 退回修改中单独成栏：主编需要看到作者是否已退回修改、上一轮编辑说明和
        # 退回修改说明，而不是把退回修改稿混在“评审中”。
        if s.status in ("major_revision", "minor_revision", "rework_requested", "resubmitted"):
            bucket = dict(base)
            bucket["assignments"] = [_assignment_row_editor(a, now) for a in round_rows]
            rework.append(bucket)

    # 已决定历史库：只取最近 50 篇 + 全量计数，分页下推到 SQL。
    decided_total = int(
        (
            await db.execute(
                select(func.count(Submission.id)).where(
                    Submission.tenant_id == tenant_id,
                    Submission.status.in_(DECIDED_STATUSES),
                )
            )
        ).scalar()
        or 0
    )
    decided_page = (
        (
            await db.execute(
                select(Submission)
                .where(
                    Submission.tenant_id == tenant_id,
                    Submission.status.in_(DECIDED_STATUSES),
                )
                .options(
                    selectinload(Submission.review_assignments).selectinload(
                        ReviewAssignment.reviewer
                    ),
                    selectinload(Submission.review_assignments).selectinload(
                        ReviewAssignment.report
                    ),
                )
                .order_by(desc(Submission.updated_at), desc(Submission.id))
                .limit(50)
            )
        )
        .scalars()
        .all()
    )
    latest_versions.update(await _latest_version_map(db, tenant_id, [s.id for s in decided_page]))
    decided = [_base_row(s) for s in decided_page]

    email_digest = await _email_digest_summary(db, tenant_id, now)

    # 每栏先给 50 篇，避免主编工作台一次渲染几百张卡片；count 仍是全量。
    def _page(items: list[dict[str, Any]]) -> dict[str, Any]:
        return {
            "count": len(items),
            "items": items[:50],
            "page_size": 50,
            "has_more": len(items) > 50,
        }

    return {
        "columns": {
            "to_assign": _page(to_assign),
            "in_review": _page(in_review),
            "rework": _page(rework),
            "to_decide": _page(to_decide),
            "decided": {
                "count": decided_total,
                "items": decided,
                "page_size": 50,
                "has_more": decided_total > 50,
            },
        },
        "email_digest": email_digest,
    }


def _rec_of(a: ReviewAssignment) -> str | None:
    if a.report:
        return a.report[0].recommendation
    return None


@router.get("/editor/workbench/reports")
async def search_editor_reports(
    q: str = Query(default="", max_length=200),
    limit: int = Query(default=50, ge=1, le=200),
    current_user: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """主编按标题/互评意见全文检索所有已完成报告。

    单盲只对作者成立：主编需要看到互评成员身份才能追溯与改派，因此本
    端点返回 reviewer_username。``round`` 保留历史轮次，避免重投后
    旧意见被误认为当前轮。
    """
    tenant_id = require_tenant_id()
    stmt = (
        select(ReviewReport, ReviewAssignment, Submission, User.username)
        .join(ReviewAssignment, ReviewReport.assignment_id == ReviewAssignment.id)
        .join(Submission, Submission.id == ReviewAssignment.submission_id)
        .join(User, User.id == ReviewAssignment.reviewer_id)
        .where(
            ReviewReport.tenant_id == tenant_id,
            ReviewAssignment.tenant_id == tenant_id,
            ReviewAssignment.status.in_(("completed", "cancelled")),
        )
    )
    term = q.strip()
    if term:
        like = f"%{term}%"
        stmt = stmt.where(
            or_(
                Submission.title.ilike(like),
                ReviewReport.comments_to_editor.ilike(like),
                ReviewReport.comments_to_author.ilike(like),
                User.username.ilike(like),
            )
        )
    rows = (await db.execute(stmt.order_by(desc(ReviewReport.submitted_at)).limit(limit))).all()
    items = []
    for report, assignment, submission, username in rows:
        score = None
        if isinstance(report.scores, dict):
            score = report.scores.get("score")
        items.append(
            {
                "report_id": report.id,
                "submission_id": submission.id,
                "submission_title": submission.title,
                "submission_status": submission.status,
                "reviewer_id": assignment.reviewer_id,
                "reviewer_username": username,
                "round": assignment.round or 1,
                "assignment_status": assignment.status,
                "slot": assignment.slot,
                "recommendation": report.recommendation,
                "score": score,
                "comments_to_editor": report.comments_to_editor,
                "comments_to_author": report.comments_to_author,
                "submitted_at": report.submitted_at,
            }
        )
    return {"count": len(items), "items": items}


# ---------------------------------------------------------------------------
# Email digest records audit trail (editor-only)
# ---------------------------------------------------------------------------


@router.get("/editor/workbench/email-digest/records")
async def editor_email_digest_records(
    status: str | None = Query(default=None, max_length=32),
    limit: int = Query(default=50, ge=1, le=200),
    current_user: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """最近邮件摘要投递记录，便于排查"为什么没发到"。

    每条带事件类型、收件人、主题、状态与时间。可按 ``status`` 过滤
    （``sent`` / ``failed`` / ``skipped_no_smtp`` / ``skipped_disabled`` /
    ``skipped_user_pref``）。
    仅 editor 及以上；互评成员不需要看运维侧审计。
    """
    tenant_id = require_tenant_id()
    allowed = {
        "sent",
        "failed",
        "skipped_no_smtp",
        "skipped_disabled",
        "skipped_user_pref",
        "skipped_duplicate",
        "skipped_obsolete",
        "queued",
    }
    where = [EmailDigestRecord.tenant_id == tenant_id]
    if status:
        if status not in allowed:
            raise HTTPException(
                status_code=422,
                detail=f"status must be one of {sorted(allowed)}",
            )
        where.append(EmailDigestRecord.status == status)

    rows = (
        (
            await db.execute(
                select(EmailDigestRecord)
                .where(*where)
                .order_by(desc(EmailDigestRecord.created_at))
                .limit(limit)
            )
        )
        .scalars()
        .all()
    )

    return {
        "count": len(rows),
        "items": [
            {
                "id": r.id,
                "event_type": r.event_type,
                "user_id": r.user_id,
                "recipient_email": r.recipient_email,
                "subject": r.subject,
                "status": r.status,
                "related_type": r.related_type,
                "related_id": r.related_id,
                "attempts": r.attempts,
                "last_error": r.last_error,
                "next_retry_at": r.next_retry_at,
                "sent_at": r.sent_at,
                "channel": r.channel,
                "can_retry": r.status in ("failed", "skipped_no_smtp"),
                "created_at": r.created_at,
            }
            for r in rows
        ],
    }


@router.post("/editor/workbench/email-digest/records/{record_id}/retry")
async def retry_email_digest_record(
    record_id: int,
    current_user: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Manual resend for a failed or SMTP-skipped email record."""
    from app.domain.notifications.email_outbox import EmailOutboxConflict, retry_record

    try:
        row = await retry_record(db, tenant_id=require_tenant_id(), record_id=record_id)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail="邮件记录不存在") from exc
    except EmailOutboxConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return {
        "id": row.id,
        "status": row.status,
        "attempts": row.attempts,
        "last_error": row.last_error,
        "sent_at": row.sent_at,
    }


# ---------------------------------------------------------------------------
# Reviewer workload (editor-in-chief / admin)
# ---------------------------------------------------------------------------


@router.get("/editor/workbench/reviewers")
async def reviewer_workload(
    current_user: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """互评成员负载与完成情况：接受中、已完成、逾期、累计邀请。

    只做聚合，不返回互评报告内容；供主编决定把新稿派给谁。
    """
    tenant_id = require_tenant_id()
    now = utcnow()
    active = ReviewAssignment.status.in_(ACTIVE_ASSIGNMENT_STATUSES)
    overdue = active & (ReviewAssignment.due_date.is_not(None)) & (ReviewAssignment.due_date < now)
    rows = (
        await db.execute(
            select(
                ReviewAssignment.reviewer_id,
                User.username,
                func.count(ReviewAssignment.id).label("total_count"),
                func.count(ReviewAssignment.id).filter(active).label("active_count"),
                func.count(ReviewAssignment.id)
                .filter(ReviewAssignment.status == "completed")
                .label("completed_count"),
                func.count(ReviewAssignment.id).filter(overdue).label("overdue_count"),
            )
            .join(User, User.id == ReviewAssignment.reviewer_id)
            .where(ReviewAssignment.tenant_id == tenant_id)
            .group_by(ReviewAssignment.reviewer_id, User.username)
            .order_by(desc("active_count"), desc("total_count"))
        )
    ).all()
    return {
        "count": len(rows),
        "items": [
            {
                "reviewer_id": r.reviewer_id,
                "username": r.username,
                "active_count": int(r.active_count),
                "completed_count": int(r.completed_count),
                "overdue_count": int(r.overdue_count),
                "total_count": int(r.total_count),
            }
            for r in rows
        ],
    }


# ---------------------------------------------------------------------------
# Batch assign
# ---------------------------------------------------------------------------


MAX_REVIEWERS_PER_SUBMISSION = 5


class BatchAssignItem(BaseModel):
    submission_id: int = Field(ge=1)
    reviewer_ids: list[int] = Field(default_factory=list, max_length=MAX_REVIEWERS_PER_SUBMISSION)


class BatchAssignBody(BaseModel):
    items: list[BatchAssignItem] = Field(min_length=1, max_length=20)
    due_days: int = Field(default=14, ge=1, le=90)


@router.post("/editor/workbench/batch-assign", status_code=status.HTTP_201_CREATED)
async def batch_assign(
    body: BatchAssignBody,
    current_user: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """批量勾选待指派作品，一次选互评成员并设截止时间。

    同一事务内创建全部 assignment，逐篇给互评成员发站内通知 + 邮件摘要。
    禁止指派给作品作者（自审）；重复指派跳过并记录原因。
    """
    tenant_id = require_tenant_id()
    now = utcnow()
    due = now + timedelta(days=body.due_days)
    # 自动派单已在上游限制为随机 5 人，这里只给被选中的那几位发定向邮件；
    # 外发层还有全局节流与同用户 30 分钟去重，避免连续轰炸。
    created: list[dict[str, Any]] = []
    skipped: list[dict[str, Any]] = []

    for item in body.items:
        sub = (
            await db.execute(
                select(Submission).where(
                    Submission.id == item.submission_id,
                    Submission.tenant_id == tenant_id,
                )
            )
        ).scalar_one_or_none()
        if sub is None:
            skipped.append({"submission_id": item.submission_id, "reason": "not_found"})
            continue
        if sub.status not in ("pending", "under_review", "resubmitted"):
            skipped.append({"submission_id": item.submission_id, "reason": f"status_{sub.status}"})
            continue

        for rid in item.reviewer_ids:
            if rid == sub.submitted_by:
                skipped.append(
                    {
                        "submission_id": item.submission_id,
                        "reviewer_id": rid,
                        "reason": "is_author",
                    }
                )
                continue
            reviewer = (
                await db.execute(
                    select(User).where(
                        User.id == rid,
                        User.tenant_id == tenant_id,
                        User.is_active.is_(True),
                    )
                )
            ).scalar_one_or_none()
            if reviewer is None:
                skipped.append(
                    {
                        "submission_id": item.submission_id,
                        "reviewer_id": rid,
                        "reason": "reviewer_not_found",
                    }
                )
                continue
            if not (
                await user_has_role(db, reviewer, ROLE_REVIEWER)
                or await user_has_role(db, reviewer, ROLE_SENIOR_REVIEWER)
            ):
                skipped.append(
                    {
                        "submission_id": item.submission_id,
                        "reviewer_id": rid,
                        "reason": "not_a_reviewer",
                    }
                )
                continue
            # 批量指派必须与单个指派、冲突提示同口径：署名作者同名
            # （疑似共同作者）不能被批量入口绕过。
            if name_matches_author(reviewer, sub):
                skipped.append(
                    {
                        "submission_id": item.submission_id,
                        "reviewer_id": rid,
                        "reason": "reviewer_name_conflict",
                        "message": "与署名作者同名，可能是共同作者，请换一位。",
                    }
                )
                continue
            try:
                await ensure_no_declared_conflict(
                    db, tenant_id=tenant_id, reviewer_id=rid, submission=sub
                )
            except HTTPException as exc:
                skipped.append(
                    {
                        "submission_id": item.submission_id,
                        "reviewer_id": rid,
                        "reason": "declared_conflict",
                        "message": (
                            exc.detail.get("message")
                            if isinstance(exc.detail, dict)
                            else str(exc.detail)
                        ),
                    }
                )
                continue

            existing_all = (
                (
                    await db.execute(
                        select(ReviewAssignment).where(
                            ReviewAssignment.submission_id == sub.id,
                            ReviewAssignment.tenant_id == tenant_id,
                        )
                    )
                )
                .scalars()
                .all()
            )
            last_round = max((a.round or 1 for a in existing_all), default=1)
            last_rows = [a for a in existing_all if (a.round or 1) == last_round]
            round_no = (
                last_round + 1
                if last_rows and all(a.status in ("cancelled", "declined") for a in last_rows)
                else last_round
            )
            used_slots = {a.slot for a in existing_all if (a.round or 1) == round_no and a.slot}
            dup = (
                await db.execute(
                    select(ReviewAssignment).where(
                        ReviewAssignment.submission_id == sub.id,
                        ReviewAssignment.reviewer_id == rid,
                        ReviewAssignment.round == round_no,
                        ReviewAssignment.tenant_id == tenant_id,
                    )
                )
            ).scalar_one_or_none()
            if dup is not None:
                skipped.append(
                    {"submission_id": sub.id, "reviewer_id": rid, "reason": "already_assigned"}
                )
                continue

            next_slot = 1
            while next_slot in used_slots:
                next_slot += 1
            used_slots.add(next_slot)
            a = ReviewAssignment(
                tenant_id=tenant_id,
                submission_id=sub.id,
                reviewer_id=rid,
                assigned_by=current_user.id,
                status="pending",
                due_date=due,
                round=round_no,
                slot=next_slot,
            )
            db.add(a)
            await db.flush()
            if (sub.triage_status or "pending") in ("pending", "rework"):
                sub.triage_status = "passed"
                sub.triaged_at = utcnow()
                sub.triaged_by = current_user.id

            # 站内通知（同事务）
            await notifications.create(
                db,
                tenant_id=tenant_id,
                user_id=rid,
                type_="review.invited",
                title=f"有一篇作品等你互评：{sub.title}",
                body=f"作品 #{sub.id} 已分到你的互评名单，截止 {due.date().isoformat()}。去互评台看看，接不接都由你。",
                related_type="review_assignment",
                related_id=str(a.id),
            )
            # 邮件摘要落库（未配置 SMTP 时记录 skipped_no_smtp，不假装已发）。
            # 仅对被指派的审稿人定向发送（自动派单上游已限制为随机 5 人）。
            from app.core.email_templates import review_assigned

            subject, text, html = review_assigned(
                reviewer.username,
                sub.title,
                f"{settings.frontend_base_url.rstrip('/')}/studio/review?tab=assignments&assignment={a.id}",
                body.due_days,
            )
            await notifications.record_email_digest(
                db,
                tenant_id=tenant_id,
                user_id=rid,
                event_type="assigned",
                # Automatic dispatch runs in the author's HTTP request. Do not
                # keep it open for the SMTP transport and its rate limiter.
                defer_delivery=current_user.id is None,
                recipient_email=reviewer.email,
                subject=subject,
                text=text,
                html=html,
                related_type="review_assignment",
                related_id=str(a.id),
            )

            if sub.status == "pending":
                sub.status = "under_review"

            db.add(
                AuditLog(
                    tenant_id=tenant_id,
                    actor_user_id=current_user.id,
                    action="review.batch_assign",
                    target_type="submission",
                    target_id=str(sub.id),
                    payload={"reviewer_id": rid, "assignment_id": a.id, "due_days": body.due_days},
                )
            )
            created.append(
                {
                    "submission_id": sub.id,
                    "reviewer_id": rid,
                    "assignment_id": a.id,
                    "due_date": due,
                }
            )

    await db.commit()
    return {"created": created, "skipped": skipped, "created_count": len(created)}


class AutoAssignBody(BaseModel):
    submission_ids: list[int] = Field(min_length=1, max_length=20)
    reviewers_per_paper: int = Field(default=2, ge=1, le=MAX_REVIEWERS_PER_SUBMISSION)
    due_days: int = Field(default=14, ge=1, le=90)


@router.post("/editor/workbench/auto-assign", status_code=status.HTTP_201_CREATED)
async def auto_assign(
    body: AutoAssignBody,
    current_user: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """按固定规则自动配齐互评成员（默认每篇 2 人）。

    规则顺序（不写死在数据库里，每次可解释）：
    1. 只从候选池里排除已指派、作者本人、同名作者、同机构/已声明冲突的人；
    2. 审稿领域命中作品学科的人排前面；
    3. 再用「在手待办 + 本次已计划」的总量升序，最后看历史匹配分；
    4. 只补到目标人数，已有完整评审的不重复派人。

    自动配齐仍然走 ``batch_assign``，通知、邮件、审计、round/slot
    全部复用既有链路，不另造一套派单。
    """
    tenant_id = require_tenant_id()
    plans: list[dict[str, Any]] = []
    skipped: list[dict[str, Any]] = []
    items: list[BatchAssignItem] = []
    planned_load: dict[int, int] = {}

    # 延后导入，避免 review 与 submission 路由模块在启动时互相导入。
    from app.interfaces.http.submission.routes_editor import list_reviewer_candidates

    for submission_id in body.submission_ids:
        sub = (
            await db.execute(
                select(Submission).where(
                    Submission.id == submission_id,
                    Submission.tenant_id == tenant_id,
                )
            )
        ).scalar_one_or_none()
        if sub is None:
            skipped.append({"submission_id": submission_id, "reason": "not_found"})
            continue
        if sub.status not in ("pending", "under_review", "resubmitted"):
            skipped.append({"submission_id": submission_id, "reason": f"status_{sub.status}"})
            continue

        existing = (
            (
                await db.execute(
                    select(ReviewAssignment).where(
                        ReviewAssignment.submission_id == sub.id,
                        ReviewAssignment.tenant_id == tenant_id,
                    )
                )
            )
            .scalars()
            .all()
        )
        current_round = max((a.round or 1 for a in existing), default=1)
        filled = [
            a
            for a in existing
            if (a.round or 1) == current_round and a.status in ("pending", "accepted", "completed")
        ]
        already_assigned = {a.reviewer_id for a in existing if (a.round or 1) == current_round}
        need = body.reviewers_per_paper - len(filled)
        if need <= 0:
            skipped.append(
                {
                    "submission_id": submission_id,
                    "reason": "already_full",
                    "filled": len(filled),
                }
            )
            continue

        try:
            candidates_resp = await list_reviewer_candidates(
                limit=200,
                submission_id=submission_id,
                discipline=None,
                _=current_user,
                db=db,
            )
        except HTTPException as exc:
            skipped.append(
                {
                    "submission_id": submission_id,
                    "reason": "candidate_lookup_failed",
                    "message": str(exc.detail),
                }
            )
            continue

        pool = [
            candidate
            for candidate in candidates_resp.data
            if candidate.id != sub.submitted_by
            and not candidate.conflict
            and candidate.id not in already_assigned
        ]
        if not pool:
            skipped.append(
                {
                    "submission_id": submission_id,
                    "reason": "no_candidate",
                    "message": "没有可派且无冲突的互评成员",
                }
            )
            continue

        sub_discipline = sub.discipline

        def _rank(
            candidate: Any, sub_discipline: str | None = sub_discipline
        ) -> tuple[int, int, int, str]:
            discipline_match = bool(
                sub_discipline
                and sub_discipline in (getattr(candidate, "reviewer_disciplines", None) or [])
            )
            load = int(getattr(candidate, "active_assignments", 0) or 0) + planned_load.get(
                candidate.id, 0
            )
            # 领域命中优先；同领域内按在手量最少；最后用系统匹配分兜底。
            return (
                0 if discipline_match else 1,
                load,
                -int(getattr(candidate, "score", 0) or 0),
                str(getattr(candidate, "username", "") or ""),
            )

        ranked = sorted(pool, key=_rank)
        chosen = ranked[:need]
        if len(chosen) < need:
            skipped.append(
                {
                    "submission_id": submission_id,
                    "reason": "not_enough_candidates",
                    "need": need,
                    "available": len(chosen),
                }
            )
        if not chosen:
            continue

        for candidate in chosen:
            planned_load[candidate.id] = planned_load.get(candidate.id, 0) + 1
            discipline_match = bool(
                sub.discipline
                and sub.discipline in (getattr(candidate, "reviewer_disciplines", None) or [])
            )
            plans.append(
                {
                    "submission_id": submission_id,
                    "reviewer_id": candidate.id,
                    "username": candidate.username,
                    "reason": (
                        "审稿领域命中" if discipline_match else "无同领域候选，按历史匹配与负载补位"
                    ),
                    "discipline_match": discipline_match,
                    "active_assignments": int(getattr(candidate, "active_assignments", 0) or 0),
                    "score": int(getattr(candidate, "score", 0) or 0),
                }
            )
        items.append(
            BatchAssignItem(submission_id=submission_id, reviewer_ids=[c.id for c in chosen])
        )

    if not items:
        return {
            "created": [],
            "skipped": skipped,
            "created_count": 0,
            "plans": plans,
        }

    result = await batch_assign(
        BatchAssignBody(items=items, due_days=body.due_days),
        current_user=current_user,
        db=db,
    )
    return {
        "created": result["created"],
        "skipped": [*skipped, *result["skipped"]],
        "created_count": result["created_count"],
        "plans": plans,
    }


# ---------------------------------------------------------------------------
# Conflict check (provenance / COI hints)
# ---------------------------------------------------------------------------


class ConflictCheckBody(BaseModel):
    submission_id: int = Field(ge=1)
    reviewer_ids: list[int] = Field(min_length=1, max_length=20)


@router.post("/editor/workbench/conflicts")
async def check_conflicts(
    body: ConflictCheckBody,
    current_user: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """指派前的利益冲突提示：作者/共同作者 → 黄色警告默认不选；
    同单位/年度声明命中时与指派端点同口径拦为硬警告。
    """
    tenant_id = require_tenant_id()
    sub = (
        await db.execute(
            select(Submission).where(
                Submission.id == body.submission_id,
                Submission.tenant_id == tenant_id,
            )
        )
    ).scalar_one_or_none()
    if sub is None:
        raise HTTPException(status_code=404, detail="Submission not found")

    out: list[dict[str, Any]] = []
    for rid in body.reviewer_ids:
        reviewer = (
            await db.execute(
                select(User).where(
                    User.id == rid,
                    User.tenant_id == tenant_id,
                    User.is_active.is_(True),
                )
            )
        ).scalar_one_or_none()
        if reviewer is None:
            out.append({"reviewer_id": rid, "exists": False, "warning": "用户不存在或已停用"})
            continue

        is_submitter = rid == sub.submitted_by
        name_match = name_matches_author(reviewer, sub)
        conflict_matches, declaration = await reviewer_conflict_matches(
            db, tenant_id=tenant_id, reviewer_id=rid, submission=sub
        )
        own_count = (
            await db.execute(
                select(func.count(Submission.id)).where(
                    Submission.submitted_by == rid,
                    Submission.tenant_id == tenant_id,
                )
            )
        ).scalar_one()
        own_count = int(own_count or 0)

        warnings: list[str] = []
        hard_conflict = False
        if is_submitter:
            warnings.append("不能自己评自己：这位就是作品提交人")
            hard_conflict = True
        if name_match:
            warnings.append("和作者实名/显示名/账号名重合：可能是共同作者，请换一位")
            hard_conflict = True
        if conflict_matches:
            warnings.append(f"系统检测到可核验利益冲突：{'、'.join(conflict_matches)}")
            hard_conflict = True
        if own_count > 0:
            warnings.append(
                f"这位已经有 {own_count} 篇作品。同单位或利益关系系统看不出来，需要你判断。"
            )

        # 默认不选：命中作者/共同作者/声明冲突硬警告；仅"已有作品"黄警仍默选。
        default_selected = not hard_conflict
        out.append(
            {
                "reviewer_id": rid,
                "username": reviewer.username,
                "exists": True,
                "is_submitter": is_submitter,
                "name_matches_author": name_match,
                "conflict_matches": conflict_matches,
                "coi_declared": declaration is not None,
                "coi_year": declaration.year if declaration is not None else None,
                "own_submission_count": own_count,
                "warnings": warnings,
                "warning": bool(warnings),
                "default_selected": default_selected,
            }
        )
    return {"submission_id": body.submission_id, "candidates": out}


# ---------------------------------------------------------------------------
# Manual remind (催审)
# ---------------------------------------------------------------------------


class RemindBody(BaseModel):
    assignment_ids: list[int] = Field(min_length=1, max_length=50)


@router.post("/editor/workbench/remind")
async def remind_reviewers(
    body: RemindBody,
    current_user: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """手动催审：给未交报告的互评成员发站内通知 + 邮件摘要。

    仅作用于 pending/accepted（未完成）的 assignment；completed/declined/cancelled 跳过。
    更新 last_reminded_at 与 reminder_count。
    """
    tenant_id = require_tenant_id()
    now = utcnow()
    reminded: list[dict[str, Any]] = []

    for aid in body.assignment_ids:
        a = (
            await db.execute(
                select(ReviewAssignment)
                .where(
                    ReviewAssignment.id == aid,
                    ReviewAssignment.tenant_id == tenant_id,
                )
                .options(
                    selectinload(ReviewAssignment.submission),
                    selectinload(ReviewAssignment.reviewer),
                )
            )
        ).scalar_one_or_none()
        if a is None:
            continue
        if a.status not in ACTIVE_ASSIGNMENT_STATUSES:
            continue
        reviewer = a.reviewer
        sub = a.submission
        title = sub.title if sub else f"#{a.submission_id}"

        await notifications.create(
            db,
            tenant_id=tenant_id,
            user_id=a.reviewer_id,
            type_="review.reminder",
            title=f"互评提醒：{title}",
            body=f"还有一份互评意见没交，截止 {a.due_date.date().isoformat() if a.due_date else '未定'}。不用写漂亮，把判断说清楚就好。",
            related_type="review_assignment",
            related_id=str(a.id),
        )
        # An email pause must not cancel the task or suppress the in-app notice.
        if not a.reminder_email_paused:
            from app.core.email_templates import review_reminder

            invited = _as_utc(a.invited_at) or now
            days_pending = max(0, (now - invited).days)
            subject, text, html = review_reminder(
                reviewer.username if reviewer else "互评成员",
                title,
                f"{settings.frontend_base_url.rstrip('/')}/studio/review?tab=assignments&assignment={a.id}",
                days_pending,
            )
            await notifications.record_email_digest(
                db,
                tenant_id=tenant_id,
                user_id=a.reviewer_id,
                event_type="reminder",
                recipient_email=reviewer.email if reviewer else "",
                subject=subject,
                text=text,
                html=html,
                related_type="review_assignment",
                related_id=str(a.id),
            )

        a.last_reminded_at = now
        a.reminder_count = (a.reminder_count or 0) + 1
        db.add(
            AuditLog(
                tenant_id=tenant_id,
                actor_user_id=current_user.id,
                action="review.reminder_manual",
                target_type="review_assignment",
                target_id=str(a.id),
                payload={
                    "reminder_count": a.reminder_count,
                    "reminder_email_paused": a.reminder_email_paused,
                },
            )
        )
        reminded.append(
            {
                "assignment_id": a.id,
                "reviewer_id": a.reviewer_id,
                "reminder_email_paused": a.reminder_email_paused,
            }
        )

    await db.commit()
    return {"reminded": reminded, "reminded_count": len(reminded)}


# late import to avoid circular (settings needed for base URL)
from app.core.config import settings  # noqa: E402
