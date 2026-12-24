"""Submission API routes — 编辑与互评侧（分派互评 / 分配 / 报告 / 裁决 / 匿名稿）。

从 routes.py（52KB 单文件）拆出。router 来自 routes.py，本模块在其上
追加端点；注册顺序见 routes.py 文件末尾的底部 import。
"""

from __future__ import annotations

from datetime import datetime, timedelta
from types import SimpleNamespace
from typing import Any, cast
from uuid import uuid4

from fastapi import Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select, update
from sqlalchemy.engine import CursorResult
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.deps import (
    ROLE_EDITOR,
    ROLE_REVIEWER,
    ROLE_SENIOR_REVIEWER,
    get_current_user,
    require_chief_editor,
    require_editor,
    require_tenant_id,
    user_has_role,
)
from app.core.db import get_db
from app.core.logging import get_logger
from app.core.schemas import PaginationMeta
from app.core.time import utcnow
from app.core.tracks import submission_content_track
from app.domain.catalog.models import Resource
from app.domain.catalog.visibility import as_aware, is_public_resource
from app.domain.follows.fanout import notify_publication
from app.domain.notifications import services as notifications
from app.domain.review.models import ReviewAssignment, ReviewReport
from app.domain.submission._helpers import (
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
    _materialize_resource_from_submission,
)
from app.domain.submission.models import Submission, SubmissionVersion
from app.interfaces.http.review.coi import (
    current_coi_year,
    declaration_matches,
    declarations_for_reviewers,
    ensure_no_declared_conflict,
    institution_matches,
    name_matches_author,
)
from app.interfaces.http.review.schemas import (
    AssignmentCreate,
    AssignmentListResponse,
    AssignmentResponse,
    ReviewReportResponse,
)
from app.interfaces.http.submission.responses import _get_or_404, _list_submissions, _to_response
from app.interfaces.http.submission.routes import router
from app.interfaces.http.submission.schemas import (
    AnonymizedFileUpdate,
    MessageResponse,
    ReviewerCandidate,
    ReviewerCandidateListResponse,
    ReworkRequest,
    SubmissionDecision,
    SubmissionListResponse,
    SubmissionResponse,
    TriageRequest,
    WaiveReviewRequest,
)
from app.models import AuditLog, Role, User, UserRole

logger = get_logger("rubbish.submission.editor")


async def _may_manage_own_submission(db: AsyncSession, user: User) -> bool:
    """主编与站点管理员可管理本人投稿；普通编辑仍受利益冲突限制。

    此前一刀切按 ``submitted_by == current_user.id`` 拒绝，导致站长自己的投稿
    在编辑工作台打开「互评分配」直接 403（页面只显示加载失败），也无人能替
    自己的稿件分派互评。冲突回避仍保留：编辑不得把自己指派为互评成员，
    互评成员也不得接受/提交本人投稿的评审。
    """
    return bool(user.is_admin or await user_has_role(db, user, "editor_in_chief"))


@router.get("/triage", response_model=SubmissionListResponse)
async def list_triage_queue(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    _: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> SubmissionListResponse:
    """P1-9 基础检查队列：只返回尚未基础检查的 pending 作品，最老的排前面。"""
    tenant_id = require_tenant_id()
    base = select(Submission).where(
        Submission.tenant_id == tenant_id,
        Submission.status.in_(("pending", "resubmitted")),
        Submission.triage_status == "pending",
    )
    total = int(
        (
            await db.execute(
                select(func.count(Submission.id)).where(
                    Submission.tenant_id == tenant_id,
                    Submission.status.in_(("pending", "resubmitted")),
                    Submission.triage_status == "pending",
                )
            )
        ).scalar_one()
    )
    rows = (
        (
            await db.execute(
                base.order_by(Submission.submitted_at.asc())
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
        )
        .scalars()
        .all()
    )
    return SubmissionListResponse(
        data=[_to_response(row) for row in rows],
        meta=PaginationMeta(
            total=total,
            page=page,
            page_size=page_size,
            total_pages=(total + page_size - 1) // page_size,
        ),
    )


@router.post("/{submission_id}/triage", response_model=SubmissionResponse)
async def triage_submission(
    submission_id: int,
    body: TriageRequest,
    current_user: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> SubmissionResponse:
    """P1-9 两段式基础检查：先由编辑判断，再进入同行评审或退回。

    - send_to_review：记录“已送互评”，状态仍为 pending，随后分派互评成员；
    - return_for_revision：置 major_revision，作者可修改后重投；
    - desk_reject：直接不通过，不进入同行评审。
    """
    entry = await _get_or_404(db, submission_id)
    if current_user.id == entry.submitted_by and not await _may_manage_own_submission(
        db, current_user
    ):
        raise HTTPException(status_code=403, detail="Cannot triage own submission")
    if entry.status not in ("pending", "resubmitted"):
        raise HTTPException(
            status_code=400,
            detail=f"Cannot triage submission in status '{entry.status}'",
        )
    if (entry.triage_status or "pending") != "pending":
        raise HTTPException(
            status_code=409,
            detail=f"Submission already triaged as '{entry.triage_status}'",
        )
    note = body.note.strip()
    if (
        body.decision in ("return_for_revision", "desk_reject", "request_materials")
        and len(note) < 10
    ):
        raise HTTPException(
            status_code=422,
            detail="退回修改、补材料或直接不通过必须写至少 10 字理由，作者需要知道下一步怎么做。",
        )

    now = utcnow()
    entry.triage_note = note or None
    entry.triaged_at = now
    entry.triaged_by = current_user.id
    if body.decision == "send_to_review":
        entry.triage_status = "passed"
    elif body.decision == "return_for_revision":
        entry.triage_status = "rework"
        entry.status = "major_revision"
        entry.editor_note = note
        entry.reviewed_by = current_user.id
        entry.reviewed_at = now
    elif body.decision == "request_materials":
        # 补材料是独立的基础检查状态：作者补齐后重投，作品重新进入基础检查队列，
        # 不与“退回修改”的退回修改语义混在一起。
        entry.triage_status = "materials"
        entry.status = "major_revision"
        entry.editor_note = note
        entry.reviewed_by = current_user.id
        entry.reviewed_at = now
    else:
        entry.triage_status = "rejected"
        entry.status = "rejected"
        entry.editor_note = note
        entry.reviewed_by = current_user.id
        entry.reviewed_at = now

    if body.decision == "send_to_review":
        # 送审是作者最该知道的一步：稿子从“待检查”变成“正在评审”，
        # 但状态仍在 pending/under_review 之间走，列表里看不出变化。
        # 这里补一条站内通知，别让作者等到审稿意见回来才知道已经送出去了。
        type_ = "submission.triage_review"
        title = f"作品已送同行评审：{entry.title}"
        body_text = (
            f"作品 #{entry.id} 通过了基础检查，已经进入同行评审。\n"
            "审稿意见回来后，编辑部会在这里告诉你下一步。"
        )
        if note:
            body_text += f"\n站务说明：{note}"
        await notifications.create(
            db,
            tenant_id=entry.tenant_id,
            user_id=entry.submitted_by,
            type_=type_,
            title=title,
            body=body_text,
            related_type="submission",
            related_id=str(entry.id),
        )
    elif body.decision in ("return_for_revision", "desk_reject", "request_materials"):
        if body.decision == "return_for_revision":
            type_ = "submission.triage_rework"
            title = f"作品需要修改：{entry.title}"
            body_text = (
                f"作品 #{entry.id} 已经看过一遍。\n建议先改一改，再放回来。\n站务说明：{note}"
            )
        elif body.decision == "request_materials":
            type_ = "submission.triage_materials"
            title = f"作品需要补充材料：{entry.title}"
            body_text = (
                f"作品 #{entry.id} 还缺一些材料。\n"
                "按站务说明补齐后，在「我的稿件」重新提交；补齐后会重新进入基础检查。\n"
                f"站务说明：{note}"
            )
        else:
            type_ = "submission.triage_rejected"
            title = f"作品没通过基础检查：{entry.title}"
            body_text = f"作品 #{entry.id} 这一次没有通过。\n本次不会进入互评。\n站务说明：{note}"
        await notifications.create(
            db,
            tenant_id=entry.tenant_id,
            user_id=entry.submitted_by,
            type_=type_,
            title=title,
            body=body_text,
            related_type="submission",
            related_id=str(entry.id),
        )
    db.add(
        AuditLog(
            tenant_id=current_user.tenant_id,
            actor_user_id=current_user.id,
            action="submission.triage",
            target_type="submission",
            target_id=str(entry.id),
            payload={"decision": body.decision, "note": note},
        )
    )
    await db.commit()
    await db.refresh(entry)
    if body.decision == "send_to_review":
        # 初筛通过（含补材料重投后回到基础检查队列的稿子）即自动派给
        # 全部合格且无冲突的审稿人，不再停在「待指派」等编辑逐个勾选。
        from app.application.review_auto_dispatch import auto_assign_all_reviewers

        try:
            dispatched = await auto_assign_all_reviewers(db, entry)
            await db.refresh(entry)
            logger.info(
                "triage_auto_dispatched submission_id=%s created=%s",
                entry.id,
                dispatched.get("created_count", 0),
            )
        except Exception:
            logger.exception("triage_auto_dispatch_failed submission_id=%s", entry.id)
            await db.rollback()
            await db.refresh(entry)
    # 退回修改/补材料的邮件与站内通知成对：作者不看站内消息时也能收到
    # 下一步要求。best-effort，失败不反转业务；发信池会按并发与熔断接管。
    if body.decision in ("return_for_revision", "request_materials"):
        try:
            author = (
                await db.execute(select(User).where(User.id == entry.submitted_by))
            ).scalar_one_or_none()
            if author is not None:
                from app.domain.submission.review_reminders import send_decision_email

                await send_decision_email(
                    author,
                    submission_title=entry.title,
                    decision=(
                        "triage_rework"
                        if body.decision == "return_for_revision"
                        else "triage_materials"
                    ),
                    note=note,
                    submission_id=entry.id,
                    db=db,
                    tenant_id=entry.tenant_id,
                    event_type="triage_decision",
                )
        except Exception:
            logger.warning("triage_email_dispatch_failed", submission_id=entry.id, exc_info=True)
    return _to_response(entry)


@router.get("/pending", response_model=SubmissionListResponse)
async def list_pending_submissions(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    # 编辑队列不再按赛道（serious / absurd）分栏；赛道仍用于作品类型标签
    # 与目录分区，文章气质另有 absurdity_index。
    _: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> SubmissionListResponse:
    """List pending submissions awaiting review (editor+).

    包含 pending（待分配互评成员）与 under_review（已分配互评成员但未出决定）。
    """
    tenant_id = require_tenant_id()
    query = select(Submission).where(
        Submission.status.in_(("pending", "under_review")),
        Submission.tenant_id == tenant_id,
    )
    return await _list_submissions(db, query, page, page_size)


def _norm_terms(values: list[str] | None) -> set[str]:
    """Normalize free-text keywords/tags for overlap scoring."""
    return {str(value).strip().lower() for value in (values or []) if str(value).strip()}


def _candidate_score(
    *,
    current: Submission | None,
    history: list[Submission],
    active_count: int,
    reviewer_tags: list[str] | None = None,
    reviewer_disciplines: list[str] | None = None,
    discipline_names: dict[str, str] | None = None,
) -> tuple[int, list[str], list[str]]:
    """A transparent, explainable 0–100 match score.

    This is deliberately not a black-box model: editors must be able to see
    why someone ranks first. We use the metadata that already exists (discipline,
    subdiscipline, keywords/tags, review history, current load) rather than
    pretending the platform has expertise tags it does not have yet.
    """
    reasons: list[str] = []
    matched: list[str] = []
    score = 0
    if current is not None:
        if current.discipline and any(item.discipline == current.discipline for item in history):
            score += 40
            reasons.append(f"同话题：{current.discipline}")
        declared_names = {
            (discipline_names or {}).get(slug, slug) for slug in (reviewer_disciplines or [])
        }
        if current.discipline and current.discipline in declared_names:
            score += 35
            reasons.append(f"自选话题命中：{current.discipline}")
        if current.subdiscipline and any(
            item.subdiscipline == current.subdiscipline for item in history
        ):
            score += 15
            reasons.append(f"同方向：{current.subdiscipline}")

        current_terms = _norm_terms([*current.keywords, *current.tags])
        history_terms: set[str] = set()
        for item in history:
            history_terms.update(_norm_terms([*item.keywords, *item.tags]))
        overlap = sorted(current_terms & history_terms)
        if overlap:
            score += min(30, len(overlap) * 6)
            matched = overlap[:5]
            reasons.append(f"关键词重合：{', '.join(matched)}")

        tag_overlap = sorted(current_terms & _norm_terms(reviewer_tags))
        if tag_overlap:
            score += min(25, len(tag_overlap) * 8)
            if not matched:
                matched = tag_overlap[:5]
            reasons.append(f"能力标签重合：{', '.join(tag_overlap[:5])}")

    completed = len(history)
    if completed:
        score += min(10, completed * 2)
        reasons.append(f"已完成 {completed} 篇互评")
    if active_count:
        score -= min(20, active_count * 5)
        reasons.append(f"手头还有 {active_count} 篇")
    else:
        reasons.append("手头没有待办")

    return max(0, min(100, score)), reasons, matched


@router.get("/reviewer-candidates", response_model=ReviewerCandidateListResponse)
async def list_reviewer_candidates(
    limit: int = Query(default=200, ge=1, le=1000),
    submission_id: int | None = Query(default=None, ge=1),
    discipline: str | None = Query(
        default=None,
        max_length=100,
        pattern=r"^[a-z0-9][a-z0-9-]{0,99}$",
    ),
    _: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> ReviewerCandidateListResponse:
    """可被指派的互评成员 + 可解释匹配分。

    供编辑工作台的下拉使用：之前走 /admin/users，非 admin 的 editor
    会拿到 403，导致「没有可指派的互评成员」。L6 资深互评成员与 L5 共用
    候选池（与 require_reviewer 同口径）。传 ``submission_id`` 时按
    学科/子领域/关键词重合、历史互评量与当前负载排序；不传时仍按
    用户名返回，保持旧调用兼容。

    ``discipline`` 在服务端先筛再用 ``limit`` 截断。此前前端只对前 200
    人做客户端过滤，候选池一大就会把后面的同方向成员藏起来。
    """
    tenant_id = require_tenant_id()
    rows = (
        await db.execute(
            select(
                User.id,
                User.username,
                User.email,
                User.display_name,
                User.real_name,
                User.affiliation,
                User.department,
                User.reviewer_tags,
                User.reviewer_disciplines,
            )
            .join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .where(
                User.tenant_id == tenant_id,
                User.is_active.is_(True),
                User.deleted_at.is_(None),
                UserRole.tenant_id == tenant_id,
                Role.tenant_id == tenant_id,
                Role.name.in_([ROLE_REVIEWER, ROLE_SENIOR_REVIEWER]),
            )
            .order_by(User.username.asc())
        )
    ).all()
    # 同一人可能同时持有 reviewer 与 senior_reviewer 两个角色，按角色 join
    # 后会返回两行；候选池是按“人”选的，去重后再算分、截断，否则编辑部
    # 的下拉里同一个人会出现两次，指派时也容易重复点。
    deduped: dict[int, object] = {}
    for row in rows:
        deduped.setdefault(row.id, row)
    rows = list(deduped.values())
    if discipline:
        rows = [
            row for row in rows if discipline in (getattr(row, "reviewer_disciplines", None) or [])
        ]
    rows = rows[:limit]
    reviewer_ids = [row.id for row in rows]
    if not reviewer_ids:
        return ReviewerCandidateListResponse(data=[])

    current = None
    if submission_id is not None:
        current = (
            await db.execute(
                select(Submission).where(
                    Submission.id == submission_id,
                    Submission.tenant_id == tenant_id,
                )
            )
        ).scalar_one_or_none()
        if current is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Submission not found"
            )

    # One aggregate query for completed history and one for active load,
    # instead of N+1 per candidate.
    history_rows = (
        await db.execute(
            select(ReviewAssignment.reviewer_id, Submission)
            .join(Submission, ReviewAssignment.submission_id == Submission.id)
            .where(
                ReviewAssignment.tenant_id == tenant_id,
                ReviewAssignment.reviewer_id.in_(reviewer_ids),
                ReviewAssignment.status == "completed",
                Submission.tenant_id == tenant_id,
            )
        )
    ).all()
    history_by_reviewer: dict[int, list[Submission]] = {}
    for reviewer_id, submission in history_rows:
        history_by_reviewer.setdefault(reviewer_id, []).append(submission)

    active_rows = (
        await db.execute(
            select(ReviewAssignment.reviewer_id, func.count(ReviewAssignment.id))
            .where(
                ReviewAssignment.tenant_id == tenant_id,
                ReviewAssignment.reviewer_id.in_(reviewer_ids),
                ReviewAssignment.status.in_(["pending", "accepted"]),
            )
            .group_by(ReviewAssignment.reviewer_id)
        )
    ).all()
    active_counts: dict[int, int] = {
        int(reviewer_id): int(count) for reviewer_id, count in active_rows
    }

    coi_year = current_coi_year()
    declarations = await declarations_for_reviewers(
        db, tenant_id=tenant_id, reviewer_ids=reviewer_ids, year=coi_year
    )

    from app.domain.catalog.models import Discipline

    discipline_names: dict[str, str] = {
        slug: name
        for slug, name in (
            await db.execute(
                select(Discipline.slug, Discipline.name).where(Discipline.tenant_id == tenant_id)
            )
        ).all()
    }

    candidates: list[ReviewerCandidate] = []
    for row in rows:
        history = history_by_reviewer.get(row.id, [])
        active_count = int(active_counts.get(row.id, 0))
        score, reasons, matched = _candidate_score(
            current=current,
            history=history,
            active_count=active_count,
            reviewer_tags=list(getattr(row, "reviewer_tags", None) or []),
            reviewer_disciplines=list(getattr(row, "reviewer_disciplines", None) or []),
            discipline_names=discipline_names,
        )
        declaration = declarations.get(row.id)
        conflict_reasons = (
            declaration_matches(declaration, current)
            if current is not None and declaration is not None
            else []
        )
        if current is not None:
            candidate_user = cast(
                "User",
                SimpleNamespace(
                    username=getattr(row, "username", None),
                    display_name=getattr(row, "display_name", None),
                    real_name=getattr(row, "real_name", None),
                    affiliation=getattr(row, "affiliation", None),
                    department=getattr(row, "department", None),
                ),
            )
            if row.id == current.submitted_by:
                conflict_reasons = ["本人就是该作品提交人", *conflict_reasons]
            if name_matches_author(candidate_user, current):
                conflict_reasons = ["与署名作者同名", *conflict_reasons]
            conflict_reasons = [
                *conflict_reasons,
                *institution_matches(candidate_user, current),
            ]
        candidates.append(
            ReviewerCandidate(
                id=row.id,
                username=row.username,
                email=row.email,
                score=score if current is not None else 0,
                active_assignments=active_count,
                completed_reviews=len(history),
                matched_keywords=matched,
                match_reasons=reasons,
                reviewer_tags=list(getattr(row, "reviewer_tags", None) or []),
                reviewer_disciplines=list(getattr(row, "reviewer_disciplines", None) or []),
                coi_declared=declaration is not None,
                coi_year=declaration.year if declaration is not None else coi_year,
                conflict=bool(conflict_reasons),
                conflict_reasons=conflict_reasons,
            )
        )
    if current is not None:
        candidates.sort(key=lambda item: (-item.score, item.active_assignments, item.username))
    return ReviewerCandidateListResponse(data=candidates)


@router.get("", response_model=SubmissionListResponse)
async def list_submissions(
    status_filter: str = Query(
        default=None,
        alias="status",
        pattern=r"^(pending|under_review|major_revision|minor_revision|resubmitted|rework_requested|accepted|rejected|withdrawn|revision)$",
    ),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    _: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> SubmissionListResponse:
    """List all submissions in the tenant (editor+)."""
    tenant_id = require_tenant_id()
    query = select(Submission).where(Submission.tenant_id == tenant_id)
    if status_filter == "revision":
        # 返修稿专用队列：作者重投后状态会回到 under_review（补材料才是
        # resubmitted），单看 status 无法把“返修后待复核”从首次互评里分出来。
        # 以版本号 v2+ 为准，只列当前仍在编辑手上的返修稿。
        query = query.where(
            Submission.status.in_(("under_review", "resubmitted")),
            Submission.id.in_(
                select(SubmissionVersion.submission_id).where(
                    SubmissionVersion.tenant_id == tenant_id,
                    SubmissionVersion.version > 1,
                )
            ),
        )
    elif status_filter is not None:
        query = query.where(Submission.status == status_filter)
    if status_filter in ("accepted",):
        # 内容台的“已通过”只展示每部作品最近一次通过记录；历史重复提交
        # 仍在“全部”和详情/版本里可查，避免同一篇文章在列表里出现两三次。
        query = query.where(
            or_(
                Submission.resource_id.is_(None),
                Submission.id.in_(
                    select(func.max(Submission.id))
                    .where(
                        Submission.tenant_id == tenant_id,
                        Submission.status.in_(("accepted",)),
                        Submission.resource_id.is_not(None),
                    )
                    .group_by(Submission.resource_id)
                ),
            )
        )
    return await _list_submissions(db, query, page, page_size)


async def _ensure_accept_gate(db: AsyncSession, entry: Submission) -> None:
    """通过闸门：免审留痕，或当前轮 ≥1 名互评成员给出通过推荐。

    一位完成互评的成员即可支持公开；是否有多位审稿人取决于实际分派，
    不再是硬性门槛。意见冲突（通过 vs 不通过/退回修改）仍须先经第三方裁决。
    不满足时抛 ``HTTPException(409)``；已 waive-review 的作品直接放行。
    """
    if entry.review_waived_at:
        return
    current_round = (
        await db.execute(
            select(func.max(ReviewAssignment.round)).where(
                ReviewAssignment.submission_id == entry.id,
                ReviewAssignment.tenant_id == entry.tenant_id,
            )
        )
    ).scalar() or 1
    rows = (
        await db.execute(
            select(
                ReviewAssignment.reviewer_id,
                ReviewAssignment.is_adjudicator,
                ReviewReport.recommendation,
            )
            .join(ReviewReport, ReviewReport.assignment_id == ReviewAssignment.id)
            .where(
                ReviewAssignment.submission_id == entry.id,
                ReviewAssignment.tenant_id == entry.tenant_id,
                ReviewAssignment.status == "completed",
                ReviewAssignment.round == current_round,
            )
        )
    ).all()
    accept_ids = {rid for rid, _adj, rec in rows if rec == "accept"}
    reject_count = sum(1 for _rid, _adj, rec in rows if rec == "reject")
    major_count = sum(1 for _rid, _adj, rec in rows if rec == "major_revision")
    adjudicator_accept = any(rec == "accept" and bool(adj) for _rid, adj, rec in rows)
    completed_reviews = len(rows)

    if len(accept_ids) < 1:
        _code = "no_completed_reviews" if completed_reviews == 0 else "insufficient_accept_reviews"
        _message = (
            "该作品尚无已完成的互评意见，不能直接通过。"
            "请先分配互评成员并等待意见返回；如确需免互评通过，请先调用 waive-review 记录理由。"
            if completed_reviews == 0
            else (
                "公开需要至少 1 名互评成员给出通过推荐，当前还没有通过推荐。"
                f"（已完成报告 {completed_reviews} 份，结论可能是大改/不通过或尚未填写。）"
                "如意见冲突，请先指定第三方复核人。"
            )
        )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": _code,
                "message": _message,
                "accept_recommendations": len(accept_ids),
                "completed_reviews": completed_reviews,
            },
        )
    if (reject_count or major_count) and not adjudicator_accept:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "review_conflict_requires_adjudication",
                "message": (
                    "互评意见存在冲突（通过 vs 不通过/大改），不能直接通过。"
                    "请先指定第三方复核人，并等待其给出通过意见。"
                ),
                "accept_recommendations": len(accept_ids),
                "reject_recommendations": reject_count,
                "major_revision_recommendations": major_count,
            },
        )


@router.post(
    "/{submission_id}/assignments",
    response_model=AssignmentResponse,
    status_code=status.HTTP_201_CREATED,
)
async def assign_reviewer(
    submission_id: int,
    body: AssignmentCreate,
    current_user: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> AssignmentResponse:
    """编辑分配互评成员。submission 必须处于 pending / under_review / resubmitted。

    分配后 submission 自动从 pending → under_review（仅 pending 时）。
    """
    entry = await _get_or_404(db, submission_id, lock=True)
    if entry.status not in ("pending", "under_review", "resubmitted"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot assign reviewer in status '{entry.status}'",
        )
    if current_user.id == entry.submitted_by and not await _may_manage_own_submission(
        db, current_user
    ):
        raise HTTPException(status_code=403, detail="Cannot assign reviewers to own submission")
    if body.reviewer_id == entry.submitted_by:
        raise HTTPException(status_code=403, detail="Cannot assign author as reviewer")
    # 互评成员必须存在且属于当前租户
    reviewer = (
        await db.execute(
            select(User).where(
                User.id == body.reviewer_id,
                User.tenant_id == entry.tenant_id,
                User.is_active.is_(True),
            )
        )
    ).scalar_one_or_none()
    if reviewer is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Reviewer not found or inactive",
        )
    # 被指派者必须持有 reviewer / senior_reviewer 角色；否则该用户在所有
    # /review 端点都会卡死（require_reviewer 直接 403），分配毫无意义。
    # L6 资深互评成员与 L5 共用同一个评审端点与候选池，这里必须同口径，
    # 否则候选下拉里能选到、点下去却 422。
    if not (
        await user_has_role(db, reviewer, ROLE_REVIEWER)
        or await user_has_role(db, reviewer, ROLE_SENIOR_REVIEWER)
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Assigned user is not a reviewer",
        )
    await ensure_no_declared_conflict(
        db,
        tenant_id=entry.tenant_id,
        reviewer_id=reviewer.id,
        submission=entry,
    )
    if name_matches_author(reviewer, entry):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "reviewer_name_conflict",
                "message": (f"互评成员 {reviewer.username} 与作者同名：可能是共同作者，请换一位。"),
            },
        )
    if (entry.triage_status or "pending") in ("pending", "rework"):
        entry.triage_status = "passed"
        entry.triaged_at = utcnow()
        entry.triaged_by = current_user.id

    existing_all = (
        (
            await db.execute(
                select(ReviewAssignment).where(
                    ReviewAssignment.submission_id == entry.id,
                    ReviewAssignment.tenant_id == entry.tenant_id,
                )
            )
        )
        .scalars()
        .all()
    )
    _rounds = [a.round or 1 for a in existing_all]
    _last_round = max(_rounds) if _rounds else 1
    _last_rows = [a for a in existing_all if (a.round or 1) == _last_round]
    if _last_rows and all(a.status in ("cancelled", "declined") for a in _last_rows):
        round_no = _last_round + 1
    else:
        round_no = _last_round
    used_slots = {a.slot for a in existing_all if (a.round or 1) == round_no and a.slot}
    next_slot = 1
    while next_slot in used_slots:
        next_slot += 1

    assignment = ReviewAssignment(
        tenant_id=entry.tenant_id,
        submission_id=entry.id,
        reviewer_id=reviewer.id,
        assigned_by=current_user.id,
        status="pending",
        due_date=body.due_date,
        round=round_no,
        slot=next_slot,
    )
    try:
        db.add(assignment)
        if entry.status == "pending":
            entry.status = "under_review"
        # 先 flush：重复分配会在此触发唯一约束（而非在 notifications/commit
        # 内部，那样会绕过下面的 409 处理），同时让 assignment.id 可用于通知。
        await db.flush()
        # 通知互评成员（与状态变更同事务，遵循 S-3：通知/审计并入主事务）
        await notifications.create(
            db,
            tenant_id=entry.tenant_id,
            user_id=reviewer.id,
            type_="review.invited",
            title=f"你收到互评邀请：{entry.title}",
            body=f"作品 #{entry.id} 已分配给你，请前往互评工作台回应。",
            related_type="review_assignment",
            related_id=str(assignment.id),
        )
        # S-3：审计写入并入主事务（commit 前 add）。
        db.add(
            AuditLog(
                tenant_id=current_user.tenant_id,
                actor_user_id=current_user.id,
                action="submission.assign_reviewer",
                target_type="submission",
                target_id=str(entry.id),
                payload={
                    "reviewer_id": reviewer.id,
                    "assignment_id": assignment.id,
                },
            )
        )
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Reviewer already assigned or concurrent update",
        ) from exc
    await db.refresh(assignment)
    # 邮件通知互评成员（best-effort：未配置 SMTP 时静默跳过，不影响指派）
    from app.domain.submission.review_reminders import send_assignment_email

    await send_assignment_email(
        reviewer,
        submission_title=entry.title,
        assignment_id=assignment.id,
        db=db,
        tenant_id=entry.tenant_id,
    )
    return AssignmentResponse(
        id=assignment.id,
        submission_id=assignment.submission_id,
        reviewer_id=assignment.reviewer_id,
        assigned_by=assignment.assigned_by,
        status=assignment.status,
        due_date=assignment.due_date,
        invited_at=assignment.invited_at,
        responded_at=assignment.responded_at,
        completed_at=assignment.completed_at,
        reviewer_username=reviewer.username,
        submission_title=entry.title,
        last_reminded_at=assignment.last_reminded_at,
        reminder_count=assignment.reminder_count,
        round=assignment.round,
        slot=assignment.slot,
        is_adjudicator=assignment.is_adjudicator,
        is_external=assignment.is_external,
        external_affiliation=assignment.external_affiliation,
    )


@router.get(
    "/{submission_id}/assignments",
    response_model=AssignmentListResponse,
)
async def list_assignments(
    submission_id: int,
    current_user: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> AssignmentListResponse:
    """列出 submission 的所有互评分配（编辑视角，含互评成员身份）。"""
    entry = await _get_or_404(db, submission_id)
    if entry.submitted_by == current_user.id and not await _may_manage_own_submission(
        db, current_user
    ):
        raise HTTPException(status_code=403, detail="Cannot manage own submission reviews")
    rows = (
        (
            await db.execute(
                select(ReviewAssignment)
                .where(
                    ReviewAssignment.submission_id == entry.id,
                    ReviewAssignment.tenant_id == entry.tenant_id,
                )
                .options(
                    selectinload(ReviewAssignment.reviewer),
                    selectinload(ReviewAssignment.submission),
                    selectinload(ReviewAssignment.report),
                )
                .order_by(ReviewAssignment.invited_at.desc())
            )
        )
        .scalars()
        .all()
    )

    total = len(rows)
    page_size = total or 1
    return AssignmentListResponse(
        data=[
            AssignmentResponse(
                id=a.id,
                submission_id=a.submission_id,
                reviewer_id=a.reviewer_id,
                assigned_by=a.assigned_by,
                status=a.status,
                due_date=a.due_date,
                invited_at=a.invited_at,
                responded_at=a.responded_at,
                completed_at=a.completed_at,
                reviewer_username=a.reviewer.username if a.reviewer else None,
                submission_title=entry.title,
                last_reminded_at=a.last_reminded_at,
                reminder_count=a.reminder_count,
                report_id=a.report[0].id if a.report else None,
                attachments=(a.report[0].attachments or []) if a.report else [],
                round=a.round,
                slot=a.slot,
                is_adjudicator=a.is_adjudicator,
                is_external=a.is_external,
                external_affiliation=a.external_affiliation,
            )
            for a in rows
        ],
        meta=PaginationMeta(total=total, page=1, page_size=page_size, total_pages=1),
    )


@router.delete(
    "/{submission_id}/assignments/{assignment_id}",
    response_model=MessageResponse,
)
async def cancel_assignment(
    submission_id: int,
    assignment_id: int,
    current_user: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    """编辑撤销互评成员邀请。已 completed 的不可撤销（保留互评历史）。"""
    entry = await _get_or_404(db, submission_id)
    if entry.submitted_by == current_user.id and not await _may_manage_own_submission(
        db, current_user
    ):
        raise HTTPException(status_code=403, detail="Cannot manage own submission reviews")
    a = (
        await db.execute(
            select(ReviewAssignment).where(
                ReviewAssignment.id == assignment_id,
                ReviewAssignment.submission_id == entry.id,
                ReviewAssignment.tenant_id == entry.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if a is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Assignment not found",
        )
    if a.status == "completed":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot cancel a completed assignment (review report exists)",
        )
    a.status = "cancelled"
    # S-3：审计写入并入主事务（commit 前 add）。
    db.add(
        AuditLog(
            tenant_id=current_user.tenant_id,
            actor_user_id=current_user.id,
            action="submission.cancel_reviewer",
            target_type="submission",
            target_id=str(entry.id),
            payload={"assignment_id": a.id, "reviewer_id": a.reviewer_id},
        )
    )
    await db.commit()
    return MessageResponse(message="Assignment cancelled")


@router.get(
    "/{submission_id}/reports",
    response_model=list[ReviewReportResponse],
)
async def list_review_reports(
    submission_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ReviewReportResponse]:
    """列出 submission 的所有互评报告。

    - 编辑（admin/editor）：看完整报告（含 editor-only comments）
    - 作者：只看 comments_to_author；刊出前始终看不到审稿人姓名，
      主动署名也只由公开评审端点在本刊出后下发
    - 互评成员自己：看自己的报告
    """
    entry = await _get_or_404(db, submission_id)
    # 编辑（admin 或有 editor 角色）看完整报告；
    # 作者只看 comments_to_author + 署名选择；被指派互评成员可看自己评审的作品报告
    # （含自己写的 editor-only comments）。无上述身份者 403。
    is_editor = current_user.is_admin or await user_has_role(db, current_user, ROLE_EDITOR)
    is_author = entry.submitted_by == current_user.id
    is_reviewer = False
    if not is_editor and not is_author:
        assignment = (
            await db.execute(
                select(ReviewAssignment).where(
                    ReviewAssignment.submission_id == entry.id,
                    ReviewAssignment.reviewer_id == current_user.id,
                    ReviewAssignment.status.in_(("pending", "accepted", "completed")),
                )
            )
        ).scalar_one_or_none()
        is_reviewer = assignment is not None
        if not is_reviewer:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied",
            )

    rows = (
        await db.execute(
            select(
                ReviewReport,
                ReviewAssignment.reviewer_id,
                User.username,
                User.display_name,
                ReviewAssignment.round,
                ReviewAssignment.status,
            )
            .join(ReviewAssignment, ReviewReport.assignment_id == ReviewAssignment.id)
            .join(User, User.id == ReviewAssignment.reviewer_id)
            .where(
                ReviewAssignment.submission_id == entry.id,
                ReviewReport.tenant_id == entry.tenant_id,
                # 退回/重投会把旧 assignment 置 cancelled，但报告仍是历史证据。
                # 只过滤没有报告的取消任务，不能把整轮旧意见从编辑面板抹掉。
                ReviewAssignment.status.in_(("completed", "cancelled")),
            )
            .order_by(ReviewAssignment.round, ReviewReport.submitted_at)
        )
    ).all()

    out: list[ReviewReportResponse] = []
    for (
        r,
        reviewer_id,
        reviewer_username,
        reviewer_display_name,
        assignment_round,
        assignment_status,
    ) in rows:
        # 互评成员（非编辑非作者）：只能看**自己**那一份报告。
        # 修复前的代码让任何有 assignment 的人落进 else 分支，把该作品全部
        # 已完成报告的 comments_to_editor（编辑机密）原样返回——甚至包括
        # 只是被邀请、尚未接受邀请的互评成员。编辑机密改为显式白名单。
        if is_reviewer and not is_editor and not is_author:
            if reviewer_id != current_user.id:
                continue
        # 作者：剥离 editor-only comments 与评分/评分理由。评分是编辑侧
        # 质量工具，评审表单也向审稿人承诺「作者只看到给作者的意见」。
        if is_author:
            out.append(
                ReviewReportResponse(
                    id=r.id,
                    assignment_id=r.assignment_id,
                    recommendation=r.recommendation,
                    scores={},
                    comments_to_editor=None,
                    comments_to_author=r.comments_to_author,
                    is_anonymous=r.is_anonymous,
                    # 作者在刊出前始终不知道审稿人是谁；即使审稿人已选择
                    # 署名，姓名也只由公开评审端点在本刊出后下发。这里返回
                    # None，前端只显示“署名审稿人（刊出后公开）”。
                    reviewer_display_name=None,
                    round=assignment_round or 1,
                    assignment_status=assignment_status,
                    submitted_at=r.submitted_at,
                )
            )
        else:
            out.append(
                ReviewReportResponse(
                    id=r.id,
                    assignment_id=r.assignment_id,
                    recommendation=r.recommendation,
                    scores=r.scores,
                    comments_to_editor=r.comments_to_editor,
                    comments_to_author=r.comments_to_author,
                    is_anonymous=r.is_anonymous,
                    attachments=r.attachments or [],
                    reviewer_id=reviewer_id,
                    reviewer_username=reviewer_username,
                    reviewer_display_name=reviewer_display_name,
                    round=assignment_round or 1,
                    assignment_status=assignment_status,
                    submitted_at=r.submitted_at,
                )
            )
    return out


@router.get("/{submission_id}/timeline")
async def submission_timeline(
    submission_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """文章全流程时间线：发布、版本、邀请/拒审、报告、作者回复、裁决。

    编辑可看全部作品；作者只能看自己的作品。作者侧始终使用稳定匿名标签，
    不暴露互评成员用户名；编辑侧保留实名用于追溯。时间线用于主编追溯
    「从发布到通过」的每一步，不替代审计日志。
    """
    entry = await _get_or_404(db, submission_id)
    is_editor = current_user.is_admin or await user_has_role(db, current_user, ROLE_EDITOR)
    if not is_editor and entry.submitted_by != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied")

    # 作者侧一律不知道互评成员是谁，单盲默认也是这个口径；只有编辑看实名。
    # 审稿人主动选择公开署名时，名字只出现在刊出后的文章评审区，不回填
    # 到作者可见的时间线，避免刊出前就泄露身份。
    hide_reviewers = not is_editor

    events: list[dict[str, Any]] = []

    def add(at: datetime | None, kind: str, title: str, detail: str | None = None) -> None:
        if at is not None:
            events.append({"at": at, "kind": kind, "title": title, "detail": detail})

    add(entry.submitted_at, "submitted", "作者提交作品", f"状态 {entry.status}")

    versions = (
        (
            await db.execute(
                select(SubmissionVersion)
                .where(
                    SubmissionVersion.submission_id == entry.id,
                    SubmissionVersion.tenant_id == entry.tenant_id,
                )
                .order_by(SubmissionVersion.version)
            )
        )
        .scalars()
        .all()
    )
    for v in versions:
        if v.version > 1:
            add(
                v.created_at,
                "version",
                f"重新发布 v{v.version}",
                v.note or "作者提交了新版本",
            )

    assignments = (
        (
            await db.execute(
                select(ReviewAssignment)
                .where(
                    ReviewAssignment.submission_id == entry.id,
                    ReviewAssignment.tenant_id == entry.tenant_id,
                )
                .options(
                    selectinload(ReviewAssignment.reviewer),
                    selectinload(ReviewAssignment.report),
                )
                .order_by(ReviewAssignment.invited_at, ReviewAssignment.id)
            )
        )
        .scalars()
        .all()
    )
    # 稳定匿名标签：按 invited_at 顺序给不同互评成员编号，重复 reviewer_id
    # 复用同一标签，避免作者靠事件顺序反推身份。
    reviewer_labels: dict[int, str] = {}
    for a in assignments:
        if a.reviewer_id not in reviewer_labels:
            reviewer_labels[a.reviewer_id] = f"互评成员{len(reviewer_labels) + 1}"
    for a in assignments:
        if hide_reviewers:
            who = reviewer_labels[a.reviewer_id]
        else:
            who = a.reviewer.username if a.reviewer else f"#{a.reviewer_id}"
        add(
            a.invited_at,
            "assignment",
            f"邀请互评成员 {who}",
            f"第 {a.round or 1} 轮 · 槽位 {a.slot} · 当前状态 {a.status}",
        )
        if a.responded_at and a.status in ("accepted", "completed"):
            add(a.responded_at, "assignment_response", f"{who} 接受互评邀请", None)
        if a.status == "declined":
            add(a.responded_at or a.invited_at, "assignment_declined", f"{who} 拒绝互评", "需改派")
        if a.status == "cancelled":
            add(a.responded_at or a.invited_at, "assignment_cancelled", f"{who} 的邀请已撤销", None)
        if a.completed_at:
            add(a.completed_at, "review_completed", f"{who} 提交互评意见", None)
        for report in a.report or []:
            add(
                report.submitted_at,
                "review_report",
                f"{who} 的互评意见",
                f"推荐：{report.recommendation}；给作者意见：{(report.comments_to_author or '无')[:80]}",
            )

    if entry.author_response_at:
        add(
            entry.author_response_at,
            "author_response",
            "作者逐条回复互评",
            (entry.author_response or "")[:120],
        )
    if entry.reviewed_at:
        add(entry.reviewed_at, "decision", "站务作出决定", entry.status)

    events.sort(key=lambda e: e["at"])
    return {
        "submission_id": entry.id,
        "title": entry.title,
        "status": entry.status,
        "events": events,
    }


@router.patch(
    "/{submission_id}/decision",
    response_model=SubmissionResponse,
)
async def editor_decision(
    submission_id: int,
    body: SubmissionDecision,
    current_user: User = Depends(require_chief_editor),
    db: AsyncSession = Depends(get_db),
) -> SubmissionResponse:
    """编辑最终决定（4 元）。

    accept: 自动物化 catalog Resource（除非 resource_id 指定现有资源），
            submission.status = 'accepted'。默认通过即公开（published）；
            body.publication_status='draft' 时暂存为草稿，进入发布前整理
            阶段（编辑/作者可预览，admin 发布）。
    minor_revision / major_revision: status = 对应值，等作者 resubmit
    reject: status = 'rejected'（终态）

    权限：仅 L8 执行编辑 / L9 主编（require_chief_editor）。L7 分区整理
    按分工只有初审、分派互评与推荐权，无最终裁决权。
    """
    entry = await _get_or_404(db, submission_id, lock=True)
    # 仅 pending / under_review / resubmitted 可决断
    if entry.status not in ("pending", "under_review", "resubmitted"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot decide in status '{entry.status}'",
        )

    if entry.submitted_by == current_user.id and not await _may_manage_own_submission(
        db, current_user
    ):
        raise HTTPException(status_code=403, detail="Cannot decide own submission")

    decision = body.decision

    direct_accept_after_revision = False
    if body.force_accept_d_grade and decision != "accept":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="force_accept_d_grade 只能用于录用决定",
        )
    latest_version = int(
        (
            await db.execute(
                select(func.max(SubmissionVersion.version)).where(
                    SubmissionVersion.submission_id == entry.id,
                    SubmissionVersion.tenant_id == entry.tenant_id,
                )
            )
        ).scalar()
        or 1
    )
    if body.accept_after_revision:
        if decision != "accept":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="accept_after_revision 只能用于录用决定",
            )
        if latest_version < 2:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="只有作者返修后重投的稿件才能使用“返修稿直接录用”",
            )
        if entry.status != "under_review":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="返修稿直接录用只适用于作者已重投、进入互评复核的稿件",
            )
        direct_accept_after_revision = True

    # 通过闸门（与遗留 /review 别名共用 _ensure_accept_gate）：至少 1 名
    # 互评成员提交"通过"推荐即可 accept；多位审稿人不是硬性要求。若通过
    # 与不通过/退回修改冲突，仍须先经第三方裁决。desk accept 是需明确声明
    # 的例外——先走 POST /{id}/waive-review 记录理由与审计，再裁决。
    # 返修稿直接录用是另一种有明确前置条件的例外：稿件至少有一轮返修
    # 版本（v2+），由主编核对修改说明后放行；不能用它绕过首次投稿的互评。
    if decision == "accept" and not direct_accept_after_revision:
        await _ensure_accept_gate(db, entry)

    now = utcnow()
    _editor_note = (body.editor_note or "").strip()
    if body.arbitration_note and body.arbitration_note.strip():
        _editor_note = (
            _editor_note + "\n\n【冲突复核理由】" + body.arbitration_note.strip()
        ).strip()
    if body.force_accept_d_grade and not (body.editor_note or "").strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="低于 40 分破例录用必须填写 editor_note 说明理由",
        )
    if direct_accept_after_revision:
        _editor_note = (
            "【返修后直接录用】主编核对返修版本后直接录用，本轮不再要求新增互评通过意见。"
            + (f"\n{_editor_note}" if _editor_note else "")
        )
    entry.editor_note = _editor_note or None
    entry.reviewed_by = current_user.id
    entry.reviewed_at = now

    if decision == "accept":
        created_resource: Resource | None = None
        if body.resource_id is not None:
            existing = (
                await db.execute(
                    select(Resource).where(
                        Resource.id == body.resource_id,
                        Resource.tenant_id == entry.tenant_id,
                    )
                )
            ).scalar_one_or_none()
            if existing is None:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Provided resource_id does not exist",
                )
            entry.resource_id = existing.id
        else:
            new_resource = await _materialize_resource_from_submission(
                db, entry, publication_status=body.publication_status
            )
            created_resource = new_resource
            entry.resource_id = new_resource.id
            # 作者预约的公开时间随录用写进目录行。即使这次选择“暂存草稿”，
            # 也保留未来时间：管理员之后把草稿转公开时，排期继续有效，
            # 不必让作者重填。已经过期的时间按“立即公开”处理，不补发迟到卡。
            requested = as_aware(entry.publish_at)
            if requested is not None and requested > now:
                new_resource.publish_at = entry.publish_at
            else:
                new_resource.publish_at = None
        # 评分低于 40（不合格）不能直接通过：rubric v3.0 的处置语义是
        # "<40 = rejected"。这不是提示而是硬约束——否则评分体系对最终
        # 处置没有任何约束力，编辑部可以一边给不合格分一边照发，分数
        # 就成了装饰。F（40–54）与 D-（55–57，borderline）均可发表。
        target_resource = (
            await db.execute(
                select(Resource).where(
                    Resource.id == entry.resource_id,
                    Resource.tenant_id == entry.tenant_id,
                )
            )
        ).scalar_one_or_none()
        if (
            target_resource is not None
            and target_resource.quality_score is not None
            and target_resource.quality_score < 40
            and not body.force_accept_d_grade
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "rejected_requires_rework",
                    "score": float(target_resource.quality_score),
                    "message": (
                        "这篇的质量分低于 40，按规则不能直接通过。"
                        "请先请互评成员补一份意见，或请作者修改；"
                        "如确需破例，请传 force_accept_d_grade=true 并在备注中写明理由。"
                    ),
                },
            )
        entry.status = "accepted"
        # 立即公开的稿子补一次上线扇出。此前录用只给作者发“决定”，关注者
        # 收不到新作品卡；预约未来时间的稿子交给发布调度器，到点再发。
        if (
            created_resource is not None
            and body.publication_status == "published"
            and new_resource.publish_at is None
        ):
            try:
                if await is_public_resource(db, created_resource, entry.tenant_id, now):
                    await notify_publication(
                        db,
                        tenant_id=entry.tenant_id,
                        resources=[created_resource],
                        notify_authors=True,
                        event_type="published",
                    )
                    entry.publish_notified_at = now
            except Exception:
                # 通知失败不能回滚已经完成的录用与物化；作者仍能在目录看到
                # 作品，关注者少一张卡比“决定没落库”轻得多。
                logger.warning("submission_accept_notify_failed", exc_info=True)
    elif decision in ("major_revision", "minor_revision"):
        entry.status = decision
    elif decision == "reject":
        entry.status = "rejected"
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unknown decision: {decision}",
        )

    # 终局/修回决定后，当前轮未完成的互评邀请不应继续挂在互评成员工作台上。
    # 此前 accept/reject 只改作品状态，pending/accepted 的 assignment 会一直
    # 留在「待互评」，互评成员看到的是一篇已经通过/不通过的作品。
    if decision in ("accept", "reject", "major_revision", "minor_revision"):
        await db.execute(
            update(ReviewAssignment)
            .where(
                ReviewAssignment.submission_id == entry.id,
                ReviewAssignment.tenant_id == entry.tenant_id,
                ReviewAssignment.status.in_(["pending", "accepted"]),
            )
            .values(status="cancelled", responded_at=now)
        )

    # 积分结算：作者侧（通过 60 / 不通过 5）+ 编辑侧（每次裁决 8）。
    # 与业务同一事务，决策失败不会留下孤立积分。
    #
    # 修回（major/minor）**不发任何终态积分**：它既不是终点，也不该被
    # 记成"不通过"。此前用 `"accepted" if accept else "rejected"` 的三元式，
    # 导致修回被记成 submission.rejected（+5），而幂等键是
    # (user, action, ref_id=submission_id)，于是后续真正的不通过奖励会被
    # 静默吞掉——账面上作者"因为被要求修改而拿到了不通过分"。
    from app.domain.gamification import service as gamification

    author = (
        await db.execute(select(User).where(User.id == entry.submitted_by))
    ).scalar_one_or_none()
    if author is not None:
        if decision == "accept":
            await gamification.award(
                db,
                author,
                "submission.accepted",
                ref_type="submission",
                ref_id=str(entry.id),
            )
        elif decision == "reject":
            await gamification.award(
                db,
                author,
                "submission.rejected",
                ref_type="submission",
                ref_id=str(entry.id),
            )
    await gamification.award(
        db,
        current_user,
        "editor.decision",
        ref_type="submission",
        ref_id=str(entry.id),
    )

    # --- 等级轴（v1.14）：身份内积分，与上面的荣誉 XP 正交 ---
    # 正式文章（paper）通过：作者 +60；娱乐/吐槽稿（essay）通过：delta=0 仅记活跃。
    # 编辑裁决：editor 身份 +8。全部幂等（同一 submission 只记一次）。
    from app.domain.gamification import levels_axis

    if author is not None:
        if decision == "accept":
            if submission_content_track(entry.type, entry.content_track) == "paper":
                await levels_axis.award_points(
                    db,
                    author,
                    "submission.accepted",
                    ref_type="submission",
                    ref_id=str(entry.id),
                    note=entry.title[:120],
                )
            else:
                # 娱乐/吐槽轨：不推进等级，只留一条活跃度流水。
                await levels_axis.award_points(
                    db,
                    author,
                    "submission.accepted.essay",
                    ref_type="submission",
                    ref_id=str(entry.id),
                )
    if decision in ("accept", "reject", "major_revision", "minor_revision"):
        await levels_axis.award_points(
            db,
            current_user,
            "editor.decision",
            ref_type="submission",
            ref_id=str(entry.id),
        )

    # 通知作者。通过时 related 指向物化出的公开目录条目而非 submission，
    # 作者点通知即可直达自己已发表的文章（目录详情页对访客也公开）。
    decision_labels = {
        "accept": "通过（返修后直接录用）" if direct_accept_after_revision else "通过",
        "reject": "没有通过",
        "minor_revision": "小改",
        "major_revision": "大改",
    }
    accepted = decision == "accept" and entry.resource_id is not None
    await notifications.create(
        db,
        tenant_id=entry.tenant_id,
        user_id=entry.submitted_by,
        type_="submission.decision",
        title=f"作品决定通知：{entry.title}",
        body=(
            f"您的作品 #{entry.id} 收到编辑决定：{decision_labels.get(decision, decision)}。"
            + (f" 编辑备注：{entry.editor_note}" if entry.editor_note else "")
            + ("（文章已收录进公开目录，点击查看发表页面）" if accepted else "")
        ),
        related_type="resource" if accepted else "submission",
        related_id=str(entry.resource_id) if accepted else str(entry.id),
    )
    # S-3：审计写入并入主事务（commit 前 add）。
    db.add(
        AuditLog(
            tenant_id=current_user.tenant_id,
            actor_user_id=current_user.id,
            action="submission.decision",
            target_type="submission",
            target_id=str(entry.id),
            payload={
                "decision": decision,
                "resource_id": entry.resource_id,
                "editor_note_present": bool(entry.editor_note),
                "arbitration_note_present": bool(body.arbitration_note),
                "accept_after_revision": direct_accept_after_revision,
                "force_accept_d_grade": bool(body.force_accept_d_grade),
                "latest_version": latest_version,
                "publication_status": body.publication_status,
                "publish_at": entry.publish_at.isoformat() if entry.publish_at else None,
            },
        )
    )
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Could not apply decision (concurrent update)",
        ) from exc
    await db.refresh(entry)
    # 裁决邮件通知作者（best-effort；未配置 SMTP 时静默跳过）
    try:
        author = (
            await db.execute(select(User).where(User.id == entry.submitted_by))
        ).scalar_one_or_none()
        if author is not None:
            from app.domain.submission.review_reminders import send_decision_email

            await send_decision_email(
                author,
                submission_title=entry.title,
                decision=decision,
                note=body.editor_note,
                submission_id=entry.id,
                db=db,
                tenant_id=entry.tenant_id,
            )
    except Exception:
        logger.warning("decision_email_dispatch_failed", submission_id=entry.id, exc_info=True)
    return _to_response(entry, {"latest_version": latest_version})


@router.post(
    "/{submission_id}/rework",
    response_model=SubmissionResponse,
)
async def request_rework(
    submission_id: int,
    body: ReworkRequest,
    current_user: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> SubmissionResponse:
    """把作品退回作者修改（D 级处置），作者可显式重交。

    D 级（<60 分）的标准处置。D 不是"拒绝"，是"当前不合格"——直接不通过
    会冤枉作者，直接通过会放进垃圾，退回修改是最诚实的处置。

    状态置为 ``rework_requested``：作者能继续编辑、上传修订稿，并在「我的
    作品」里显式点「重新提交修改稿」；重交后才重新进入 ``under_review``。
    在作者重交前不通知互评成员，因为上一轮指派会在重交时整体作废，提前
    通知只会制造一批注定失效的任务。通知正文逐条列出修改要求，作者不必
    再去猜"到底哪里不合格"。
    """
    if len(body.requirements) < 3:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="打回必须列出至少 3 条具体修改要求——只说'不合格'对作者没有帮助。",
        )
    entry = await _get_or_404(db, submission_id)
    if entry.submitted_by == current_user.id and not await _may_manage_own_submission(
        db, current_user
    ):
        raise HTTPException(status_code=403, detail="Cannot request rework on own submission")
    if entry.status in ("accepted", "rejected", "withdrawn"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot request rework in terminal status '{entry.status}'",
        )

    # 作者可操作的待修改状态：能改内容、能上传修订稿、能显式重交。
    entry.status = "rework_requested"
    due_at = utcnow() + timedelta(days=body.due_days)
    entry.rework_due_at = due_at
    requirements = [
        {
            "id": uuid4().hex[:10],
            "text": " ".join(str(r).split()).strip()[:2000],
            "status": "pending",
            "response": "",
            "updated_at": None,
        }
        for r in body.requirements
        if " ".join(str(r).split()).strip()
    ]
    if len(requirements) < 3:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="打回必须列出至少 3 条具体修改要求——只说'不合格'对作者没有帮助。",
        )
    entry.rework_requirements = requirements
    requirements_text = "\n".join(f"{i + 1}. {r}" for i, r in enumerate(body.requirements))
    # 要求必须落到作者详情页，而不是只躺在通知里：通知被读掉或翻走之后，
    # 作者仍需要能对着「修改作品」逐条核对。详情页展示 editor_note。
    editor_note_parts = [f"修改要求：\n{requirements_text}"]
    if body.note:
        editor_note_parts.append(f"补充说明：\n{body.note}")
    entry.editor_note = "\n\n".join(editor_note_parts)

    # 本轮互评任务立即作废：作品即将被作者改写，旧版本上的任务再留在
    # 互评台里，只会让人对着过期稿子写意见。已交的报告仍留在 review_reports
    # 里供追溯，但 assignment 置 cancelled，重交后必须重新分派。
    open_reviewer_ids = (
        (
            await db.execute(
                select(ReviewAssignment.reviewer_id)
                .where(
                    ReviewAssignment.submission_id == entry.id,
                    ReviewAssignment.tenant_id == entry.tenant_id,
                    ReviewAssignment.status.in_(("pending", "accepted")),
                )
                .distinct()
            )
        )
        .scalars()
        .all()
    )
    cancelled_assignments = (
        cast(
            "CursorResult[Any]",
            await db.execute(
                update(ReviewAssignment)
                .where(
                    ReviewAssignment.submission_id == entry.id,
                    ReviewAssignment.tenant_id == entry.tenant_id,
                    ReviewAssignment.status.in_(("pending", "accepted", "completed")),
                )
                .values(status="cancelled")
            ),
        )
    ).rowcount or 0
    for reviewer_id in open_reviewer_ids:
        await notifications.create(
            db,
            tenant_id=entry.tenant_id,
            user_id=reviewer_id,
            type_="review.assignment_cancelled",
            title=f"互评任务已撤回：{entry.title}",
            body=(
                f"作品 #{entry.id} 已退回作者修改，本轮互评任务已撤回，无需再提交意见。"
                "作者重新提交后会按新一轮重新分派。"
            ),
            related_type="submission",
            related_id=str(entry.id),
        )

    await notifications.create(
        db,
        tenant_id=entry.tenant_id,
        user_id=entry.submitted_by,
        type_="submission.rework_requested",
        title=f"作品需要修改：{entry.title}",
        body=(
            f"作品 #{entry.id} 已退回修改，当前状态是「待修改」。\n"
            f"修改要求：\n{requirements_text}\n\n"
            f"修回截止：{due_at.date().isoformat()}（{body.due_days} 天）。逾期后会进入编辑队列告警。\n"
            "处理方式：在「我的稿件」打开这件作品 → 点「修改作品」按意见修改并保存 "
            "→ 回到详情点「重新提交修改稿」。重交后才会重新进入互评，不会自动通过。"
        ),
        related_type="submission",
        related_id=str(entry.id),
    )

    db.add(
        AuditLog(
            tenant_id=current_user.tenant_id,
            actor_user_id=current_user.id,
            action="submission.rework_requested",
            target_type="submission",
            target_id=str(entry.id),
            payload={
                "requirements": body.requirements,
                "requirements_structured": requirements,
                "due_at": due_at.isoformat(),
                "resulting_status": "rework_requested",
                "assignments_cancelled": cancelled_assignments,
                "reviewers_notified": len(open_reviewer_ids),
            },
        )
    )
    await db.commit()
    await db.refresh(entry)
    # 退回作者修改的邮件：正文带逐条要求与补充说明，不能只在站内通知里。
    try:
        author = (
            await db.execute(select(User).where(User.id == entry.submitted_by))
        ).scalar_one_or_none()
        if author is not None:
            from app.domain.submission.review_reminders import send_decision_email

            await send_decision_email(
                author,
                submission_title=entry.title,
                decision="rework_requested",
                note=(
                    f"{entry.editor_note}\n\n"
                    f"修回截止：{due_at.date().isoformat()}（{body.due_days} 天）"
                ),
                submission_id=entry.id,
                db=db,
                tenant_id=entry.tenant_id,
            )
    except Exception:
        logger.warning("rework_email_dispatch_failed", submission_id=entry.id, exc_info=True)
    return _to_response(entry)


@router.post(
    "/{submission_id}/waive-review",
    response_model=SubmissionResponse,
)
async def waive_review(
    submission_id: int,
    body: WaiveReviewRequest,
    current_user: User = Depends(require_chief_editor),
    db: AsyncSession = Depends(get_db),
) -> SubmissionResponse:
    """声明该作品免于同行评审（desk accept 的前置步骤）。

    存在的理由：真实内容库确实有不需要互评的作品（约稿、站务组特稿、纪念
    专辑、明确的重复发表撤回复核）。但"可以不审"必须是一个**被记录、
    有理由、可追责**的例外，而不是沉默的默认路径——否则任何拿到编辑
    权限的账号都能绕过整个评审流程直接发文，而事后无从分辨"快"与"漏"。

    权限与裁决同级（require_chief_editor）：能免审的人必须也能负责。

    幂等：重复调用只更新理由并追加审计，不报错（编辑部可能在裁决前
    多次斟酌措辞）。
    """
    if len(body.reason.strip()) < 10:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="免互评理由至少 10 个字，且会写入审计日志与作者通知。",
        )
    entry = await _get_or_404(db, submission_id)
    if entry.submitted_by == current_user.id and not await _may_manage_own_submission(
        db, current_user
    ):
        raise HTTPException(status_code=403, detail="Cannot waive review on own submission")
    if entry.status in ("accepted", "rejected"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot waive review in terminal status '{entry.status}'",
        )

    entry.review_waived_at = utcnow()
    entry.review_waived_by = current_user.id
    entry.review_waive_reason = body.reason.strip()
    db.add(
        AuditLog(
            tenant_id=current_user.tenant_id,
            actor_user_id=current_user.id,
            action="submission.review_waived",
            target_type="submission",
            target_id=str(entry.id),
            # 理由必须进审计：这是"为什么这篇没走同行评审"的唯一书面依据。
            payload={"reason": entry.review_waive_reason},
        )
    )
    await db.commit()
    await db.refresh(entry)
    return _to_response(entry)


@router.put(
    "/{submission_id}/anonymized-file",
    response_model=SubmissionResponse,
)
async def set_anonymized_file(
    submission_id: int,
    body: AnonymizedFileUpdate,
    current_user: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> SubmissionResponse:
    """编辑设置/清除双盲评审用的匿名稿外链。

    背景（双盲绕过修复）：``download_url`` / ``external_url`` 都是**作者
    可控**字段（创建端点与作者编辑端点均可写）。双盲下若把互评成员放行到
    这些链接，作者填一条带身份的 URL 即可直穿双盲。因此互评成员视角只认
    本端点写入的 ``anonymized_file_url``。

    传 ``null`` 清除（例如作者补充了合规的匿名稿链接后不再需要）。
    """
    entry = await _get_or_404(db, submission_id)
    if entry.submitted_by == current_user.id and not await _may_manage_own_submission(
        db, current_user
    ):
        raise HTTPException(status_code=403, detail="Cannot manage own submission reviews")

    url = str(body.anonymized_file_url) if body.anonymized_file_url else None
    if url is not None and not url.lower().startswith(("http://", "https://")):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="anonymized_file_url must be an http(s) URL",
        )

    entry.anonymized_file_url = url
    db.add(
        AuditLog(
            tenant_id=current_user.tenant_id,
            actor_user_id=current_user.id,
            action="submission.anonymized_file",
            target_type="submission",
            target_id=str(entry.id),
            payload={"set": url is not None},
        )
    )
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Could not update anonymized file URL (concurrent change)",
        ) from exc
    await db.refresh(entry)
    return _to_response(entry)
