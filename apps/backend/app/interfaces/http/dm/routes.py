"""一对一私信 API：会话列表、对话内容、发送。

仅登录用户可用；只能看到自己参与的对话。私信正文走文本机审。
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import and_, desc, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_tenant_id
from app.core.db import get_db
from app.core.logging import get_logger
from app.core.moderation import rejection_detail
from app.core.site_links import site_base_url
from app.core.time import utcnow
from app.domain.dm.models import DirectMessage
from app.models import User

router = APIRouter(prefix="/dm", tags=["dm"])
logger = get_logger("rubbish.dm")

MAX_LEN = 1000


class Brief(BaseModel):
    id: int
    username: str
    display_name: str | None = None
    avatar_url: str | None = None


class ThreadOut(BaseModel):
    peer: Brief
    last_body: str
    last_at: datetime
    last_mine: bool
    unread: int


class MessageOut(BaseModel):
    id: int
    body: str
    mine: bool
    read: bool
    created_at: datetime


class SendIn(BaseModel):
    body: str = Field(min_length=1, max_length=2000)


def _brief(u: User) -> Brief:
    return Brief(id=u.id, username=u.username, display_name=u.display_name, avatar_url=u.avatar_url)


async def _peer(db: AsyncSession, tenant_id: Any, username: str) -> User:
    peer = (
        await db.execute(
            select(User).where(
                User.tenant_id == tenant_id,
                User.username == username,
                User.deleted_at.is_(None),
                User.is_active.is_(True),
            )
        )
    ).scalar_one_or_none()
    if peer is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="用户不存在")
    return peer


@router.get("/threads", response_model=list[ThreadOut])
async def list_threads(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ThreadOut]:
    tenant_id = require_tenant_id()
    uid = current_user.id
    visible = and_(
        DirectMessage.tenant_id == tenant_id,
        or_(
            and_(DirectMessage.sender_id == uid, DirectMessage.sender_deleted_at.is_(None)),
            and_(DirectMessage.recipient_id == uid, DirectMessage.recipient_deleted_at.is_(None)),
        ),
    )
    rows = list(
        (
            await db.execute(
                select(DirectMessage)
                .where(visible)
                .order_by(desc(DirectMessage.created_at))
                .limit(1000)
            )
        )
        .scalars()
        .all()
    )
    seen: dict[int, dict[str, Any]] = {}
    for m in rows:
        other = m.recipient_id if m.sender_id == uid else m.sender_id
        if other not in seen:
            seen[other] = {"last": m, "unread": 0}
        if m.recipient_id == uid and m.read_at is None:
            seen[other]["unread"] += 1
    if not seen:
        return []
    peers = {
        u.id: u
        for u in (
            await db.execute(
                select(User).where(User.tenant_id == tenant_id, User.id.in_(list(seen.keys())))
            )
        )
        .scalars()
        .all()
    }
    out: list[ThreadOut] = []
    for other_id, info in seen.items():
        peer = peers.get(other_id)
        if peer is None:
            continue
        last_msg: DirectMessage = info["last"]
        out.append(
            ThreadOut(
                peer=_brief(peer),
                last_body=last_msg.body[:80],
                last_at=last_msg.created_at,
                last_mine=last_msg.sender_id == uid,
                unread=int(info["unread"]),
            )
        )
    return out


@router.get("/with/{username}", response_model=list[MessageOut])
async def get_thread(
    username: str,
    limit: int = Query(default=100, ge=1, le=300),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[MessageOut]:
    tenant_id = require_tenant_id()
    peer = await _peer(db, tenant_id, username)
    uid = current_user.id
    rows = list(
        (
            await db.execute(
                select(DirectMessage)
                .where(
                    DirectMessage.tenant_id == tenant_id,
                    or_(
                        and_(
                            DirectMessage.sender_id == uid,
                            DirectMessage.recipient_id == peer.id,
                            DirectMessage.sender_deleted_at.is_(None),
                        ),
                        and_(
                            DirectMessage.sender_id == peer.id,
                            DirectMessage.recipient_id == uid,
                            DirectMessage.recipient_deleted_at.is_(None),
                        ),
                    ),
                )
                .order_by(desc(DirectMessage.created_at))
                .limit(limit)
            )
        )
        .scalars()
        .all()
    )
    rows.reverse()
    unread_ids = [m.id for m in rows if m.recipient_id == uid and m.read_at is None]
    if unread_ids:
        await db.execute(
            update(DirectMessage).where(DirectMessage.id.in_(unread_ids)).values(read_at=utcnow())
        )
        await db.commit()
    return [
        MessageOut(
            id=m.id,
            body=m.body,
            mine=m.sender_id == uid,
            read=m.read_at is not None,
            created_at=m.created_at,
        )
        for m in rows
    ]


@router.post("/with/{username}", response_model=MessageOut, status_code=status.HTTP_201_CREATED)
async def send_message(
    username: str,
    payload: SendIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MessageOut:
    tenant_id = require_tenant_id()
    from app.domain.community_ops.service import assert_can_post

    await assert_can_post(db, tenant_id, current_user.id)
    peer = await _peer(db, tenant_id, username)
    if peer.id == current_user.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="不能给自己发私信")
    body = payload.body.strip()
    if not body:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="写点内容再发"
        )
    if len(body) > MAX_LEN:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=f"私信最多 {MAX_LEN} 字"
        )
    blocked = rejection_detail(body)
    if blocked is not None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=blocked)
    message = DirectMessage(
        tenant_id=tenant_id,
        sender_id=current_user.id,
        recipient_id=peer.id,
        body=body,
        created_at=utcnow(),
    )
    db.add(message)
    await db.flush()
    # 通知与邮件是可降级的副作用；放进 SAVEPOINT，避免其中任一写库失败
    # 把外层事务拖入 aborted 状态，导致私信本身也发不出去。
    try:
        from app.domain.notifications import services as notifications

        async with db.begin_nested():
            await notifications.create(
                db,
                tenant_id=tenant_id,
                user_id=peer.id,
                type_="dm.message",
                title=f"{current_user.display_name or current_user.username} 给你发来一条私信",
                body=body[:120],
                related_type="dm",
                # 私信页按用户名定位对话；数字 id 只在旧通知里出现，前端会退到私信列表。
                related_id=current_user.username,
            )
            if peer.email:
                await notifications.record_email_digest(
                    db,
                    tenant_id=tenant_id,
                    user_id=peer.id,
                    event_type="dm.message",
                    recipient_email=peer.email,
                    subject="科情六处新私信",
                    text=f"{current_user.display_name or current_user.username} 给你发来一条私信：\n\n{body[:500]}\n\n登录 {site_base_url()}/messages?tab=dm 查看。",
                )
    except Exception as exc:
        logger.warning("dm_notification_failed", error=str(exc))
    await db.commit()
    await db.refresh(message)
    return MessageOut(
        id=message.id, body=message.body, mine=True, read=False, created_at=message.created_at
    )
