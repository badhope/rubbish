"""圆桌专题 API：列表、详情、发起（站务直接发布，普通用户提交待审核）。"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_tenant_id
from app.core.db import get_db
from app.core.moderation import rejection_detail
from app.core.time import utcnow
from app.domain.forum.models import ForumTopic
from app.domain.roundtables.models import Roundtable, RoundtableQuestion
from app.models import User

router = APIRouter(prefix="/roundtables", tags=["roundtables"])


class RoundtableIn(BaseModel):
    title: str = Field(min_length=4, max_length=120)
    intro: str = Field(min_length=20, max_length=3000)
    question_ids: list[int] = Field(min_length=5, max_length=20)
    days: int = Field(default=7, ge=7, le=14)


class QuestionBrief(BaseModel):
    id: int
    title: str
    answer_count: int = 0
    accepted_reply_id: int | None = None


class RoundtableOut(BaseModel):
    id: int
    title: str
    intro: str
    status: str
    starts_at: datetime
    ends_at: datetime
    host_username: str | None = None
    host_name: str | None = None
    question_count: int = 0
    questions: list[QuestionBrief] = Field(default_factory=list)


def _is_active(r: Roundtable) -> bool:
    now = utcnow()
    starts = r.starts_at if r.starts_at.tzinfo else r.starts_at.replace(tzinfo=now.tzinfo)
    ends = r.ends_at if r.ends_at.tzinfo else r.ends_at.replace(tzinfo=now.tzinfo)
    return starts <= now <= ends


async def _detail(db: AsyncSession, tenant_id: Any, r: Roundtable) -> RoundtableOut:
    host = (await db.execute(select(User).where(User.id == r.host_id))).scalar_one_or_none()
    links = (
        await db.execute(
            select(RoundtableQuestion.question_id, RoundtableQuestion.sort_order)
            .where(RoundtableQuestion.roundtable_id == r.id)
            .order_by(RoundtableQuestion.sort_order, RoundtableQuestion.id)
        )
    ).all()
    ids = [int(x[0]) for x in links]
    topics = {}
    if ids:
        topics = {
            t.id: t
            for t in (
                await db.execute(
                    select(ForumTopic).where(
                        ForumTopic.id.in_(ids), ForumTopic.deleted_at.is_(None)
                    )
                )
            )
            .scalars()
            .all()
        }
    questions = [
        QuestionBrief(
            id=t.id,
            title=t.title,
            answer_count=int(t.answer_count or 0),
            accepted_reply_id=t.accepted_reply_id,
        )
        for qid in ids
        if (t := topics.get(qid)) is not None
    ]
    return RoundtableOut(
        id=r.id,
        title=r.title,
        intro=r.intro,
        status=r.status,
        starts_at=r.starts_at,
        ends_at=r.ends_at,
        host_username=host.username if host else None,
        host_name=(host.display_name or host.username) if host else None,
        question_count=len(questions),
        questions=questions,
    )


@router.get("", response_model=list[RoundtableOut])
@router.get("/", response_model=list[RoundtableOut], include_in_schema=False)
async def list_roundtables(
    include_finished: bool = False,
    db: AsyncSession = Depends(get_db),
) -> list[RoundtableOut]:
    tenant_id = require_tenant_id()
    rows = (
        (
            await db.execute(
                select(Roundtable)
                .where(Roundtable.tenant_id == tenant_id, Roundtable.status == "published")
                .order_by(Roundtable.starts_at.desc())
                .limit(50)
            )
        )
        .scalars()
        .all()
    )
    if not include_finished:
        rows = [r for r in rows if _is_active(r)]
    return [await _detail(db, tenant_id, r) for r in rows]


@router.get("/{roundtable_id}", response_model=RoundtableOut)
async def get_roundtable(roundtable_id: int, db: AsyncSession = Depends(get_db)) -> RoundtableOut:
    tenant_id = require_tenant_id()
    r = (
        await db.execute(
            select(Roundtable).where(
                Roundtable.id == roundtable_id,
                Roundtable.tenant_id == tenant_id,
                Roundtable.status == "published",
            )
        )
    ).scalar_one_or_none()
    if r is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="圆桌不存在")
    return await _detail(db, tenant_id, r)


@router.post("", response_model=RoundtableOut, status_code=status.HTTP_201_CREATED)
async def create_roundtable(
    payload: RoundtableIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> RoundtableOut:
    tenant_id = require_tenant_id()
    title = payload.title.strip()
    intro = payload.intro.strip()
    if len(title) < 4 or len(intro) < 20:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="标题至少 4 字，引子至少 20 字"
        )
    blocked = rejection_detail(f"{title}\n{intro}")
    if blocked is not None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=blocked)
    qids = list(dict.fromkeys(payload.question_ids))
    if len(qids) < 5 or len(qids) > 20:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="圆桌需要选 5～20 个问题"
        )
    valid_ids = set(
        (
            await db.execute(
                select(ForumTopic.id).where(
                    ForumTopic.tenant_id == tenant_id,
                    ForumTopic.id.in_(qids),
                    ForumTopic.kind == "question",
                    ForumTopic.deleted_at.is_(None),
                )
            )
        ).scalars()
    )
    if len(valid_ids) != len(qids):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="所选问题里有不存在或不是问题的条目",
        )
    now = utcnow()
    r = Roundtable(
        tenant_id=tenant_id,
        title=title,
        intro=intro,
        host_id=current_user.id,
        status="published" if current_user.is_admin else "pending",
        starts_at=now,
        ends_at=now + timedelta(days=payload.days),
        created_at=now,
    )
    db.add(r)
    await db.flush()
    for i, qid in enumerate(qids):
        db.add(
            RoundtableQuestion(
                tenant_id=tenant_id, roundtable_id=r.id, question_id=qid, sort_order=i
            )
        )
    await db.commit()
    await db.refresh(r)
    return await _detail(db, tenant_id, r)


@router.post("/{roundtable_id}/publish", response_model=RoundtableOut)
async def publish_roundtable(
    roundtable_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> RoundtableOut:
    if not current_user.is_admin:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="只有站务可以发布圆桌")
    tenant_id = require_tenant_id()
    r = (
        await db.execute(
            select(Roundtable).where(
                Roundtable.id == roundtable_id, Roundtable.tenant_id == tenant_id
            )
        )
    ).scalar_one_or_none()
    if r is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="圆桌不存在")
    r.status = "published"
    await db.commit()
    await db.refresh(r)
    return await _detail(db, tenant_id, r)
