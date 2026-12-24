"""短动态（想法）：发布、字数上限、赞同、评论与删除。"""

from __future__ import annotations

import pytest
from conftest import auth_headers, register_user
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_thought_lifecycle(client: AsyncClient, test_user: dict) -> None:
    r = await client.post(
        "/api/thoughts",
        json={"body": "今天读了一篇很喜欢的论文，短评一下：论证干净。", "images": []},
        headers=auth_headers(test_user),
    )
    assert r.status_code == 201, r.text
    thought = r.json()
    assert thought["mine"] is True and thought["like_count"] == 0

    too_long = await client.post(
        "/api/thoughts", json={"body": "字" * 201}, headers=auth_headers(test_user)
    )
    assert too_long.status_code == 422

    anon = await client.post("/api/thoughts", json={"body": "未登录不能发"})
    assert anon.status_code == 401

    reader = await register_user(
        client, email="thought-reader@example.com", username="thoughtreader"
    )
    like = await client.post(f"/api/thoughts/{thought['id']}/like", headers=auth_headers(reader))
    assert like.status_code == 200 and like.json() == {"active": True, "like_count": 1}
    unlike = await client.post(f"/api/thoughts/{thought['id']}/like", headers=auth_headers(reader))
    assert unlike.json() == {"active": False, "like_count": 0}

    reply = await client.post(
        f"/api/thoughts/{thought['id']}/replies",
        json={"body": "同感，这篇值得细读。"},
        headers=auth_headers(reader),
    )
    assert reply.status_code == 201, reply.text
    replies = (await client.get(f"/api/thoughts/{thought['id']}/replies")).json()
    assert len(replies) == 1 and replies[0]["body"] == "同感，这篇值得细读。"

    listing = (await client.get("/api/thoughts")).json()
    assert listing["meta"]["total"] == 1
    assert listing["data"][0]["reply_count"] == 1

    # 作者可以修改自己的想法，别人不能改；正文仍受 200 字与机审约束
    edited = await client.patch(
        f"/api/thoughts/{thought['id']}",
        json={"body": "改过之后的想法：补上了对照实验的出处。", "images": []},
        headers=auth_headers(test_user),
    )
    assert edited.status_code == 200, edited.text
    assert edited.json()["body"] == "改过之后的想法：补上了对照实验的出处。"
    assert (await client.get("/api/thoughts")).json()["data"][0]["body"].startswith("改过之后")
    edit_forbidden = await client.patch(
        f"/api/thoughts/{thought['id']}",
        json={"body": "别人改的", "images": []},
        headers=auth_headers(reader),
    )
    assert edit_forbidden.status_code == 403
    edit_too_long = await client.patch(
        f"/api/thoughts/{thought['id']}",
        json={"body": "字" * 201, "images": []},
        headers=auth_headers(test_user),
    )
    assert edit_too_long.status_code == 422

    # 别人不能删
    forbidden = await client.delete(f"/api/thoughts/{thought['id']}", headers=auth_headers(reader))
    assert forbidden.status_code == 403
    deleted = await client.delete(f"/api/thoughts/{thought['id']}", headers=auth_headers(test_user))
    assert deleted.status_code == 204
    assert (await client.get("/api/thoughts")).json()["meta"]["total"] == 0
