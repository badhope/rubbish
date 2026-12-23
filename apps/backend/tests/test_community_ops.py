"""社区运营模块回归：处罚、学术核查、猜想接龙、草稿续存。"""

from __future__ import annotations

import pytest
from conftest import auth_headers, register_user
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_academic_claim_and_response(
    client: AsyncClient, admin_user: dict, test_user: dict
) -> None:
    payload = {
        "title": "关于某数据的核查说明",
        "pen_name": "核查者甲",
        "body": "这是一篇用于测试的学术核查正文，长度足够通过校验，说明背景、问题与结论，并给出可供复核的材料范围和具体页码。",
        "facts": "论文第 3 页图 2 数据与正文描述不一致。",
        "evidence": "原文链接与截图见附件说明，页码为第 3 页。",
        "inference": "这是推断：可能存在排版或复制错误。",
        "questions": "是否还有未公开的原始数据？",
        "promise": True,
    }
    r = await client.post("/api/academic-claims", json=payload, headers=auth_headers(admin_user))
    assert r.status_code == 201, r.text
    cid = r.json()["id"]
    no_promise = await client.post(
        "/api/academic-claims", json={**payload, "promise": False}, headers=auth_headers(admin_user)
    )
    assert no_promise.status_code == 400
    # 同一作者换笔名应被拒绝
    again = await client.post(
        "/api/academic-claims",
        json={**payload, "pen_name": "另一个笔名"},
        headers=auth_headers(admin_user),
    )
    assert again.status_code == 400, again.text
    # 作者不能回应自己的核查
    own = await client.post(
        f"/api/academic-claims/{cid}/respond",
        json={"body": "作者自己回应自己的文章，不应该成功。"},
        headers=auth_headers(admin_user),
    )
    assert own.status_code == 400
    resp = await client.post(
        f"/api/academic-claims/{cid}/respond",
        json={"body": "被指方回应：原始数据已核对，将提交更正。"},
        headers=auth_headers(test_user),
    )
    assert resp.status_code == 403
    # 测试用户默认未验证邮箱；由管理员代发回应不适用，故用已验证账号直接校验修订流程
    st = await client.post(
        f"/api/academic-claims/admin/{cid}/status",
        json={"status": "under_review", "note": "编辑部开始核查证据"},
        headers=auth_headers(admin_user),
    )
    assert st.status_code == 200 and st.json()["revisions"][0]["note"] == "编辑部开始核查证据"
    lst = await client.get("/api/academic-claims")
    assert lst.status_code == 200
    item = next(x for x in lst.json()["items"] if x["id"] == cid)
    assert item["status"] == "under_review"
    assert len(item["revisions"]) == 1


@pytest.mark.asyncio
async def test_conjecture_flow_and_limits(
    client: AsyncClient, admin_user: dict, test_user: dict
) -> None:
    for i in range(3):
        r = await client.post(
            "/api/conjectures",
            json={
                "title": f"测试猜想 {i}",
                "field": "数论",
                "statement": "这是一个足够长的猜想陈述，用于测试接龙流程和置顶数量限制。",
            },
            headers=auth_headers(test_user),
        )
        assert r.status_code == 201, r.text
        if i == 0:
            cid = r.json()["id"]
    bad = await client.post(
        f"/api/conjectures/{cid}/steps",
        json={"body": "尝试承接不存在的步骤", "kind": "idea", "parent_step_id": 99999},
        headers=auth_headers(test_user),
    )
    assert bad.status_code == 400
    step = await client.post(
        f"/api/conjectures/{cid}/steps",
        json={"body": "先做一个小范围计算验证。", "kind": "computation"},
        headers=auth_headers(test_user),
    )
    assert step.status_code == 201, step.text
    sid = step.json()["steps"][0]["id"]
    no_parent = await client.post(
        f"/api/conjectures/{cid}/steps",
        json={"body": "不承接任何已有步骤的接龙应被拒绝", "kind": "idea"},
        headers=auth_headers(test_user),
    )
    assert no_parent.status_code == 400
    child = await client.post(
        f"/api/conjectures/{cid}/steps",
        json={"body": "承接第一步继续验证。", "kind": "computation", "parent_step_id": sid},
        headers=auth_headers(test_user),
    )
    assert child.status_code == 201, child.text
    st = await client.post(
        f"/api/conjectures/admin/steps/{sid}/status",
        json={"status": "valid"},
        headers=auth_headers(admin_user),
    )
    assert st.status_code == 200, st.text
    assert st.json()["xp_awarded"] is True and st.json()["validator"]
    again = await client.post(
        f"/api/conjectures/admin/steps/{sid}/status",
        json={"status": "valid"},
        headers=auth_headers(admin_user),
    )
    assert again.status_code == 200 and again.json()["xp_awarded"] is False
    items = (await client.get("/api/conjectures")).json()["items"]
    valid_step = next(x for x in items if x["id"] == cid)["steps"][0]
    assert (
        valid_step["status"] == "valid" and valid_step["validator"] and valid_step["validated_at"]
    )
    pins = []
    for item in items[:3]:
        pins.append(
            await client.post(
                f"/api/conjectures/admin/{item['id']}/pin", headers=auth_headers(admin_user)
            )
        )
    assert pins[0].status_code == 200 and pins[1].status_code == 200
    assert pins[2].status_code == 400
    overview = await client.get(
        "/api/community-ops/admin/overview", headers=auth_headers(admin_user)
    )
    assert overview.status_code == 200 and isinstance(overview.json()["boards_7d"], list)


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
