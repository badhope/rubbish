"""Limits shared by automatic dispatch and its email delivery paths."""

from typing import Any

from sqlalchemy import Select, func, select

from app.domain.review.models import ReviewAssignment

AUTO_REVIEW_MAX_REVIEWERS = 5


def oversized_auto_rounds(tenant_id: Any) -> Select[tuple[int, int]]:
    """Retain original batch size as people respond, decline or finish."""
    return (
        select(ReviewAssignment.submission_id, ReviewAssignment.round)
        .where(
            ReviewAssignment.tenant_id == tenant_id,
            ReviewAssignment.assigned_by.is_(None),
        )
        .group_by(ReviewAssignment.submission_id, ReviewAssignment.round)
        .having(func.count() > AUTO_REVIEW_MAX_REVIEWERS)
    )
