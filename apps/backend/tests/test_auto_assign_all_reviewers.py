"""作品提交后从合格审稿人中随机抽取 5 位定向派单，不群发全体。"""

from __future__ import annotations

from conftest import register_reviewer
from httpx import AsyncClient
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.notifications.models import Notification
from app.domain.review.models import ReviewAssignment
from app.domain.submission.models import Submission
from app.models import User


async def _grant_reviewer(client: AsyncClient, admin: dict, user_id: int) -> None:
    resp = await client.post(
        f"/api/admin/users/{user_id}/roles",
        json={"role": "reviewer"},
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    resp.raise_for_status()


async def _reviewer_id(db: AsyncSession, username: str) -> int:
    return int((await db.execute(select(User.id).where(User.username == username))).scalar_one())


async def test_new_submission_auto_assigns_all_eligible_reviewers(
    client: AsyncClient, db_session: AsyncSession, admin_user: dict, test_user: dict
) -> None:
    clean_names = [f"allrev{i}" for i in range(1, 7)]
    for name in clean_names:
        await register_reviewer(client, admin_user, name, f"{name}@example.com")
    await register_reviewer(client, admin_user, "sameauthor", "sameauthor@example.com")
    # 作者本人也持有 reviewer 角色，不能被派给自己。
    await _grant_reviewer(client, admin_user, int(test_user["user_id"]))

    headers = {"Authorization": f"Bearer {test_user['token']}"}
    created = await client.post(
        "/api/submissions",
        json={
            "title": "提交后自动派给全部审稿人的作品",
            "type": "paper",
            "track": "serious",
            "authors": ["testuser", "sameauthor"],
            "year": 2026,
            "discipline": "computer-science",
            "abstract": "验证提交后自动把稿件派给所有合格且无冲突的审稿人。",
            "preview": "验证自动派单。",
            "keywords": ["自动派单"],
        },
        headers=headers,
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["status"] == "under_review"

    expected = {await _reviewer_id(db_session, name) for name in clean_names}
    rows = (
        (
            await db_session.execute(
                select(ReviewAssignment).where(ReviewAssignment.submission_id == body["id"])
            )
        )
        .scalars()
        .all()
    )
    assert len(rows) == 5  # 随机抽取 5 位，而不是全部 6 位或全部合格审稿人
    assert {row.reviewer_id for row in rows} <= expected
    assert all(row.status == "pending" and row.round == 1 for row in rows)
    assert all(row.assigned_by is None for row in rows)
    assert sorted(row.slot for row in rows) == [1, 2, 3, 4, 5]

    sub = (
        await db_session.execute(select(Submission).where(Submission.id == body["id"]))
    ).scalar_one()
    assert sub.triage_status == "passed"
    assert sub.triaged_by is None

    # 每位审稿人都会收到站内邀请。
    recipient_ids = set(
        (
            await db_session.execute(
                select(Notification.user_id).where(
                    Notification.type == "review.invited",
                    Notification.related_id.in_([str(row.id) for row in rows]),
                )
            )
        )
        .scalars()
        .all()
    )
    assert recipient_ids == {row.reviewer_id for row in rows}


async def test_resubmit_auto_assigns_all_reviewers_for_new_round(
    client: AsyncClient, db_session: AsyncSession, admin_user: dict, test_user: dict
) -> None:
    names = ["roundrev1", "roundrev2", "roundrev3"]
    for name in names:
        await register_reviewer(client, admin_user, name, f"{name}@example.com")
    headers = {"Authorization": f"Bearer {test_user['token']}"}
    created = await client.post(
        "/api/submissions",
        json={
            "title": "返修重投后重新派给全部审稿人",
            "type": "paper",
            "track": "serious",
            "authors": ["testuser"],
            "year": 2026,
            "discipline": "computer-science",
            "abstract": "验证返修重投会开启新一轮并重新自动派给全部合格审稿人。",
            "preview": "返修重投自动派单。",
            "keywords": ["返修"],
        },
        headers=headers,
    )
    assert created.status_code == 201, created.text
    submission_id = created.json()["id"]

    rework = await client.post(
        f"/api/submissions/{submission_id}/rework",
        json={
            "requirements": ["补充样本说明", "补充基线对比", "更新局限讨论"],
            "note": "请按意见修改",
        },
        headers={"Authorization": f"Bearer {admin_user['token']}"},
    )
    assert rework.status_code == 200, rework.text

    resubmit = await client.post(
        f"/api/submissions/{submission_id}/resubmit",
        json={"note": "已补充样本说明"},
        headers=headers,
    )
    assert resubmit.status_code == 200, resubmit.text
    assert resubmit.json()["status"] == "under_review"

    rows = (
        (
            await db_session.execute(
                select(ReviewAssignment)
                .where(ReviewAssignment.submission_id == submission_id)
                .order_by(ReviewAssignment.round, ReviewAssignment.slot)
            )
        )
        .scalars()
        .all()
    )
    assert all(row.status == "cancelled" for row in rows if row.round == 1)
    round2 = [row for row in rows if row.round == 2]
    assert {row.reviewer_id for row in round2} == {
        await _reviewer_id(db_session, name) for name in names
    }
    assert all(row.status == "pending" for row in round2)


async def test_direct_publish_does_not_assign_reviewers(
    client: AsyncClient, db_session: AsyncSession, admin_user: dict, test_user: dict
) -> None:
    await register_reviewer(client, admin_user, "directrev", "directrev@example.com")
    headers = {"Authorization": f"Bearer {test_user['token']}"}
    created = await client.post(
        "/api/submissions",
        json={
            "title": "自由创作不进入互评",
            "type": "tutorial",
            "publish_intent": "direct",
            "body_markdown": "# 开头\n\n自由创作直接发布，不派审稿人。",
            "authors": ["testuser"],
            "year": 2026,
            "discipline": "computer-science",
            "abstract": "自由创作不进入互评。",
            "preview": "自由创作不进入互评。",
            "keywords": ["自由创作"],
        },
        headers=headers,
    )
    assert created.status_code == 201, created.text
    assert created.json()["status"] == "accepted"
    rows = (
        (
            await db_session.execute(
                select(ReviewAssignment).where(
                    ReviewAssignment.submission_id == created.json()["id"]
                )
            )
        )
        .scalars()
        .all()
    )
    assert rows == []


async def test_triage_send_to_review_auto_assigns_all_reviewers(
    client: AsyncClient, db_session: AsyncSession, admin_user: dict, test_user: dict
) -> None:
    names = ["triagerev1", "triagerev2", "triagerev3"]
    for name in names:
        await register_reviewer(client, admin_user, name, f"{name}@example.com")
    headers = {"Authorization": f"Bearer {test_user['token']}"}
    created = await client.post(
        "/api/submissions",
        json={
            "title": "初筛通过后自动派给全部审稿人",
            "type": "paper",
            "track": "serious",
            "authors": ["testuser"],
            "year": 2026,
            "discipline": "computer-science",
            "abstract": "验证初筛通过时也会自动派给全部合格且无冲突的审稿人。",
            "preview": "初筛通过自动派单。",
            "keywords": ["初筛"],
        },
        headers=headers,
    )
    assert created.status_code == 201, created.text
    submission_id = created.json()["id"]

    # 还原成补材料重投后回到基础检查队列的待初筛状态。
    sub = (
        await db_session.execute(select(Submission).where(Submission.id == submission_id))
    ).scalar_one()
    await db_session.execute(
        delete(ReviewAssignment).where(ReviewAssignment.submission_id == submission_id)
    )
    await db_session.execute(
        delete(Notification).where(Notification.related_type == "review_assignment")
    )
    sub.status = "pending"
    sub.triage_status = "pending"
    sub.triaged_at = None
    sub.triaged_by = None
    await db_session.commit()

    triaged = await client.post(
        f"/api/submissions/{submission_id}/triage",
        json={"decision": "send_to_review", "note": "初筛通过，进入互评"},
        headers={"Authorization": f"Bearer {admin_user['token']}"},
    )
    assert triaged.status_code == 200, triaged.text
    assert triaged.json()["status"] == "under_review"
    assert triaged.json()["triage_status"] == "passed"

    rows = (
        (
            await db_session.execute(
                select(ReviewAssignment).where(ReviewAssignment.submission_id == submission_id)
            )
        )
        .scalars()
        .all()
    )
    assert {row.reviewer_id for row in rows} == {
        await _reviewer_id(db_session, name) for name in names
    }
    assert all(row.status == "pending" for row in rows)


async def test_submission_auto_dispatch_avoids_full_candidate_table(
    client: AsyncClient,
    db_session: AsyncSession,
    admin_user: dict,
    test_user: dict,
    monkeypatch,
) -> None:
    """提交回执不等待千人候选评分表：自动派单只做轻量资格/冲突查询。"""
    import app.interfaces.http.submission.routes_editor as routes_editor

    await register_reviewer(client, admin_user, "fastrev1", "fastrev1@example.com")
    await register_reviewer(client, admin_user, "fastrev2", "fastrev2@example.com")

    async def _must_not_build_full_table(*args, **kwargs):
        raise AssertionError("POST /submissions 不应再调用完整的候选人评分列表")

    monkeypatch.setattr(routes_editor, "list_reviewer_candidates", _must_not_build_full_table)
    headers = {"Authorization": f"Bearer {test_user['token']}"}
    created = await client.post(
        "/api/submissions",
        json={
            "title": "快速回执不构造千人候选表",
            "type": "paper",
            "track": "serious",
            "authors": ["testuser"],
            "year": 2026,
            "discipline": "computer-science",
            "abstract": "验证自动派单走轻量候选查询，不把完整评分表压在提交请求里。",
            "preview": "轻量自动派单。",
            "keywords": ["自动派单"],
        },
        headers=headers,
    )
    assert created.status_code == 201, created.text
    assert created.json()["status"] == "under_review"
