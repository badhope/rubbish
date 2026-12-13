"""问答基础：问题类型、回答计数、采纳与质量排序、QAPage。"""

from __future__ import annotations

import pytest
from conftest import auth_headers, register_user
from httpx import AsyncClient
from test_seo_and_capabilities import _FakeRequest

from app.api.seo import build_index_html


async def _create_question(
    client: AsyncClient, user: dict, title: str = "怎样把长文拆成可回答的问题？"
) -> dict:
    r = await client.post(
        "/api/forum/topics",
        json={
            "kind": "question",
            "title": title,
            "body": "我在整理一个长文系列，想知道怎样把一个大问题拆成几个能被回答的小问题。",
        },
        headers=auth_headers(user),
    )
    assert r.status_code == 201, r.text
    return r.json()


@pytest.mark.asyncio
async def test_question_counts_only_top_level_answers(client: AsyncClient, test_user: dict) -> None:
    question = await _create_question(client, test_user)
    assert question["kind"] == "question"
    assert question["answer_count"] == 0

    other = await register_user(client, email="answerer@example.com", username="answerer")
    first = await client.post(
        f"/api/forum/topics/{question['id']}/replies",
        json={"body": "先按读者会问的顺序拆，不要按你写作的顺序拆。"},
        headers=auth_headers(other),
    )
    assert first.status_code == 201, first.text

    comment = await client.post(
        f"/api/forum/topics/{question['id']}/replies",
        json={"body": "这个顺序具体怎么排？", "parent_id": first.json()["id"]},
        headers=auth_headers(test_user),
    )
    assert comment.status_code == 201, comment.text

    detail = (await client.get(f"/api/forum/topics/{question['id']}")).json()
    assert detail["answer_count"] == 1
    assert detail["reply_count"] == 2


@pytest.mark.asyncio
async def test_only_asker_or_moderator_can_accept_one_answer(
    client: AsyncClient, test_user: dict
) -> None:
    question = await _create_question(client, test_user)
    answerer = await register_user(client, email="accepted@example.com", username="accepted")
    answer = await client.post(
        f"/api/forum/topics/{question['id']}/replies",
        json={"body": "先写一句结论，再用三段解释，最后留一个可执行的动作。"},
        headers=auth_headers(answerer),
    )
    answer_id = answer.json()["id"]

    forbidden = await client.post(
        f"/api/forum/topics/{question['id']}/accept/{answer_id}",
        headers=auth_headers(answerer),
    )
    assert forbidden.status_code == 403

    accepted = await client.post(
        f"/api/forum/topics/{question['id']}/accept/{answer_id}",
        headers=auth_headers(test_user),
    )
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["accepted_reply_id"] == answer_id

    detail = (await client.get(f"/api/forum/topics/{question['id']}")).json()
    assert detail["accepted_reply_id"] == answer_id


@pytest.mark.asyncio
async def test_discussion_cannot_accept_an_answer(client: AsyncClient, test_user: dict) -> None:
    topic = await client.post(
        "/api/forum/topics",
        json={"title": "一个普通讨论", "body": "这只是讨论，不是问题。"},
        headers=auth_headers(test_user),
    )
    reply = await client.post(
        f"/api/forum/topics/{topic.json()['id']}/replies",
        json={"body": "同意，先把这个话题放一放。"},
        headers=auth_headers(test_user),
    )
    r = await client.post(
        f"/api/forum/topics/{topic.json()['id']}/accept/{reply.json()['id']}",
        headers=auth_headers(test_user),
    )
    assert r.status_code == 400


@pytest.mark.asyncio
async def test_question_list_filters_questions_and_unanswered(
    client: AsyncClient, test_user: dict
) -> None:
    answered = await _create_question(client, test_user, "已经有回答的问题")
    unanswered = await _create_question(client, test_user, "还没有回答的问题")
    discussion = await client.post(
        "/api/forum/topics",
        json={"title": "普通讨论", "body": "这里只是聊天，不是提问。"},
        headers=auth_headers(test_user),
    )
    assert discussion.status_code == 201

    await client.post(
        f"/api/forum/topics/{answered['id']}/replies",
        json={"body": "先回答这一条。"},
        headers=auth_headers(test_user),
    )

    questions = (await client.get("/api/forum/topics", params={"kind": "question"})).json()["data"]
    assert {row["id"] for row in questions} == {answered["id"], unanswered["id"]}

    pending = (
        await client.get("/api/forum/topics", params={"kind": "question", "sort": "unanswered"})
    ).json()["data"]
    assert [row["id"] for row in pending] == [unanswered["id"]]

    discussions = (await client.get("/api/forum/topics", params={"kind": "discussion"})).json()[
        "data"
    ]
    assert [row["id"] for row in discussions] == [discussion.json()["id"]]


@pytest.mark.asyncio
async def test_question_page_exposes_qapage_schema(
    client: AsyncClient, test_user: dict, db_session
) -> None:
    question = await _create_question(client, test_user)
    answer = await client.post(
        f"/api/forum/topics/{question['id']}/replies",
        json={"body": "先把问题写成一句可以被检验的话，再补充你已经试过什么。"},
        headers=auth_headers(test_user),
    )
    await client.post(
        f"/api/forum/topics/{question['id']}/accept/{answer.json()['id']}",
        headers=auth_headers(test_user),
    )

    page, status = await build_index_html(
        "<html><head><title>Rubbish</title></head><body></body></html>",
        f"forum/{question['id']}",
        _FakeRequest(),
        db_session,
    )
    assert status == "200"
    assert '"@type": "QAPage"' in page
    assert '"answerCount": 1' in page
    assert '"acceptedAnswer"' in page
    assert "<title>怎样把长文拆成可回答的问题？ — 问题 · Rubbish</title>" in page


@pytest.mark.asyncio
async def test_question_answers_sort_by_accept_then_quality(
    client: AsyncClient, test_user: dict
) -> None:
    question = await _create_question(client, test_user)
    older = await client.post(
        f"/api/forum/topics/{question['id']}/replies",
        json={"body": "先说一个比较普通的处理办法，按时间顺序写。"},
        headers=auth_headers(test_user),
    )
    newer = await client.post(
        f"/api/forum/topics/{question['id']}/replies",
        json={"body": "更推荐先列结论，再补三段论据，最后给出下一步。"},
        headers=auth_headers(test_user),
    )
    await client.post(
        "/api/forum/reactions/toggle",
        json={"target_type": "reply", "target_id": newer.json()["id"], "kind": "helpful"},
        headers=auth_headers(test_user),
    )
    replies = (await client.get(f"/api/forum/topics/{question['id']}/replies")).json()
    roots = [row for row in replies if row["parent_id"] is None]
    assert roots[0]["id"] == newer.json()["id"]

    accepted = await client.post(
        f"/api/forum/topics/{question['id']}/accept/{older.json()['id']}",
        headers=auth_headers(test_user),
    )
    assert accepted.status_code == 200
    replies = (await client.get(f"/api/forum/topics/{question['id']}/replies")).json()
    roots = [row for row in replies if row["parent_id"] is None]
    assert roots[0]["id"] == older.json()["id"]


@pytest.mark.asyncio
async def test_want_reaction_is_question_only_and_toggles(
    client: AsyncClient, test_user: dict
) -> None:
    question = await _create_question(client, test_user, "有多少人也在等这个答案？")
    reader = await register_user(client, email="want@example.com", username="want_reader")

    first = await client.post(
        "/api/forum/reactions/toggle",
        json={"target_type": "topic", "target_id": question["id"], "kind": "want"},
        headers=auth_headers(reader),
    )
    assert first.status_code == 200, first.text
    assert first.json()["counts"]["want"] == 1

    detail = (
        await client.get(
            f"/api/forum/topics/{question['id']}", headers=auth_headers(reader)
        )
    ).json()
    assert detail["reactions"]["want"] == 1
    assert "want" in detail["viewer_reactions"]

    second = await client.post(
        "/api/forum/reactions/toggle",
        json={"target_type": "topic", "target_id": question["id"], "kind": "want"},
        headers=auth_headers(reader),
    )
    assert second.status_code == 200, second.text
    assert second.json()["counts"]["want"] == 0

    discussion = await client.post(
        "/api/forum/topics",
        json={"title": "普通讨论不能同问", "body": "这里只是讨论。"},
        headers=auth_headers(test_user),
    )
    rejected = await client.post(
        "/api/forum/reactions/toggle",
        json={"target_type": "topic", "target_id": discussion.json()["id"], "kind": "want"},
        headers=auth_headers(reader),
    )
    assert rejected.status_code == 400

    answer = await client.post(
        f"/api/forum/topics/{question['id']}/replies",
        json={"body": "先给一个可执行的答案。"},
        headers=auth_headers(reader),
    )
    reply_rejected = await client.post(
        "/api/forum/reactions/toggle",
        json={"target_type": "reply", "target_id": answer.json()["id"], "kind": "want"},
        headers=auth_headers(test_user),
    )
    assert reply_rejected.status_code == 400


@pytest.mark.asyncio
async def test_claim_reaction_is_question_only_and_notifies_once(
    client: AsyncClient, test_user: dict
) -> None:
    question = await _create_question(client, test_user, "这个问题我来写，先把证据攒齐")
    first = await register_user(client, email="claim1@example.com", username="claim_one")
    second = await register_user(client, email="claim2@example.com", username="claim_two")

    for reader in (first, second):
        response = await client.post(
            "/api/forum/reactions/toggle",
            json={"target_type": "topic", "target_id": question["id"], "kind": "claim"},
            headers=auth_headers(reader),
        )
        assert response.status_code == 200, response.text

    detail = (
        await client.get(
            f"/api/forum/topics/{question['id']}", headers=auth_headers(first)
        )
    ).json()
    assert detail["reactions"]["claim"] == 2
    assert "claim" in detail["viewer_reactions"]

    # 两个人都认领，作者只收到一条“有人认领”的提醒，不按人数刷屏。
    inbox = await client.get(
        "/api/notifications",
        params={"category": "community"},
        headers=auth_headers(test_user),
    )
    claims = [
        row
        for row in inbox.json()["data"]
        if row["type"] == "forum.reaction" and "认领" in row["body"]
    ]
    assert len(claims) == 1

    off = await client.post(
        "/api/forum/reactions/toggle",
        json={"target_type": "topic", "target_id": question["id"], "kind": "claim"},
        headers=auth_headers(first),
    )
    assert off.status_code == 200, off.text
    assert off.json()["counts"]["claim"] == 1

    discussion = await client.post(
        "/api/forum/topics",
        json={"title": "普通讨论不能认领", "body": "这里只是讨论。"},
        headers=auth_headers(test_user),
    )
    rejected = await client.post(
        "/api/forum/reactions/toggle",
        json={"target_type": "topic", "target_id": discussion.json()["id"], "kind": "claim"},
        headers=auth_headers(first),
    )
    assert rejected.status_code == 400

    answer = await client.post(
        f"/api/forum/topics/{question['id']}/replies",
        json={"body": "先给一个可执行的答案。"},
        headers=auth_headers(second),
    )
    reply_rejected = await client.post(
        "/api/forum/reactions/toggle",
        json={"target_type": "reply", "target_id": answer.json()["id"], "kind": "claim"},
        headers=auth_headers(first),
    )
    assert reply_rejected.status_code == 400
