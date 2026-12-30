"""作品提交后的自动互评派单。

2026-12-25 起，通过评审轨提交的新作品（以及作者返修重投生成的新一轮）
不再停在「待指派」等编辑逐个勾选：系统会从合格且无冲突的审稿人中随机抽取最多 5 位自动派单并定向通知
——持有 reviewer / senior_reviewer 角色、账号启用，且不是作者本人、
没有同名作者/同机构/年度利益冲突声明的人。

复用编辑工作台的 batch_assign 校验与事务。自动派单将邀请交给发件箱，
站内通知立即可见，投稿请求不等待 SMTP。
"""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.review.invitations import AUTO_REVIEW_MAX_REVIEWERS
from app.domain.submission.models import Submission

DEFAULT_AUTO_REVIEW_DUE_DAYS = 14


async def auto_assign_all_reviewers(
    db: AsyncSession,
    submission: Submission,
    *,
    due_days: int = DEFAULT_AUTO_REVIEW_DUE_DAYS,
) -> dict[str, Any]:
    """从合格且无冲突的候选人中为当前稿件随机指派至多五位。

    调用方负责处理异常与日志；此函数内部会通过 ``batch_assign`` 提交事务。
    """
    if submission.status not in ("pending", "under_review", "resubmitted"):
        return {"created": [], "skipped": [], "created_count": 0}

    # 已经有未完成派单时不再重复派发（返修重投/重复提交容易再次触发全员邮件）。
    from app.domain.review.models import ReviewAssignment

    # Serialize decisions for this submission, including concurrent editorial triage.
    locked_status = await db.scalar(
        select(Submission.status)
        .where(Submission.tenant_id == submission.tenant_id, Submission.id == submission.id)
        .with_for_update()
    )
    if locked_status not in ("pending", "under_review", "resubmitted"):
        return {"created": [], "skipped": [], "created_count": 0}
    existing = (
        await db.execute(
            select(ReviewAssignment.id)
            .where(
                ReviewAssignment.tenant_id == submission.tenant_id,
                ReviewAssignment.submission_id == submission.id,
                ReviewAssignment.status.in_(("pending", "accepted", "completed")),
            )
            .limit(1)
        )
    ).first()
    if existing is not None:
        return {"created": [], "skipped": [], "created_count": 0}

    # 延后导入，避免 submission / review HTTP 模块在应用启动时互相导入。
    from app.interfaces.http.review.workbench import (
        BatchAssignBody,
        BatchAssignItem,
        batch_assign,
    )
    from app.interfaces.http.submission.routes_editor import list_reviewer_candidates

    candidates_resp = await list_reviewer_candidates(
        limit=1000,
        submission_id=submission.id,
        discipline=None,
        _=None,  # type: ignore[arg-type]  # 纯查询函数，鉴权已由调用方在写入前完成
        db=db,
    )
    reviewer_ids = [
        candidate.id
        for candidate in candidates_resp.data
        if not candidate.conflict and candidate.id != submission.submitted_by
    ]
    if not reviewer_ids:
        return {"created": [], "skipped": [], "created_count": 0}
    # 随机抽取最多 5 位（不固定取前几位），确保只通知特定审稿人、不惊动全体。
    if len(reviewer_ids) > AUTO_REVIEW_MAX_REVIEWERS:
        import secrets

        reviewer_ids = secrets.SystemRandom().sample(reviewer_ids, AUTO_REVIEW_MAX_REVIEWERS)

    # Keep the batch schema's hard limit as a second guard on automatic dispatch.
    body = BatchAssignBody(
        items=[BatchAssignItem(submission_id=submission.id, reviewer_ids=reviewer_ids)],
        due_days=due_days,
    )
    # 系统自动派单没有操作员：assigned_by / 审计 actor / triaged_by 留空，
    # 避免把作者本人误记成派单人。
    system_actor = SimpleNamespace(id=None)
    return await batch_assign(body, current_user=system_actor, db=db)  # type: ignore[arg-type]
