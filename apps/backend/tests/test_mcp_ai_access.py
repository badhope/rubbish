"""Personal API token + MCP gateway tests.

These cover the regression that removed the old `/api/ai` router: a token
must pass the login wall, the tool list must be filtered by scopes, and the
MCP submit path must create a real v1 snapshot with the manuscript body.
"""

from __future__ import annotations

import json
import secrets
from datetime import timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.time import utcnow
from app.domain.catalog.models import Resource
from app.domain.submission.models import Submission, SubmissionVersion
from app.interfaces.http.ai.scopes import token_hash
from app.models import ApiToken, Tenant, User


async def _tenant(db: AsyncSession) -> Tenant:
    return (await db.execute(select(Tenant).where(Tenant.slug == "default"))).scalar_one()


async def _token(
    db: AsyncSession,
    user_id: int,
    scopes: str,
    name: str = "test-mcp",
) -> str:
    tenant = await _tenant(db)
    raw = "rbk_" + secrets.token_urlsafe(36)
    db.add(
        ApiToken(
            tenant_id=tenant.id,
            user_id=user_id,
            name=name,
            token_hash=token_hash(raw),
            token_prefix=raw[:12],
            scopes=scopes,
            expires_at=utcnow() + timedelta(days=1),
        )
    )
    await db.commit()
    return raw


async def _user(db: AsyncSession, user_id: int) -> User:
    return await db.get(User, user_id)


@pytest.mark.asyncio
async def test_mcp_catalog_is_public_and_does_not_leak_handlers(client: AsyncClient) -> None:
    from app.interfaces.http.ai.tools import (
        _TOOL_GROUP,
        READ_ONLY_TOOLS,
        TOOL_SPECS,
        TRYABLE_TOOLS,
    )

    res = await client.get("/api/mcp/catalog")
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["counts"]["tools"] == len(data["tools"]) == 47
    assert data["counts"]["prompts"] == len(data["prompts"]) == 7
    assert data["counts"]["resources"] == len(data["resources"]) == 5
    names = {tool["name"] for tool in data["tools"]}
    assert {"search_papers", "get_paper_citation", "submit_paper", "decide_submission"} <= names
    assert all("handler" not in tool for tool in data["tools"])
    assert all(tool["parameters"] is not None for tool in data["tools"])
    assert set(_TOOL_GROUP) == {tool.name for tool in TOOL_SPECS}
    assert "其他" not in {tool["group"] for tool in data["tools"]}
    assert {group["key"] for group in data["groups"]} == {
        "start",
        "research",
        "forum",
        "writing",
        "review",
        "editorial",
        "account",
    }
    assert sum(group["count"] for group in data["groups"]) == 47

    tryable = {tool["name"] for tool in data["tools"] if tool["tryable"]}
    assert tryable == {
        "get_context",
        "get_editorial_rules",
        "search_papers",
        "get_paper",
        "get_paper_fulltext",
        "get_related_papers",
        "get_paper_citation",
        "get_author_profile",
        "search_forum",
        "get_forum_topic",
        "search_thoughts",
    }
    assert all(tool["read_only"] for tool in data["tools"] if tool["tryable"])
    assert READ_ONLY_TOOLS <= set(_TOOL_GROUP)
    assert TRYABLE_TOOLS <= READ_ONLY_TOOLS
    assert len(READ_ONLY_TOOLS) == 26
    assert (
        next(tool for tool in data["tools"] if tool["name"] == "submit_paper")["read_only"] is False
    )
    assert (
        next(tool for tool in data["tools"] if tool["name"] == "submit_paper")["tryable"] is False
    )

    specs = {tool.name: tool for tool in TOOL_SPECS}
    assert all(tool["example"] for tool in data["tools"])
    for tool in data["tools"]:
        example = tool["example"]
        assert isinstance(example["arguments"], dict)
        assert example["result"] is not None
        required = set(specs[tool["name"]].input_schema.get("required", []))
        assert required <= set(example["arguments"]), tool["name"]
        assert len(json.dumps(example, ensure_ascii=False)) < 6000, tool["name"]
    assert "@mozmail.com" not in json.dumps(data, ensure_ascii=False)


async def test_catalog_examples_are_callable(
    client: AsyncClient, db_session: AsyncSession, test_user: dict
) -> None:
    """The published request shape must survive a real tools/call round-trip."""

    raw = await _token(db_session, test_user["user_id"], "profile:read")
    catalog = (await client.get("/api/mcp/catalog")).json()
    example = next(item["example"] for item in catalog["tools"] if item["name"] == "get_context")
    res = await client.post(
        "/api/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 99,
            "method": "tools/call",
            "params": {"name": "get_context", "arguments": example["arguments"]},
        },
        headers={"Authorization": f"Bearer {raw}"},
    )
    assert res.status_code == 200, res.text
    body = res.json()["result"]
    assert body["isError"] is False
    payload = json.loads(body["content"][0]["text"])
    assert payload["user"]["username"] == test_user["username"]
    assert payload["rules"]["current_version"] == "2.2"


async def test_mcp_accepts_rbk_before_auth_wall(
    client: AsyncClient, db_session: AsyncSession, test_user: dict
) -> None:
    raw = await _token(
        db_session, test_user["user_id"], "profile:read submission:read submission:write"
    )
    init = await client.post(
        "/api/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": "2024-11-05",
                "capabilities": {},
                "clientInfo": {"name": "t", "version": "1"},
            },
        },
        headers={"Authorization": f"Bearer {raw}"},
    )
    assert init.status_code == 200, init.text
    body = init.json()
    assert body["result"]["serverInfo"]["name"] == "si6-mcp"
    assert body["result"]["protocolVersion"] == "2024-11-05"

    anonymous = await client.post("/api/mcp", json={"jsonrpc": "2.0", "id": 2, "method": "ping"})
    assert anonymous.status_code == 401, anonymous.text


@pytest.mark.asyncio
async def test_auth_wall_allows_x_api_key_for_mcp(
    client: AsyncClient, db_session: AsyncSession, test_user: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.core.config import settings

    monkeypatch.setattr(settings, "auth_wall_enabled", True)
    raw = await _token(db_session, test_user["user_id"], "profile:read")
    init = await client.post(
        "/api/mcp",
        json={"jsonrpc": "2.0", "id": 11, "method": "initialize", "params": {}},
        headers={"X-API-Key": raw},
    )
    assert init.status_code == 200, init.text
    missing = await client.post(
        "/api/mcp", json={"jsonrpc": "2.0", "id": 12, "method": "initialize", "params": {}}
    )
    assert missing.status_code == 401, missing.text


@pytest.mark.asyncio
async def test_tools_are_filtered_by_role_and_scope(
    client: AsyncClient, db_session: AsyncSession, test_user: dict
) -> None:
    raw = await _token(
        db_session, test_user["user_id"], "profile:read submission:read submission:write"
    )
    listed = await client.post(
        "/api/mcp",
        json={"jsonrpc": "2.0", "id": 3, "method": "tools/list"},
        headers={"Authorization": f"Bearer {raw}"},
    )
    assert listed.status_code == 200, listed.text
    names = {tool["name"] for tool in listed.json()["result"]["tools"]}
    assert "submit_paper" in names
    assert "submit_review_report" not in names
    assert "decide_submission" not in names

    denied = await client.post(
        "/api/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 4,
            "method": "tools/call",
            "params": {"name": "submit_review_report", "arguments": {"assignment_id": 1}},
        },
        headers={"Authorization": f"Bearer {raw}"},
    )
    assert denied.status_code == 200, denied.text
    result = denied.json()["result"]
    assert result["isError"] is True
    assert result["content"][0]["text"].startswith("{")


@pytest.mark.asyncio
async def test_token_cannot_exceed_role(
    client: AsyncClient, db_session: AsyncSession, test_user: dict
) -> None:
    response = await client.post(
        "/api/ai/tokens",
        json={"name": "越权", "scopes": ["profile:read", "editorial:decide"], "expires_days": 30},
        headers={"Authorization": f"Bearer {test_user['token']}"},
    )
    assert response.status_code == 422, response.text


@pytest.mark.asyncio
async def test_submit_paper_writes_v1_body_and_is_idempotent(
    client: AsyncClient, db_session: AsyncSession, test_user: dict
) -> None:
    raw = await _token(
        db_session, test_user["user_id"], "profile:read submission:read submission:write"
    )
    # AI 不能凭默认替用户勾选规范；必须先显式确认。
    ack = await client.post(
        "/api/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 5,
            "method": "tools/call",
            "params": {
                "name": "acknowledge_rules",
                "arguments": {"rules_version": "2.2", "confirm": True},
            },
        },
        headers={"Authorization": f"Bearer {raw}"},
    )
    assert ack.json()["result"]["isError"] is False, ack.text

    args = {
        "title": "一篇用来验证 MCP 投稿快照的短文",
        "type": "paper",
        "authors": ["测试作者"],
        "year": 2026,
        "discipline": "computer-science",
        "abstract": "这是一段足够长的摘要，用来验证 MCP 投稿不会丢失首版正文，也验证 idempotency_key 重复提交时不会产生第二篇。",
        "keywords": ["MCP", "投稿", "快照"],
        "body_markdown": "# 正文\n\n"
        + ("这是正文内容。" * 20)
        + "\n\n## 结论\n\n快照应该包含这一段。",
        "confirm": True,
        "idempotency_key": "test-mcp-idem-001",
    }
    first = await client.post(
        "/api/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 6,
            "method": "tools/call",
            "params": {"name": "submit_paper", "arguments": args},
        },
        headers={"Authorization": f"Bearer {raw}"},
    )
    first_result = first.json()["result"]
    assert first_result["isError"] is False, first.text
    submission_id = int(__import__("json").loads(first_result["content"][0]["text"])["id"])

    row = (
        await db_session.execute(select(Submission).where(Submission.id == submission_id))
    ).scalar_one()
    assert row.source == "ai"
    assert row.client_ref == "test-mcp-idem-001"
    assert row.markdown_path

    versions = (
        (
            await db_session.execute(
                select(SubmissionVersion)
                .where(SubmissionVersion.submission_id == submission_id)
                .order_by(SubmissionVersion.version)
            )
        )
        .scalars()
        .all()
    )
    assert versions[0].version == 1
    assert "快照应该包含这一段" in (versions[0].body or "")

    replay = await client.post(
        "/api/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 7,
            "method": "tools/call",
            "params": {"name": "submit_paper", "arguments": args},
        },
        headers={"Authorization": f"Bearer {raw}"},
    )
    replay_result = replay.json()["result"]
    assert replay_result["isError"] is False, replay.text
    replay_id = int(__import__("json").loads(replay_result["content"][0]["text"])["id"])
    assert replay_id == submission_id


@pytest.mark.asyncio
async def test_mcp_resubmit_summarises_route_response(
    client: AsyncClient, db_session: AsyncSession, test_user: dict
) -> None:
    """回归：重投/store 走的是路由函数，返回 SubmissionResponse。

    旧实现把返回对象当 ORM Submission 用（``entry.source`` /
    ``submission.tenant_id``），一旦工具真的跑通就会 AttributeError；
    mypy 在这里报 arg-type，测试锁住「响应模型也能算出摘要与版本号」。
    """
    raw = await _token(
        db_session, test_user["user_id"], "profile:read submission:read submission:write"
    )
    ack = await client.post(
        "/api/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 20,
            "method": "tools/call",
            "params": {
                "name": "acknowledge_rules",
                "arguments": {"rules_version": "2.2", "confirm": True},
            },
        },
        headers={"Authorization": f"Bearer {raw}"},
    )
    assert ack.json()["result"]["isError"] is False, ack.text

    submit = await client.post(
        "/api/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 21,
            "method": "tools/call",
            "params": {
                "name": "submit_paper",
                "arguments": {
                    "title": "验证 MCP 重投摘要的作品",
                    "type": "paper",
                    "authors": ["测试作者"],
                    "year": 2026,
                    "discipline": "computer-science",
                    "abstract": "这是一段足够长的摘要，用来验证 MCP 重投路径不会把响应模型当成 ORM 对象，摘要里仍能算出最新版本号。",
                    "keywords": ["MCP", "重投"],
                    "body_markdown": "# 正文\n\n" + ("正文内容。" * 20),
                    "confirm": True,
                    "idempotency_key": "test-mcp-resubmit-001",
                },
            },
        },
        headers={"Authorization": f"Bearer {raw}"},
    )
    submit_result = submit.json()["result"]
    assert submit_result["isError"] is False, submit.text
    submission_id = int(__import__("json").loads(submit_result["content"][0]["text"])["id"])

    row = (
        await db_session.execute(select(Submission).where(Submission.id == submission_id))
    ).scalar_one()
    row.status = "rework_requested"
    await db_session.commit()

    resubmit = await client.post(
        "/api/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 22,
            "method": "tools/call",
            "params": {
                "name": "resubmit_my_submission",
                "arguments": {
                    "submission_id": submission_id,
                    "note": "按互评意见补了实验与讨论",
                    "confirm": True,
                },
            },
        },
        headers={"Authorization": f"Bearer {raw}"},
    )
    payload = resubmit.json()["result"]
    assert payload["isError"] is False, resubmit.text
    summary = __import__("json").loads(payload["content"][0]["text"])
    assert summary["status"] == "under_review"
    assert summary["latest_version"] == 2
    assert summary["source"] == "ai"


@pytest.mark.asyncio
async def test_forged_editor_scope_cannot_replace_real_role(
    client: AsyncClient, db_session: AsyncSession, test_user: dict
) -> None:
    # 直接写库模拟“Token 建好后账号被降级/历史脏数据”，调度器必须再验角色。
    raw = await _token(db_session, test_user["user_id"], "profile:read editorial:read")
    response = await client.post(
        "/api/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 8,
            "method": "tools/call",
            "params": {"name": "get_editor_workbench", "arguments": {}},
        },
        headers={"Authorization": f"Bearer {raw}"},
    )
    result = response.json()["result"]
    assert result["isError"] is True
    text = result["content"][0]["text"]
    assert "role_required" in text
    assert "actual_role" in text


@pytest.mark.asyncio
async def test_admin_gets_editor_workbench_and_stale_decision_is_rejected(
    client: AsyncClient, db_session: AsyncSession, admin_user: dict, test_user: dict
) -> None:
    raw = await _token(
        db_session, admin_user["user_id"], "profile:read editorial:read editorial:decide"
    )
    workbench = await client.post(
        "/api/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 9,
            "method": "tools/call",
            "params": {"name": "get_editor_workbench", "arguments": {}},
        },
        headers={"Authorization": f"Bearer {raw}"},
    )
    assert workbench.status_code == 200, workbench.text
    assert workbench.json()["result"]["isError"] is False, workbench.text
    workbench_payload = _tool_payload(workbench)
    assert "四栏只返回" in workbench_payload["hint"]
    for column in workbench_payload["columns"].values():
        assert len(column["items"]) <= 10

    tenant = await _tenant(db_session)
    row = Submission(
        tenant_id=tenant.id,
        submitted_by=test_user["user_id"],
        status="pending",
        title="用来验证陈旧决策的稿子",
        type="paper",
        authors=["测试作者"],
        year=2026,
        discipline="computer-science",
        tags=[],
        keywords=[],
        jel_codes=[],
        abstract="这是一段足够长的摘要，用来验证编辑决定必须防陈旧。",
        preview="这是一段足够长的摘要，用来验证编辑决定必须防陈旧。",
    )
    db_session.add(row)
    await db_session.commit()
    await db_session.refresh(row)

    stale = await client.post(
        "/api/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 10,
            "method": "tools/call",
            "params": {
                "name": "decide_submission",
                "arguments": {
                    "submission_id": row.id,
                    "decision": "accept",
                    "expected_status": "under_review",
                    "expected_latest_version": 1,
                    "confirm": True,
                },
            },
        },
        headers={"Authorization": f"Bearer {raw}"},
    )
    result = stale.json()["result"]
    assert result["isError"] is True
    assert "stale_decision" in result["content"][0]["text"]


@pytest.mark.asyncio
async def test_admin_triage_requires_and_matches_expected_state(
    client: AsyncClient, db_session: AsyncSession, admin_user: dict, test_user: dict
) -> None:
    raw = await _token(
        db_session, admin_user["user_id"], "profile:read editorial:read editorial:triage"
    )
    tenant = await _tenant(db_session)
    row = Submission(
        tenant_id=tenant.id,
        submitted_by=test_user["user_id"],
        status="pending",
        title="用来验证基础检查防陈旧的稿子",
        type="paper",
        authors=["测试作者"],
        year=2026,
        discipline="computer-science",
        tags=[],
        keywords=[],
        jel_codes=[],
        abstract="这是一段足够长的摘要，用来验证基础检查必须防陈旧。",
        preview="这是一段足够长的摘要，用来验证基础检查必须防陈旧。",
    )
    db_session.add(row)
    await db_session.commit()
    await db_session.refresh(row)

    ok = await client.post(
        "/api/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 13,
            "method": "tools/call",
            "params": {
                "name": "triage_submission",
                "arguments": {
                    "submission_id": row.id,
                    "decision": "send_to_review",
                    "expected_status": "pending",
                    "expected_latest_version": 1,
                    "confirm": True,
                },
            },
        },
        headers={"Authorization": f"Bearer {raw}"},
    )
    assert ok.json()["result"]["isError"] is False, ok.text
    await db_session.refresh(row)
    assert row.triage_status == "passed"


def _tool_payload(response) -> dict:
    body = response.json()
    result = body["result"]
    assert result["isError"] is False, result
    return json.loads(result["content"][0]["text"])


@pytest.mark.asyncio
async def test_mcp_academic_read_surface(
    client: AsyncClient, db_session: AsyncSession, test_user: dict
) -> None:
    tenant = await _tenant(db_session)
    row = Resource(
        tenant_id=tenant.id,
        type="paper",
        title="可检索的测试论文：MCP 学术助手",
        authors=["测试作者", "第二位作者"],
        year=2026,
        venue="测试学报",
        discipline="computer-science",
        tags=["mcp", "学术助手"],
        keywords=["mcp", "检索"],
        abstract="这是一段用于验证站内论文检索、阅读与引用导出的摘要。",
        preview="这是一段用于验证站内论文检索、阅读与引用导出的摘要。",
        publication_status="published",
        publish_at=utcnow() - timedelta(days=1),
        language="zh",
    )
    db_session.add(row)
    await db_session.commit()
    await db_session.refresh(row)
    raw = await _token(
        db_session,
        test_user["user_id"],
        "profile:read submission:read submission:write forum:read",
    )
    headers = {"Authorization": f"Bearer {raw}"}

    def call(name: str, arguments: dict, call_id: int = 1):
        return client.post(
            "/api/mcp",
            json={
                "jsonrpc": "2.0",
                "id": call_id,
                "method": "tools/call",
                "params": {"name": name, "arguments": arguments},
            },
            headers=headers,
        )

    listed = await client.post(
        "/api/mcp",
        json={"jsonrpc": "2.0", "id": 20, "method": "tools/list"},
        headers=headers,
    )
    names = {tool["name"] for tool in listed.json()["result"]["tools"]}
    assert {"search_papers", "get_paper", "get_paper_citation", "get_my_wallet"} <= names

    found = _tool_payload(await call("search_papers", {"q": "MCP 学术助手", "page_size": 5}, 21))
    assert found["meta"]["total"] >= 1
    assert found["data"][0]["id"] == row.id

    miss = _tool_payload(
        await call("search_papers", {"q": "no-such-paper-xyz", "page_size": 5}, 24)
    )
    assert miss["meta"]["total"] == 0

    paper = _tool_payload(await call("get_paper", {"paper_id": row.id}, 22))
    assert paper["title"] == row.title
    assert paper["authors"] == ["测试作者", "第二位作者"]

    citation = _tool_payload(
        await call(
            "get_paper_citation",
            {"paper_id": row.id, "format": "gb_t_7714"},
            23,
        )
    )
    assert citation["style"] == "gbt7714"
    assert "测试作者" in citation["citation"]

    # 客户端只传 paper_id 时不能因为缺省 style 失败；schema 已声明默认 GB/T 7714。
    default_citation = _tool_payload(await call("get_paper_citation", {"paper_id": row.id}, 25))
    assert default_citation["style"] == "gbt7714"
    assert "测试作者" in default_citation["citation"]


@pytest.mark.asyncio
async def test_mcp_prompts_resources_and_wallet(
    client: AsyncClient, db_session: AsyncSession, test_user: dict
) -> None:
    raw = await _token(db_session, test_user["user_id"], "profile:read submission:read")
    headers = {"Authorization": f"Bearer {raw}"}
    init = await client.post(
        "/api/mcp",
        json={"jsonrpc": "2.0", "id": 30, "method": "initialize", "params": {}},
        headers=headers,
    )
    caps = init.json()["result"]["capabilities"]
    assert "prompts" in caps and "resources" in caps

    prompts = await client.post(
        "/api/mcp",
        json={"jsonrpc": "2.0", "id": 31, "method": "prompts/list"},
        headers=headers,
    )
    prompt_names = {item["name"] for item in prompts.json()["result"]["prompts"]}
    assert {"literature_map", "paper_critique", "citation_audit"} <= prompt_names

    prompt = await client.post(
        "/api/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 32,
            "method": "prompts/get",
            "params": {"name": "paper_critique", "arguments": {"paper_id": "1"}},
        },
        headers=headers,
    )
    assert "messages" in prompt.json()["result"]

    templates = await client.post(
        "/api/mcp",
        json={"jsonrpc": "2.0", "id": 33, "method": "resources/templates/list"},
        headers=headers,
    )
    uris = {item["uriTemplate"] for item in templates.json()["result"]["resourceTemplates"]}
    assert "rubbish://paper/{paper_id}" in uris

    read = await client.post(
        "/api/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 34,
            "method": "resources/read",
            "params": {"uri": "rubbish://rules/current"},
        },
        headers=headers,
    )
    contents = read.json()["result"]["contents"]
    assert contents and "hard_rules" in contents[0]["text"]

    wallet = _tool_payload(
        await client.post(
            "/api/mcp",
            json={
                "jsonrpc": "2.0",
                "id": 35,
                "method": "tools/call",
                "params": {"name": "get_my_wallet", "arguments": {}},
            },
            headers=headers,
        )
    )
    assert isinstance(wallet["balance"], int)
    assert wallet["published_revision_cost"] >= 0


@pytest.mark.asyncio
async def test_mcp_forum_write_and_private_resource_guard(
    client: AsyncClient, db_session: AsyncSession, test_user: dict
) -> None:
    raw = await _token(
        db_session,
        test_user["user_id"],
        "profile:read forum:read forum:write",
    )
    headers = {"Authorization": f"Bearer {raw}"}

    published = await client.post(
        "/api/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 40,
            "method": "tools/call",
            "params": {
                "name": "publish_forum_topic",
                "arguments": {
                    "kind": "discussion",
                    "title": "MCP 学术助手测试帖",
                    "body": "这是一条通过 MCP 发出的测试讨论，用来验证发帖、搜索与删除。",
                    "confirm": True,
                    "idempotency_key": "mcp-forum-test-0001",
                },
            },
        },
        headers=headers,
    )
    topic = _tool_payload(published)
    assert topic["title"] == "MCP 学术助手测试帖"

    found = _tool_payload(
        await client.post(
            "/api/mcp",
            json={
                "jsonrpc": "2.0",
                "id": 41,
                "method": "tools/call",
                "params": {
                    "name": "search_forum",
                    "arguments": {"q": "MCP 学术助手测试帖", "page_size": 5},
                },
            },
            headers=headers,
        )
    )
    assert any(item["id"] == topic["id"] for item in found["data"])

    mine = _tool_payload(
        await client.post(
            "/api/mcp",
            json={
                "jsonrpc": "2.0",
                "id": 42,
                "method": "tools/call",
                "params": {"name": "list_my_topics", "arguments": {"limit": 10}},
            },
            headers=headers,
        )
    )
    assert any(item["id"] == topic["id"] for item in mine["data"])

    removed = _tool_payload(
        await client.post(
            "/api/mcp",
            json={
                "jsonrpc": "2.0",
                "id": 43,
                "method": "tools/call",
                "params": {
                    "name": "delete_my_topic",
                    "arguments": {"topic_id": topic["id"], "confirm": True},
                },
            },
            headers=headers,
        )
    )
    assert removed["deleted"] is True

    # 只给了 forum 作用域，私有投稿资源仍然必须被 403 挡住。
    denied = await client.post(
        "/api/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 44,
            "method": "resources/read",
            "params": {"uri": "rubbish://me/submissions"},
        },
        headers=headers,
    )
    body = denied.json()
    assert body["error"]["code"] == -32602
    detail = body["error"]["data"]
    assert detail["error"] == "missing_scope"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("tool", "path"),
    [
        ("update_my_submission", "/api/mcp"),
        ("save_my_submission_body", "/api/ai/tools/call"),
        ("revise_published_submission", "/api/mcp"),
    ],
)
async def test_manuscript_tools_run_one_word_rebuild_after_save(
    client: AsyncClient,
    db_session: AsyncSession,
    test_user: dict,
    monkeypatch: pytest.MonkeyPatch,
    tool: str,
    path: str,
) -> None:
    from app.domain.submission import word_core_jobs

    user_id = test_user["user_id"]
    tenant = await _tenant(db_session)
    raw = await _token(db_session, user_id, "submission:read submission:write")
    published = tool == "revise_published_submission"
    fields = dict(
        tenant_id=tenant.id,
        title="校验工具保存正文与修订",
        type="paper",
        authors=["测试作者"],
        year=2026,
        discipline="humanities",
        tags=["写作"],
        abstract="这是一段用于核对作者保存、正文和发布后修订的测试摘要。",
        preview="作者工具回归。",
    )
    entry = Submission(
        **fields,
        submitted_by=user_id,
        status="accepted" if published else "pending",
        keywords=[],
        jel_codes=[],
    )
    if published:
        resource = Resource(**fields, owner_id=user_id, publication_status="published")
        db_session.add(resource)
        await db_session.flush()
        entry.resource_id = resource.id
        (await _user(db_session, user_id)).coin_balance = 25
    db_session.add(entry)
    await db_session.commit()
    await db_session.refresh(entry)

    rendered = []

    async def record(tenant_id, submission_id, source, markdown_path):
        rendered.append((tenant_id, submission_id, source, markdown_path))

    monkeypatch.setattr(word_core_jobs, "rebuild_submission_word_core", record)
    text = "作者在工具里保存了这段新的正文，同一次保存的排版任务只能在提交后执行一次。" * 3
    args = {"submission_id": entry.id, "confirm": True, "expected_latest_version": 1}
    if published:
        args.update(
            title=entry.title,
            authors=entry.authors,
            year=entry.year,
            discipline=entry.discipline,
            abstract=entry.abstract,
            body_markdown=text,
        )
    elif tool == "save_my_submission_body":
        args["content"] = text
    else:
        args["patch"] = {"title": "更新题录并保存新的正文", "body_markdown": text}
    call = {"name": tool, "arguments": args}
    body = (
        {"jsonrpc": "2.0", "id": 11, "method": "tools/call", "params": call}
        if path == "/api/mcp"
        else call
    )
    response = await client.post(path, json=body, headers={"Authorization": f"Bearer {raw}"})
    assert response.status_code == 200, response.text
    result = response.json()
    if path == "/api/mcp":
        result = result["result"]
    assert result["isError"] is False, result
    await db_session.refresh(entry)
    assert entry.markdown_path
    assert rendered == [(entry.tenant_id, entry.id, text, entry.markdown_path)]
    if published:
        user = await _user(db_session, user_id)
        await db_session.refresh(user)
        assert user.coin_balance == 15
