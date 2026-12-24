"""社区运营模块回归：处罚、申诉、草稿续存与已下线栏目。"""

from __future__ import annotations

import pytest
from conftest import auth_headers, register_user
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_retired_community_columns_are_gone(client: AsyncClient) -> None:
    for path in ("/api/academic-claims", "/api/conjectures", "/api/roundtables"):
        r = await client.get(path)
        assert r.status_code == 404, path


@pytest.mark.asyncio
async def test_sanction_blocks_dm_and_appeal_overturn(
    client: AsyncClient, admin_user: dict, test_user: dict
) -> None:
    peer = await register_user(client, email="sanction-peer@example.com", username="sanpeer")
    created = await client.post(
        "/api/sanctions/admin",
        json={
            "user_id": int(test_user["user_id"]),
            "kind": "mute",
            "days": 1,
            "reason": "测试禁言",
        },
        headers=auth_headers(admin_user),
    )
    assert created.status_code == 201, created.text
    sid = created.json()["id"]
    blocked = await client.post(
        f"/api/dm/with/{peer['username']}",
        json={"body": "禁言期间尝试私信"},
        headers=auth_headers(test_user),
    )
    assert blocked.status_code == 403
    ap = await client.post(
        f"/api/sanctions/{sid}/appeal",
        json={"reason": "我认为这次禁言是误判，请复核处理。"},
        headers=auth_headers(test_user),
    )
    assert ap.status_code == 201, ap.text
    appeal_id = ap.json()["id"]
    rev = await client.post(
        f"/api/appeals/admin/{appeal_id}/review",
        json={"decision": "overturn", "note": "复核认为误判，撤销处罚"},
        headers=auth_headers(admin_user),
    )
    assert rev.status_code == 403, rev.text
    revoked = await client.post(
        f"/api/sanctions/admin/{sid}/revoke", headers=auth_headers(admin_user)
    )
    assert revoked.status_code == 200
    mine = await client.get("/api/sanctions/me", headers=auth_headers(test_user))
    assert mine.status_code == 200 and mine.json()[0]["active"] is False
    after = await client.post(
        f"/api/dm/with/{peer['username']}",
        json={"body": "处罚撤销后恢复正常私信"},
        headers=auth_headers(test_user),
    )
    assert after.status_code == 201, after.text


@pytest.mark.asyncio
async def test_draft_expiry_state_and_refresh(client: AsyncClient, test_user: dict) -> None:
    empty = await client.get("/api/submissions/draft", headers=auth_headers(test_user))
    assert empty.status_code == 200 and empty.json()["draft"] is None
    saved = await client.put(
        "/api/submissions/draft",
        json={"payload": {"title": "草稿"}, "body": "草稿正文"},
        headers=auth_headers(test_user),
    )
    assert saved.status_code == 200
    assert saved.json()["days_left"] is not None and saved.json()["expired"] is False
    refreshed = await client.post("/api/submissions/draft/refresh", headers=auth_headers(test_user))
    assert refreshed.status_code == 200 and refreshed.json()["draft"]["body"] == "草稿正文"


@pytest.mark.asyncio
async def test_limit_sanction_caps_daily_posting(
    client: AsyncClient, admin_user: dict, test_user: dict
) -> None:
    created = await client.post(
        "/api/sanctions/admin",
        json={
            "user_id": int(test_user["user_id"]),
            "kind": "limit",
            "days": 1,
            "reason": "测试限流",
        },
        headers=auth_headers(admin_user),
    )
    assert created.status_code == 201, created.text
    first = await client.post(
        "/api/forum/topics",
        json={"title": "限流期第一条帖子", "body": "限流期每日只允许发一条内容。"},
        headers=auth_headers(test_user),
    )
    assert first.status_code == 201, first.text
    second = await client.post(
        "/api/forum/topics",
        json={"title": "限流期第二条帖子", "body": "第二条应该被限流规则拦住。"},
        headers=auth_headers(test_user),
    )
    assert second.status_code == 429, second.text


@pytest.mark.asyncio
async def test_warn_blocks_until_acknowledged(
    client: AsyncClient, admin_user: dict, test_user: dict
) -> None:
    created = await client.post(
        "/api/sanctions/admin",
        json={
            "user_id": int(test_user["user_id"]),
            "kind": "warn",
            "days": 3,
            "reason": "测试警告：请先阅读规则",
        },
        headers=auth_headers(admin_user),
    )
    assert created.status_code == 201, created.text
    sid = created.json()["id"]
    active = await client.get("/api/sanctions/me/active", headers=auth_headers(test_user))
    assert active.status_code == 200 and any(x["id"] == sid for x in active.json()["items"])
    blocked = await client.post(
        "/api/forum/topics",
        json={"title": "警告未确认", "body": "未确认站内警告前不应允许发布内容。"},
        headers=auth_headers(test_user),
    )
    assert blocked.status_code == 403, blocked.text
    ack = await client.post(f"/api/sanctions/{sid}/ack", headers=auth_headers(test_user))
    assert ack.status_code == 200 and ack.json()["acknowledged_at"]
    after = await client.get("/api/sanctions/me/active", headers=auth_headers(test_user))
    assert all(x["id"] != sid for x in after.json()["items"])
    posted = await client.post(
        "/api/forum/topics",
        json={"title": "确认后可以发布", "body": "确认站内警告后恢复正常发布。"},
        headers=auth_headers(test_user),
    )
    assert posted.status_code == 201, posted.text
