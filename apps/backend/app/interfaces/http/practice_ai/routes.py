"""Rubbish 刷题 AI 出题练习记录接口。

生成、答题与批改都在读者浏览器里完成，请求直接发往读者自己配置的模型；
这里只在读者主动点「上传」时保存结果。所有接口都要求登录，只能读写
自己的记录，且绝不接收模型 API Key。
"""

from __future__ import annotations

import json
import re
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_tenant_id
from app.core.db import get_db
from app.domain.practice_ai.models import AiPracticeRecord
from app.models import User

router = APIRouter(prefix="/ai-practice", tags=["ai-practice"])

_CLIENT_ID_RE = re.compile(r"^[A-Za-z0-9_-]{6,64}$")
_SECRET_KEYS = frozenset(
    {
        "apikey",
        "api_key",
        "authorization",
        "x-api-key",
        "x_api_key",
        "secret",
        "access_token",
        "refresh_token",
    }
)
_MAX_PAYLOAD_BYTES = 256 * 1024


class AiPracticeRecordIn(BaseModel):
    """客户端上传的记录；``extra='forbid'`` 防止把密钥等字段带进来。"""

    model_config = ConfigDict(extra="forbid")

    client_id: str = Field(min_length=6, max_length=64)
    topic: str = Field(min_length=1, max_length=160)
    title: str = Field(default="", max_length=160)
    provider: str = Field(default="", max_length=40)
    model: str = Field(default="", max_length=120)
    question_count: int = Field(ge=0, le=30)
    answered_count: int = Field(ge=0, le=30)
    correct_count: int = Field(ge=0, le=30)
    score: float = Field(ge=0, le=100)
    accuracy: float = Field(ge=0, le=100)
    duration_sec: int = Field(ge=0, le=86_400)
    finished_at_ms: int = Field(ge=0)
    questions: list[dict[str, Any]] = Field(default_factory=list, max_length=30)
    answers: dict[str, Any] = Field(default_factory=dict)
    grades: dict[str, Any] = Field(default_factory=dict)
    generator: dict[str, Any] = Field(default_factory=dict)

    @field_validator("client_id")
    @classmethod
    def _check_client_id(cls, value: str) -> str:
        if not _CLIENT_ID_RE.match(value):
            raise ValueError("client_id 只能包含字母、数字、下划线和短横线")
        return value

    @field_validator("topic", "title", "provider", "model")
    @classmethod
    def _strip_text(cls, value: str) -> str:
        return value.strip()


class AiPracticeRecordSummary(BaseModel):
    id: int
    client_id: str
    topic: str
    title: str
    provider: str
    model: str
    question_count: int
    answered_count: int
    correct_count: int
    score: float
    accuracy: float
    duration_sec: int
    finished_at_ms: int
    created_at: datetime
    updated_at: datetime


class AiPracticeRecordOut(AiPracticeRecordSummary):
    payload: dict[str, Any]


class AiPracticeListOut(BaseModel):
    items: list[AiPracticeRecordSummary]
    total: int


class AiPracticeUploadOut(BaseModel):
    item: AiPracticeRecordSummary
    created: bool


def _find_secret_key(value: Any, path: str = "payload") -> str | None:
    if isinstance(value, dict):
        for key, child in value.items():
            normalized = str(key).strip().lower().replace("-", "_")
            if normalized in _SECRET_KEYS or normalized.replace("_", "") in _SECRET_KEYS:
                return f"{path}.{key}"
            found = _find_secret_key(child, f"{path}.{key}")
            if found:
                return found
    elif isinstance(value, list):
        for index, child in enumerate(value):
            found = _find_secret_key(child, f"{path}[{index}]")
            if found:
                return found
    return None


def _payload_dict(body: AiPracticeRecordIn) -> dict[str, Any]:
    payload = {
        "questions": body.questions,
        "answers": body.answers,
        "grades": body.grades,
        "generator": body.generator,
    }
    if _find_secret_key(payload):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="记录里不能包含 API Key 或令牌；模型密钥只应留在浏览器本机。",
        )
    encoded = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    if len(encoded) > _MAX_PAYLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="记录内容过大，单次上传上限 256 KB。",
        )
    return payload


def _summary(record: AiPracticeRecord) -> AiPracticeRecordSummary:
    return AiPracticeRecordSummary(
        id=record.id,
        client_id=record.client_id,
        topic=record.topic,
        title=record.title,
        provider=record.provider,
        model=record.model,
        question_count=record.question_count,
        answered_count=record.answered_count,
        correct_count=record.correct_count,
        score=round(float(record.score), 1),
        accuracy=round(float(record.accuracy), 1),
        duration_sec=record.duration_sec,
        finished_at_ms=record.finished_at_ms,
        created_at=record.created_at,
        updated_at=record.updated_at,
    )


def _owned_filter(tenant_id: Any, user_id: int, client_id: str | None = None) -> list[Any]:
    clauses = [
        AiPracticeRecord.tenant_id == tenant_id,
        AiPracticeRecord.user_id == user_id,
    ]
    if client_id is not None:
        clauses.append(AiPracticeRecord.client_id == client_id)
    return clauses


@router.post("/records", response_model=AiPracticeUploadOut)
async def upload_record(
    body: AiPracticeRecordIn,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
    tenant_id: UUID = Depends(require_tenant_id),
) -> AiPracticeUploadOut:
    payload = _payload_dict(body)
    existing = (
        await db.execute(
            select(AiPracticeRecord).where(*_owned_filter(tenant_id, user.id, body.client_id))
        )
    ).scalar_one_or_none()
    now = datetime.now(UTC)
    if existing is None:
        record = AiPracticeRecord(
            tenant_id=tenant_id,
            user_id=user.id,
            client_id=body.client_id,
            created_at=now,
            updated_at=now,
        )
        db.add(record)
        created = True
    else:
        record = existing
        record.updated_at = now
        created = False
    record.topic = body.topic
    record.title = body.title
    record.provider = body.provider
    record.model = body.model
    record.question_count = body.question_count
    record.answered_count = body.answered_count
    record.correct_count = body.correct_count
    record.score = body.score
    record.accuracy = body.accuracy
    record.duration_sec = body.duration_sec
    record.finished_at_ms = body.finished_at_ms
    record.payload = payload
    await db.flush()
    await db.refresh(record)
    await db.commit()
    return AiPracticeUploadOut(item=_summary(record), created=created)


@router.get("/records", response_model=AiPracticeListOut)
async def list_records(
    limit: int = Query(default=20, ge=1, le=50),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
    tenant_id: UUID = Depends(require_tenant_id),
) -> AiPracticeListOut:
    base = select(AiPracticeRecord).where(*_owned_filter(tenant_id, user.id))
    total = len((await db.execute(base)).scalars().all())
    rows = (
        (
            await db.execute(
                base.order_by(AiPracticeRecord.finished_at_ms.desc(), AiPracticeRecord.id.desc())
                .offset(offset)
                .limit(limit)
            )
        )
        .scalars()
        .all()
    )
    return AiPracticeListOut(items=[_summary(row) for row in rows], total=total)


@router.get("/records/{client_id}", response_model=AiPracticeRecordOut)
async def get_record(
    client_id: str,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
    tenant_id: UUID = Depends(require_tenant_id),
) -> AiPracticeRecordOut:
    record = (
        await db.execute(
            select(AiPracticeRecord).where(*_owned_filter(tenant_id, user.id, client_id))
        )
    ).scalar_one_or_none()
    if record is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="记录不存在")
    return AiPracticeRecordOut(**_summary(record).model_dump(), payload=record.payload)


@router.delete("/records/{client_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_record(
    client_id: str,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
    tenant_id: UUID = Depends(require_tenant_id),
) -> Response:
    record = (
        await db.execute(
            select(AiPracticeRecord).where(*_owned_filter(tenant_id, user.id, client_id))
        )
    ).scalar_one_or_none()
    if record is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="记录不存在")
    await db.delete(record)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
