"""后台任务表。

导出 PDF / 整期 ZIP 是几百秒的活，以前直接挂在请求里（``to_thread`` +
``wait_for``），客户端超时就白做，服务器也没有排队和重试。这里把「排队」
这件事落到库里：一行一个任务，状态分为 queued / running / succeeded / failed，
失败重试 3 次后停在 failed（死信，带最后一次错误）。

为什么不用 Redis/Celery：这台机器只有一个库、一个应用进程，
``pg_try_advisory_lock`` 已经能保证同一时刻只有一个 worker 在取任务；
多引入一个中间件只会多一个会挂的东西。
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.time import utcnow
from app.models import Base, JSONBVariant, TenantScopedMixin


class BackgroundJob(Base, TenantScopedMixin):
    __tablename__ = "background_jobs"

    # 用 UUID 而不是自增 id：下载链接会出现在前端、日志和浏览器历史里，
    # 自增 id 能被顺着猜出别人的任务。
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    kind: Mapped[str] = mapped_column(String(40), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="queued")
    payload: Mapped[dict[str, Any]] = mapped_column(JSONBVariant, nullable=False, default=dict)
    result: Mapped[dict[str, Any] | None] = mapped_column(JSONBVariant, nullable=True)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        Index("ix_background_jobs_pick", "status", "created_at"),
        Index("ix_background_jobs_tenant_created", "tenant_id", created_at.desc()),
    )
