"""短动态（想法）API：发布、时间流、赞同、评论。

- 读公开，写需登录；每条 ≤200 字，最多 3 张图；不提供转发。
- 内容进同一套文本机审（rejection_detail）。
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import desc, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_current_user_optional, require_tenant_id
from app.core.db import get_db
from app.core.moderation import rejection_detail
from app.core.time import utcnow
from app.domain.thoughts.models import Thought, ThoughtLike, ThoughtReply
from app.models import User

router = APIRouter(prefix="/thoughts", tags=["thoughts"])

MAX_LEN = 200
MAX_IMAGES = 3
DAILY_LIMIT = 10


class AuthorOut(BaseModel):
    id: int
    username: str
    display_name: str | None = None
    avatar_url: str | None = None


class ThoughtOut(BaseModel):
    id: int
    body: str
    images: list[str] = Field(default_factory=list)
    like_count: int = 0
    reply_count: int = 0
    viewer_liked: bool = False
    mine: bool = False
    created_at: datetime
    author: AuthorOut


class ThoughtListOut(BaseModel):
    data: list[ThoughtOut]
    meta: dict[str, int]


class ThoughtCreate(BaseModel):
    body: str = Field(min_length=1, max_length=400)
    images: list[str] = Field(default_factory=list, max_length=MAX_IMAGES)

    @field_validator("images", mode="before")
    @classmethod
    def _clean_images(cls, value: object) -> list[str]:
        if not value:
            return []
        if not isinstance(value, list):
            raise ValueError("图片格式不正确")
        out: list[str] = []
        for item in value:
            if not isinstance(item, str):
                raise ValueError("图片格式不正确")
            url = item.strip()
            if not url:
                continue
            if not (
                url.startswith("/assets/")
                or url.startswith("/api/media/")
                or url.startswith("https://")
            ):
                raise ValueError("图片地址不合法")
            if len(url) > 400:
                raise ValueError("图片地址过长")
            out.append(url)
        if len(out) > MAX_IMAGES:
            raise ValueError(f"最多上传 {MAX_IMAGES} 张图片")
        return out


class ReplyOut(BaseModel):
    id: int
    body: str
    created_at: datetime
    mine: bool = False
    author: AuthorOut


class ReplyCreate(BaseModel):
    body: str = Field(min_length=1, max_length=500)


class LikeOut(BaseModel):
    active: bool
    like_count: int


async def _authors(db: AsyncSession, tenant_id: Any, ids: set[int]) -> dict[int, AuthorOut]:
    if not ids:
        return {}
    rows = (
        await db.execute(
            select(User.id, User.username, User.display_name, User.avatar_url).where(
                User.tenant_id == tenant_id, User.id.in_(ids)
            )
        )
    ).all()
    return {
        int(r.id): AuthorOut(
            id=int(r.id),
            username=str(r.username),
            display_name=r.display_name,
            avatar_url=r.avatar_url,
        )
        for r in rows
    }


def _out(
    t: Thought,
    author: AuthorOut,
    *,
    liked: bool = False,
    viewer_id: int | None = None,
) -> ThoughtOut:
    return ThoughtOut(
        id=t.id,
        body=t.body,
        images=list(t.images or []),
        like_count=int(t.like_count or 0),
        reply_count=int(t.reply_count or 0),
        viewer_liked=liked,
        mine=viewer_id is not None and t.author_id == viewer_id,
        created_at=t.created_at,
        author=author,
    )


@router.get("", response_model=ThoughtListOut)
@router.get("/", response_model=ThoughtListOut, include_in_schema=False)
async def list_thoughts(
    tab: Literal["latest", "hot"] = Query(default="latest"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=50),
    current_user: User | None = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
) -> ThoughtListOut:
    tenant_id = require_tenant_id()
    base = select(Thought).where(Thought.tenant_id == tenant_id, Thought.deleted_at.is_(None))
    if tab == "hot":
        base = base.order_by(
            desc(Thought.like_count * 3 + Thought.reply_count * 4), desc(Thought.created_at)
        )
    else:
        base = base.order_by(desc(Thought.created_at))
    total = int(
        (
            await db.execute(
                select(func.count(Thought.id)).where(
                    Thought.tenant_id == tenant_id, Thought.deleted_at.is_(None)
                )
            )
        ).scalar_one()
    )
    rows = list(
        (await db.execute(base.offset((page - 1) * page_size).limit(page_size))).scalars().all()
    )
    authors = await _authors(db, tenant_id, {t.author_id for t in rows})
    liked_ids: set[int] = set()
    if current_user is not None and rows:
        liked_ids = {
            int(x)
            for x in (
                await db.execute(
                    select(ThoughtLike.thought_id).where(
                        ThoughtLike.tenant_id == tenant_id,
                        ThoughtLike.user_id == current_user.id,
                        ThoughtLike.thought_id.in_([t.id for t in rows]),
                    )
                )
            ).scalars()
        }
    data = [
        _out(
            t,
            authors.get(
                t.author_id,
                AuthorOut(id=t.author_id, username="unknown", display_name="已注销用户"),
            ),
            liked=t.id in liked_ids,
            viewer_id=current_user.id if current_user else None,
        )
        for t in rows
    ]
    return ThoughtListOut(data=data, meta={"page": page, "page_size": page_size, "total": total})


@router.post("", response_model=ThoughtOut, status_code=status.HTTP_201_CREATED)
@router.post(
    "/", response_model=ThoughtOut, status_code=status.HTTP_201_CREATED, include_in_schema=False
)
async def create_thought(
    payload: ThoughtCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ThoughtOut:
    tenant_id = require_tenant_id()
    from app.domain.community_ops.service import assert_can_post

    await assert_can_post(db, tenant_id, current_user.id)
    body = payload.body.strip()
    if not body:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="写点什么再发"
        )
    if len(body) > MAX_LEN:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=f"短动态最多 {MAX_LEN} 字"
        )
    blocked = rejection_detail(body)
    if blocked is not None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=blocked)
    from app.domain.gamification.quota import enforce_daily_quota

    await enforce_daily_quota(db, current_user, "thought")
    thought = Thought(
        tenant_id=tenant_id,
        author_id=current_user.id,
        body=body,
        images=payload.images or None,
        created_at=utcnow(),
    )
    db.add(thought)
    await db.commit()
    await db.refresh(thought)
    author = await _authors(db, tenant_id, {current_user.id})
    return _out(
        thought,
        author.get(current_user.id, AuthorOut(id=current_user.id, username=current_user.username)),
        viewer_id=current_user.id,
    )


@router.patch("/{thought_id}", response_model=ThoughtOut)
async def update_thought(
    thought_id: int,
    payload: ThoughtCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ThoughtOut:
    """作者（或管理员）修改自己的想法正文/配图，不新建一条。"""
    tenant_id = require_tenant_id()
    thought = (
        await db.execute(
            select(Thought).where(
                Thought.id == thought_id,
                Thought.tenant_id == tenant_id,
                Thought.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if thought is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="想法不存在")
    if thought.author_id != current_user.id and not current_user.is_admin:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="只能修改自己的想法")
    body = payload.body.strip()
    if not body:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="写点什么再发"
        )
    if len(body) > MAX_LEN:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=f"短动态最多 {MAX_LEN} 字"
        )
    blocked = rejection_detail(body)
    if blocked is not None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=blocked)
    thought.body = body
    thought.images = payload.images or None
    thought.updated_at = utcnow()
    await db.commit()
    await db.refresh(thought)
    author = (
        await db.execute(select(User).where(User.id == thought.author_id))
    ).scalar_one_or_none()
    return _out(
        thought,
        (
            AuthorOut(
                id=author.id,
                username=author.username,
                display_name=author.display_name,
                avatar_url=author.avatar_url,
            )
            if author is not None
            else AuthorOut(id=thought.author_id, username="")
        ),
        viewer_id=current_user.id,
    )


@router.delete("/{thought_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_thought(
    thought_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    tenant_id = require_tenant_id()
    thought = (
        await db.execute(
            select(Thought).where(
                Thought.id == thought_id,
                Thought.tenant_id == tenant_id,
                Thought.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if thought is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="想法不存在")
    if thought.author_id != current_user.id and not current_user.is_admin:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="只能删除自己的想法")
    thought.deleted_at = utcnow()
    await db.commit()


@router.post("/{thought_id}/like", response_model=LikeOut)
async def toggle_like(
    thought_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> LikeOut:
    tenant_id = require_tenant_id()
    thought = (
        await db.execute(
            select(Thought)
            .where(
                Thought.id == thought_id,
                Thought.tenant_id == tenant_id,
                Thought.deleted_at.is_(None),
            )
            .with_for_update()
        )
    ).scalar_one_or_none()
    if thought is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="想法不存在")
    existing = (
        await db.execute(
            select(ThoughtLike).where(
                ThoughtLike.tenant_id == tenant_id,
                ThoughtLike.thought_id == thought_id,
                ThoughtLike.user_id == current_user.id,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        await db.delete(existing)
        thought.like_count = max(0, int(thought.like_count or 0) - 1)
        active = False
    else:
        db.add(ThoughtLike(tenant_id=tenant_id, thought_id=thought_id, user_id=current_user.id))
        thought.like_count = int(thought.like_count or 0) + 1
        active = True
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        thought = (await db.execute(select(Thought).where(Thought.id == thought_id))).scalar_one()
        active = True
    await db.refresh(thought)
    return LikeOut(active=active, like_count=int(thought.like_count or 0))


@router.get("/{thought_id}/replies", response_model=list[ReplyOut])
async def list_replies(
    thought_id: int,
    limit: int = Query(default=100, ge=1, le=200),
    current_user: User | None = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
) -> list[ReplyOut]:
    tenant_id = require_tenant_id()
    exists = (
        await db.execute(
            select(Thought.id).where(
                Thought.id == thought_id,
                Thought.tenant_id == tenant_id,
                Thought.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if exists is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="想法不存在")
    rows = list(
        (
            await db.execute(
                select(ThoughtReply)
                .where(
                    ThoughtReply.tenant_id == tenant_id,
                    ThoughtReply.thought_id == thought_id,
                    ThoughtReply.deleted_at.is_(None),
                )
                .order_by(ThoughtReply.created_at.asc())
                .limit(limit)
            )
        )
        .scalars()
        .all()
    )
    authors = await _authors(db, tenant_id, {r.author_id for r in rows})
    return [
        ReplyOut(
            id=r.id,
            body=r.body,
            created_at=r.created_at,
            mine=current_user is not None and r.author_id == current_user.id,
            author=authors.get(
                r.author_id,
                AuthorOut(id=r.author_id, username="unknown", display_name="已注销用户"),
            ),
        )
        for r in rows
    ]


@router.post("/{thought_id}/replies", response_model=ReplyOut, status_code=status.HTTP_201_CREATED)
async def create_reply(
    thought_id: int,
    payload: ReplyCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReplyOut:
    tenant_id = require_tenant_id()
    from app.domain.community_ops.service import assert_can_post

    await assert_can_post(db, tenant_id, current_user.id)
    body = payload.body.strip()
    if not body:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="写点什么再评论"
        )
    blocked = rejection_detail(body)
    if blocked is not None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=blocked)
    thought = (
        await db.execute(
            select(Thought)
            .where(
                Thought.id == thought_id,
                Thought.tenant_id == tenant_id,
                Thought.deleted_at.is_(None),
            )
            .with_for_update()
        )
    ).scalar_one_or_none()
    if thought is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="想法不存在")
    reply = ThoughtReply(
        tenant_id=tenant_id, thought_id=thought_id, author_id=current_user.id, body=body
    )
    db.add(reply)
    thought.reply_count = int(thought.reply_count or 0) + 1
    await db.commit()
    await db.refresh(reply)
    return ReplyOut(
        id=reply.id,
        body=reply.body,
        created_at=reply.created_at,
        mine=True,
        author=AuthorOut(
            id=current_user.id,
            username=current_user.username,
            display_name=current_user.display_name,
            avatar_url=current_user.avatar_url,
        ),
    )


@router.delete("/{thought_id}/replies/{reply_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_reply(
    thought_id: int,
    reply_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    tenant_id = require_tenant_id()
    reply = (
        await db.execute(
            select(ThoughtReply).where(
                ThoughtReply.id == reply_id,
                ThoughtReply.thought_id == thought_id,
                ThoughtReply.tenant_id == tenant_id,
                ThoughtReply.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if reply is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="评论不存在")
    thought = (
        await db.execute(select(Thought).where(Thought.id == thought_id))
    ).scalar_one_or_none()
    is_owner = thought is not None and thought.author_id == current_user.id
    if reply.author_id != current_user.id and not current_user.is_admin and not is_owner:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="不能删除别人的评论")
    reply.deleted_at = utcnow()
    if thought is not None:
        thought.reply_count = max(0, int(thought.reply_count or 0) - 1)
    await db.commit()
