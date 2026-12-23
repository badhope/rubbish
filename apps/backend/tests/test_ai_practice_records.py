"""Rubbish 刷题 AI 出题练习记录接口：本人可读写、幂等上传、拒绝密钥与越权。"""

from __future__ import annotations

import pytest
from conftest import auth_headers, register_user
from httpx import AsyncClient


def _payload(client_id: str = "client_abc123", **overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "client_id": client_id,
        "topic": "计算机网络 · TCP 拥塞控制",
        "title": "TCP 拥塞控制小测",
        "provider": "deepseek",
        "model": "deepseek-chat",
        "question_count": 2,
        "answered_count": 2,
        "correct_count": 1,
        "score": 65.0,
        "accuracy": 50.0,
        "duration_sec": 128,
        "finished_at_ms": 1765930000000,
        "questions": [
            {
                "id": "ai-1",
                "type": "single",
                "stem": "慢启动阶段窗口如何变化？",
                "options": ["线性增长", "指数增长", "不变", "先减后增"],
                "answer": [1],
                "explanation": "慢启动每收到一个 ACK 窗口加一，呈指数增长。",
                "difficulty": 1,
                "tags": ["TCP"],
            },
            {
                "id": "ai-2",
                "type": "short",
                "stem": "简述快重传的触发条件。",
                "options": [],
                "answer": [],
                "answerText": ["连续收到三个重复 ACK"],
                "keywords": ["三个重复 ACK"],
                "explanation": "收到三个重复 ACK 说明后续报文可能丢失。",
                "difficulty": 2,
                "tags": ["TCP"],
            },
        ],
        "answers": {"ai-1": {"selection": [1], "text": ""}},
        "grades": {"ai-2": {"verdict": "partial", "score": 60, "feedback": "方向对，表述不完整。"}},
        "generator": {"preset": "deepseek", "source": "browser"},
    }
    payload.update(overrides)
    return payload


@pytest.mark.asyncio
async def test_ai_practice_requires_login(client: AsyncClient) -> None:
    assert (await client.get("/api/ai-practice/records")).status_code == 401
    assert (await client.post("/api/ai-practice/records", json=_payload())).status_code == 401


@pytest.mark.asyncio
async def test_upload_is_idempotent_and_listed_for_owner(client: AsyncClient) -> None:
    user = await register_user(client, email="ai-practice@example.com", username="aipractice")
    headers = auth_headers(user)

    created = await client.post("/api/ai-practice/records", json=_payload(), headers=headers)
    assert created.status_code == 200, created.text
    body = created.json()
    assert body["created"] is True
    assert body["item"]["client_id"] == "client_abc123"
    assert body["item"]["score"] == 65.0

    updated = await client.post(
        "/api/ai-practice/records",
        json=_payload(score=72.0, correct_count=2, accuracy=100.0),
        headers=headers,
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["created"] is False

    listed = await client.get("/api/ai-practice/records", headers=headers)
    assert listed.status_code == 200, listed.text
    data = listed.json()
    assert data["total"] == 1
    assert data["items"][0]["score"] == 72.0
    assert "payload" not in data["items"][0]

    detail = await client.get("/api/ai-practice/records/client_abc123", headers=headers)
    assert detail.status_code == 200, detail.text
    record = detail.json()
    assert record["payload"]["questions"][0]["stem"].startswith("慢启动")
    assert record["payload"]["grades"]["ai-2"]["verdict"] == "partial"

    removed = await client.delete("/api/ai-practice/records/client_abc123", headers=headers)
    assert removed.status_code == 204
    assert (
        await client.get("/api/ai-practice/records/client_abc123", headers=headers)
    ).status_code == 404


@pytest.mark.asyncio
async def test_records_are_private_to_their_owner(client: AsyncClient) -> None:
    owner = await register_user(client, email="ai-owner@example.com", username="aiowner")
    other = await register_user(client, email="ai-other@example.com", username="aiother")
    assert (
        await client.post("/api/ai-practice/records", json=_payload(), headers=auth_headers(owner))
    ).status_code == 200

    other_headers = auth_headers(other)
    listed = await client.get("/api/ai-practice/records", headers=other_headers)
    assert listed.json()["total"] == 0
    assert (
        await client.get("/api/ai-practice/records/client_abc123", headers=other_headers)
    ).status_code == 404
    assert (
        await client.delete("/api/ai-practice/records/client_abc123", headers=other_headers)
    ).status_code == 404


@pytest.mark.asyncio
async def test_upload_rejects_api_keys_and_unknown_fields(client: AsyncClient) -> None:
    user = await register_user(client, email="ai-secret@example.com", username="aisecret")
    headers = auth_headers(user)

    nested = await client.post(
        "/api/ai-practice/records",
        json=_payload(generator={"preset": "deepseek", "apiKey": "sk-should-not-upload"}),
        headers=headers,
    )
    assert nested.status_code == 422
    assert "API Key" in nested.json()["detail"]

    extra = await client.post(
        "/api/ai-practice/records",
        json=_payload(api_key="sk-should-not-upload"),
        headers=headers,
    )
    assert extra.status_code == 422

    bad_client = await client.post(
        "/api/ai-practice/records",
        json=_payload(client_id="bad id!"),
        headers=headers,
    )
    assert bad_client.status_code == 422
