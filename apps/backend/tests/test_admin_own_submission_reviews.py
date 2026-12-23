"""主编/管理员管理本人投稿的互评回归。

站长账号既是作者也是主编，之前编辑工作台按 ``submitted_by == current_user.id``
一律 403，打开「互评分配」只能看到加载失败，也无法给自己的投稿分派成员。
管理员/主编应可管理本人投稿，但不得把自己指派为互评成员；普通编辑的限制不变。
"""

from __future__ import annotations

from conftest import auth_headers, register_reviewer
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession
from test_review_visibility_11960 import _submission, _tenant


async def test_admin_can_view_and_manage_own_submission_assignments(
    client: AsyncClient,
    db_session: AsyncSession,
    admin_user: dict,
) -> None:
    tenant = await _tenant(db_session)
    submission = _submission(
        tenant,
        submitted_by=int(admin_user["user_id"]),
        title="主编本人投稿的互评分配",
    )
    db_session.add(submission)
    await db_session.commit()
    headers = auth_headers(admin_user)

    # 空列表应返回 200，而不是 403 加载失败。
    listing = await client.get(
        f"/api/submissions/{submission.id}/assignments",
        headers=headers,
    )
    assert listing.status_code == 200, listing.text
    assert listing.json()["data"] == []

    reviewer = await register_reviewer(
        client,
        admin_user,
        "own_sub_reviewer",
        "own-sub-reviewer@example.com",
    )
    assigned = await client.post(
        f"/api/submissions/{submission.id}/assignments",
        json={"reviewer_id": reviewer["user_id"]},
        headers=headers,
    )
    assert assigned.status_code == 201, assigned.text
    assignment_id = assigned.json()["id"]

    listing = await client.get(
        f"/api/submissions/{submission.id}/assignments",
        headers=headers,
    )
    assert listing.status_code == 200, listing.text
    assert [a["id"] for a in listing.json()["data"]] == [assignment_id]

    # 仍不能把自己（作者）指派为互评成员。
    self_assign = await client.post(
        f"/api/submissions/{submission.id}/assignments",
        json={"reviewer_id": admin_user["user_id"]},
        headers=headers,
    )
    assert self_assign.status_code == 403, self_assign.text

    cancelled = await client.delete(
        f"/api/submissions/{submission.id}/assignments/{assignment_id}",
        headers=headers,
    )
    assert cancelled.status_code == 200, cancelled.text
