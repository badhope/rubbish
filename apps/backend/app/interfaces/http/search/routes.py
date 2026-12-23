# mypy: ignore-errors
"""One query, four public result kinds.

The old search page joined two unrelated APIs in the browser: catalog results
came from ``/catalog`` and threads from ``/forum/topics``. That made counts
inconsistent, hid authors and tags, and left no single place to explain what
"result" meant. This router keeps the same source tables but computes the four
public surfaces under one tenant check and one response envelope.

It is a projection, not a second index: no shadow table, no write path, no
ranking model that claims more than the data can support. Title matches sort
first; everything else falls back to recency.
"""

from __future__ import annotations

import time
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import Text, case, cast, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user_optional, require_tenant_id
from app.core import search as fulltext
from app.core.db import get_db
from app.domain.catalog.models import Resource
from app.domain.catalog.visibility import public_conditions
from app.domain.follows.models import AuthorFollow
from app.domain.forum.models import ForumTopic
from app.domain.submission.models import Submission
from app.interfaces.http.explore.routes import (
    ExploreResourceCard,
    ExploreTopicCard,
    _resource_cards,
    _topic_cards,
)
from app.models import User

router = APIRouter(prefix="/search", tags=["search"])

# 公开语料的 tag 计数（与关键词无关），按租户 60s TTL。
_TAG_TTL_SECONDS = 60.0
_tag_cache: dict[str, tuple[float, dict[str, int]]] = {}

SearchKind = Literal["all", "resources", "topics", "people", "tags"]
_VISIBLE_TOPIC_STATUS = ("published", "auto_approved", "approved")


class SearchPersonCard(BaseModel):
    username: str
    display_name: str | None = None
    avatar_url: str | None = None
    bio: str | None = None
    affiliation: str | None = None
    works: int = 0
    followers: int = 0
    # 科目领域是公开资料；审稿领域绝不进入检索卡片。
    subject_disciplines: list[str] = []


class SearchTagCard(BaseModel):
    name: str
    count: int


class SearchTotals(BaseModel):
    resources: int
    topics: int
    people: int
    tags: int


class SearchMeta(BaseModel):
    query: str
    kind: SearchKind
    page: int
    page_size: int
    totals: SearchTotals


class SearchResourceCard(ExploreResourceCard):
    abstract: str
    authors: list[str]
    venue: str | None
    tags: list[str]


class SearchResponse(BaseModel):
    resources: list[SearchResourceCard]
    topics: list[ExploreTopicCard]
    people: list[SearchPersonCard]
    tags: list[SearchTagCard]
    meta: SearchMeta


def _resource_match(q: str) -> Any:
    like = f"%{q}%"
    return [
        Resource.tenant_id == require_tenant_id(),
        *public_conditions(),
        or_(
            Resource.title.ilike(like),
            Resource.short_title.ilike(like),
            Resource.abstract.ilike(like),
            Resource.preview.ilike(like),
            # editor_note 只在编辑台与后台展示，是站务内部判断；曾经把它放进
            # 公开搜索条件，匿名用户随手搜「待补」「疑似」这类词就能反推某篇
            # 的内部状态。公开检索不该有这条。
            Resource.discipline.ilike(like),
            Resource.subdiscipline.ilike(like),
            Resource.doi.ilike(like),
            cast(Resource.authors, Text).ilike(like),
            cast(Resource.tags, Text).ilike(like),
            # 作者实际填了 5-6 个关键词，公开标签却只留 1-2 个。关键词不并进
            # 标签（会把标签页淹成 1400 个长尾词），但检索必须认它们，
            # 否则站内搜不到作者自己写下的术语。
            cast(Resource.keywords, Text).ilike(like),
        ),
    ]


def _topic_match(q: str) -> Any:
    like = f"%{q}%"
    return [
        ForumTopic.tenant_id == require_tenant_id(),
        ForumTopic.deleted_at.is_(None),
        or_(
            ForumTopic.moderation_status.in_(_VISIBLE_TOPIC_STATUS),
            ForumTopic.moderation_status.is_(None),
        ),
        or_(ForumTopic.title.ilike(like), ForumTopic.body.ilike(like)),
    ]


def _people_match(q: str | None, discipline: str | None = None) -> Any:
    conditions = [
        User.tenant_id == require_tenant_id(),
        User.is_active.is_(True),
        User.deleted_at.is_(None),
        User.profile_visibility == "public",
    ]
    if q:
        like = f"%{q}%"
        conditions.append(
            or_(
                User.username.ilike(like),
                User.display_name.ilike(like),
                User.bio.ilike(like),
                User.affiliation.ilike(like),
                User.research_interests.ilike(like),
            )
        )
    if discipline:
        # JSONB 序列化后 slug 一定带双引号；用带引号的精确片段匹配，
        # 避免 ``computer-science`` 误命中 ``computer-science-education``。
        conditions.append(cast(User.subject_disciplines, Text).ilike(f'%"{discipline}"%'))
    return conditions


async def _count(db: AsyncSession, stmt: Any) -> int:
    return int((await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one())


async def _people_cards(db: AsyncSession, users: list[User]) -> list[SearchPersonCard]:
    if not users:
        return []
    user_ids = [row.id for row in users]
    # Count the same published-submission path the public profile uses.
    # ``Resource.owner_id`` is the catalog owner and can differ from the
    # submitter; using it made a member card say 0 works while the profile
    # showed hundreds.
    works_rows = (
        await db.execute(
            select(Submission.submitted_by, func.count(Submission.id))
            .join(Resource, Submission.resource_id == Resource.id)
            .where(
                Submission.tenant_id == users[0].tenant_id,
                Submission.submitted_by.in_(user_ids),
                Submission.status.in_(("accepted", "approved")),
                Resource.tenant_id == users[0].tenant_id,
                Resource.publication_status == "published",
            )
            .group_by(Submission.submitted_by)
        )
    ).all()
    works = {int(owner): int(count) for owner, count in works_rows if owner is not None}
    names = [name for row in users for name in (row.display_name, row.username) if name]
    follower_rows = (
        await db.execute(
            select(AuthorFollow.author_name, func.count(AuthorFollow.id))
            .where(
                AuthorFollow.tenant_id == users[0].tenant_id,
                AuthorFollow.author_name.in_(names),
            )
            .group_by(AuthorFollow.author_name)
        )
    ).all()
    followers_by_name = {str(name): int(count) for name, count in follower_rows}
    out: list[SearchPersonCard] = []
    for row in users:
        followers = sum(
            followers_by_name.get(name, 0) for name in (row.display_name, row.username) if name
        )
        out.append(
            SearchPersonCard(
                username=row.username,
                display_name=row.display_name,
                avatar_url=row.avatar_url,
                bio=row.bio,
                affiliation=row.affiliation,
                works=works.get(row.id, 0),
                followers=followers,
                subject_disciplines=list(row.subject_disciplines or []),
            )
        )
    return out


async def _tag_cards(db: AsyncSession, q: str, *, limit: int = 500) -> list[SearchTagCard]:
    """Tag facets are small enough to collapse in Python.

    ``tags`` is a JSON column and its textual representation differs between
    PostgreSQL JSONB and SQLite JSON. Scanning the public tag lists keeps the
    same semantics on both backends; the catalog facets endpoint does the same
    for the unfiltered tag cloud.

    全表 tag 扫描按租户做 60s TTL 缓存：它和关键词无关（关键词过滤在内存里
    做），搜索框每敲一个字都重扫一遍公开语料没有意义。标签变化最多 60s 后
    反映，与目录 facet 的口径一致。
    """
    counts = await _all_tag_counts(db)
    lowered = q.casefold()
    return [
        SearchTagCard(name=name, count=count)
        for name, count in counts.items()
        if lowered in name.casefold()
    ][:limit]


async def _all_tag_counts(db: AsyncSession) -> dict[str, int]:
    tenant_id = require_tenant_id()
    key = str(tenant_id)
    now = time.monotonic()
    hit = _tag_cache.get(key)
    if hit is not None and now - hit[0] < _TAG_TTL_SECONDS:
        return hit[1]
    rows = (
        (
            await db.execute(
                select(Resource.tags)
                .where(
                    Resource.tenant_id == tenant_id,
                    *public_conditions(),
                )
                .limit(10000)
            )
        )
        .scalars()
        .all()
    )
    counts: dict[str, int] = {}
    for group in rows:
        for tag in group or []:
            name = str(tag).strip()
            if name:
                counts[name] = counts.get(name, 0) + 1
    _tag_cache[key] = (now, counts)
    return counts


def clear_tag_cache() -> None:
    """Drop cached tag counts (tests / manual invalidation)."""
    _tag_cache.clear()


@router.get("", response_model=SearchResponse)
async def search(
    q: str | None = Query(default=None, max_length=80),
    discipline: str | None = Query(
        default=None,
        max_length=100,
        pattern=r"^[a-z0-9][a-z0-9-]{0,99}$",
    ),
    kind: SearchKind = Query(default="all", alias="type"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=8, ge=1, le=30),
    db: AsyncSession = Depends(get_db),
    _viewer: User | None = Depends(get_current_user_optional),
) -> SearchResponse:
    """Search public works, threads, members and tags in one request.

    ``type=all`` returns a short preview of each surface for the landing view.
    A specific type pages that surface while still returning every count, so
    the tab bar never has to guess.

    ``discipline`` lets a field page ask "who works in this area?" without a
    keyword. When supplied alone, only the member surface is populated; works
    and topics still need a text query.
    """
    text = (q or "").strip()
    if not text and not discipline:
        raise HTTPException(status_code=422, detail="检索词不能为空")

    resource_stmt = select(Resource.id).where(*_resource_match(text)) if text else None
    topic_stmt = select(ForumTopic.id).where(*_topic_match(text)) if text else None
    people_stmt = select(User.id).where(*_people_match(text or None, discipline))
    tags_all = await _tag_cards(db, text) if text else []

    total_resources = await _count(db, resource_stmt) if resource_stmt is not None else 0
    total_topics = await _count(db, topic_stmt) if topic_stmt is not None else 0
    total_people = await _count(db, people_stmt)

    # 拼写容错只在「DB 一个字都没匹配上」时接管：命中时走原 ILIKE 排序，
    # 零命中时让全文索引（Meilisearch）试一次，顺手救回 scrpit→script 这类错拼。
    # 索引不可用/未配置时 search_resource_ids 返回 None，行为与拆分前完全一致。
    ranked_ids: list[int] | None = None
    if text and total_resources == 0:
        hit = await fulltext.search_resource_ids(
            tenant_id=require_tenant_id(), q=text, page=1, page_size=200
        )
        if hit and hit[0]:
            ranked_ids, indexed_total = hit
            total_resources = max(int(indexed_total), len(ranked_ids))

    totals = SearchTotals(
        resources=total_resources,
        topics=total_topics,
        people=total_people,
        tags=len(tags_all),
    )

    preview = kind == "all"
    per_kind = min(page_size, 6) if preview else page_size
    offset = 0 if preview else (page - 1) * page_size

    resources: list[SearchResourceCard] = []
    if text and kind in ("all", "resources") and total_resources:
        like = f"%{text}%"
        if ranked_ids is not None:
            # 索引只给 id 与顺序，行仍从 DB 取，并按公开条件再过滤一次：
            # 索引可能滞后于下架/撤回，DB 才是可见性的唯一裁决者。
            page_ids = ranked_ids[offset : offset + per_kind]
            fetched = (
                (
                    (
                        await db.execute(
                            select(Resource).where(
                                Resource.tenant_id == require_tenant_id(),
                                *public_conditions(),
                                Resource.id.in_(page_ids),
                            )
                        )
                    )
                    .scalars()
                    .all()
                )
                if page_ids
                else []
            )
            by_id = {row.id: row for row in fetched}
            resource_rows = [by_id[i] for i in page_ids if i in by_id]
        else:
            resource_rows = (
                (
                    await db.execute(
                        select(Resource)
                        .where(*_resource_match(text))
                        .order_by(
                            case(
                                (Resource.short_title.ilike(like), 0),
                                (Resource.title.ilike(like), 1),
                                else_=2,
                            ),
                            Resource.sort_at.desc(),
                            Resource.id.desc(),
                        )
                        .offset(offset)
                        .limit(per_kind)
                    )
                )
                .scalars()
                .all()
            )
        cards = await _resource_cards(db, resource_rows, limit=per_kind)
        rows_by_id = {row.id: row for row in resource_rows}
        for card in cards:
            row = rows_by_id[card.id]
            resources.append(
                SearchResourceCard(
                    **card.model_dump(),
                    abstract=row.abstract or "",
                    authors=row.authors or [],
                    venue=row.venue,
                    tags=row.tags or [],
                )
            )

    topics: list[ExploreTopicCard] = []
    if text and kind in ("all", "topics") and total_topics:
        like = f"%{text}%"
        topic_rows = (
            (
                await db.execute(
                    select(ForumTopic)
                    .where(*_topic_match(text))
                    .order_by(
                        case((ForumTopic.title.ilike(like), 0), else_=1),
                        func.coalesce(ForumTopic.last_reply_at, ForumTopic.created_at).desc(),
                    )
                    .offset(offset)
                    .limit(per_kind)
                )
            )
            .scalars()
            .all()
        )
        topics = await _topic_cards(db, topic_rows, limit=per_kind)

    people: list[SearchPersonCard] = []
    if kind in ("all", "people") and total_people:
        order_by = [User.username]
        if text:
            order_by = [
                case(
                    (User.username.ilike(f"%{text}%"), 0),
                    (User.display_name.ilike(f"%{text}%"), 1),
                    else_=2,
                ),
                User.username,
            ]
        user_rows = (
            (
                await db.execute(
                    select(User)
                    .where(*_people_match(text or None, discipline))
                    .order_by(*order_by)
                    .offset(offset)
                    .limit(per_kind)
                )
            )
            .scalars()
            .all()
        )
        people = await _people_cards(db, user_rows)

    tags: list[SearchTagCard] = []
    if kind in ("all", "tags"):
        tags = tags_all[:per_kind] if preview else tags_all[offset : offset + page_size]

    return SearchResponse(
        resources=resources,
        topics=topics,
        people=people,
        tags=tags,
        meta=SearchMeta(
            query=text,
            kind=kind,
            page=page,
            page_size=per_kind,
            totals=totals,
        ),
    )


__all__ = ["clear_tag_cache", "router"]
