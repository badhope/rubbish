"""AI 出题练习记录：只保存读者主动上传的练习结果与评分，不保存模型密钥。"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.time import utcnow
from app.models import Base, JSONBVariant, TenantScopedMixin


class AiPracticeRecord(Base, TenantScopedMixin):
    """一条由 Rubbish 刷题「AI 出题」产生、并由本人主动上传的练习记录。

    生成与批改发生在读者浏览器里，请求直接发往读者自己配置的模型；
    只有读者点「上传记录」时，题目、作答和评分才进这张表。API Key 永远
    不进后端；``payload`` 前的字段是列表页可用的汇总。
    """

    __tablename__ = "ai_practice_records"
    __table_args__ = (
        UniqueConstraint(
            "tenant_id", "user_id", "client_id", name="uq_ai_practice_records_user_client"
        ),
        Index("ix_ai_practice_records_tenant_user", "tenant_id", "user_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # Rubbish 刷题浏览器端生成的记录 ID；同一用户重复上传同一份记录时幂等更新。
    client_id: Mapped[str] = mapped_column(String(64), nullable=False)
    topic: Mapped[str] = mapped_column(String(160), nullable=False)
    title: Mapped[str] = mapped_column(String(160), nullable=False, default="")
    provider: Mapped[str] = mapped_column(String(40), nullable=False, default="")
    model: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    question_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    answered_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    correct_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    score: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    accuracy: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    duration_sec: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    finished_at_ms: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    # 含题目、作答、评分与讲评的完整快照；服务端只校验体积和敏感键，不解析题型。
    payload: Mapped[dict[str, Any]] = mapped_column(JSONBVariant, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )
