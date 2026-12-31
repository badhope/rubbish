"""Rubbish 学术助手：嵌入的智能体内核鉴权桥接、模式开关与模型配置。"""

from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace

import pytest
import pytest_asyncio
from conftest import auth_headers, register_user
from httpx import AsyncClient

AGENT = "/api/academic-agent"


def test_agent_storage_without_posix_uid(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from app.core import academic_agent_bridge as bridge

    blocked = tmp_path / "file"
    blocked.touch()
    monkeypatch.setenv("RUBBISH_STORAGE_PATH", str(blocked))
    monkeypatch.delattr(bridge.os, "getuid", raising=False)
    monkeypatch.setattr(Path, "home", classmethod(lambda cls: tmp_path))
    monkeypatch.setattr(bridge, "settings", SimpleNamespace(is_production=False))
    directory = bridge._agent_data_dir()
    assert directory == tmp_path / ".rubbish" / "academic-agent"
    assert directory.is_dir()
    monkeypatch.setattr(bridge, "settings", SimpleNamespace(is_production=True))
    with pytest.raises(OSError):
        bridge._agent_data_dir()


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


async def test_uploaded_text_is_indexed_and_reaches_knowledge_context(
    client: AsyncClient,
) -> None:
    """上传文本后立即入知识库并返回完整元数据；问答上下文能检索到其片段。"""
    from app.academic_agent import agent_context
    from app.academic_agent import db as agent_db
    from app.academic_agent.db import tenant as agent_tenant

    user = await register_user(client, email="agent-kb@example.com", username="agent_kb")
    h = auth_headers(user)
    tok_resp = await client.post("/api/academic/agent-token", headers=h)
    assert tok_resp.status_code == 200
    tok_body = tok_resp.json()
    ha = {**h, "X-Academic-Token": tok_body["token"]}
    uid = int(tok_body["user"]["id"])

    content = "我的开题报告采用访谈法与问卷法，样本量预计 120 人，计划下周开始预调研。"
    upload = await client.post(
        f"{AGENT}/api/attachments",
        headers=ha,
        files={"file": ("开题研究笔记.txt", content.encode("utf-8"), "text/plain")},
    )
    assert upload.status_code == 200, upload.text
    body = upload.json()
    assert body["id"] > 0
    assert body["filename"] == "开题研究笔记.txt"
    assert body["kind"] == "text"
    assert body["size"] == len(content.encode("utf-8"))
    assert body["indexed"] is True
    assert body["created_at"]

    listed = await client.get(f"{AGENT}/api/attachments", headers=ha)
    assert listed.status_code == 200
    rows = listed.json()["attachments"]
    assert (
        len(rows) == 1 and rows[0]["indexed"] is True and rows[0]["filename"] == "开题研究笔记.txt"
    )

    with agent_tenant.use_user(uid):
        indexed = await agent_db.list_indexed_attachments()
        assert [row["filename"] for row in indexed] == ["开题研究笔记.txt"]
        messages, _, _ = await agent_context.build_turn_context(
            "我的开题报告研究方法与样本量怎么写的？",
            lang="zh",
            system=None,
            inject_memories=True,
            history=None,
            cfg={},
        )
    joined = "\n".join(str(message.get("content") or "") for message in messages)
    assert "访谈法与问卷法" in joined and "样本量预计 120 人" in joined


async def test_memory_suggest_prompt_is_academic(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """AI 归纳长期记忆只提学术偏好，不再出现投资风格等旧财务提示。"""
    from app.academic_agent import llm as agent_llm

    user = await register_user(client, email="agent-mem@example.com", username="agent_mem")
    h = auth_headers(user)
    tok = (await client.post("/api/academic/agent-token", headers=h)).json()["token"]
    ha = {**h, "X-Academic-Token": tok}

    # 生成一条历史提问，作为归纳输入。
    ask = await client.post(
        f"{AGENT}/api/ask",
        headers=ha,
        json={"question": "帮我安排论文修改计划", "thread_id": "t-memory", "lang": "zh"},
    )
    assert ask.status_code == 200, ask.text

    captured: dict[str, str] = {}

    async def _available() -> bool:
        return True

    async def _complete(system: str, prompt: str, timeout: float = 20.0) -> dict:  # noqa: ASYNC109
        captured["system"] = system
        captured["prompt"] = prompt
        return {"suggestions": ["用户正在修改论文并需要阶段性计划", "用户偏好每周固定时间推进写作"]}

    monkeypatch.setattr(agent_llm, "llm_available", _available)
    monkeypatch.setattr(agent_llm, "json_complete", _complete)
    out = await client.post(f"{AGENT}/api/memory/suggest", headers=ha)
    assert out.status_code == 200, out.text
    payload = out.json()
    assert payload["ok"] is True
    assert payload["suggestions"] == [
        "用户正在修改论文并需要阶段性计划",
        "用户偏好每周固定时间推进写作",
    ]
    assert "学术研究" in captured["system"]
    for legacy in ("投资风格", "家庭结构", "职业"):
        assert legacy not in captured["system"]


def test_studio_rule_scope_is_academic_only() -> None:
    from app.academic_agent.studio.store_assets import normalize_asset

    base = {"name": "引用约束", "content": "外部资料必须给出来源", "severity": "must"}
    assert normalize_asset("rules", "cite", {**base, "scope": "academic"})["scope"] == "academic"
    assert normalize_asset("rules", "cite2", {**base, "scope": "all"})["scope"] == "all"
    with pytest.raises(ValueError, match="all/academic"):
        normalize_asset("rules", "cite3", {**base, "scope": "finance"})


async def test_default_tool_turns_is_ten(client: AsyncClient) -> None:
    """长任务默认需要足够工具轮次，避免落库完成却耗尽轮次没有终答。"""
    user = await register_user(client, email="agent-turns@example.com", username="agent_turns")
    h = auth_headers(user)
    tok = (await client.post("/api/academic/agent-token", headers=h)).json()["token"]
    ha = {**h, "X-Academic-Token": tok}
    out = await client.get(f"{AGENT}/api/settings", headers=ha)
    assert out.status_code == 200, out.text
    assert out.json()["settings"]["agent_tool_turns"] == "10"


async def test_legacy_default_tool_turns_migrates_to_ten(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """老账号存量默认值 5 在启动初始化时迁移到 10，避免长任务只落库不出终答。"""
    import sqlite3

    from app.academic_agent.db import _core as agent_db_core

    legacy_db = tmp_path / "legacy-academic.db"
    con = sqlite3.connect(legacy_db)
    con.execute(
        "CREATE TABLE settings ("
        "user_id INTEGER NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, "
        "PRIMARY KEY(user_id, key))"
    )
    con.execute("INSERT INTO settings(user_id,key,value) VALUES(0,'agent_tool_turns','5')")
    con.commit()
    con.close()

    await agent_db_core.close_db()
    monkeypatch.setattr(agent_db_core, "DB_PATH", legacy_db)
    agent_db_core._inited = False
    agent_db_core._db = None
    agent_db_core._db_loop = None
    await agent_db_core.init_db()
    try:
        rows = await agent_db_core.fetch_all("SELECT key,value FROM settings WHERE user_id=0")
        values = {row["key"]: row["value"] for row in rows}
        assert values["agent_tool_turns"] == "10"
    finally:
        await agent_db_core.close_db()
        agent_db_core._inited = False
        agent_db_core._db = None
        agent_db_core._db_loop = None


def test_wrapup_budget_gives_long_final_answer_time(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.academic_agent import agent_turn

    monkeypatch.delenv("LLM_TIMEOUT", raising=False)
    assert agent_turn._wrapup_budget() >= 45.0
    monkeypatch.setenv("LLM_TIMEOUT", "240")
    assert agent_turn._wrapup_budget() == 90.0


async def test_embedded_session_flags_fork_and_delete(client: AsyncClient) -> None:
    """会话置顶/归档、分叉、级联删除的整链路回归（防止 write_txn/导入缺失再次出现）。"""
    user = await register_user(client, email="agent-fork@example.com", username="agent_fork")
    h = auth_headers(user)
    tok = (await client.post("/api/academic/agent-token", headers=h)).json()["token"]
    ha = {**h, "X-Academic-Token": tok}

    created = await client.post(f"{AGENT}/api/sessions", headers=ha, json={"title": "分叉回归"})
    assert created.status_code == 200, created.text
    session_id = int(created.json()["id"])
    thread_id = created.json()["thread_id"]

    ask = await client.post(
        f"{AGENT}/api/ask",
        headers=ha,
        json={"question": "帮我梳理研究方法", "thread_id": thread_id, "lang": "zh"},
    )
    assert ask.status_code == 200, ask.text

    run_resp = await client.get(f"{AGENT}/api/history", headers=ha, params={"thread_id": thread_id})
    assert run_resp.status_code == 200, run_resp.text
    runs = run_resp.json().get("runs", [])
    assert runs, run_resp.text
    run_id = int(runs[-1]["id"])

    fb = await client.post(
        f"{AGENT}/api/runs/{run_id}/feedback",
        headers=ha,
        json={"rating": 1, "reason": "证据清楚"},
    )
    assert fb.status_code == 200, fb.text
    assert fb.json()["feedback_rating"] == 1
    history_after = (
        await client.get(f"{AGENT}/api/history", headers=ha, params={"thread_id": thread_id})
    ).json()["runs"]
    assert next(r for r in history_after if int(r["id"]) == run_id)["feedback_rating"] == 1
    summary = (await client.get(f"{AGENT}/api/feedback/summary", headers=ha)).json()
    assert summary["positive"] >= 1

    flagged = await client.patch(
        f"{AGENT}/api/sessions/{session_id}", headers=ha, json={"pinned": True}
    )
    assert flagged.status_code == 200, flagged.text
    archived = await client.patch(
        f"{AGENT}/api/sessions/{session_id}", headers=ha, json={"archived": True}
    )
    assert archived.status_code == 200, archived.text
    sessions = (await client.get(f"{AGENT}/api/sessions", headers=ha)).json()["sessions"]
    row = next(s for s in sessions if int(s["id"]) == session_id)
    assert int(row["pinned"]) == 1 and int(row["archived"]) == 1

    forked = await client.post(
        f"{AGENT}/api/sessions/{session_id}/fork", headers=ha, json={"run_id": run_id}
    )
    assert forked.status_code == 200, forked.text
    forked_body = forked.json()
    assert forked_body.get("thread_id") and forked_body["thread_id"] != thread_id

    deleted = await client.delete(f"{AGENT}/api/sessions/{session_id}", headers=ha)
    assert deleted.status_code == 200, deleted.text
    after = (await client.get(f"{AGENT}/api/sessions", headers=ha)).json()["sessions"]
    assert all(int(s["id"]) != session_id for s in after)
    orphan = await client.get(f"{AGENT}/api/history", headers=ha, params={"thread_id": thread_id})
    assert orphan.json().get("runs", []) == []


async def test_agent_reflections_are_per_user(client: AsyncClient) -> None:
    """经验库必须按映射账号隔离：看、解决、清空都不能碰到别人的记录。"""
    alice = await register_user(client, email="agent-ref-a@example.com", username="agent_ref_a")
    bob = await register_user(client, email="agent-ref-b@example.com", username="agent_ref_b")
    ha = auth_headers(alice)
    hb = auth_headers(bob)
    ta = (await client.post("/api/academic/agent-token", headers=ha)).json()["token"]
    tb = (await client.post("/api/academic/agent-token", headers=hb)).json()["token"]
    hga = {**ha, "X-Academic-Token": ta}
    hgb = {**hb, "X-Academic-Token": tb}

    created = await client.post(
        f"{AGENT}/api/reflections",
        headers=hga,
        json={
            "tool": "search",
            "args": {"q": "alice 私有检索词"},
            "error": "timeout",
            "lesson": "重试一次",
        },
    )
    assert created.status_code == 200, created.text
    ref_id = created.json()["id"]

    assert (await client.get(f"{AGENT}/api/reflections", headers=hga)).json()["reflections"]
    assert (await client.get(f"{AGENT}/api/reflections", headers=hgb)).json()["reflections"] == []

    # 另一个账号既不能 resolve，也不能 clear 掉 alice 的记录。
    await client.post(f"{AGENT}/api/reflections/{ref_id}/resolve", headers=hgb)
    cleared = await client.post(f"{AGENT}/api/reflections/clear", headers=hgb)
    assert cleared.status_code == 200
    still = (await client.get(f"{AGENT}/api/reflections", headers=hga)).json()["reflections"]
    assert [r["id"] for r in still] == [ref_id]
    assert still[0]["args"]["q"] == "alice 私有检索词"

    await client.post(f"{AGENT}/api/reflections/{ref_id}/resolve", headers=hga)
    assert (await client.get(f"{AGENT}/api/reflections", headers=hga)).json()["reflections"] == []


async def test_agent_model_probe_blocks_local_and_private_targets(client: AsyncClient) -> None:
    user = await register_user(client, email="agent-probe@example.com", username="agent_probe")
    h = auth_headers(user)
    tok = (await client.post("/api/academic/agent-token", headers=h)).json()["token"]
    headers = {**h, "X-Academic-Token": tok}

    for base in (
        "http://127.0.0.1:9/v1",
        "http://localhost:11434/v1",
        "http://[::1]:8000/v1",
        "http://169.254.169.254/latest",
        "http://10.0.0.5/v1",
    ):
        res = await client.post(
            f"{AGENT}/api/models/probe", headers=headers, json={"base_url": base, "api_key": "sk-x"}
        )
        assert res.status_code == 200
        body = res.json()
        assert body["ok"] is False, base
        assert "内网" in body["error"] or "本机" in body["error"], body


async def test_academic_conversation_share_read_revoke_expire(client: AsyncClient) -> None:
    """只读分享：公开读取、撤销即 404、过期即 404，且不能撤销别人的分享。"""
    user = await register_user(client, email="agent-share@example.com", username="agent_share")
    h = auth_headers(user)
    tok = (await client.post("/api/academic/agent-token", headers=h)).json()["token"]
    ha = {**h, "X-Academic-Token": tok}
    created = await client.post(f"{AGENT}/api/sessions", headers=ha, json={"title": "分享回归"})
    assert created.status_code == 200, created.text
    session_id = int(created.json()["id"])
    thread_id = created.json()["thread_id"]
    asked = await client.post(
        f"{AGENT}/api/ask",
        headers=ha,
        json={"question": "分享里应该看到什么？", "thread_id": thread_id, "lang": "zh"},
    )
    assert asked.status_code == 200, asked.text

    shared = await client.post(
        f"{AGENT}/api/sessions/{session_id}/share", headers=ha, json={"expires_days": 7}
    )
    assert shared.status_code == 200, shared.text
    token = shared.json()["token"]
    assert shared.json()["path"] == f"/share/academic/{token}"

    public = await client.get(f"{AGENT}/api/public/shares/{token}")
    assert public.status_code == 200, public.text
    body = public.json()
    assert body["title"] == "分享回归"
    assert body["runs"] and body["runs"][0]["question"] == "分享里应该看到什么？"
    assert "user_id" not in body

    revoked = await client.delete(f"{AGENT}/api/shares/{token}", headers=ha)
    assert revoked.status_code == 200, revoked.text
    assert (await client.get(f"{AGENT}/api/public/shares/{token}")).status_code == 404

    again = await client.post(
        f"{AGENT}/api/sessions/{session_id}/share", headers=ha, json={"expires_days": 1}
    )
    token2 = again.json()["token"]
    from app.academic_agent.db import _conn

    conn = await _conn()
    await conn.execute(
        "UPDATE conversation_shares SET expires_at=? WHERE token=?",
        ("2000-01-01T00:00:00+00:00", token2),
    )
    await conn.commit()
    assert (await client.get(f"{AGENT}/api/public/shares/{token2}")).status_code == 404


async def test_academic_edit_any_turn_truncates_from_that_run(client: AsyncClient) -> None:
    """L4：编辑任意历史提问并从该轮重发，应截断该轮及之后所有轮次。"""
    user = await register_user(
        client, email="agent-edit-any@example.com", username="agent_edit_any"
    )
    h = auth_headers(user)
    tok = (await client.post("/api/academic/agent-token", headers=h)).json()["token"]
    ha = {**h, "X-Academic-Token": tok}
    created = await client.post(f"{AGENT}/api/sessions", headers=ha, json={"title": "编辑任意轮"})
    thread_id = created.json()["thread_id"]
    for q in ("第一问", "第二问"):
        r = await client.post(
            f"{AGENT}/api/ask",
            headers=ha,
            json={"question": q, "thread_id": thread_id, "lang": "zh"},
        )
        assert r.status_code == 200, r.text
    runs = (
        await client.get(f"{AGENT}/api/history", headers=ha, params={"thread_id": thread_id})
    ).json()["runs"]
    assert len(runs) == 2, runs
    first_id = int(runs[-1]["id"])

    edited = await client.post(
        f"{AGENT}/api/ask",
        headers=ha,
        json={
            "question": "改后的第一问",
            "thread_id": thread_id,
            "lang": "zh",
            "regenerate": True,
            "replace_from_run_id": first_id,
        },
    )
    assert edited.status_code == 200, edited.text
    after = (
        await client.get(f"{AGENT}/api/history", headers=ha, params={"thread_id": thread_id})
    ).json()["runs"]
    assert len(after) == 1, after
    assert after[0]["question"] == "改后的第一问"
