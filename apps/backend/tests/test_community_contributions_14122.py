"""个人主页的五项社区贡献：问过 / 同问 / 认领 / 补过 / 写过。"""

from __future__ import annotations

import pytest
from conftest import auth_headers, register_user
from httpx import AsyncClient


async def _question(client: AsyncClient, user: dict, title: str) -> dict:
    response = await client.post(
        "/api/forum/topics",
        json={
            "kind": "question",
            "title": title,
            "body": "这是一个用来验证贡献统计的小问题。",
        },
        headers=auth_headers(user),
    )
    assert response.status_code == 201, response.text
    return response.json()


@pytest.mark.asyncio
async def test_public_profile_contribution_counts(client: AsyncClient, test_user: dict) -> None:
    asked = await _question(client, test_user, "我自己提的问题")
    other = await register_user(client, email="contribution@example.com", username="contributor")
    theirs = await _question(client, other, "别人的问题")

    for kind in ("want", "claim"):
        response = await client.post(
            "/api/forum/reactions/toggle",
            json={"target_type": "topic", "target_id": theirs["id"], "kind": kind},
            headers=auth_headers(test_user),
        )
        assert response.status_code == 200, response.text

    supplement = await client.post(
        f"/api/forum/topics/{theirs['id']}/replies",
        json={"body": "补一条证据：先把样本量和口径写清楚。\n\n这条只作为材料，不抢答。"},
        headers=auth_headers(test_user),
    )
    assert supplement.status_code == 201, supplement.text

    public = await client.get(f"/api/users/{test_user['username']}/public")
    assert public.status_code == 200, public.text
    contributions = public.json()["contributions"]
    assert contributions["asked"] >= 1
    assert contributions["wanted"] == 1
    assert contributions["claimed"] == 1
    assert contributions["supplemented"] == 1
    assert contributions["written"] == 0
    assert asked["id"] != theirs["id"]

    mine = await client.get("/api/me/profile", headers=auth_headers(test_user))
    assert mine.status_code == 200, mine.text
    assert mine.json()["contributions"] == contributions
