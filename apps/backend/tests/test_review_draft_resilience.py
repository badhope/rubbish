"""互评草稿容错与提交副作用回归。

1. 旧版本/缺字段的草稿 payload 经 PUT/GET 后必须补齐为完整表单结构，
   否则前端 value.trim() / TRACK_DIMENSIONS[track] 会把整个互评弹窗打崩。
2. 报告落库后的通知失败不能把成功提交变成 500，否则用户重试只会得到
   “已提交过”，误以为没交上。
"""

from __future__ import annotations

import pytest
from conftest import register_reviewer, review_scores
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from test_review_visibility_11960 import _assignment, _submission, _tenant

from app.domain.notifications import services as notifications
from app.domain.review.models import ReviewDraft, ReviewReport


async def _make_assignment(
    client: AsyncClient, admin: dict, db: AsyncSession, *, username: str, email: str
) -> tuple[dict, dict, int]:
    tenant = await _tenant(db)
    reviewer = await register_reviewer(client, admin, username, email)
    sub = _submission(tenant, submitted_by=int(admin["user_id"]), title=f"草稿测试 {username}")
    db.add(sub)
    await db.flush()
    assignment = _assignment(
        tenant,
        submission_id=sub.id,
        reviewer_id=int(reviewer["user_id"]),
        reviewer_assigned_by=int(admin["user_id"]),
        status="accepted",
    )
    db.add(assignment)
    await db.commit()
    headers = {"Authorization": f"Bearer {reviewer['token']}"}
    return reviewer, headers, assignment.id


@pytest.mark.asyncio
async def test_draft_api_normalizes_legacy_payload(
    client: AsyncClient, admin_user: dict, db_session: AsyncSession
) -> None:
    _, headers, assignment_id = await _make_assignment(
        client, admin_user, db_session, username="draft_legacy", email="draft-legacy@example.com"
    )
    legacy = {
        "track": "unknown-track",
        "dimensions": {
            "question": {"score": "150", "reason": 12},
            "method": {"score": "NaN", "evidence": None},
        },
        "is_anonymous": "yes",
        "special_issue": 1,
    }
    put = await client.put(
        f"/api/review/assignments/{assignment_id}/draft",
        json={"payload": legacy},
        headers=headers,
    )
    assert put.status_code == 200, put.text
    payload = put.json()["payload"]
    assert payload["track"] == "academic"
    assert payload["recommendation"] == "minor_revision"
    assert payload["is_anonymous"] is True
    assert payload["special_issue"] is False
    assert payload["comments_to_author"] == ""
    assert payload["comments_to_editor"] == ""
    assert payload["special_issue_reason"] == ""
    assert set(payload["dimensions"]) == {"question", "argument", "method", "evidence", "integrity"}
    assert payload["dimensions"]["question"] == {
        "score": 100,
        "reason": "12",
        "evidence": "",
        "suggestion": "",
    }
    assert payload["dimensions"]["method"]["score"] is None

    got = await client.get(
        f"/api/review/assignments/{assignment_id}/draft", headers=headers
    )
    assert got.status_code == 200, got.text
    assert got.json()["payload"] == payload


@pytest.mark.asyncio
async def test_draft_api_detects_absurd_track_and_handles_string_row(
    client: AsyncClient, admin_user: dict, db_session: AsyncSession
) -> None:
    _, headers, assignment_id = await _make_assignment(
        client, admin_user, db_session, username="draft_absurd", email="draft-absurd@example.com"
    )
    put = await client.put(
        f"/api/review/assignments/{assignment_id}/draft",
        json={"payload": {"dimensions": {"absurdity": {"score": 95}}}},
        headers=headers,
    )
    assert put.status_code == 200, put.text
    body = put.json()["payload"]
    assert body["track"] == "absurd"
    assert set(body["dimensions"]) == {
        "absurdity",
        "concept",
        "coherence",
        "execution",
        "material",
        "voice",
    }
    assert body["dimensions"]["absurdity"]["score"] == 95

    # 历史行里 payload 可能是 JSON 字符串：GET 也要能安全解码成完整结构。
    row = (
        await db_session.execute(
            select(ReviewDraft).where(ReviewDraft.assignment_id == assignment_id)
        )
    ).scalar_one()
    row.payload = '{"track": "absurd", "comments_to_author": "旧草稿"}'
    await db_session.commit()
    got = await client.get(f"/api/review/assignments/{assignment_id}/draft", headers=headers)
    assert got.status_code == 200, got.text
    assert got.json()["payload"]["comments_to_author"] == "旧草稿"
    assert got.json()["payload"]["track"] == "absurd"


@pytest.mark.asyncio
async def test_submit_succeeds_when_post_commit_notification_fails(
    client: AsyncClient,
    admin_user: dict,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _, headers, assignment_id = await _make_assignment(
        client, admin_user, db_session, username="submit_notify", email="submit-notify@example.com"
    )
    async def boom(*args, **kwargs):
        raise RuntimeError("notification service down")

    monkeypatch.setattr(notifications, "create", boom)
    resp = await client.post(
        f"/api/review/assignments/{assignment_id}/submit",
        json={
            "recommendation": "accept",
            "scores": review_scores(96),
            "comments_to_author": "这是一份完整、可公开的互评意见，高总分提交不能因通知失败而报错。",
        },
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    report_id = resp.json()["id"]
    assert resp.json()["scores"]["score"] >= 95

    saved = (
        await db_session.execute(select(ReviewReport).where(ReviewReport.id == report_id))
    ).scalar_one_or_none()
    assert saved is not None
    assert saved.submitted_at is not None
