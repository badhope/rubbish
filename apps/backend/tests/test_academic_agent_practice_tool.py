"""Rubbish 学术助手：刷题专项只读记录工具。"""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from sqlalchemy import select

from app.application.academic_agent_tools import ACADEMIC_IMPL
from app.core.academic_agent_bridge import RUBBISH_USER_ID_VAR
from app.core.tenant import TENANT_CONTEXT_VAR


@pytest.fixture
async def seeded_practice(client, db_session, test_user):
    from app.core.security import hash_password
    from app.domain.practice_ai.models import AiPracticeRecord
    from app.models import User

    uid = int(test_user["user_id"])
    user = (await db_session.execute(select(User).where(User.id == uid))).scalar_one()
    tenant_id: UUID = user.tenant_id
    other_user = User(
        tenant_id=tenant_id,
        email="other-practice@example.com",
        username="other_practice",
        hashed_password=hash_password("rubbish-pass-9f2c"),
        is_active=True,
    )
    db_session.add(other_user)
    await db_session.flush()
    now = datetime.now(UTC)
    db_session.add_all(
        [
            AiPracticeRecord(
                tenant_id=tenant_id,
                user_id=uid,
                client_id="practice-mine-1",
                topic="线性代数",
                title="线性代数练习",
                provider="deepseek",
                model="deepseek-chat",
                question_count=10,
                answered_count=10,
                correct_count=6,
                score=60.0,
                accuracy=60.0,
                duration_sec=300,
                finished_at_ms=1_700_000_000_000,
                payload={"questions": []},
                created_at=now - timedelta(days=1),
            ),
            AiPracticeRecord(
                tenant_id=tenant_id,
                user_id=uid,
                client_id="practice-mine-2",
                topic="概率论",
                title="概率论练习",
                provider="deepseek",
                model="deepseek-chat",
                question_count=5,
                answered_count=5,
                correct_count=5,
                score=100.0,
                accuracy=100.0,
                duration_sec=180,
                finished_at_ms=1_700_100_000_000,
                payload={"questions": []},
                created_at=now,
            ),
            AiPracticeRecord(
                tenant_id=tenant_id,
                user_id=other_user.id,
                client_id="practice-other-1",
                topic="别人的题",
                title="不该读到",
                provider="deepseek",
                model="deepseek-chat",
                question_count=1,
                answered_count=1,
                correct_count=0,
                score=0.0,
                accuracy=0.0,
                duration_sec=10,
                finished_at_ms=1_700_200_000_000,
                payload={"questions": []},
                created_at=now,
            ),
        ]
    )
    await db_session.commit()
    user_token = RUBBISH_USER_ID_VAR.set(uid)
    tenant_token = TENANT_CONTEXT_VAR.set(tenant_id)
    try:
        yield {"uid": uid, "tenant_id": tenant_id}
    finally:
        RUBBISH_USER_ID_VAR.reset(user_token)
        TENANT_CONTEXT_VAR.reset(tenant_token)


async def test_practice_tool_is_wired_into_runtime():
    from app.application.academic_agent_runtime import _merge_tools

    tools, impl = _merge_tools()
    names = {tool["function"]["name"] for tool in tools}
    assert "list_my_practice_records" in names
    assert ACADEMIC_IMPL["list_my_practice_records"] is impl["list_my_practice_records"]


async def test_list_my_practice_records_summary_and_isolation(seeded_practice):
    raw = await ACADEMIC_IMPL["list_my_practice_records"]({"limit": 1})
    data = json.loads(raw)
    assert data["total"] == 2
    assert data["average_accuracy"] == 80.0
    assert data["total_questions"] == 15
    assert data["total_correct"] == 11
    assert data["total_duration_sec"] == 480
    assert len(data["records"]) == 1
    newest = data["records"][0]
    assert newest["topic"] == "概率论"
    assert newest["accuracy"] == 100.0
    assert newest["title"] == "概率论练习"
    assert "payload" not in newest
    assert all(row["topic"] != "别人的题" for row in data["records"])
