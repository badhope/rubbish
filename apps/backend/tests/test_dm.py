"""私信：发送、未读、会话列表与标记已读。"""

from __future__ import annotations

import pytest
from conftest import auth_headers, register_user
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_direct_message_flow(client: AsyncClient, test_user: dict) -> None:
    peer = await register_user(client, email="dm-peer@example.com", username="dmpeer")
    sent = await client.post(
        f"/api/dm/with/{peer['username']}",
        json={"body": "你好，想请教一下那篇论文。"},
        headers=auth_headers(test_user),
    )
    assert sent.status_code == 201, sent.text

    threads = (await client.get("/api/dm/threads", headers=auth_headers(peer))).json()
    assert len(threads) == 1 and threads[0]["unread"] == 1
    messages = (
        await client.get(f"/api/dm/with/{test_user['username']}", headers=auth_headers(peer))
    ).json()
    assert len(messages) == 1 and messages[0]["mine"] is False
    threads_after = (await client.get("/api/dm/threads", headers=auth_headers(peer))).json()
    assert threads_after[0]["unread"] == 0

    reply = await client.post(
        f"/api/dm/with/{test_user['username']}",
        json={"body": "可以，你说。"},
        headers=auth_headers(peer),
    )
    assert reply.status_code == 201
    bad = await client.post(
        f"/api/dm/with/{peer['username']}", json={"body": "x"}, headers=auth_headers(peer)
    )
    assert bad.status_code == 400
    anon = await client.get("/api/dm/threads")
    assert anon.status_code == 401


@pytest.mark.asyncio
async def test_direct_message_survives_notification_failure(
    client: AsyncClient, test_user: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    peer = await register_user(client, email="dm-peer2@example.com", username="dmpeer2")
    from app.domain.notifications import services as notifications

    async def boom(*args, **kwargs):
        raise RuntimeError("notification side effect failed")

    monkeypatch.setattr(notifications, "create", boom)
    sent = await client.post(
        f"/api/dm/with/{peer['username']}",
        json={"body": "通知挂了也要把私信发出去。"},
        headers=auth_headers(test_user),
    )
    assert sent.status_code == 201, sent.text
    messages = (
        await client.get(f"/api/dm/with/{test_user['username']}", headers=auth_headers(peer))
    ).json()
    assert len(messages) == 1 and messages[0]["body"] == "通知挂了也要把私信发出去。"


@pytest.mark.asyncio
async def test_dm_notification_points_to_sender_username(
    client: AsyncClient, test_user: dict
) -> None:
    peer = await register_user(client, email="dm-peer3@example.com", username="dmpeer3")
    sent = await client.post(
        f"/api/dm/with/{peer['username']}",
        json={"body": "通知落点"},
        headers=auth_headers(test_user),
    )
    assert sent.status_code == 201, sent.text
    listed = await client.get("/api/notifications", headers=auth_headers(peer))
    assert listed.status_code == 200, listed.text
    rows = listed.json()["data"]
    dm_rows = [r for r in rows if r["type"] == "dm.message"]
    assert dm_rows and dm_rows[0]["related_type"] == "dm"
    assert dm_rows[0]["related_id"] == test_user["username"]
    community = await client.get(
        "/api/notifications", params={"category": "community"}, headers=auth_headers(peer)
    )
    assert community.status_code == 200
    assert any(r["type"] == "dm.message" for r in community.json()["data"])
