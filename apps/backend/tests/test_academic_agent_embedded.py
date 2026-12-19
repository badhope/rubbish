"""Rubbish 学术助手：嵌入的完整智能体内核鉴权桥接与模型兜底。"""

from __future__ import annotations

import os
from pathlib import Path

import pytest
import pytest_asyncio
from conftest import auth_headers, register_user
from httpx import AsyncClient

AGENT = "/api/academic-agent"


@pytest.fixture(scope="module", autouse=True)
def _isolated_agent_storage(tmp_path_factory):
    """每个测试模块用独立的智能体数据目录，避免上次测试的账号/密钥污染。"""
    prev = os.environ.get("RUBBISH_STORAGE_PATH")
    os.environ["RUBBISH_STORAGE_PATH"] = str(tmp_path_factory.mktemp("agent-store"))
    from app.academic_agent import db as agent_db
    from app.academic_agent import llm as agent_llm
    from app.academic_agent.db import _core as agent_db_core
    from app.core import academic_agent_bridge as bridge

    bridge._CONFIGURED = False
    # app.main 在收集阶段已导入并计算过 DB_PATH；这里指到本模块的临时库，避免复用上次测试残留。
    tmp_db = Path(os.environ["RUBBISH_STORAGE_PATH"]) / "academic-agent" / "academic.db"
    tmp_db.parent.mkdir(parents=True, exist_ok=True)
    import app.academic_agent.db.db_paths as db_paths

    db_paths.DB_PATH = tmp_db
    agent_db_core.DB_PATH = tmp_db
    agent_db.DB_PATH = tmp_db
    agent_llm.invalidate()
    yield
    if prev is None:
        os.environ.pop("RUBBISH_STORAGE_PATH", None)
    else:
        os.environ["RUBBISH_STORAGE_PATH"] = prev
    bridge._CONFIGURED = False


@pytest_asyncio.fixture(autouse=True)
async def _close_embedded_agent():
    """本文件的用例会惰性打开原智能体 SQLite；收尾关闭，避免后台线程拖住退出。"""
    yield
    from app.core.academic_agent_bridge import close_embedded_agent_db

    await close_embedded_agent_db()


async def test_embedded_agent_requires_rubbish_auth(client: AsyncClient) -> None:
    assert (await client.get(f"{AGENT}/api/auth/me")).status_code == 401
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
    assert (await client.get(f"{AGENT}/api/auth/me", headers=ha)).status_code == 401
    ha2 = {**ha, "X-Academic-Token": token_a}
    hb2 = {**hb, "X-Academic-Token": token_b}
    me_a = await client.get(f"{AGENT}/api/auth/me", headers=ha2)
    assert me_a.status_code == 200, me_a.text
    me_b = await client.get(f"{AGENT}/api/auth/me", headers=hb2)
    assert me_b.status_code == 200, me_b.text
    assert me_a.json()["username"] != me_b.json()["username"]

    # 别人的映射令牌不能和我的 Rubbish token 混用。
    assert (
        await client.get(f"{AGENT}/api/auth/me", headers={**ha, "X-Academic-Token": token_b})
    ).status_code == 401

    sessions = await client.get(f"{AGENT}/api/sessions", headers=ha2)
    assert sessions.status_code == 200, sessions.text

    # 未配置模型也能正常流式返回学术兜底，而不是财务文案或 500。
    ask = await client.post(
        f"{AGENT}/api/ask",
        headers=ha2,
        json={"question": "帮我看看本月研究投入", "thread_id": "t-agent-a", "lang": "zh"},
    )
    assert ask.status_code == 200, ask.text
    assert "还没有接入模型" in ask.text
    assert "Moneyhelper" not in ask.text and "财务" not in ask.text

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
