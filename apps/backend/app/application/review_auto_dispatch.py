"""作品提交后的自动互评派单。

2026-12-25 起，通过评审轨提交的新作品（以及作者返修重投生成的新一轮）
不再停在「待指派」等编辑逐个勾选：系统会把作品自动派给全部合格审稿人
——持有 reviewer / senior_reviewer 角色、账号启用，且不是作者本人、
没有同名作者/同机构/年度利益冲突声明的人。

复用编辑工作台既有的 ``batch_assign``：站内通知、邮件摘要、审计、
round/slot 全部沿用同一套链路，不另造派单。这里只是把「选谁」变成
「所有无冲突候选」，并绕过手动批量指派每人最多 5 位的上限。
"""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.submission.models import Submission

DEFAULT_AUTO_REVIEW_DUE_DAYS = 14


async def auto_assign_all_reviewers(
    db: AsyncSession,
    submission: Submission,
    *,
    due_days: int = DEFAULT_AUTO_REVIEW_DUE_DAYS,
) -> dict[str, Any]:
    """把 ``submission`` 派给当前所有合格且无冲突的审稿人。

    调用方负责处理异常与日志；此函数内部会通过 ``batch_assign`` 提交事务。
    """
    if submission.status not in ("pending", "under_review", "resubmitted"):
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

    # 手动批量指派限制每人最多 5 位；自动派单需要覆盖全部合格审稿人，
    # 所以用 model_construct 跳过 BatchAssignItem 的长度校验，其余逻辑不变。
    body = BatchAssignBody.model_construct(
        items=[
            BatchAssignItem.model_construct(
                submission_id=submission.id,
                reviewer_ids=reviewer_ids,
            )
        ],
        due_days=due_days,
    )
    # 系统自动派单没有操作员：assigned_by / 审计 actor / triaged_by 留空，
    # 避免把作者本人误记成派单人。
    system_actor = SimpleNamespace(id=None)
    return await batch_assign(body, current_user=system_actor, db=db)  # type: ignore[arg-type]
