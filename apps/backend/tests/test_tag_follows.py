"""F1 标签关注：幂等关注/取消、公开状态、个人列表与发稿通知联动。"""

from __future__ import annotations

from conftest import auth_headers
from httpx import AsyncClient


async def test_tag_follow_requires_auth(client: AsyncClient) -> None:
    r = await client.post("/api/tags/python/follow")
    assert r.status_code == 401


async def test_tag_follow_idempotent_status_and_list(client: AsyncClient, test_user: dict) -> None:
    h = auth_headers(test_user)
    first = await client.post("/api/tags/机器学习/follow", headers=h)
    assert first.status_code == 200
    assert first.json() == {"following": True, "followers_count": 1}

    again = await client.post("/api/tags/机器学习/follow", headers=h)
    assert again.status_code == 200 and again.json()["followers_count"] == 1

    public = await client.get("/api/tags/机器学习/follow")
    assert public.status_code == 200
    assert public.json() == {"following": False, "followers_count": 1}

    mine = await client.get("/api/users/me/following/tags", headers=h)
    assert mine.status_code == 200
    assert mine.json()["data"] == ["机器学习"]

    removed = await client.delete("/api/tags/机器学习/follow", headers=h)
    assert removed.status_code == 200
    assert removed.json() == {"following": False, "followers_count": 0}
    # 幂等取消
    removed2 = await client.delete("/api/tags/机器学习/follow", headers=h)
    assert removed2.status_code == 200 and removed2.json()["followers_count"] == 0


async def test_tag_follow_invalid_length(client: AsyncClient, test_user: dict) -> None:
    r = await client.post(f"/api/tags/{'x' * 101}/follow", headers=auth_headers(test_user))
    assert r.status_code == 422
