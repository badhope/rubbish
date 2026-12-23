"""反馈 #3013 / #3009 回归：认领作品归属展示 + 互评多选上限 5 人。"""

from __future__ import annotations

import pytest
from conftest import register_reviewer
from httpx import AsyncClient
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.catalog.models import AuthorClaim, Resource
from app.domain.submission.models import Submission
from app.interfaces.http.review.routes import AssignReviewersBody
from app.interfaces.http.review.workbench import AutoAssignBody, BatchAssignItem
from app.models import Tenant


async def _tenant(db: AsyncSession) -> Tenant:
    return (await db.execute(select(Tenant).where(Tenant.slug == "default"))).scalar_one()


def test_reviewer_limit_accepts_five_and_rejects_six() -> None:
    assert AssignReviewersBody(reviewer_ids=[1, 2, 3, 4, 5]).reviewer_ids == [1, 2, 3, 4, 5]
    assert BatchAssignItem(submission_id=1, reviewer_ids=[1, 2, 3, 4, 5]).reviewer_ids == [
        1,
        2,
        3,
        4,
        5,
    ]
    assert AutoAssignBody(submission_ids=[1], reviewers_per_paper=5).reviewers_per_paper == 5
    with pytest.raises(ValidationError):
        AssignReviewersBody(reviewer_ids=[1, 2, 3, 4, 5, 6])
    with pytest.raises(ValidationError):
        BatchAssignItem(submission_id=1, reviewer_ids=[1, 2, 3, 4, 5, 6])
    with pytest.raises(ValidationError):
        AutoAssignBody(submission_ids=[1], reviewers_per_paper=6)


@pytest.mark.asyncio
async def test_public_profile_and_me_include_legacy_owner_and_claimed_works(
    client: AsyncClient,
    db_session: AsyncSession,
    test_user: dict,
    admin_user: dict,
) -> None:
    """历史认领/归属缺少 accepted Submission 时，主页与个人中心仍应显示作品。"""
    tenant = await _tenant(db_session)

    owned = Resource(
        tenant_id=tenant.id,
        title="只有主归属记录的作品",
        type="paper",
        authors=["testuser"],
        year=2026,
        discipline="computer-science",
        tags=[],
        abstract="abstract",
        preview="preview",
        publication_status="published",
        owner_id=test_user["user_id"],
    )
    claimed = Resource(
        tenant_id=tenant.id,
        title="只有已批准认领记录的作品",
        type="paper",
        authors=["原作者", "testuser"],
        year=2026,
        discipline="computer-science",
        tags=[],
        abstract="abstract",
        preview="preview",
        publication_status="published",
        owner_id=admin_user["user_id"],
    )
    db_session.add_all([owned, claimed])
    await db_session.flush()
    db_session.add(
        AuthorClaim(
            tenant_id=tenant.id,
            resource_id=claimed.id,
            user_id=test_user["user_id"],
            status="approved",
        )
    )
    await db_session.commit()

    public = await client.get("/api/users/testuser/public")
    assert public.status_code == 200, public.text
    body = public.json()
    assert body["stats"]["works"] == 2
    assert {item["id"] for item in body["works"]} == {owned.id, claimed.id}

    profile = await client.get(
        "/api/me/profile",
        headers={"Authorization": f"Bearer {test_user['token']}"},
    )
    assert profile.status_code == 200, profile.text
    assert profile.json()["work_stats"]["published"] == 2


@pytest.mark.asyncio
async def test_assign_five_reviewers_in_one_request(
    client: AsyncClient,
    db_session: AsyncSession,
    admin_user: dict,
) -> None:
    tenant = await _tenant(db_session)
    reviewers = [
        await register_reviewer(client, admin_user, f"limit_r{i}", f"limit_r{i}@example.com")
        for i in range(1, 6)
    ]
    sub = Submission(
        tenant_id=tenant.id,
        submitted_by=admin_user["user_id"],
        status="pending",
        title="五人互评上限测试稿",
        type="paper",
        track="serious",
        authors=["投稿作者"],
        year=2026,
        venue="测试刊",
        discipline="computer-science",
        subdiscipline=None,
        keywords=[],
        jel_codes=[],
        tags=[],
        abstract="用于验证互评多选上限提升到 5 人的测试稿。",
        preview="互评上限测试",
    )
    db_session.add(sub)
    await db_session.commit()
    await db_session.refresh(sub)

    resp = await client.post(
        f"/api/review/submissions/{sub.id}/assign",
        json={"reviewer_ids": [int(r["user_id"]) for r in reviewers], "due_days": 14},
        headers={"Authorization": f"Bearer {admin_user['token']}"},
    )
    assert resp.status_code == 201, resp.text
    assert resp.json()["assigned"] == 5

    too_many = await client.post(
        f"/api/review/submissions/{sub.id}/assign",
        json={"reviewer_ids": [int(r["user_id"]) for r in reviewers] + [999999]},
        headers={"Authorization": f"Bearer {admin_user['token']}"},
    )
    assert too_many.status_code == 422
