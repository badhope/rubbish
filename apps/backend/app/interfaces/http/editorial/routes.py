"""优质内容：每日候选池 + 编辑/站务确认的「编辑精选」徽标。"""

from __future__ import annotations

from datetime import timedelta
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_editor, require_tenant_id
from app.core.db import get_db
from app.core.time import utcnow
from app.domain.editorial.models import EditorPick
from app.domain.forum.models import ForumReply, ForumTopic
from app.domain.submission.models import Submission
from app.domain.thoughts.models import Thought
from app.models import User

router = APIRouter(prefix="/editorial", tags=["editorial"])

PickType = Literal["answer", "thought", "topic", "work"]


class PickCreate(BaseModel):
    content_type: PickType
    content_id: int = Field(ge=1)
    note: str | None = Field(default=None, max_length=300)


class PickOut(BaseModel):
    id: int
    content_type: str
    content_id: int
    title: str
    excerpt: str
    url: str
    note: str | None = None
    author_name: str | None = None
    created_at: Any


class CandidateOut(BaseModel):
    content_type: str
    content_id: int
    title: str
    excerpt: str
    url: str
    author_name: str | None = None
    score: float
    metric: str
    already_picked: bool = False


async def _names(db: AsyncSession, ids: set[int]) -> dict[int, str]:
    if not ids:
        return {}
    rows = (
        await db.execute(select(User.id, User.username, User.display_name).where(User.id.in_(ids)))
    ).all()
    return {int(i): (display or username or f"用户{i}") for i, username, display in rows}


async def _resolve(
    db: AsyncSession, tenant_id: Any, content_type: str, content_id: int
) -> dict[str, Any]:
    if content_type == "answer":
        row = (
            await db.execute(
                select(ForumReply, ForumTopic)
                .join(ForumTopic, ForumTopic.id == ForumReply.topic_id)
                .where(
                    ForumReply.id == content_id,
                    ForumReply.tenant_id == tenant_id,
                    ForumReply.deleted_at.is_(None),
                )
            )
        ).first()
        if row is None:
            raise HTTPException(status_code=404, detail="回答不存在")
        reply, topic = row
        return {
            "author_id": reply.author_id,
            "title": topic.title[:200],
            "excerpt": (reply.body or "")[:200],
            "url": f"/qa/{topic.id}",
        }
    if content_type == "topic":
        topic = (
            await db.execute(
                select(ForumTopic).where(
                    ForumTopic.id == content_id,
                    ForumTopic.tenant_id == tenant_id,
                    ForumTopic.deleted_at.is_(None),
                )
            )
        ).scalar_one_or_none()
        if topic is None:
            raise HTTPException(status_code=404, detail="帖子不存在")
        return {
            "author_id": topic.author_id,
            "title": topic.title[:200],
            "excerpt": (topic.body or "")[:200],
            "url": f"/qa/{topic.id}" if topic.kind == "question" else f"/forum/{topic.id}",
        }
    if content_type == "thought":
        thought = (
            await db.execute(
                select(Thought).where(
                    Thought.id == content_id,
                    Thought.tenant_id == tenant_id,
                    Thought.deleted_at.is_(None),
                )
            )
        ).scalar_one_or_none()
        if thought is None:
            raise HTTPException(status_code=404, detail="想法不存在")
        return {
            "author_id": thought.author_id,
            "title": (thought.body or "")[:80],
            "excerpt": (thought.body or "")[:200],
            "url": "/thoughts",
        }
    sub = (
        await db.execute(
            select(Submission).where(Submission.id == content_id, Submission.tenant_id == tenant_id)
        )
    ).scalar_one_or_none()
    if sub is None:
        raise HTTPException(status_code=404, detail="作品不存在")
    return {
        "author_id": sub.submitted_by,
        "title": (sub.title or "")[:200],
        "excerpt": "",
        "url": f"/catalog/{sub.resource_id}" if sub.resource_id else "/catalog",
    }


@router.get("/picks", response_model=list[PickOut])
async def list_picks(
    limit: int = Query(default=12, ge=1, le=30),
    db: AsyncSession = Depends(get_db),
) -> list[PickOut]:
    tenant_id = require_tenant_id()
    rows = (
        (
            await db.execute(
                select(EditorPick)
                .where(EditorPick.tenant_id == tenant_id, EditorPick.revoked_at.is_(None))
                .order_by(desc(EditorPick.created_at))
                .limit(limit)
            )
        )
        .scalars()
        .all()
    )
    names = await _names(db, {int(r.author_id) for r in rows if r.author_id})
    return [
        PickOut(
            id=r.id,
            content_type=r.content_type,
            content_id=r.content_id,
            title=r.title,
            excerpt=r.excerpt,
            url=r.url,
            note=r.note,
            author_name=names.get(int(r.author_id)) if r.author_id else None,
            created_at=r.created_at,
        )
        for r in rows
    ]


@router.get("/candidates", response_model=list[CandidateOut])
async def list_candidates(
    content_type: PickType | None = None,
    limit: int = Query(default=20, ge=1, le=50),
    _editor: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> list[CandidateOut]:
    tenant_id = require_tenant_id()
    since = utcnow() - timedelta(hours=24)
    existing = {
        (r.content_type, r.content_id)
        for r in (
            await db.execute(
                select(EditorPick).where(
                    EditorPick.tenant_id == tenant_id, EditorPick.revoked_at.is_(None)
                )
            )
        )
        .scalars()
        .all()
    }
    out: list[CandidateOut] = []
    types = [content_type] if content_type else ["answer", "work", "thought", "topic"]
    if "answer" in types:
        rows = (
            await db.execute(
                select(ForumReply, ForumTopic)
                .join(ForumTopic, ForumTopic.id == ForumReply.topic_id)
                .where(
                    ForumReply.tenant_id == tenant_id,
                    ForumTopic.kind == "question",
                    ForumReply.parent_id.is_(None),
                    ForumReply.deleted_at.is_(None),
                    ForumReply.author_id.is_not(None),
                    ForumReply.created_at >= since,
                )
                .order_by(desc(ForumReply.created_at))
                .limit(limit * 2)
            )
        ).all()
        names = await _names(db, {int(r.author_id) for r, _ in rows if r.author_id})
        for reply, topic in rows:
            score = 3.0 + (3.0 if topic.accepted_reply_id == reply.id else 0.0)
            out.append(
                CandidateOut(
                    content_type="answer",
                    content_id=reply.id,
                    title=topic.title,
                    excerpt=(reply.body or "")[:200],
                    url=f"/qa/{topic.id}",
                    author_name=names.get(int(reply.author_id)) if reply.author_id else None,
                    score=score,
                    metric="新回答" + ("·已采纳" if topic.accepted_reply_id == reply.id else ""),
                    already_picked=("answer", reply.id) in existing,
                )
            )
    if "work" in types:
        subs = (
            (
                await db.execute(
                    select(Submission)
                    .where(
                        Submission.tenant_id == tenant_id,
                        Submission.status == "accepted",
                        Submission.resource_id.is_not(None),
                        Submission.submitted_by.is_not(None),
                        Submission.submitted_at >= since,
                    )
                    .order_by(desc(Submission.submitted_at))
                    .limit(limit)
                )
            )
            .scalars()
            .all()
        )
        names = await _names(db, {int(s.submitted_by) for s in subs if s.submitted_by})
        for sub in subs:
            out.append(
                CandidateOut(
                    content_type="work",
                    content_id=sub.id,
                    title=sub.title,
                    excerpt="",
                    url=f"/catalog/{sub.resource_id}",
                    author_name=names.get(int(sub.submitted_by)) if sub.submitted_by else None,
                    score=2.0,
                    metric="新通过作品",
                    already_picked=("work", sub.id) in existing,
                )
            )
    if "thought" in types:
        thoughts = (
            (
                await db.execute(
                    select(Thought)
                    .where(
                        Thought.tenant_id == tenant_id,
                        Thought.deleted_at.is_(None),
                        Thought.created_at >= since,
                    )
                    .order_by(desc(Thought.like_count * 3 + Thought.reply_count * 4))
                    .limit(limit)
                )
            )
            .scalars()
            .all()
        )
        names = await _names(db, {int(thought.author_id) for thought in thoughts})
        for thought in thoughts:
            out.append(
                CandidateOut(
                    content_type="thought",
                    content_id=thought.id,
                    title=(thought.body or "")[:80],
                    excerpt=(thought.body or "")[:200],
                    url="/thoughts",
                    author_name=names.get(int(thought.author_id)),
                    score=float((thought.like_count or 0) * 3 + (thought.reply_count or 0) * 4),
                    metric="赞×3 + 评论×4",
                    already_picked=("thought", thought.id) in existing,
                )
            )
    if "topic" in types:
        topics = (
            (
                await db.execute(
                    select(ForumTopic)
                    .where(
                        ForumTopic.tenant_id == tenant_id,
                        ForumTopic.kind == "discussion",
                        ForumTopic.deleted_at.is_(None),
                        ForumTopic.created_at >= since,
                    )
                    .order_by(desc(ForumTopic.reply_count * 4 + ForumTopic.view_count * 0.1))
                    .limit(limit)
                )
            )
            .scalars()
            .all()
        )
        names = await _names(db, {int(topic.author_id) for topic in topics if topic.author_id})
        for topic in topics:
            out.append(
                CandidateOut(
                    content_type="topic",
                    content_id=topic.id,
                    title=topic.title,
                    excerpt=(topic.body or "")[:200],
                    url=f"/forum/{topic.id}",
                    author_name=names.get(int(topic.author_id)) if topic.author_id else None,
                    score=float((topic.reply_count or 0) * 4 + (topic.view_count or 0) * 0.1),
                    metric="回复×4 + 浏览×0.1",
                    already_picked=("topic", topic.id) in existing,
                )
            )
    out.sort(key=lambda c: c.score, reverse=True)
    return out[:limit]


@router.post("/picks", response_model=PickOut, status_code=status.HTTP_201_CREATED)
async def create_pick(
    payload: PickCreate,
    editor: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> PickOut:
    from app.domain.gamification import service as gamification

    tenant_id = require_tenant_id()
    dup = (
        await db.execute(
            select(EditorPick).where(
                EditorPick.tenant_id == tenant_id,
                EditorPick.content_type == payload.content_type,
                EditorPick.content_id == payload.content_id,
                EditorPick.revoked_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if dup is not None:
        raise HTTPException(status_code=409, detail="这条内容已经是编辑精选")
    info = await _resolve(db, tenant_id, payload.content_type, payload.content_id)
    pick = EditorPick(
        tenant_id=tenant_id,
        content_type=payload.content_type,
        content_id=payload.content_id,
        author_id=info["author_id"],
        title=info["title"],
        excerpt=info["excerpt"],
        url=info["url"],
        note=payload.note,
        picked_by=editor.id,
        created_at=utcnow(),
    )
    db.add(pick)
    await db.flush()
    if info["author_id"]:
        author = (
            await db.execute(select(User).where(User.id == info["author_id"]))
        ).scalar_one_or_none()
        if author is not None:
            await gamification.award(
                db,
                author,
                "editorial.pick",
                ref_type=payload.content_type,
                ref_id=str(payload.content_id),
                note="编辑精选",
                commit=False,
            )
    await db.commit()
    await db.refresh(pick)
    name = await _names(db, {int(info["author_id"])} if info["author_id"] else set())
    return PickOut(
        id=pick.id,
        content_type=pick.content_type,
        content_id=pick.content_id,
        title=pick.title,
        excerpt=pick.excerpt,
        url=pick.url,
        note=pick.note,
        author_name=name.get(int(info["author_id"])) if info["author_id"] else None,
        created_at=pick.created_at,
    )


@router.delete("/picks/{pick_id}", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_pick(
    pick_id: int,
    editor: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> None:
    tenant_id = require_tenant_id()
    pick = (
        await db.execute(
            select(EditorPick).where(EditorPick.id == pick_id, EditorPick.tenant_id == tenant_id)
        )
    ).scalar_one_or_none()
    if pick is None:
        raise HTTPException(status_code=404, detail="精选记录不存在")
    if pick.revoked_at is None:
        pick.revoked_at = utcnow()
        pick.revoked_by = editor.id
        await db.commit()
