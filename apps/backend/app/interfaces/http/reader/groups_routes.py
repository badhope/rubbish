"""M3 阅读小组 / 共读列表：建组、加入、绑定作品与进度、组内讨论聚合。"""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import desc, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_current_user_optional, require_tenant_id
from app.core.db import get_db
from app.core.time import utcnow
from app.domain.catalog.models import Resource
from app.domain.catalog.visibility import is_public_resource
from app.domain.reader.models import (
    ReadingGroup,
    ReadingGroupMember,
    ReadingGroupPost,
    ReadingGroupWork,
)
from app.models import User

router = APIRouter(prefix="/reading-groups", tags=["reading-groups"])


class GroupCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=1000)
    visibility: str = Field(default="public", pattern="^(public|private)$")


class GroupWorkCreate(BaseModel):
    resource_id: int


class GroupWorkProgress(BaseModel):
    progress_percent: int = Field(ge=0, le=100)


class GroupPostCreate(BaseModel):
    body: str = Field(min_length=1, max_length=2000)


class GroupSummary(BaseModel):
    id: int
    name: str
    description: str
    visibility: str
    owner_id: int
    owner_name: str = ""
    member_count: int
    work_count: int
    is_member: bool
    created_at: datetime


class GroupWorkOut(BaseModel):
    id: int
    resource_id: int
    resource_title: str
    progress_percent: int
    added_by: int | None
    created_at: datetime


class GroupPostOut(BaseModel):
    id: int
    user_id: int
    username: str
    body: str
    created_at: datetime


class GroupDetail(GroupSummary):
    works: list[GroupWorkOut]
    posts: list[GroupPostOut]


async def _member(
    db: AsyncSession, group_id: int, user_id: int, tenant_id: UUID
) -> ReadingGroupMember | None:
    return (
        await db.execute(
            select(ReadingGroupMember).where(
                ReadingGroupMember.group_id == group_id,
                ReadingGroupMember.user_id == user_id,
                ReadingGroupMember.tenant_id == tenant_id,
            )
        )
    ).scalar_one_or_none()


async def _group_or_404(db: AsyncSession, group_id: int, tenant_id: UUID) -> ReadingGroup:
    group = (
        await db.execute(
            select(ReadingGroup).where(
                ReadingGroup.id == group_id, ReadingGroup.tenant_id == tenant_id
            )
        )
    ).scalar_one_or_none()
    if group is None:
        raise HTTPException(status_code=404, detail="阅读小组不存在")
    return group


async def _can_view(
    group: ReadingGroup, member: ReadingGroupMember | None, user: User | None
) -> bool:
    if group.visibility == "public":
        return True
    if user is None:
        return False
    return group.owner_id == user.id or member is not None


def _summary(
    group: ReadingGroup, owner_name: str, member_count: int, work_count: int, is_member: bool
) -> GroupSummary:
    return GroupSummary(
        id=group.id,
        name=group.name,
        description=group.description,
        visibility=group.visibility,
        owner_id=group.owner_id,
        owner_name=owner_name,
        member_count=member_count,
        work_count=work_count,
        is_member=is_member,
        created_at=group.created_at,
    )


@router.get("", response_model=list[GroupSummary])
async def list_groups(
    mine: bool = Query(default=False),
    current_user: User | None = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
) -> list[GroupSummary]:
    tenant_id = require_tenant_id()
    if mine and current_user is None:
        raise HTTPException(status_code=401, detail="请先登录")
    stmt = select(ReadingGroup).where(ReadingGroup.tenant_id == tenant_id)
    if mine:
        # 我的小组 = 我创建或加入的小组，私密小组也在其中；不是所有公开小组。
        assert current_user is not None
        member_groups = select(ReadingGroupMember.group_id).where(
            ReadingGroupMember.user_id == current_user.id,
            ReadingGroupMember.tenant_id == tenant_id,
        )
        stmt = stmt.where(
            or_(ReadingGroup.owner_id == current_user.id, ReadingGroup.id.in_(member_groups))
        )
    else:
        stmt = stmt.where(ReadingGroup.visibility == "public")
    groups = (
        (
            await db.execute(
                stmt.order_by(desc(ReadingGroup.created_at), desc(ReadingGroup.id)).limit(100)
            )
        )
        .scalars()
        .all()
    )
    if not groups:
        return []
    group_ids = [group.id for group in groups]
    owner_ids = {group.owner_id for group in groups}
    owner_names: dict[int, str] = {
        int(uid): str(name or "")
        for uid, name in (
            await db.execute(
                select(User.id, User.username).where(
                    User.tenant_id == tenant_id, User.id.in_(owner_ids)
                )
            )
        ).all()
    }
    member_counts: dict[int, int] = {
        int(gid): int(count)
        for gid, count in (
            await db.execute(
                select(ReadingGroupMember.group_id, func.count(ReadingGroupMember.id))
                .where(ReadingGroupMember.group_id.in_(group_ids))
                .group_by(ReadingGroupMember.group_id)
            )
        ).all()
    }
    work_counts: dict[int, int] = {
        int(gid): int(count)
        for gid, count in (
            await db.execute(
                select(ReadingGroupWork.group_id, func.count(ReadingGroupWork.id))
                .where(ReadingGroupWork.group_id.in_(group_ids))
                .group_by(ReadingGroupWork.group_id)
            )
        ).all()
    }
    my_memberships: set[int] = set()
    if current_user is not None:
        my_memberships = {
            int(gid)
            for (gid,) in (
                await db.execute(
                    select(ReadingGroupMember.group_id).where(
                        ReadingGroupMember.user_id == current_user.id,
                        ReadingGroupMember.tenant_id == tenant_id,
                        ReadingGroupMember.group_id.in_(group_ids),
                    )
                )
            ).all()
        }
    return [
        _summary(
            group,
            owner_names.get(group.owner_id, ""),
            member_counts.get(group.id, 0),
            work_counts.get(group.id, 0),
            group.id in my_memberships
            or (current_user is not None and group.owner_id == current_user.id),
        )
        for group in groups
    ]


@router.post("", response_model=GroupDetail, status_code=status.HTTP_201_CREATED)
async def create_group(
    body: GroupCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> GroupDetail:
    name = body.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="小组名称不能为空")
    now = utcnow()
    group = ReadingGroup(
        tenant_id=current_user.tenant_id,
        owner_id=current_user.id,
        name=name,
        description=body.description.strip(),
        visibility=body.visibility,
        created_at=now,
    )
    db.add(group)
    await db.flush()
    db.add(
        ReadingGroupMember(
            tenant_id=current_user.tenant_id,
            group_id=group.id,
            user_id=current_user.id,
            role="owner",
            joined_at=now,
        )
    )
    await db.commit()
    await db.refresh(group)
    return GroupDetail(
        **_summary(group, current_user.username, 1, 0, True).model_dump(), works=[], posts=[]
    )


@router.get("/{group_id}", response_model=GroupDetail)
async def get_group(
    group_id: int,
    current_user: User | None = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
) -> GroupDetail:
    tenant_id = require_tenant_id()
    group = await _group_or_404(db, group_id, tenant_id)
    member = (
        await _member(db, group.id, current_user.id, tenant_id)
        if current_user is not None
        else None
    )
    if not await _can_view(group, member, current_user):
        raise HTTPException(status_code=403, detail="这是私密小组，仅成员可见")
    owner = (
        await db.execute(
            select(User.username).where(User.id == group.owner_id, User.tenant_id == tenant_id)
        )
    ).scalar_one_or_none() or ""
    member_count = (
        await db.execute(
            select(func.count())
            .select_from(ReadingGroupMember)
            .where(ReadingGroupMember.group_id == group.id)
        )
    ).scalar_one()
    works_rows = (
        await db.execute(
            select(ReadingGroupWork, Resource.title)
            .join(Resource, Resource.id == ReadingGroupWork.resource_id)
            .where(ReadingGroupWork.group_id == group.id)
            .order_by(ReadingGroupWork.id)
        )
    ).all()
    posts_rows = (
        await db.execute(
            select(ReadingGroupPost, User.username)
            .join(User, User.id == ReadingGroupPost.user_id)
            .where(ReadingGroupPost.group_id == group.id)
            .order_by(ReadingGroupPost.created_at.asc(), ReadingGroupPost.id.asc())
            .limit(100)
        )
    ).all()
    works = [
        GroupWorkOut(
            id=w.id,
            resource_id=w.resource_id,
            resource_title=str(title or f"作品 #{w.resource_id}"),
            progress_percent=w.progress_percent,
            added_by=w.added_by,
            created_at=w.created_at,
        )
        for w, title in works_rows
    ]
    posts = [
        GroupPostOut(
            id=p.id,
            user_id=p.user_id,
            username=str(name or ""),
            body=p.body,
            created_at=p.created_at,
        )
        for p, name in posts_rows
    ]
    return GroupDetail(
        **_summary(group, owner, int(member_count), len(works), member is not None).model_dump(),
        works=works,
        posts=posts,
    )


@router.post("/{group_id}/join", response_model=GroupSummary)
async def join_group(
    group_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> GroupSummary:
    tenant_id = require_tenant_id()
    group = await _group_or_404(db, group_id, tenant_id)
    if group.visibility != "public" and group.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="私密小组仅可通过邀请加入")
    if await _member(db, group.id, current_user.id, tenant_id) is None:
        db.add(
            ReadingGroupMember(
                tenant_id=tenant_id,
                group_id=group.id,
                user_id=current_user.id,
                role="member",
                joined_at=utcnow(),
            )
        )
        try:
            await db.commit()
        except IntegrityError:
            await db.rollback()
            # rollback 会让 ORM 实例过期，异步会话里再访问属性会触发
            # MissingGreenlet；重新取一次小组。
            group = await _group_or_404(db, group_id, tenant_id)
    owner = (
        await db.execute(
            select(User.username).where(User.id == group.owner_id, User.tenant_id == tenant_id)
        )
    ).scalar_one_or_none() or ""
    member_count = (
        await db.execute(
            select(func.count())
            .select_from(ReadingGroupMember)
            .where(ReadingGroupMember.group_id == group.id)
        )
    ).scalar_one()
    work_count = (
        await db.execute(
            select(func.count())
            .select_from(ReadingGroupWork)
            .where(ReadingGroupWork.group_id == group.id)
        )
    ).scalar_one()
    return _summary(group, owner, int(member_count), int(work_count), True)


async def _require_member(db: AsyncSession, group: ReadingGroup, user: User) -> ReadingGroupMember:
    member = await _member(db, group.id, user.id, group.tenant_id)
    if member is None and group.owner_id != user.id:
        raise HTTPException(status_code=403, detail="加入小组后才能操作")
    return member or ReadingGroupMember(group_id=group.id, user_id=user.id, role="owner")


@router.post("/{group_id}/works", response_model=GroupWorkOut, status_code=status.HTTP_201_CREATED)
async def add_group_work(
    group_id: int,
    body: GroupWorkCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> GroupWorkOut:
    tenant_id = require_tenant_id()
    group = await _group_or_404(db, group_id, tenant_id)
    await _require_member(db, group, current_user)
    res = (
        await db.execute(
            select(Resource).where(Resource.id == body.resource_id, Resource.tenant_id == tenant_id)
        )
    ).scalar_one_or_none()
    if res is None or not await is_public_resource(db, res, tenant_id, utcnow()):
        raise HTTPException(status_code=404, detail="作品不存在或尚未公开")
    work = (
        await db.execute(
            select(ReadingGroupWork).where(
                ReadingGroupWork.group_id == group.id, ReadingGroupWork.resource_id == res.id
            )
        )
    ).scalar_one_or_none()
    if work is None:
        res_title = res.title
        work = ReadingGroupWork(
            tenant_id=tenant_id,
            group_id=group.id,
            resource_id=res.id,
            added_by=current_user.id,
            progress_percent=0,
            created_at=utcnow(),
        )
        db.add(work)
        try:
            await db.commit()
        except IntegrityError:
            await db.rollback()
            work = (
                await db.execute(
                    select(ReadingGroupWork).where(
                        ReadingGroupWork.group_id == group.id,
                        ReadingGroupWork.resource_id == res.id,
                    )
                )
            ).scalar_one()
        else:
            await db.refresh(work)
    else:
        res_title = res.title
    return GroupWorkOut(
        id=work.id,
        resource_id=work.resource_id,
        resource_title=str(res_title or ""),
        progress_percent=work.progress_percent,
        added_by=work.added_by,
        created_at=work.created_at,
    )


@router.patch("/{group_id}/works/{work_id}", response_model=GroupWorkOut)
async def update_group_progress(
    group_id: int,
    work_id: int,
    body: GroupWorkProgress,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> GroupWorkOut:
    tenant_id = require_tenant_id()
    group = await _group_or_404(db, group_id, tenant_id)
    await _require_member(db, group, current_user)
    row = (
        await db.execute(
            select(ReadingGroupWork, Resource.title)
            .join(Resource, Resource.id == ReadingGroupWork.resource_id)
            .where(ReadingGroupWork.id == work_id, ReadingGroupWork.group_id == group.id)
        )
    ).first()
    if row is None:
        raise HTTPException(status_code=404, detail="小组作品不存在")
    work, title = row
    work.progress_percent = body.progress_percent
    await db.commit()
    await db.refresh(work)
    return GroupWorkOut(
        id=work.id,
        resource_id=work.resource_id,
        resource_title=str(title or ""),
        progress_percent=work.progress_percent,
        added_by=work.added_by,
        created_at=work.created_at,
    )


@router.post("/{group_id}/posts", response_model=GroupPostOut, status_code=status.HTTP_201_CREATED)
async def add_group_post(
    group_id: int,
    body: GroupPostCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> GroupPostOut:
    tenant_id = require_tenant_id()
    group = await _group_or_404(db, group_id, tenant_id)
    await _require_member(db, group, current_user)
    post_body = body.body.strip()
    if not post_body:
        raise HTTPException(status_code=422, detail="发言内容不能为空")
    post = ReadingGroupPost(
        tenant_id=tenant_id,
        group_id=group.id,
        user_id=current_user.id,
        body=post_body,
        created_at=utcnow(),
    )
    db.add(post)
    await db.commit()
    await db.refresh(post)
    return GroupPostOut(
        id=post.id,
        user_id=post.user_id,
        username=current_user.username,
        body=post.body,
        created_at=post.created_at,
    )


@router.delete("/{group_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_group(
    group_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    group = await _group_or_404(db, group_id, current_user.tenant_id)
    if group.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="只有小组创建者可以解散小组")
    await db.delete(group)
    await db.commit()
