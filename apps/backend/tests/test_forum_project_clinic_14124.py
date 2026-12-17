"""项目会诊：结构化仓库信息、作者采纳反馈与一次性经验。"""

from __future__ import annotations

import pytest

pytestmark = pytest.mark.skip(reason="项目会诊版块已在版块合并中移除，旧版块流程测试归档")
from conftest import auth_headers, register_user
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.bootstrap import ensure_default_forum_boards
from app.models import Tenant, User


async def _ensure_boards(db_session: AsyncSession) -> None:
    tenant = (await db_session.execute(select(Tenant).where(Tenant.slug == "default"))).scalar_one()
    await ensure_default_forum_boards(db_session, tenant.id)


PROJECT = {
    "url": "https://github.com/badhope/rubbish",
    "stack": "TypeScript / FastAPI",
    "focus": "README 的首次运行路径，以及 issue 为什么没人回。",
}


@pytest.mark.asyncio
async def test_project_topic_requires_login_and_allowlisted_repo(
    client: AsyncClient, db_session: AsyncSession, test_user: dict
) -> None:
    await _ensure_boards(db_session)
    anonymous = await client.post(
        "/api/forum/topics",
        json={
            "title": "贴一个项目",
            "body": "想让别人看看。",
            "board_slug": "projects",
            "project": PROJECT,
        },
    )
    assert anonymous.status_code == 401, anonymous.text

    created = await client.post(
        "/api/forum/topics",
        json={
            "title": "项目会诊：一个社区写作站",
            "body": "项目是做什么的、现在卡在哪、已经试过什么。",
            "board_slug": "projects",
            "project": PROJECT,
        },
        headers=auth_headers(test_user),
    )
    assert created.status_code == 201, created.text
    topic = created.json()
    assert topic["board_slug"] == "projects"
    assert topic["project"] == PROJECT

    # 项目反馈要能落到账号上，匿名回复直接拒绝。
    anonymous_reply = await client.post(
        f"/api/forum/topics/{topic['id']}/replies",
        json={"body": "路过说一句，但没有账号。"},
    )
    assert anonymous_reply.status_code == 401, anonymous_reply.text

    # 任意外链不是项目：只收代码仓库，避免版块变成外链投放区。
    bad = await client.post(
        "/api/forum/topics",
        json={
            "title": "项目会诊：来点别的",
            "body": "不是代码仓库。",
            "board_slug": "projects",
            "project": {**PROJECT, "url": "https://example.com/not-a-repo"},
        },
        headers=auth_headers(test_user),
    )
    assert bad.status_code == 422, bad.text

    # 项目信息不能混进其它版块。
    wrong_board = await client.post(
        "/api/forum/topics",
        json={
            "title": "研究杂谈里贴项目",
            "body": "版块不对。",
            "board_slug": "research",
            "project": PROJECT,
        },
        headers=auth_headers(test_user),
    )
    assert wrong_board.status_code == 422, wrong_board.text


@pytest.mark.asyncio
async def test_author_accepts_review_once_and_reviewer_gets_xp(
    client: AsyncClient, db_session: AsyncSession, test_user: dict
) -> None:
    await _ensure_boards(db_session)
    created = await client.post(
        "/api/forum/topics",
        json={
            "title": "项目会诊：一个社区写作站",
            "body": "项目是做什么的、现在卡在哪、已经试过什么。",
            "board_slug": "projects",
            "project": PROJECT,
        },
        headers=auth_headers(test_user),
    )
    topic = created.json()

    reviewer = await register_user(
        client, email="reviewer-proj@example.com", username="reviewerproj"
    )
    reply = await client.post(
        f"/api/forum/topics/{topic['id']}/replies",
        json={
            "body": "我按 README 跑了一遍：第 2 步缺 `npm ci`，另外 issue 模板没有复现环境。",
        },
        headers=auth_headers(reviewer),
    )
    assert reply.status_code == 201, reply.text
    reply_id = reply.json()["id"]

    before = (await db_session.get(User, reviewer["user_id"])).xp
    accepted = await client.post(
        f"/api/forum/topics/{topic['id']}/replies/{reply_id}/project-accept",
        headers=auth_headers(test_user),
    )
    assert accepted.status_code == 200, accepted.text
    result = accepted.json()
    assert result["xp_awarded"] == 10
    after = (await db_session.get(User, reviewer["user_id"])).xp
    assert after == before + 10

    # 同一楼重复采纳：幂等，不再发经验。
    again = await client.post(
        f"/api/forum/topics/{topic['id']}/replies/{reply_id}/project-accept",
        headers=auth_headers(test_user),
    )
    assert again.status_code == 200
    assert again.json()["xp_awarded"] == 0
    assert (await db_session.get(User, reviewer["user_id"])).xp == after

    replies = await client.get(f"/api/forum/topics/{topic['id']}/replies")
    assert replies.status_code == 200
    accepted_reply = next(item for item in replies.json() if item["id"] == reply_id)
    assert accepted_reply["project_accepted_at"] is not None

    # 项目作者之外的人不能替作者采纳。
    stranger = await register_user(
        client, email="stranger-proj@example.com", username="strangerproj"
    )
    denied = await client.post(
        f"/api/forum/topics/{topic['id']}/replies/{reply_id}/project-accept",
        headers=auth_headers(stranger),
    )
    assert denied.status_code == 403, denied.text


@pytest.mark.asyncio
async def test_question_accept_is_not_project_accept(
    client: AsyncClient, db_session: AsyncSession, test_user: dict
) -> None:
    question = await client.post(
        "/api/forum/topics",
        json={"title": "一个普通问题", "body": "怎么开始？", "kind": "question"},
        headers=auth_headers(test_user),
    )
    topic = question.json()
    helper = await register_user(client, email="helper-proj@example.com", username="helperproj")
    reply = await client.post(
        f"/api/forum/topics/{topic['id']}/replies",
        json={"body": "先写最小可运行版本。"},
        headers=auth_headers(helper),
    )
    denied = await client.post(
        f"/api/forum/topics/{topic['id']}/replies/{reply.json()['id']}/project-accept",
        headers=auth_headers(test_user),
    )
    assert denied.status_code == 400, denied.text


@pytest.mark.asyncio
async def test_plain_topic_cannot_edit_into_project_clinic(
    client: AsyncClient, db_session: AsyncSession, test_user: dict
) -> None:
    """普通帖不能靠改分区「混进」项目会诊，缺项目信息就拒绝。"""
    await _ensure_boards(db_session)
    topic = await client.post(
        "/api/forum/topics",
        json={"title": "一篇普通记录", "body": "和项目无关。"},
        headers=auth_headers(test_user),
    )
    assert topic.status_code == 201, topic.text

    boards = (await client.get("/api/forum/boards")).json()["tree"]

    def find_projects(nodes: list[dict]) -> int | None:
        for node in nodes:
            if node.get("slug") == "projects":
                return node["id"]
            found = find_projects(node.get("children") or [])
            if found:
                return found
        return None

    projects_id = find_projects(boards)
    assert projects_id is not None
    edited = await client.patch(
        f"/api/forum/topics/{topic.json()['id']}/edit",
        json={"board_id": projects_id},
        headers=auth_headers(test_user),
    )
    assert edited.status_code == 422, edited.text
