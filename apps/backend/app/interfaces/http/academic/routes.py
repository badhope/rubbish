"""Rubbish 学术助手：研究总览、研究日志、项目、待办、文献与确定性学术工具。

所有数据按登录用户隔离（租户 + 用户双重过滤），只读写本人的研究资料；
这里不做 AI 编造，也不替用户对外投稿或发送任何内容。
"""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import case, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_tenant_id
from app.core.db import get_db
from app.domain.academic.citation import STYLE_LABELS, format_citation
from app.domain.academic.models import (
    AcademicActivity,
    AcademicProject,
    AcademicReference,
    AcademicTask,
)
from app.models import User

router = APIRouter(prefix="/academic", tags=["academic"])

_MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")

ACTIVITY_KINDS = ("阅读", "写作", "实验", "调研", "审稿", "组会", "投稿", "其他")
PROJECT_KINDS = ("论文", "课题", "著作", "课程", "其他")
PROJECT_STAGES = ("选题", "调研", "写作", "投稿", "修回", "已发表", "结项")
ACTIVE_STAGES = ("选题", "调研", "写作", "投稿", "修回")
TASK_KINDS = ("投稿", "修回", "阅读", "写作", "审稿", "会议", "答辩", "其他")
TASK_PRIORITIES = ("high", "medium", "low")
TASK_STATUSES = ("todo", "doing", "done")
REFERENCE_STATUSES = ("to_read", "reading", "read", "cited")


def _text(value: str, label: str, limit: int, *, required: bool = True) -> str:
    cleaned = value.strip()
    if required and not cleaned:
        raise ValueError(f"{label}不能为空")
    if len(cleaned) > limit:
        raise ValueError(f"{label}最多 {limit} 个字符")
    return cleaned


def _optional_text(value: str | None, label: str, limit: int) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if len(cleaned) > limit:
        raise ValueError(f"{label}最多 {limit} 个字符")
    return cleaned


def _choice(value: str, allowed: tuple[str, ...], label: str) -> str:
    cleaned = value.strip()
    if cleaned not in allowed:
        raise ValueError(f"{label}不在可选范围内")
    return cleaned


# ---------------------------------------------------------------------------
# Pydantic 模型
# ---------------------------------------------------------------------------


class ActivityIn(BaseModel):
    date: date
    title: str = Field(min_length=1, max_length=120)
    kind: str = Field(default="写作", max_length=20)
    project_id: int | None = Field(default=None, ge=1)
    minutes: int = Field(default=0, ge=0, le=1440)
    words: int = Field(default=0, ge=0, le=2_000_000)
    refs: int = Field(default=0, ge=0, le=10_000)
    note: str | None = Field(default=None, max_length=300)

    @field_validator("title")
    @classmethod
    def _check_title(cls, value: str) -> str:
        return _text(value, "事项", 120)

    @field_validator("kind")
    @classmethod
    def _check_kind(cls, value: str) -> str:
        return _choice(value, ACTIVITY_KINDS, "记录类型")

    @field_validator("note")
    @classmethod
    def _check_note(cls, value: str | None) -> str | None:
        return _optional_text(value, "备注", 300)

    @model_validator(mode="after")
    def _check_metrics(self) -> ActivityIn:
        if self.minutes == 0 and self.words == 0 and self.refs == 0:
            raise ValueError("时长、字数、篇数至少填写一项")
        return self


class ActivityOut(BaseModel):
    id: int
    project_id: int | None
    date: date
    title: str
    kind: str
    minutes: int
    words: int
    refs: int
    note: str | None
    created_at: datetime
    updated_at: datetime


class SummaryOut(BaseModel):
    minutes: int
    words: int
    refs: int
    count: int


class ActivityListOut(BaseModel):
    items: list[ActivityOut]
    total: int
    summary: SummaryOut


class TrendPointOut(BaseModel):
    month: str
    minutes: int
    words: int
    refs: int
    count: int


class KindSliceOut(BaseModel):
    kind: str
    minutes: int
    words: int
    count: int
    share: float


class ProjectIn(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    field: str = Field(default="综合研究", max_length=60)
    kind: str = Field(default="论文", max_length=24)
    stage: str = Field(default="选题", max_length=24)
    progress: int = Field(default=0, ge=0, le=100)
    due_date: date | None = None

    @field_validator("title")
    @classmethod
    def _check_title(cls, value: str) -> str:
        return _text(value, "项目名称", 120)

    @field_validator("field")
    @classmethod
    def _check_field(cls, value: str) -> str:
        return _text(value, "研究方向", 60)

    @field_validator("kind")
    @classmethod
    def _check_kind(cls, value: str) -> str:
        return _choice(value, PROJECT_KINDS, "项目类型")

    @field_validator("stage")
    @classmethod
    def _check_stage(cls, value: str) -> str:
        return _choice(value, PROJECT_STAGES, "项目阶段")


class ProjectOut(BaseModel):
    id: int
    title: str
    field: str
    kind: str
    stage: str
    progress: int
    due_date: date | None
    created_at: datetime
    updated_at: datetime


class ProjectListOut(BaseModel):
    items: list[ProjectOut]
    total: int


class TaskIn(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    kind: str = Field(default="其他", max_length=20)
    project_id: int | None = Field(default=None, ge=1)
    due_date: date | None = None
    priority: str = Field(default="medium", max_length=12)
    status: str = Field(default="todo", max_length=12)
    note: str | None = Field(default=None, max_length=300)

    @field_validator("title")
    @classmethod
    def _check_title(cls, value: str) -> str:
        return _text(value, "待办标题", 160)

    @field_validator("kind")
    @classmethod
    def _check_kind(cls, value: str) -> str:
        return _choice(value, TASK_KINDS, "待办类型")

    @field_validator("priority")
    @classmethod
    def _check_priority(cls, value: str) -> str:
        return _choice(value, TASK_PRIORITIES, "优先级")

    @field_validator("status")
    @classmethod
    def _check_status(cls, value: str) -> str:
        return _choice(value, TASK_STATUSES, "状态")

    @field_validator("note")
    @classmethod
    def _check_note(cls, value: str | None) -> str | None:
        return _optional_text(value, "备注", 300)


class TaskOut(BaseModel):
    id: int
    project_id: int | None
    title: str
    kind: str
    due_date: date | None
    priority: str
    status: str
    note: str | None
    created_at: datetime
    updated_at: datetime


class TaskStatsOut(BaseModel):
    todo: int
    doing: int
    done: int
    overdue: int


class TaskListOut(BaseModel):
    items: list[TaskOut]
    total: int
    stats: TaskStatsOut


class ReferenceIn(BaseModel):
    title: str = Field(min_length=1, max_length=240)
    authors: str = Field(default="", max_length=240)
    venue: str = Field(default="", max_length=160)
    year: int | None = Field(default=None, ge=1000, le=2100)
    doi: str | None = Field(default=None, max_length=120)
    url: str | None = Field(default=None, max_length=500)
    status: str = Field(default="to_read", max_length=16)
    project_id: int | None = Field(default=None, ge=1)
    rating: int | None = Field(default=None, ge=1, le=5)
    notes: str | None = Field(default=None, max_length=500)
    tags: str | None = Field(default=None, max_length=160)

    @field_validator("title")
    @classmethod
    def _check_title(cls, value: str) -> str:
        return _text(value, "文献标题", 240)

    @field_validator("authors")
    @classmethod
    def _check_authors(cls, value: str) -> str:
        return _text(value, "作者", 240, required=False)

    @field_validator("venue")
    @classmethod
    def _check_venue(cls, value: str) -> str:
        return _text(value, "期刊或会议", 160, required=False)

    @field_validator("status")
    @classmethod
    def _check_status(cls, value: str) -> str:
        return _choice(value, REFERENCE_STATUSES, "文献状态")

    @field_validator("doi")
    @classmethod
    def _check_doi(cls, value: str | None) -> str | None:
        return _optional_text(value, "DOI", 120)

    @field_validator("url")
    @classmethod
    def _check_url(cls, value: str | None) -> str | None:
        cleaned = _optional_text(value, "链接", 500)
        if cleaned and not cleaned.startswith(("http://", "https://")):
            raise ValueError("链接需要以 http:// 或 https:// 开头")
        return cleaned

    @field_validator("notes")
    @classmethod
    def _check_notes(cls, value: str | None) -> str | None:
        return _optional_text(value, "备注", 500)

    @field_validator("tags")
    @classmethod
    def _check_tags(cls, value: str | None) -> str | None:
        return _optional_text(value, "标签", 160)


class ReferenceOut(BaseModel):
    id: int
    project_id: int | None
    title: str
    authors: str
    venue: str
    year: int | None
    doi: str | None
    url: str | None
    status: str
    rating: int | None
    notes: str | None
    tags: str | None
    created_at: datetime
    updated_at: datetime


class LibraryStatsOut(BaseModel):
    total: int
    to_read: int
    reading: int
    read: int
    cited: int


class ReferenceListOut(BaseModel):
    items: list[ReferenceOut]
    total: int
    stats: LibraryStatsOut


class RhythmOut(BaseModel):
    streak_days: int
    week_minutes: int
    week_words: int
    week_count: int
    active_days: int


class OverviewOut(BaseModel):
    month: str
    totals: SummaryOut
    monthly: SummaryOut
    trend: list[TrendPointOut]
    kinds: list[KindSliceOut]
    projects: list[ProjectOut]
    tasks: list[TaskOut]
    recent: list[ActivityOut]
    library: LibraryStatsOut
    task_stats: TaskStatsOut
    rhythm: RhythmOut


class CitationIn(BaseModel):
    style: str = Field(default="gbt7714", max_length=16)
    title: str = Field(min_length=1, max_length=240)
    authors: str = Field(default="", max_length=240)
    venue: str = Field(default="", max_length=160)
    year: int | None = Field(default=None, ge=1000, le=2100)
    doi: str = Field(default="", max_length=120)
    url: str = Field(default="", max_length=500)

    @field_validator("style")
    @classmethod
    def _check_style(cls, value: str) -> str:
        return _choice(value, tuple(STYLE_LABELS), "引用格式")

    @field_validator("title")
    @classmethod
    def _check_title(cls, value: str) -> str:
        return _text(value, "题名", 240)


class CitationOut(BaseModel):
    style: str
    style_label: str
    citation: str


# ---------------------------------------------------------------------------
# 通用工具
# ---------------------------------------------------------------------------


def _activity_out(row: AcademicActivity) -> ActivityOut:
    return ActivityOut.model_validate(row, from_attributes=True)


def _project_out(row: AcademicProject) -> ProjectOut:
    return ProjectOut.model_validate(row, from_attributes=True)


def _task_out(row: AcademicTask) -> TaskOut:
    return TaskOut.model_validate(row, from_attributes=True)


def _ref_out(row: AcademicReference) -> ReferenceOut:
    return ReferenceOut.model_validate(row, from_attributes=True)


def _month_bounds(month: str) -> tuple[date, date]:
    if not _MONTH_RE.fullmatch(month):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="月份格式应为 YYYY-MM"
        )
    year, mon = int(month[:4]), int(month[5:7])
    start = date(year, mon, 1)
    end = date(year + 1, 1, 1) if mon == 12 else date(year, mon + 1, 1)
    return start, end


def _shift_month(year: int, mon: int, delta: int) -> tuple[int, int]:
    index = year * 12 + (mon - 1) + delta
    return index // 12, index % 12 + 1


def _summary(minutes: Any, words: Any, refs: Any, count: Any) -> SummaryOut:
    return SummaryOut(
        minutes=int(minutes or 0),
        words=int(words or 0),
        refs=int(refs or 0),
        count=int(count or 0),
    )


async def _get_owned(
    db: AsyncSession, model: Any, tenant_id: Any, user_id: int, row_id: int, detail: str
) -> Any:
    row = (
        await db.execute(
            select(model).where(
                model.id == row_id,
                model.tenant_id == tenant_id,
                model.user_id == user_id,
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=detail)
    return row


async def _ensure_project(
    db: AsyncSession, tenant_id: Any, user_id: int, project_id: int | None
) -> None:
    if project_id is None:
        return
    found = (
        await db.execute(
            select(AcademicProject.id).where(
                AcademicProject.id == project_id,
                AcademicProject.tenant_id == tenant_id,
                AcademicProject.user_id == user_id,
            )
        )
    ).scalar_one_or_none()
    if found is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="项目不存在")


async def _activity_summary(db: AsyncSession, *conditions: Any) -> SummaryOut:
    row = (
        await db.execute(
            select(
                func.coalesce(func.sum(AcademicActivity.minutes), 0),
                func.coalesce(func.sum(AcademicActivity.words), 0),
                func.coalesce(func.sum(AcademicActivity.refs), 0),
                func.count(AcademicActivity.id),
            ).where(*conditions)
        )
    ).one()
    return _summary(row[0], row[1], row[2], row[3])


async def _library_stats(db: AsyncSession, tenant_id: Any, user_id: int) -> LibraryStatsOut:
    rows = (
        await db.execute(
            select(AcademicReference.status, func.count(AcademicReference.id))
            .where(
                AcademicReference.tenant_id == tenant_id,
                AcademicReference.user_id == user_id,
            )
            .group_by(AcademicReference.status)
        )
    ).all()
    counts = {str(status): int(count) for status, count in rows}
    return LibraryStatsOut(
        total=sum(counts.values()),
        to_read=counts.get("to_read", 0),
        reading=counts.get("reading", 0),
        read=counts.get("read", 0),
        cited=counts.get("cited", 0),
    )


async def _task_stats(db: AsyncSession, tenant_id: Any, user_id: int) -> TaskStatsOut:
    rows = (
        await db.execute(
            select(AcademicTask.status, func.count(AcademicTask.id))
            .where(
                AcademicTask.tenant_id == tenant_id,
                AcademicTask.user_id == user_id,
            )
            .group_by(AcademicTask.status)
        )
    ).all()
    counts = {str(status): int(count) for status, count in rows}
    today = date.today()
    overdue = (
        await db.execute(
            select(func.count(AcademicTask.id)).where(
                AcademicTask.tenant_id == tenant_id,
                AcademicTask.user_id == user_id,
                AcademicTask.status != "done",
                AcademicTask.due_date.is_not(None),
                AcademicTask.due_date < today,
            )
        )
    ).scalar_one()
    return TaskStatsOut(
        todo=counts.get("todo", 0),
        doing=counts.get("doing", 0),
        done=counts.get("done", 0),
        overdue=int(overdue or 0),
    )


def _task_order() -> Any:
    return (
        case((AcademicTask.status == "done", 1), else_=0),
        AcademicTask.due_date.is_(None),
        AcademicTask.due_date.asc(),
        case(
            (AcademicTask.priority == "high", 0),
            (AcademicTask.priority == "medium", 1),
            else_=2,
        ),
        AcademicTask.id.desc(),
    )


# ---------------------------------------------------------------------------
# 总览
# ---------------------------------------------------------------------------


@router.get("/overview", response_model=OverviewOut)
async def get_overview(
    month: Annotated[str | None, Query(pattern=r"^\d{4}-(0[1-9]|1[0-2])$")] = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> OverviewOut:
    tenant_id = require_tenant_id()
    user_id = current_user.id
    if month is None:
        month = date.today().strftime("%Y-%m")
    month_start, next_month = _month_bounds(month)
    scope = (
        AcademicActivity.tenant_id == tenant_id,
        AcademicActivity.user_id == user_id,
    )
    month_scope = (*scope, AcademicActivity.date >= month_start, AcademicActivity.date < next_month)

    totals = await _activity_summary(db, *scope)
    monthly = await _activity_summary(db, *month_scope)

    trend_months: list[str] = []
    anchor_year, anchor_month = int(month[:4]), int(month[5:7])
    for delta in range(-5, 1):
        y, m = _shift_month(anchor_year, anchor_month, delta)
        trend_months.append(f"{y:04d}-{m:02d}")
    trend_start, _ = _month_bounds(trend_months[0])
    trend_rows = (
        await db.execute(
            select(
                AcademicActivity.date,
                AcademicActivity.minutes,
                AcademicActivity.words,
                AcademicActivity.refs,
            ).where(
                *scope, AcademicActivity.date >= trend_start, AcademicActivity.date < next_month
            )
        )
    ).all()
    buckets = {m: [0, 0, 0, 0] for m in trend_months}
    for row_date, minutes, words, refs in trend_rows:
        key = row_date.strftime("%Y-%m")
        if key not in buckets:
            continue
        bucket = buckets[key]
        bucket[0] += int(minutes or 0)
        bucket[1] += int(words or 0)
        bucket[2] += int(refs or 0)
        bucket[3] += 1
    trend = [
        TrendPointOut(
            month=key,
            minutes=vals[0],
            words=vals[1],
            refs=vals[2],
            count=vals[3],
        )
        for key, vals in buckets.items()
    ]

    kind_rows = (
        await db.execute(
            select(
                AcademicActivity.kind,
                func.coalesce(func.sum(AcademicActivity.minutes), 0),
                func.coalesce(func.sum(AcademicActivity.words), 0),
                func.count(AcademicActivity.id),
            )
            .where(*month_scope)
            .group_by(AcademicActivity.kind)
            .order_by(
                func.coalesce(func.sum(AcademicActivity.minutes), 0).desc(),
                func.count(AcademicActivity.id).desc(),
            )
            .limit(8)
        )
    ).all()
    total_minutes = monthly.minutes
    kinds = [
        KindSliceOut(
            kind=str(kind or "其他"),
            minutes=int(minutes or 0),
            words=int(words or 0),
            count=int(count or 0),
            share=round(int(minutes or 0) / total_minutes * 100, 1) if total_minutes > 0 else 0.0,
        )
        for kind, minutes, words, count in kind_rows
    ]

    project_rows = (
        (
            await db.execute(
                select(AcademicProject)
                .where(
                    AcademicProject.tenant_id == tenant_id,
                    AcademicProject.user_id == user_id,
                    AcademicProject.stage.in_(ACTIVE_STAGES),
                )
                .order_by(AcademicProject.updated_at.desc(), AcademicProject.id.desc())
                .limit(4)
            )
        )
        .scalars()
        .all()
    )

    task_rows = (
        (
            await db.execute(
                select(AcademicTask)
                .where(
                    AcademicTask.tenant_id == tenant_id,
                    AcademicTask.user_id == user_id,
                    AcademicTask.status != "done",
                )
                .order_by(*_task_order())
                .limit(5)
            )
        )
        .scalars()
        .all()
    )

    recent_rows = (
        (
            await db.execute(
                select(AcademicActivity)
                .where(*scope)
                .order_by(AcademicActivity.date.desc(), AcademicActivity.id.desc())
                .limit(8)
            )
        )
        .scalars()
        .all()
    )

    today = date.today()
    date_rows = (
        (
            await db.execute(
                select(AcademicActivity.date)
                .where(*scope)
                .distinct()
                .order_by(AcademicActivity.date.desc())
                .limit(400)
            )
        )
        .scalars()
        .all()
    )
    active_dates = set(date_rows)
    cursor: date | None = None
    if today in active_dates:
        cursor = today
    elif today - timedelta(days=1) in active_dates:
        cursor = today - timedelta(days=1)
    streak = 0
    while cursor is not None and cursor in active_dates:
        streak += 1
        cursor -= timedelta(days=1)

    week_start = today - timedelta(days=6)
    week_row = (
        await db.execute(
            select(
                func.coalesce(func.sum(AcademicActivity.minutes), 0),
                func.coalesce(func.sum(AcademicActivity.words), 0),
                func.count(AcademicActivity.id),
            ).where(*scope, AcademicActivity.date >= week_start, AcademicActivity.date <= today)
        )
    ).one()
    week_active_days = (
        await db.execute(
            select(func.count(func.distinct(AcademicActivity.date))).where(
                *scope, AcademicActivity.date >= week_start, AcademicActivity.date <= today
            )
        )
    ).scalar_one()

    return OverviewOut(
        month=month,
        totals=totals,
        monthly=monthly,
        trend=trend,
        kinds=kinds,
        projects=[_project_out(row) for row in project_rows],
        tasks=[_task_out(row) for row in task_rows],
        recent=[_activity_out(row) for row in recent_rows],
        library=await _library_stats(db, tenant_id, user_id),
        task_stats=await _task_stats(db, tenant_id, user_id),
        rhythm=RhythmOut(
            streak_days=streak,
            week_minutes=int(week_row[0] or 0),
            week_words=int(week_row[1] or 0),
            week_count=int(week_row[2] or 0),
            active_days=int(week_active_days or 0),
        ),
    )


# ---------------------------------------------------------------------------
# 研究记录
# ---------------------------------------------------------------------------


@router.get("/activities", response_model=ActivityListOut)
async def list_activities(
    month: Annotated[str | None, Query(pattern=r"^\d{4}-(0[1-9]|1[0-2])$")] = None,
    project_id: Annotated[int | None, Query(ge=1)] = None,
    kind: Annotated[str | None, Query(max_length=20)] = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ActivityListOut:
    tenant_id = require_tenant_id()
    conditions = [
        AcademicActivity.tenant_id == tenant_id,
        AcademicActivity.user_id == current_user.id,
    ]
    if month:
        start, end = _month_bounds(month)
        conditions.extend([AcademicActivity.date >= start, AcademicActivity.date < end])
    if project_id is not None:
        conditions.append(AcademicActivity.project_id == project_id)
    if kind:
        conditions.append(AcademicActivity.kind == kind)

    summary = await _activity_summary(db, *conditions)
    rows = (
        (
            await db.execute(
                select(AcademicActivity)
                .where(*conditions)
                .order_by(AcademicActivity.date.desc(), AcademicActivity.id.desc())
                .limit(500)
            )
        )
        .scalars()
        .all()
    )
    return ActivityListOut(
        items=[_activity_out(row) for row in rows],
        total=summary.count,
        summary=summary,
    )


@router.post("/activities", response_model=ActivityOut, status_code=status.HTTP_201_CREATED)
async def create_activity(
    payload: ActivityIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ActivityOut:
    tenant_id = require_tenant_id()
    await _ensure_project(db, tenant_id, current_user.id, payload.project_id)
    row = AcademicActivity(
        tenant_id=tenant_id,
        user_id=current_user.id,
        project_id=payload.project_id,
        date=payload.date,
        title=payload.title,
        kind=payload.kind,
        minutes=payload.minutes,
        words=payload.words,
        refs=payload.refs,
        note=payload.note,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return _activity_out(row)


@router.put("/activities/{activity_id}", response_model=ActivityOut)
async def update_activity(
    activity_id: int,
    payload: ActivityIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ActivityOut:
    tenant_id = require_tenant_id()
    row = await _get_owned(
        db, AcademicActivity, tenant_id, current_user.id, activity_id, "研究记录不存在"
    )
    await _ensure_project(db, tenant_id, current_user.id, payload.project_id)
    row.project_id = payload.project_id
    row.date = payload.date
    row.title = payload.title
    row.kind = payload.kind
    row.minutes = payload.minutes
    row.words = payload.words
    row.refs = payload.refs
    row.note = payload.note
    await db.commit()
    await db.refresh(row)
    return _activity_out(row)


@router.delete("/activities/{activity_id}")
async def delete_activity(
    activity_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    tenant_id = require_tenant_id()
    row = await _get_owned(
        db, AcademicActivity, tenant_id, current_user.id, activity_id, "研究记录不存在"
    )
    await db.delete(row)
    await db.commit()
    return {"ok": True}


# ---------------------------------------------------------------------------
# 研究项目
# ---------------------------------------------------------------------------


@router.get("/projects", response_model=ProjectListOut)
async def list_projects(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectListOut:
    tenant_id = require_tenant_id()
    rows = (
        (
            await db.execute(
                select(AcademicProject)
                .where(
                    AcademicProject.tenant_id == tenant_id,
                    AcademicProject.user_id == current_user.id,
                )
                .order_by(AcademicProject.updated_at.desc(), AcademicProject.id.desc())
                .limit(200)
            )
        )
        .scalars()
        .all()
    )
    return ProjectListOut(items=[_project_out(row) for row in rows], total=len(rows))


@router.post("/projects", response_model=ProjectOut, status_code=status.HTTP_201_CREATED)
async def create_project(
    payload: ProjectIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectOut:
    tenant_id = require_tenant_id()
    row = AcademicProject(
        tenant_id=tenant_id,
        user_id=current_user.id,
        title=payload.title,
        field=payload.field,
        kind=payload.kind,
        stage=payload.stage,
        progress=payload.progress,
        due_date=payload.due_date,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return _project_out(row)


@router.put("/projects/{project_id}", response_model=ProjectOut)
async def update_project(
    project_id: int,
    payload: ProjectIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectOut:
    tenant_id = require_tenant_id()
    row = await _get_owned(
        db, AcademicProject, tenant_id, current_user.id, project_id, "项目不存在"
    )
    row.title = payload.title
    row.field = payload.field
    row.kind = payload.kind
    row.stage = payload.stage
    row.progress = payload.progress
    row.due_date = payload.due_date
    await db.commit()
    await db.refresh(row)
    return _project_out(row)


@router.delete("/projects/{project_id}")
async def delete_project(
    project_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    tenant_id = require_tenant_id()
    row = await _get_owned(
        db, AcademicProject, tenant_id, current_user.id, project_id, "项目不存在"
    )
    for model in (AcademicActivity, AcademicTask, AcademicReference):
        await db.execute(
            update(model)
            .where(
                model.tenant_id == tenant_id,
                model.user_id == current_user.id,
                model.project_id == project_id,
            )
            .values(project_id=None)
        )
    await db.delete(row)
    await db.commit()
    return {"ok": True}


# ---------------------------------------------------------------------------
# 学术待办
# ---------------------------------------------------------------------------


@router.get("/tasks", response_model=TaskListOut)
async def list_tasks(
    status_filter: Annotated[str, Query(alias="status", pattern="^(all|open|done)$")] = "all",
    project_id: Annotated[int | None, Query(ge=1)] = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TaskListOut:
    tenant_id = require_tenant_id()
    conditions = [
        AcademicTask.tenant_id == tenant_id,
        AcademicTask.user_id == current_user.id,
    ]
    if status_filter == "open":
        conditions.append(AcademicTask.status != "done")
    elif status_filter == "done":
        conditions.append(AcademicTask.status == "done")
    if project_id is not None:
        conditions.append(AcademicTask.project_id == project_id)
    rows = (
        (
            await db.execute(
                select(AcademicTask).where(*conditions).order_by(*_task_order()).limit(500)
            )
        )
        .scalars()
        .all()
    )
    return TaskListOut(
        items=[_task_out(row) for row in rows],
        total=len(rows),
        stats=await _task_stats(db, tenant_id, current_user.id),
    )


@router.post("/tasks", response_model=TaskOut, status_code=status.HTTP_201_CREATED)
async def create_task(
    payload: TaskIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TaskOut:
    tenant_id = require_tenant_id()
    await _ensure_project(db, tenant_id, current_user.id, payload.project_id)
    row = AcademicTask(
        tenant_id=tenant_id,
        user_id=current_user.id,
        project_id=payload.project_id,
        title=payload.title,
        kind=payload.kind,
        due_date=payload.due_date,
        priority=payload.priority,
        status=payload.status,
        note=payload.note,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return _task_out(row)


@router.put("/tasks/{task_id}", response_model=TaskOut)
async def update_task(
    task_id: int,
    payload: TaskIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TaskOut:
    tenant_id = require_tenant_id()
    row = await _get_owned(db, AcademicTask, tenant_id, current_user.id, task_id, "待办不存在")
    await _ensure_project(db, tenant_id, current_user.id, payload.project_id)
    row.project_id = payload.project_id
    row.title = payload.title
    row.kind = payload.kind
    row.due_date = payload.due_date
    row.priority = payload.priority
    row.status = payload.status
    row.note = payload.note
    await db.commit()
    await db.refresh(row)
    return _task_out(row)


@router.delete("/tasks/{task_id}")
async def delete_task(
    task_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    tenant_id = require_tenant_id()
    row = await _get_owned(db, AcademicTask, tenant_id, current_user.id, task_id, "待办不存在")
    await db.delete(row)
    await db.commit()
    return {"ok": True}


# ---------------------------------------------------------------------------
# 文献库
# ---------------------------------------------------------------------------


@router.get("/references", response_model=ReferenceListOut)
async def list_references(
    status_filter: Annotated[str | None, Query(alias="status", max_length=16)] = None,
    q: Annotated[str | None, Query(max_length=80)] = None,
    project_id: Annotated[int | None, Query(ge=1)] = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReferenceListOut:
    tenant_id = require_tenant_id()
    conditions = [
        AcademicReference.tenant_id == tenant_id,
        AcademicReference.user_id == current_user.id,
    ]
    if status_filter:
        if status_filter not in REFERENCE_STATUSES:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="文献状态不在可选范围内"
            )
        conditions.append(AcademicReference.status == status_filter)
    if project_id is not None:
        conditions.append(AcademicReference.project_id == project_id)
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        conditions.append(
            AcademicReference.title.ilike(pattern)
            | AcademicReference.authors.ilike(pattern)
            | AcademicReference.venue.ilike(pattern)
            | AcademicReference.tags.ilike(pattern)
        )
    rows = (
        (
            await db.execute(
                select(AcademicReference)
                .where(*conditions)
                .order_by(AcademicReference.updated_at.desc(), AcademicReference.id.desc())
                .limit(500)
            )
        )
        .scalars()
        .all()
    )
    return ReferenceListOut(
        items=[_ref_out(row) for row in rows],
        total=len(rows),
        stats=await _library_stats(db, tenant_id, current_user.id),
    )


@router.post("/references", response_model=ReferenceOut, status_code=status.HTTP_201_CREATED)
async def create_reference(
    payload: ReferenceIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReferenceOut:
    tenant_id = require_tenant_id()
    await _ensure_project(db, tenant_id, current_user.id, payload.project_id)
    row = AcademicReference(
        tenant_id=tenant_id,
        user_id=current_user.id,
        project_id=payload.project_id,
        title=payload.title,
        authors=payload.authors,
        venue=payload.venue,
        year=payload.year,
        doi=payload.doi,
        url=payload.url,
        status=payload.status,
        rating=payload.rating,
        notes=payload.notes,
        tags=payload.tags,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return _ref_out(row)


@router.put("/references/{reference_id}", response_model=ReferenceOut)
async def update_reference(
    reference_id: int,
    payload: ReferenceIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReferenceOut:
    tenant_id = require_tenant_id()
    row = await _get_owned(
        db, AcademicReference, tenant_id, current_user.id, reference_id, "文献不存在"
    )
    await _ensure_project(db, tenant_id, current_user.id, payload.project_id)
    row.project_id = payload.project_id
    row.title = payload.title
    row.authors = payload.authors
    row.venue = payload.venue
    row.year = payload.year
    row.doi = payload.doi
    row.url = payload.url
    row.status = payload.status
    row.rating = payload.rating
    row.notes = payload.notes
    row.tags = payload.tags
    await db.commit()
    await db.refresh(row)
    return _ref_out(row)


@router.delete("/references/{reference_id}")
async def delete_reference(
    reference_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    tenant_id = require_tenant_id()
    row = await _get_owned(
        db, AcademicReference, tenant_id, current_user.id, reference_id, "文献不存在"
    )
    await db.delete(row)
    await db.commit()
    return {"ok": True}


# ---------------------------------------------------------------------------
# 学术工具：引用格式
# ---------------------------------------------------------------------------


@router.post("/tools/citation", response_model=CitationOut)
async def citation_tool(
    payload: CitationIn,
    current_user: User = Depends(get_current_user),
) -> CitationOut:
    del current_user  # 工具是纯函数，但接口要求登录后使用，避免匿名刷取。
    citation = format_citation(
        payload.style,
        title=payload.title,
        authors=payload.authors,
        venue=payload.venue,
        year=payload.year,
        doi=payload.doi,
        url=payload.url,
    )
    return CitationOut(
        style=payload.style,
        style_label=STYLE_LABELS[payload.style],
        citation=citation,
    )


# ---------------------------------------------------------------------------
# 完整智能体：Rubbish 登录态 → 子应用本地令牌
# ---------------------------------------------------------------------------


class AgentTokenOut(BaseModel):
    token: str
    user: dict[str, Any]


@router.post("/agent-token", response_model=AgentTokenOut)
async def agent_token(
    current_user: User = Depends(get_current_user),
) -> AgentTokenOut:
    """为当前 Rubbish 用户换取隔离的智能体会话令牌（不暴露给匿名用户）。"""
    from app.core.academic_agent_bridge import ensure_agent_token

    try:
        data = await ensure_agent_token(current_user)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from None
    return AgentTokenOut(**data)
