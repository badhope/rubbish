"""Rubbish 学术助手：嵌入的智能体内核鉴权桥接、模式开关与模型配置。"""

from __future__ import annotations

import os
from pathlib import Path
from types import SimpleNamespace

import pytest
import pytest_asyncio
from conftest import auth_headers, register_user
from httpx import AsyncClient

AGENT = "/api/academic-agent"


@pytest_asyncio.fixture(autouse=True)
async def _isolated_agent_storage(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """每个用例用独立的智能体数据目录；Rubbish 测试库每个用例重建，账号 id 会复用。"""
    from app.academic_agent import db as agent_db
    from app.academic_agent import llm as agent_llm
    from app.academic_agent.db import _core as agent_db_core
    from app.core import academic_agent_bridge as bridge

    await bridge.close_embedded_agent_db()
    monkeypatch.setenv("RUBBISH_STORAGE_PATH", str(tmp_path))
    bridge._CONFIGURED = False
    tmp_db = tmp_path / "academic-agent" / "academic.db"
    tmp_db.parent.mkdir(parents=True, exist_ok=True)
    import app.academic_agent.db.db_paths as db_paths

    monkeypatch.setattr(db_paths, "DB_PATH", tmp_db)
    monkeypatch.setattr(agent_db_core, "DB_PATH", tmp_db)
    monkeypatch.setattr(agent_db, "DB_PATH", tmp_db, raising=False)
    agent_llm.invalidate()
    yield
    await bridge.close_embedded_agent_db()
    bridge._CONFIGURED = False
    agent_llm.invalidate()


async def test_embedded_agent_requires_rubbish_auth(client: AsyncClient) -> None:
    assert (await client.get(f"{AGENT}/api/sessions")).status_code == 401
    assert (await client.post("/api/academic/agent-token")).status_code == 401


async def test_embedded_agent_token_isolated_and_no_model_fallback(
    client: AsyncClient,
) -> None:
    alice = await register_user(client, email="agent-alice@example.com", username="agent_alice")
    bob = await register_user(client, email="agent-bob@example.com", username="agent_bob")
    ha = auth_headers(alice)
    hb = auth_headers(bob)

    ta = await client.post("/api/academic/agent-token", headers=ha)
    assert ta.status_code == 200, ta.text
    token_a = ta.json()["token"]
    # 再次申请复用同一个本地映射账号。
    ta2 = await client.post("/api/academic/agent-token", headers=ha)
    assert ta2.status_code == 200
    assert ta2.json()["user"]["username"] == ta.json()["user"]["username"]

    tb = await client.post("/api/academic/agent-token", headers=hb)
    assert tb.status_code == 200, tb.text
    token_b = tb.json()["token"]
    assert ta.json()["user"]["username"] != tb.json()["user"]["username"]
    assert token_a != token_b

    # 子应用只认 Rubbish 登录 + 本地映射令牌；仅有 Rubbish token 也不行。
    assert (await client.get(f"{AGENT}/api/sessions", headers=ha)).status_code == 401
    ha2 = {**ha, "X-Academic-Token": token_a}
    hb2 = {**hb, "X-Academic-Token": token_b}
    sa = await client.get(f"{AGENT}/api/sessions", headers=ha2)
    assert sa.status_code == 200, sa.text
    sb = await client.get(f"{AGENT}/api/sessions", headers=hb2)
    assert sb.status_code == 200, sb.text
    assert sa.json()["sessions"] == [] and sb.json()["sessions"] == []

    # 别人的映射令牌不能和我的 Rubbish token 混用。
    assert (
        await client.get(f"{AGENT}/api/sessions", headers={**ha, "X-Academic-Token": token_b})
    ).status_code == 401

    # 独立账号的注册/登录/管理员总览接口已移除，避免绕过宿主映射。
    for path in ("/api/auth/register", "/api/auth/login", "/api/auth/users"):
        assert (await client.post(f"{AGENT}{path}", headers=ha2, json={})).status_code == 404
        assert (await client.get(f"{AGENT}{path}", headers=ha2)).status_code == 404

    # 未配置模型也能正常流式返回学术兜底，而不是旧财务文案或 500。
    ask = await client.post(
        f"{AGENT}/api/ask",
        headers=ha2,
        json={"question": "帮我看看本月研究投入", "thread_id": "t-agent-a", "lang": "zh"},
    )
    assert ask.status_code == 200, ask.text
    assert "还没有接入模型" in ask.text
    assert "财务" not in ask.text and "记账" not in ask.text


async def test_embedded_agent_can_save_personal_model_without_vault(
    client: AsyncClient,
) -> None:
    """嵌入模式每个人是隔离账号：未配置全局 VAULT_PASSPHRASE 也应能保存个人模型。"""
    user = await register_user(client, email="agent-vault@example.com", username="agent_vault")
    h = auth_headers(user)
    tok = (await client.post("/api/academic/agent-token", headers=h)).json()["token"]
    ha = {**h, "X-Academic-Token": tok}

    saved = await client.put(
        f"{AGENT}/api/settings",
        headers=ha,
        json={
            "settings": {
                "ai_base_url": "http://127.0.0.1:9/v1",
                "ai_model": "academic-test-model",
                "ai_api_key": "sk-embedded-test-key",
                "ai_enabled": "on",
            }
        },
    )
    assert saved.status_code == 200, saved.text
    body = saved.json()
    assert body["errors"] == []
    assert body["settings"]["ai_api_key"] == "********"
    assert body["settings"]["ai_model"] == "academic-test-model"

    health = await client.get(f"{AGENT}/api/health", headers=ha)
    assert health.status_code == 200
    assert health.json()["llm_configured"] is True
    assert health.json()["model"] == "academic-test-model"

    from app.academic_agent import db as agent_db
    from app.academic_agent import llm as agent_llm
    from app.academic_agent.db import tenant as agent_tenant

    uid = int((await client.post("/api/academic/agent-token", headers=h)).json()["user"]["id"])
    with agent_tenant.use_user(uid):
        assert await agent_llm.saved_api_key() == "sk-embedded-test-key"


async def test_deployment_env_model_fallback_applies_to_existing_users(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """站点级默认模型通过环境变量生效，已有/新建映射账号都能直接使用，个人配置可覆盖。"""
    from app.academic_agent import llm as agent_llm

    user = await register_user(client, email="agent-env@example.com", username="agent_env")
    h = auth_headers(user)
    tok = (await client.post("/api/academic/agent-token", headers=h)).json()["token"]
    ha = {**h, "X-Academic-Token": tok}

    monkeypatch.setenv("RUBBISH_ACADEMIC_AI_BASE_URL", "http://127.0.0.1:9/v1")
    monkeypatch.setenv("RUBBISH_ACADEMIC_AI_API_KEY", "sk-site-default-test")
    monkeypatch.setenv("RUBBISH_ACADEMIC_AI_MODEL", "site-default-model")
    agent_llm.invalidate()
    try:
        health = await client.get(f"{AGENT}/api/health", headers=ha)
        assert health.status_code == 200
        assert health.json()["llm_configured"] is True
        assert health.json()["model"] == "site-default-model"
    finally:
        agent_llm.invalidate()


async def test_web_search_and_deep_research_marker(monkeypatch: pytest.MonkeyPatch) -> None:
    """联网标记被 agent 正确识别：摘掉标记、注入检索规则、补 web_search 工具并放开深研检索上限。"""
    from app.academic_agent import agent, llm
    from app.academic_agent.agent_prompts import WEB_SEARCH_MARKER
    from app.academic_agent.general_tools import GENERAL_TOOLS

    captured: dict = {}

    class _Completions:
        async def create(self, **kwargs):
            captured["tools"] = [
                (t.get("function") or {}).get("name") for t in (kwargs.get("tools") or [])
            ]
            captured["messages"] = kwargs.get("messages")
            return SimpleNamespace(
                choices=[SimpleNamespace(message=SimpleNamespace(content="回答", tool_calls=None))]
            )

    fake_client = SimpleNamespace(chat=SimpleNamespace(completions=_Completions()))

    async def _fake_config():
        return {
            "key": "sk-test",
            "model": "test-model",
            "provider": "openai",
            "base": "http://127.0.0.1:9/v1",
            "litellm_model": "openai/test-model",
        }

    async def _fake_stream(*args, **kwargs):
        return "基于检索的回答"

    async def _no_post(_answer):
        return None

    monkeypatch.setattr(llm, "_config", _fake_config)
    monkeypatch.setattr(llm, "_get_client", lambda cfg: fake_client)
    monkeypatch.setattr(agent, "_stream_final_answer", _fake_stream)
    monkeypatch.setattr(agent, "studio_post_answer", _no_post)

    events: list[dict] = []

    async def emit(ev: dict) -> None:
        events.append(ev)

    get_now_schema = next(
        t for t in GENERAL_TOOLS if (t.get("function") or {}).get("name") == "get_now"
    )
    result = await agent.run_agent(
        f"查一下最新综述\n\n{WEB_SEARCH_MARKER}",
        emit,
        history=[],
        system="学术系统提示",
        tools_list=[get_now_schema],
        impl_map={"get_now": lambda _a: "2026-12-20"},
        inject_memories=False,
        deep_research=True,
    )
    assert result["answer"] == "基于检索的回答"
    assert "web_search" in captured["tools"]
    system_text = "\n".join(
        str(m.get("content") or "") for m in captured["messages"] if m.get("role") == "system"
    )
    assert "联网搜索" in system_text
    assert "深度研究模式" in system_text
    user_text = "\n".join(
        str(m.get("content") or "") for m in captured["messages"] if m.get("role") == "user"
    )
    assert WEB_SEARCH_MARKER not in user_text
