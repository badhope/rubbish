"""项目会诊 1.41.25：作者改项目卡、已采纳数、技术栈筛选。"""

from __future__ import annotations

import pytest

pytestmark = pytest.mark.skip(reason="项目会诊版块已在版块合并中移除，旧版块流程测试归档")
from conftest import auth_headers, register_user
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.bootstrap import ensure_default_forum_boards
from app.models import Tenant


async def _ensure_boards(db_session: AsyncSession) -> None:
    tenant = (await db_session.execute(select(Tenant).where(Tenant.slug == "default"))).scalar_one()
    await ensure_default_forum_boards(db_session, tenant.id)


def _find_board_id(nodes: list[dict], slug: str) -> int | None:
    for node in nodes:
        if node.get("slug") == slug:
            return int(node["id"])
        found = _find_board_id(node.get("children") or [], slug)
        if found is not None:
            return found
    return None


PROJECT = {
    "url": "https://github.com/badhope/rubbish",
    "stack": "TypeScript / FastAPI",
    "focus": "README 首次运行路径；issue 为什么没人回；手机端首屏。",
}


async def _create_project(client: AsyncClient, test_user: dict) -> dict:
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
    return created.json()


@pytest.mark.asyncio
async def test_author_can_edit_project_card_and_stack_filter_lists_it(
    client: AsyncClient, db_session: AsyncSession, test_user: dict
) -> None:
    await _ensure_boards(db_session)
    topic = await _create_project(client, test_user)

    # 列表里带技术栈下拉；新建项目应该已经出现在里面。
    listed = await client.get("/api/forum/topics", params={"board": "projects"})
    assert listed.status_code == 200, listed.text
    body = listed.json()
    item = next(row for row in body["data"] if row["id"] == topic["id"])
    assert item["project_accepted_count"] == 0
    assert "TypeScript" in body["meta"]["stacks"]
    assert "FastAPI" in body["meta"]["stacks"]

    filtered = await client.get(
        "/api/forum/topics", params={"board": "projects", "stack": "FastAPI"}
    )
    assert filtered.status_code == 200, filtered.text
    assert topic["id"] in {row["id"] for row in filtered.json()["data"]}
    missing = await client.get("/api/forum/topics", params={"board": "projects", "stack": "React"})
    assert missing.status_code == 200
    assert topic["id"] not in {row["id"] for row in missing.json()["data"]}

    # 作者只改项目卡：不碰标题正文，不应触发重新核验。
    edited = await client.patch(
        f"/api/forum/topics/{topic['id']}/edit",
        json={
            # 前端编辑弹层会把没改的标题正文一起提交，后端不能据此重新送审。
            "title": topic["title"],
            "body": topic["body"],
            "project": {
                "url": "https://github.com/badhope/rubbish-next",
                "stack": "Rust / Axum",
                "focus": "新的三件事：部署、首屏、错误恢复。",
            },
        },
        headers=auth_headers(test_user),
    )
    assert edited.status_code == 200, edited.text
    edited_body = edited.json()
    assert edited_body["project"] == {
        "url": "https://github.com/badhope/rubbish-next",
        "stack": "Rust / Axum",
        "focus": "新的三件事：部署、首屏、错误恢复。",
    }
    assert edited_body["moderation_status"] == topic["moderation_status"]

    # 旧技术栈 token 不再命中；新 token 能筛到。
    old_filter = await client.get(
        "/api/forum/topics", params={"board": "projects", "stack": "FastAPI"}
    )
    assert topic["id"] not in {row["id"] for row in old_filter.json()["data"]}
    new_filter = await client.get(
        "/api/forum/topics", params={"board": "projects", "stack": "Rust"}
    )
    assert topic["id"] in {row["id"] for row in new_filter.json()["data"]}

    # 非作者不能替人改项目卡。
    stranger = await register_user(
        client, email="edit-stranger@example.com", username="editstranger"
    )
    denied = await client.patch(
        f"/api/forum/topics/{topic['id']}/edit",
        json={"project": PROJECT},
        headers=auth_headers(stranger),
    )
    assert denied.status_code == 403, denied.text


@pytest.mark.asyncio
async def test_accepted_count_shows_in_list_and_detail(
    client: AsyncClient, db_session: AsyncSession, test_user: dict
) -> None:
    await _ensure_boards(db_session)
    topic = await _create_project(client, test_user)
    reviewer = await register_user(
        client, email="count-reviewer@example.com", username="countreviewer"
    )
    reply = await client.post(
        f"/api/forum/topics/{topic['id']}/replies",
        json={"body": "我按 README 跑了一遍：第 2 步缺 `npm ci`。"},
        headers=auth_headers(reviewer),
    )
    assert reply.status_code == 201, reply.text
    accept = await client.post(
        f"/api/forum/topics/{topic['id']}/replies/{reply.json()['id']}/project-accept",
        headers=auth_headers(test_user),
    )
    assert accept.status_code == 200, accept.text

    listed = await client.get("/api/forum/topics", params={"board": "projects"})
    item = next(row for row in listed.json()["data"] if row["id"] == topic["id"])
    assert item["project_accepted_count"] == 1

    detail = await client.get(f"/api/forum/topics/{topic['id']}")
    assert detail.status_code == 200, detail.text
    assert detail.json()["project_accepted_count"] == 1

    # 作者只改项目卡后，编辑接口返回的采纳数也应是最新的，不能回落成 0。
    edited = await client.patch(
        f"/api/forum/topics/{topic['id']}/edit",
        json={"project": {**PROJECT, "stack": "Rust / Axum"}},
        headers=auth_headers(test_user),
    )
    assert edited.status_code == 200, edited.text
    assert edited.json()["project_accepted_count"] == 1


@pytest.mark.asyncio
async def test_moderation_returns_accepted_count(
    client: AsyncClient, db_session: AsyncSession, test_user: dict, admin_user: dict
) -> None:
    """版主置顶等操作不应把采纳数回落成 0。"""
    await _ensure_boards(db_session)
    topic = await _create_project(client, test_user)
    reviewer = await register_user(
        client, email="moderation-count-reviewer@example.com", username="modcountreviewer"
    )
    reply = await client.post(
        f"/api/forum/topics/{topic['id']}/replies",
        json={"body": "我跑了一遍，启动脚本少写了一个环境变量。"},
        headers=auth_headers(reviewer),
    )
    assert reply.status_code == 201, reply.text
    accept = await client.post(
        f"/api/forum/topics/{topic['id']}/replies/{reply.json()['id']}/project-accept",
        headers=auth_headers(test_user),
    )
    assert accept.status_code == 200, accept.text

    moderated = await client.patch(
        f"/api/forum/topics/{topic['id']}",
        json={"is_pinned": True},
        headers=auth_headers(admin_user),
    )
    assert moderated.status_code == 200, moderated.text
    assert moderated.json()["is_pinned"] is True
    assert moderated.json()["project_accepted_count"] == 1


@pytest.mark.asyncio
async def test_project_fields_stay_inside_project_clinic(
    client: AsyncClient, db_session: AsyncSession, test_user: dict
) -> None:
    await _ensure_boards(db_session)
    boards = (await client.get("/api/forum/boards")).json()["tree"]
    projects_id = _find_board_id(boards, "projects")
    research_id = _find_board_id(boards, "research")
    assert projects_id is not None and research_id is not None

    # 普通帖不能凭空补一张项目卡。
    plain = await client.post(
        "/api/forum/topics",
        json={"title": "一篇普通记录", "body": "和项目无关。"},
        headers=auth_headers(test_user),
    )
    assert plain.status_code == 201, plain.text
    denied = await client.patch(
        f"/api/forum/topics/{plain.json()['id']}/edit",
        json={"project": PROJECT},
        headers=auth_headers(test_user),
    )
    assert denied.status_code == 422, denied.text

    # 项目帖搬到别的版块，项目卡应被撤掉，不在普通版块留半张卡。
    topic = await _create_project(client, test_user)
    moved = await client.patch(
        f"/api/forum/topics/{topic['id']}/edit",
        json={"board_id": research_id},
        headers=auth_headers(test_user),
    )
    assert moved.status_code == 200, moved.text
    assert moved.json()["project"] is None
    detail = await client.get(f"/api/forum/topics/{topic['id']}")
    assert detail.json()["project"] is None

    # 技术栈筛选只认项目版块，且不把 %/_ 当 SQL 通配符。
    wrong = await client.get("/api/forum/topics", params={"board": "research", "stack": "FastAPI"})
    assert wrong.status_code == 422, wrong.text
    wildcard = await client.get("/api/forum/topics", params={"board": "projects", "stack": "Type%"})
    assert wildcard.status_code == 422, wildcard.text
