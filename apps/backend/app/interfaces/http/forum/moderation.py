"""Forum moderation: queue, decisions, batch undo, rules and settings.

Split out of ``forum/routes.py`` without behaviour change. Paths, dependencies
and audit/notification side effects are identical; the sub-router is included
at the end of the forum router, after every definition it reuses
(``_topic_out`` / ``_require_moderator`` / ``_require_rule_admin``), so the
import cycle resolves at the bottom of ``routes.py`` instead of the top.

Every path here starts with ``/moderation/``, which no other forum route can
shadow (the closest ones are ``/topics/{topic_id}``), so appending the sub-router
keeps the original precedence.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any, Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import ColumnElement, desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_tenant_id
from app.core.db import get_db, paginate
from app.core.moderation import SOFT_PATTERNS
from app.core.time import utcnow
from app.domain.forum import moderation_service as moderation
from app.domain.forum.models import ForumModerationEvent, ForumTopic
from app.domain.notifications import services as notifications
from app.interfaces.http.forum.routes import (
    AuthorBrief,
    TopicOut,
    _author_map,
    _board_index,
    _board_path,
    _require_moderator,
    _require_rule_admin,
    _topic_out,
)
from app.models import User

router = APIRouter()


class ModerationSignalOut(BaseModel):
    code: str
    label: str
    detail: str
    weight: int


class ModerationQueueItem(BaseModel):
    id: int
    title: str
    body: str
    board_name: str | None = None
    board_path: str | None = None
    author: AuthorBrief | None = None
    moderation_status: str
    risk_score: int
    moderation_signals: list[ModerationSignalOut] = Field(default_factory=list)
    manual_review_reason: str | None = None
    review_eta_at: datetime | None = None
    created_at: datetime
    reviewed_at: datetime | None = None
    reviewed_by: AuthorBrief | None = None


class ModerationQueueOut(BaseModel):
    data: list[ModerationQueueItem]
    meta: dict[str, object]


class ModerationDecisionIn(BaseModel):
    action: Literal["approve", "reject", "changes"]
    note: str = Field(default="", max_length=1000)


class ModerationBatchIn(BaseModel):
    topic_ids: list[int] = Field(min_length=1, max_length=50)
    action: Literal["approve", "reject", "changes"]
    note: str = Field(default="", max_length=1000)
    # 前端生成的批次号；为空时后端补一个，用于撤销时定位同一批事件。
    batch_id: str | None = Field(default=None, max_length=32)


class ModerationFeedbackIn(BaseModel):
    verdict: Literal["false_positive", "correct"] = "false_positive"
    signal_code: str | None = Field(default=None, max_length=40)
    note: str = Field(default="", max_length=1000)


class ModerationSettingsIn(BaseModel):
    auto_publish_enabled: bool = True
    manual_threshold: int = Field(default=40, ge=1, le=99)
    sla_minutes: int = Field(default=30, ge=1, le=1440)
    weights: dict[str, int] | None = None
    # 队列排序：风险分 × risk + 等待小时 × age。0 表示该维度不参与。
    priority_risk_weight: int = Field(default=10, ge=0, le=100)
    priority_age_weight: int = Field(default=1, ge=0, le=100)
    # 灰度：{"boards": {...}, "roles": {...}}；服务端只保留受支持的形状。
    gray_rules: dict[str, object] | None = None


class ModerationSettingsOut(ModerationSettingsIn):
    updated_at: datetime | None = None


@router.get("/moderation/queue", response_model=ModerationQueueOut)
async def moderation_queue(
    status_filter: Literal["manual_review", "changes_requested", "rejected", "all"] = Query(
        default="manual_review", alias="status"
    ),
    sort: Literal["priority", "oldest", "newest"] = Query(default="priority"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    topic_id: int | None = Query(default=None, ge=1),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ModerationQueueOut:
    tenant_id = require_tenant_id()
    await _require_moderator(db, current_user)
    if status_filter == "all":
        statuses = ["manual_review", "changes_requested", "rejected"]
    else:
        statuses = [status_filter]
    stmt = select(ForumTopic).where(
        ForumTopic.tenant_id == tenant_id,
        ForumTopic.deleted_at.is_(None),
        ForumTopic.moderation_status.in_(statuses),
    )
    if topic_id is not None:
        stmt = stmt.where(ForumTopic.id == topic_id)
    order_by: list[ColumnElement[Any]]
    if sort == "priority":
        policy = await moderation.get_policy(db, tenant_id)
        order_by = [
            desc(moderation.priority_order_expression(policy)),
            ForumTopic.created_at.asc(),
        ]
    elif sort == "oldest":
        order_by = [ForumTopic.created_at.asc()]
    else:
        order_by = [ForumTopic.created_at.desc()]
    rows, meta = await paginate(
        db,
        stmt,
        page=page,
        page_size=page_size,
        order_by=order_by,
    )
    authors = await _author_map(
        db,
        {r.author_id for r in rows if r.author_id is not None}
        | {r.reviewed_by for r in rows if r.reviewed_by is not None},
    )
    boards = await _board_index(db, tenant_id)
    items: list[ModerationQueueItem] = []
    for row in rows:
        board = boards.get(row.board_id) if row.board_id else None
        signals = row.moderation_signals or []
        items.append(
            ModerationQueueItem(
                id=row.id,
                title=row.title,
                body=row.body,
                board_name=board.name if board else None,
                board_path=_board_path(board, boards) if board else None,
                author=authors.get(row.author_id) if row.author_id is not None else None,
                moderation_status=row.moderation_status,
                risk_score=row.risk_score,
                moderation_signals=[
                    ModerationSignalOut(**s) for s in signals if isinstance(s, dict)
                ],
                manual_review_reason=row.manual_review_reason,
                review_eta_at=row.review_eta_at,
                created_at=row.created_at,
                reviewed_at=row.reviewed_at,
                reviewed_by=authors.get(row.reviewed_by) if row.reviewed_by else None,
            )
        )
    return ModerationQueueOut(
        data=items,
        meta={
            "total": meta.total,
            "page": meta.page,
            "page_size": meta.page_size,
            "total_pages": meta.total_pages,
        },
    )


@router.get("/moderation/stats")
async def moderation_stats(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, int]:
    tenant_id = require_tenant_id()
    await _require_moderator(db, current_user)
    counts = (
        await db.execute(
            select(ForumTopic.moderation_status, func.count(ForumTopic.id))
            .where(
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.deleted_at.is_(None),
            )
            .group_by(ForumTopic.moderation_status)
        )
    ).all()
    result = {str(status): int(count) for status, count in counts}
    return {
        "manual_review": result.get("manual_review", 0),
        "changes_requested": result.get("changes_requested", 0),
        "published": result.get("published", 0)
        + result.get("auto_approved", 0)
        + result.get("approved", 0),
        "rejected": result.get("rejected", 0),
    }


@router.get("/moderation/topics/{topic_id}/events")
async def moderation_events(
    topic_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, object]]:
    tenant_id = require_tenant_id()
    await _require_moderator(db, current_user)
    topic = (
        await db.execute(
            select(ForumTopic).where(
                ForumTopic.id == topic_id,
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if topic is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="主题帖不存在")
    events = (
        (
            await db.execute(
                select(ForumModerationEvent)
                .where(
                    ForumModerationEvent.tenant_id == tenant_id,
                    ForumModerationEvent.topic_id == topic_id,
                )
                .order_by(ForumModerationEvent.created_at.asc(), ForumModerationEvent.id.asc())
            )
        )
        .scalars()
        .all()
    )
    authors = await _author_map(db, {e.actor_id for e in events if e.actor_id})
    rows: list[dict[str, object]] = []
    for e in events:
        actor = authors.get(e.actor_id) if e.actor_id else None
        rows.append(
            {
                "id": e.id,
                "action": e.action,
                "from_status": e.from_status,
                "to_status": e.to_status,
                "note": e.note,
                "created_at": e.created_at.isoformat(),
                "actor": actor.model_dump() if actor is not None else None,
            }
        )
    return rows


@router.post("/moderation/topics/{topic_id}/feedback")
async def moderation_feedback(
    topic_id: int,
    payload: ModerationFeedbackIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """Record a human false-positive/correct verdict for rule tuning."""
    tenant_id = require_tenant_id()
    await _require_moderator(db, current_user)
    topic = (
        await db.execute(
            select(ForumTopic).where(
                ForumTopic.id == topic_id,
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if topic is None:
        raise HTTPException(status_code=404, detail="主题帖不存在")
    signal_code = payload.signal_code
    if signal_code is None:
        signals = topic.moderation_signals or []
        signal_code = (
            str(signals[0].get("code")) if signals and isinstance(signals[0], dict) else None
        )
    db.add(
        ForumModerationEvent(
            tenant_id=tenant_id,
            topic_id=topic.id,
            actor_id=current_user.id,
            action="feedback",
            from_status=topic.moderation_status,
            to_status=topic.moderation_status,
            note=payload.note.strip() or None,
            meta={
                "verdict": payload.verdict,
                "signal_code": signal_code,
                "risk_score": topic.risk_score,
            },
            created_at=utcnow(),
        )
    )
    await db.commit()
    return {"topic_id": topic.id, "verdict": payload.verdict, "signal_code": signal_code}


@router.get("/moderation/insights")
async def moderation_insights(
    days: int = Query(default=30, ge=1, le=90),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """Rule hit / override trend for operators; read-only aggregation."""
    tenant_id = require_tenant_id()
    await _require_moderator(db, current_user)
    since = utcnow() - timedelta(days=days)
    events = (
        (
            await db.execute(
                select(ForumModerationEvent)
                .where(
                    ForumModerationEvent.tenant_id == tenant_id,
                    ForumModerationEvent.created_at >= since,
                )
                .order_by(ForumModerationEvent.created_at)
                .limit(5000)
            )
        )
        .scalars()
        .all()
    )
    topic_ids = {e.topic_id for e in events}
    signals_by_topic: dict[int, list[dict[str, object]]] = {}
    if topic_ids:
        rows = (
            await db.execute(
                select(ForumTopic.id, ForumTopic.moderation_signals).where(
                    ForumTopic.tenant_id == tenant_id,
                    ForumTopic.id.in_(topic_ids),
                )
            )
        ).all()
        signals_by_topic = {int(tid): (sig or []) for tid, sig in rows}
    decisions = {"approve": 0, "reject": 0, "changes": 0}
    feedback = {"false_positive": 0, "correct": 0}
    by_signal: dict[str, dict[str, int]] = {}
    daily: dict[str, dict[str, int]] = {}
    for event in events:
        day = event.created_at.date().isoformat()
        bucket = daily.setdefault(day, {"decisions": 0, "false_positive": 0})
        if event.action in decisions:
            decisions[event.action] += 1
            bucket["decisions"] += 1
        if event.action == "feedback":
            verdict = str((event.meta or {}).get("verdict") or "false_positive")
            feedback[verdict] = feedback.get(verdict, 0) + 1
            if verdict == "false_positive":
                bucket["false_positive"] += 1
            code = (event.meta or {}).get("signal_code")
            if not code:
                signals = signals_by_topic.get(event.topic_id, [])
                code = (
                    signals[0].get("code")
                    if signals and isinstance(signals[0], dict)
                    else "unknown"
                )
            code = str(code or "unknown")
            row = by_signal.setdefault(code, {"hits": 0, "false_positive": 0})
            if event.action == "feedback":
                row["false_positive"] += 1 if verdict == "false_positive" else 0
    for event in events:
        if event.action in decisions:
            signals = signals_by_topic.get(event.topic_id, [])
            for signal in signals:
                if isinstance(signal, dict):
                    code = str(signal.get("code") or "unknown")
                    by_signal.setdefault(code, {"hits": 0, "false_positive": 0})["hits"] += 1
    total_decisions = sum(decisions.values())
    first_by_topic: dict[int, ForumModerationEvent] = {}
    for event in events:
        if event.action in decisions:
            first_by_topic.setdefault(event.topic_id, event)
    first_response_minutes: list[float] = []
    if first_by_topic:
        topic_created = {
            int(topic_id): created_at
            for topic_id, created_at in (
                await db.execute(
                    select(ForumTopic.id, ForumTopic.created_at).where(
                        ForumTopic.tenant_id == tenant_id,
                        ForumTopic.id.in_(first_by_topic),
                    )
                )
            ).all()
        }
        for topic_id, event in first_by_topic.items():
            created_at = topic_created.get(topic_id)
            if created_at is None:
                continue
            minutes = (event.created_at - created_at).total_seconds() / 60
            if minutes >= 0:
                first_response_minutes.append(minutes)
    first_response_minutes.sort()
    first_response_median = None
    if first_response_minutes:
        middle = len(first_response_minutes) // 2
        if len(first_response_minutes) % 2:
            first_response_median = round(first_response_minutes[middle])
        else:
            first_response_median = round(
                (first_response_minutes[middle - 1] + first_response_minutes[middle]) / 2
            )
    return {
        "days": days,
        "decisions": decisions,
        "feedback": feedback,
        "false_positive_rate": round(feedback.get("false_positive", 0) / total_decisions * 100, 1)
        if total_decisions
        else 0.0,
        "first_response_median_minutes": first_response_median,
        "signals": [
            {
                "code": code,
                **row,
                "false_positive_rate": round(row["false_positive"] / row["hits"] * 100, 1)
                if row["hits"]
                else 0.0,
            }
            for code, row in sorted(
                by_signal.items(), key=lambda item: item[1]["hits"], reverse=True
            )
        ],
        "daily": [{"date": day, **row} for day, row in sorted(daily.items())],
    }


@router.get("/moderation/settings", response_model=ModerationSettingsOut)
async def get_moderation_settings(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ModerationSettingsOut:
    tenant_id = require_tenant_id()
    await _require_moderator(db, current_user)
    row = await moderation.load_settings_row(db, tenant_id)
    await db.commit()
    return ModerationSettingsOut(
        auto_publish_enabled=row.auto_publish_enabled,
        manual_threshold=row.manual_threshold,
        sla_minutes=row.sla_minutes,
        weights=moderation.effective_weights(row.weights),
        priority_risk_weight=row.priority_risk_weight,
        priority_age_weight=row.priority_age_weight,
        gray_rules=row.gray_rules or {},
        updated_at=row.updated_at,
    )


@router.put("/moderation/settings", response_model=ModerationSettingsOut)
async def update_moderation_settings(
    payload: ModerationSettingsIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ModerationSettingsOut:
    tenant_id = require_tenant_id()
    await _require_rule_admin(db, current_user)
    row = await moderation.load_settings_row(db, tenant_id)
    allowed = {code for code, *_ in SOFT_PATTERNS}
    weights = {
        k: max(0, min(100, int(v))) for k, v in (payload.weights or {}).items() if k in allowed
    }
    row.auto_publish_enabled = payload.auto_publish_enabled
    row.manual_threshold = payload.manual_threshold
    row.sla_minutes = payload.sla_minutes
    row.weights = weights
    row.priority_risk_weight = payload.priority_risk_weight
    row.priority_age_weight = payload.priority_age_weight
    row.gray_rules = moderation.sanitize_gray_rules(payload.gray_rules)
    row.updated_at = utcnow()
    await db.commit()
    await db.refresh(row)
    moderation.invalidate_policy(tenant_id)
    return ModerationSettingsOut(
        auto_publish_enabled=row.auto_publish_enabled,
        manual_threshold=row.manual_threshold,
        sla_minutes=row.sla_minutes,
        weights=moderation.effective_weights(row.weights),
        priority_risk_weight=row.priority_risk_weight,
        priority_age_weight=row.priority_age_weight,
        gray_rules=row.gray_rules or {},
        updated_at=row.updated_at,
    )


@router.get("/moderation/rules")
async def moderation_rules(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    tenant_id = require_tenant_id()
    await _require_moderator(db, current_user)
    row = await moderation.load_settings_row(db, tenant_id)
    return {
        "threshold": row.manual_threshold,
        "sla_minutes": row.sla_minutes,
        "auto_publish_enabled": row.auto_publish_enabled,
        "weights": moderation.effective_weights(row.weights),
        "priority_risk_weight": row.priority_risk_weight,
        "priority_age_weight": row.priority_age_weight,
        "gray_rules": row.gray_rules or {},
        "soft_rules": [
            {"code": code, "label": label, "detail": detail, "default_weight": weight}
            for code, label, detail, weight in SOFT_PATTERNS
        ],
        "hard_rules": ["广告引流", "辱骂攻击", "站规词"],
    }


@router.post("/moderation/topics/{topic_id}/decision", response_model=TopicOut)
async def decide_topic(
    topic_id: int,
    payload: ModerationDecisionIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TopicOut:
    tenant_id = require_tenant_id()
    await _require_moderator(db, current_user)
    topic = (
        await db.execute(
            select(ForumTopic).where(
                ForumTopic.id == topic_id,
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if topic is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="主题帖不存在")
    if payload.action in ("reject", "changes") and len(payload.note.strip()) < 4:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="请写至少 4 个字的处理说明"
        )
    await moderation.apply_decision(
        db,
        tenant_id=tenant_id,
        topic=topic,
        action=payload.action,
        note=payload.note.strip(),
        actor_id=current_user.id,
    )
    await db.commit()
    await moderation.notify_author(
        db, tenant_id=tenant_id, topic=topic, action=payload.action, note=payload.note.strip()
    )
    authors = await _author_map(db, {topic.author_id} if topic.author_id is not None else set())
    boards = await _board_index(db, tenant_id)
    return _topic_out(topic, authors, boards=boards)


@router.post("/moderation/batch/preflight")
async def preflight_batch_decision(
    payload: ModerationBatchIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """Dry-run preview: show exactly which topics the batch will touch."""
    tenant_id = require_tenant_id()
    await _require_moderator(db, current_user)
    if payload.action in ("reject", "changes") and len(payload.note.strip()) < 4:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="请写至少 4 个字的处理说明",
        )
    topics = (
        (
            await db.execute(
                select(ForumTopic).where(
                    ForumTopic.id.in_(payload.topic_ids),
                    ForumTopic.tenant_id == tenant_id,
                    ForumTopic.deleted_at.is_(None),
                )
            )
        )
        .scalars()
        .all()
    )
    if len(topics) != len(set(payload.topic_ids)):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="部分主题帖不存在")
    target_status = {
        "approve": "published",
        "changes": "changes_requested",
        "reject": "rejected",
    }[payload.action]
    items = [
        {
            "id": topic.id,
            "title": topic.title,
            "status": topic.moderation_status,
            "target_status": target_status,
            "will_change": topic.moderation_status != target_status,
            "risk_score": topic.risk_score,
            "signals": topic.moderation_signals or [],
            "review_eta_at": topic.review_eta_at,
        }
        for topic in topics
    ]
    return {
        "count": len(items),
        "action": payload.action,
        "will_change_count": sum(1 for item in items if item["will_change"]),
        "unchanged_count": sum(1 for item in items if not item["will_change"]),
        "items": items,
    }


@router.post("/moderation/batch")
async def batch_decide_topics(
    payload: ModerationBatchIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    tenant_id = require_tenant_id()
    await _require_moderator(db, current_user)
    if payload.action in ("reject", "changes") and len(payload.note.strip()) < 4:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="请写至少 4 个字的处理说明"
        )
    topics = (
        (
            await db.execute(
                select(ForumTopic).where(
                    ForumTopic.id.in_(payload.topic_ids),
                    ForumTopic.tenant_id == tenant_id,
                    ForumTopic.deleted_at.is_(None),
                )
            )
        )
        .scalars()
        .all()
    )
    if len(topics) != len(set(payload.topic_ids)):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="部分主题帖不存在")
    batch_id = payload.batch_id or uuid4().hex[:12]
    for topic in topics:
        await moderation.apply_decision(
            db,
            tenant_id=tenant_id,
            topic=topic,
            action=payload.action,
            note=payload.note.strip(),
            actor_id=current_user.id,
            batch_id=batch_id,
        )
    await db.commit()
    for topic in topics:
        await moderation.notify_author(
            db, tenant_id=tenant_id, topic=topic, action=payload.action, note=payload.note.strip()
        )
    return {"count": len(topics), "batch_id": batch_id}


@router.post("/moderation/batch/{batch_id}/undo")
async def undo_batch_decision(
    batch_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, int]:
    """Compensating rollback for a batch, valid for ten minutes.

    History is never rewritten: a new ``batch_undo`` event is appended and the
    topic is restored to the status captured before the batch.
    """

    tenant_id = require_tenant_id()
    await _require_moderator(db, current_user)
    cutoff = utcnow() - timedelta(minutes=10)
    events = (
        (
            await db.execute(
                select(ForumModerationEvent)
                .where(
                    ForumModerationEvent.tenant_id == tenant_id,
                    ForumModerationEvent.created_at >= cutoff,
                    ForumModerationEvent.action.in_(("approve", "reject", "changes")),
                )
                .order_by(ForumModerationEvent.created_at.desc(), ForumModerationEvent.id.desc())
            )
        )
        .scalars()
        .all()
    )
    latest: dict[int, ForumModerationEvent] = {}
    for event in events:
        if (event.meta or {}).get("batch_id") != batch_id:
            continue
        latest.setdefault(event.topic_id, event)
    if not latest:
        raise HTTPException(status_code=404, detail="该批次不存在或已超过 10 分钟撤销窗口")
    restored = 0
    for topic_id, event in latest.items():
        topic = (
            await db.execute(
                select(ForumTopic).where(
                    ForumTopic.id == topic_id,
                    ForumTopic.tenant_id == tenant_id,
                    ForumTopic.deleted_at.is_(None),
                )
            )
        ).scalar_one_or_none()
        if topic is None or topic.moderation_status != event.to_status:
            continue
        meta = event.meta or {}
        before = event.from_status or "published"
        topic.moderation_status = before
        topic.manual_review_reason = meta.get("from_manual_review_reason")
        topic.review_eta_at = (
            datetime.fromisoformat(meta["from_review_eta_at"])
            if meta.get("from_review_eta_at")
            else None
        )
        topic.published_at = (
            datetime.fromisoformat(meta["from_published_at"])
            if meta.get("from_published_at")
            else None
        )
        topic.reviewed_by = current_user.id
        topic.reviewed_at = utcnow()
        db.add(
            ForumModerationEvent(
                tenant_id=tenant_id,
                topic_id=topic.id,
                actor_id=current_user.id,
                action="batch_undo",
                from_status=event.to_status,
                to_status=before,
                note="批量处置撤销",
                meta={"batch_id": batch_id, "source_event_id": event.id},
                created_at=utcnow(),
            )
        )
        if topic.author_id is not None:
            await notifications.create(
                db,
                tenant_id=tenant_id,
                user_id=topic.author_id,
                type_="forum.moderation",
                title=f"审核结果已撤销：{topic.title[:80]}",
                body="之前的一次批量处置已撤销，帖子状态恢复到操作前。",
                related_type="forum_topic",
                related_id=str(topic.id),
            )
        restored += 1
    await db.commit()
    return {"restored": restored}
