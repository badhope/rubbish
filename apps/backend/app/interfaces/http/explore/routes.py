# mypy: ignore-errors
"""Discovery surface: what is worth reading, who is writing, and what is moving.

The data already exists in catalog, forum, follows, library and reader. This
router is a read-only projection, not a second source of truth. It keeps the
home page editorial and gives readers a second, more social entrance.

No new tables and no background recomputation: the catalogue is small enough
that one bounded scan + the existing engagement helper is cheaper than keeping
a denormalised "hot" table in sync.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.deps import get_current_user, get_current_user_optional, require_tenant_id
from app.core.db import get_db
from app.core.time import utcnow
from app.core.ttl_cache import TTLCache, production_cache_enabled
from app.domain.catalog.engagement import load_raw_engagement
from app.domain.catalog.models import Resource
from app.domain.catalog.openings import openings_for
from app.domain.catalog.visibility import (
    is_public,
    public_conditions,
    viewer_can_read_bodies,
    visible_issue_ids,
)
from app.domain.follows.models import AuthorFollow, DisciplineSubscription
from app.domain.forum.models import ForumReaction, ForumTopic, ForumTopicFollow
from app.domain.library.models import ReadingList, ReadingListItem
from app.models import User

router = APIRouter(prefix="/explore", tags=["explore"])


class ExploreStats(BaseModel):
    resources: int
    topics: int
    members: int
    tags: int


class ExploreResourceCard(BaseModel):
    id: int
    title: str
    short_title: str | None = None
    type: str
    discipline: str
    year: int
    content_category: str | None = None
    content_track: str | None = None
    content_genre: str | None = None
    track: str | None = None
    cover_image: str | None = None
    cover_theme: str | None = None
    author_name: str
    author_username: str | None = None
    # 关注之后有新楼层、本人还没点开过：卡片上打未读点。
    excerpt: str = ""
    reads: int = 0
    downloads: int = 0
    saves: int = 0
    score: float = 0.0


class ExploreTopicCard(BaseModel):
    id: int
    title: str
    excerpt: str
    reply_count: int
    agree_count: int = 0
    helpful_count: int = 0
    last_reply_at: datetime | None = None
    author_name: str
    author_username: str | None = None
    # 关注之后有新楼层、本人还没点开过：卡片上打未读点。
    viewer_unread: bool = False


class ExploreAuthorCard(BaseModel):
    username: str
    display_name: str | None = None
    avatar_url: str | None = None
    works: int = 0
    followers: int = 0
    reads: int = 0
    downloads: int = 0


class ExploreTagCard(BaseModel):
    name: str
    count: int


class ExploreOverviewResponse(BaseModel):
    stats: ExploreStats
    top_resources: list[ExploreResourceCard]
    top_topics: list[ExploreTopicCard]
    top_authors: list[ExploreAuthorCard]
    top_tags: list[ExploreTagCard]
    generated_at: datetime


class FirstLineMargin(BaseModel):
    """The newest margin thread on a work: a conversation already under way."""

    topic_id: int
    title: str
    # Quoted body text; present only for viewers who can read the body.
    quote: str | None = None


class FirstLineCard(BaseModel):
    id: int
    title: str
    short_title: str | None = None
    author_name: str
    author_username: str | None = None
    content_track: str | None = None
    content_genre: str | None = None
    discipline: str
    year: int
    published_at: datetime | None = None
    # The author's own summary: public, shown when the opening is not.
    note: str = ""
    # Body text. ``None`` for viewers who cannot open the manuscript, or when
    # the work has no online text.
    opening: str | None = None
    lang: str | None = None
    reading_minutes: int | None = None
    margin_count: int = 0
    margin_latest: FirstLineMargin | None = None


class FirstLinesResponse(BaseModel):
    data: list[FirstLineCard]
    total_works: int
    shows_openings: bool
    generated_at: datetime


class FollowingSeriesCard(BaseModel):
    """A public reading list owned by someone the reader follows.

    This is a projection of the existing ``reading_lists`` table, not a new
    series model. Only publicly visible works are counted so a public series
    cannot disclose scheduled drafts.
    """

    id: int
    name: str
    description: str | None = None
    item_count: int
    owner_username: str | None = None
    owner_display_name: str | None = None
    updated_at: datetime
    preview_titles: list[str] = []


class FollowingFeedResponse(BaseModel):
    resources: list[ExploreResourceCard]
    topics: list[ExploreTopicCard]
    series: list[FollowingSeriesCard] = []
    followed_authors: int
    subscribed_disciplines: int
    followed_topics: int
    generated_at: datetime


def _plain_excerpt(body: str, limit: int = 90) -> str:
    """Strip the lightest Markdown noise for a card; keep the sentence."""
    import re

    text = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", body or "")
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"[*_`~>#]+", "", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text[:limit] + ("…" if len(text) > limit else "")


async def _user_map(db: AsyncSession, ids: set[int]) -> dict[int, User]:
    if not ids:
        return {}
    rows = (await db.execute(select(User).where(User.id.in_(ids)))).scalars().all()
    return {row.id: row for row in rows}


async def _resource_cards(
    db: AsyncSession,
    resources: list[Resource],
    *,
    limit: int,
) -> list[ExploreResourceCard]:
    if not resources:
        return []
    raw = await load_raw_engagement(db, [row.id for row in resources], resources[0].tenant_id)
    owners = await _user_map(db, {row.owner_id for row in resources if row.owner_id})
    cards: list[ExploreResourceCard] = []
    for row in resources:
        reads, downloads, saves = raw.get(row.id, (0, 0, 0))
        owner = owners.get(row.owner_id) if row.owner_id else None
        cards.append(
            ExploreResourceCard(
                id=row.id,
                title=row.title,
                short_title=row.short_title,
                type=row.type,
                discipline=row.discipline,
                year=row.year,
                content_category=row.content_category,
                content_track=row.content_track,
                content_genre=row.content_genre,
                track=row.track,
                cover_image=row.cover_image,
                cover_theme=row.cover_theme,
                author_name=(
                    (owner.display_name or owner.username)
                    if owner
                    else ((row.authors or ["佚名"])[0])
                ),
                author_username=owner.username if owner else None,
                excerpt=_plain_excerpt(row.editor_note or row.preview or row.abstract, 110),
                reads=reads,
                downloads=downloads,
                saves=saves,
                score=round(reads * 1.0 + downloads * 1.4 + saves * 1.8, 2),
            )
        )
    return cards[:limit]


async def _topic_cards(
    db: AsyncSession,
    topics: list[ForumTopic],
    *,
    limit: int,
    unread_ids: set[int] | None = None,
) -> list[ExploreTopicCard]:
    if not topics:
        return []
    topic_ids = [row.id for row in topics]
    counts = (
        await db.execute(
            select(ForumReaction.target_id, ForumReaction.kind, func.count(ForumReaction.id))
            .where(
                ForumReaction.tenant_id == topics[0].tenant_id,
                ForumReaction.target_type == "topic",
                ForumReaction.target_id.in_(topic_ids),
                ForumReaction.kind.in_(("agree", "helpful")),
            )
            .group_by(ForumReaction.target_id, ForumReaction.kind)
        )
    ).all()
    reactions: dict[int, dict[str, int]] = {}
    for target_id, kind, count in counts:
        reactions.setdefault(int(target_id), {})[str(kind)] = int(count)
    authors = await _user_map(db, {row.author_id for row in topics})
    cards = [
        ExploreTopicCard(
            id=row.id,
            title=row.title,
            excerpt=_plain_excerpt(row.body),
            reply_count=row.reply_count,
            agree_count=reactions.get(row.id, {}).get("agree", 0),
            helpful_count=reactions.get(row.id, {}).get("helpful", 0),
            last_reply_at=row.last_reply_at or row.created_at,
            author_name=(
                (authors[row.author_id].display_name or authors[row.author_id].username)
                if row.author_id in authors
                else "已注销用户"
            ),
            author_username=authors[row.author_id].username if row.author_id in authors else None,
            viewer_unread=bool(unread_ids and row.id in unread_ids),
        )
        for row in topics
    ]
    return cards[:limit]


_overview_cache: TTLCache[ExploreOverviewResponse] = TTLCache(max_entries=32, ttl_seconds=60.0)


@router.get("/overview", response_model=ExploreOverviewResponse)
async def overview(
    limit: int = Query(default=6, ge=1, le=12),
    db: AsyncSession = Depends(get_db),
    _viewer: User | None = Depends(get_current_user_optional),
) -> ExploreOverviewResponse:
    """A bounded snapshot for the discover page.

    Resources are scored by recorded attention (reads/downloads/saves), not
    editorial ranking. Topics are ranked by replies + reactions. Authors are
    ranked by published works and attention. There is deliberately no
    "personalised" input here; the following feed is a separate endpoint.
    """
    tenant_id = require_tenant_id()
    cache_key = ("explore_overview", tenant_id, limit)
    if production_cache_enabled():
        cached = _overview_cache.get(cache_key)
        if cached is not None:
            return cached
    resources = list(
        (
            await db.execute(
                select(Resource).where(Resource.tenant_id == tenant_id, *public_conditions())
            )
        )
        .scalars()
        .all()
    )
    # Engagement is a small aggregate over the whole catalogue, not per-page.
    raw = await load_raw_engagement(db, [row.id for row in resources], tenant_id)
    ranked = sorted(
        resources,
        key=lambda row: (
            raw.get(row.id, (0, 0, 0))[0]
            + raw.get(row.id, (0, 0, 0))[1] * 1.4
            + raw.get(row.id, (0, 0, 0))[2] * 1.8,
            row.publish_at or row.created_at,
        ),
        reverse=True,
    )
    if not any(sum(raw.get(row.id, (0, 0, 0))) > 0 for row in ranked):
        # A fresh deployment has no attention yet; "newest" is more honest than
        # an empty "hot" shelf.
        ranked = sorted(
            resources,
            key=lambda row: row.publish_at or row.created_at,
            reverse=True,
        )
    top_resources = await _resource_cards(db, ranked[:limit], limit=limit)

    topic_rows = list(
        (
            await db.execute(
                select(ForumTopic)
                .where(
                    ForumTopic.tenant_id == tenant_id,
                    ForumTopic.deleted_at.is_(None),
                    ForumTopic.moderation_status.in_(("published", "approved", "auto_approved")),
                )
                .order_by(
                    ForumTopic.reply_count.desc(),
                    func.coalesce(ForumTopic.last_reply_at, ForumTopic.created_at).desc(),
                )
                .limit(limit * 4)
            )
        )
        .scalars()
        .all()
    )
    topic_cards = await _topic_cards(db, topic_rows, limit=limit * 4)
    topic_cards = sorted(
        topic_cards,
        key=lambda card: (
            card.reply_count * 2 + card.agree_count + card.helpful_count,
            card.last_reply_at or datetime.min,
        ),
        reverse=True,
    )[:limit]

    # Authors: ownership lives on Resource.owner_id; follow counts use names
    # because the historical follows table is name-keyed.
    owner_ids = {row.owner_id for row in resources if row.owner_id}
    owners = await _user_map(db, owner_ids)
    follow_rows = (
        await db.execute(
            select(AuthorFollow.author_name, func.count(AuthorFollow.id))
            .where(AuthorFollow.tenant_id == tenant_id)
            .group_by(AuthorFollow.author_name)
        )
    ).all()
    follows_by_name = {str(name): int(count) for name, count in follow_rows}
    author_stats: dict[int, dict[str, Any]] = {}
    for row in resources:
        if not row.owner_id:
            continue
        stats = author_stats.setdefault(row.owner_id, {"works": 0, "reads": 0, "downloads": 0})
        stats["works"] += 1
        reads, downloads, _saves = raw.get(row.id, (0, 0, 0))
        stats["reads"] += reads
        stats["downloads"] += downloads
    top_authors: list[ExploreAuthorCard] = []
    for owner_id, stats in sorted(
        author_stats.items(),
        key=lambda item: item[1]["works"] * 20 + item[1]["reads"] + item[1]["downloads"],
        reverse=True,
    )[:limit]:
        owner = owners.get(owner_id)
        if owner is None:
            continue
        names = [name for name in (owner.display_name, owner.username) if name]
        top_authors.append(
            ExploreAuthorCard(
                username=owner.username,
                display_name=owner.display_name,
                avatar_url=owner.avatar_url,
                works=int(stats["works"]),
                followers=sum(follows_by_name.get(name, 0) for name in names),
                reads=int(stats["reads"]),
                downloads=int(stats["downloads"]),
            )
        )

    tag_counts: dict[str, int] = {}
    for row in resources:
        for tag in row.tags or []:
            tag_counts[str(tag)] = tag_counts.get(str(tag), 0) + 1
    top_tags = [
        ExploreTagCard(name=name, count=count)
        for name, count in sorted(tag_counts.items(), key=lambda item: (-item[1], item[0]))[:12]
    ]
    members = int(
        (
            await db.execute(
                select(func.count(User.id)).where(
                    User.tenant_id == tenant_id,
                    User.deleted_at.is_(None),
                    User.is_active.is_(True),
                )
            )
        ).scalar_one()
        or 0
    )
    topics = int(
        (
            await db.execute(
                select(func.count(ForumTopic.id)).where(
                    ForumTopic.tenant_id == tenant_id,
                    ForumTopic.deleted_at.is_(None),
                    ForumTopic.moderation_status.in_(("published", "approved", "auto_approved")),
                )
            )
        ).scalar_one()
        or 0
    )
    result = ExploreOverviewResponse(
        stats=ExploreStats(
            resources=len(resources),
            topics=topics,
            members=members,
            tags=len(tag_counts),
        ),
        top_resources=top_resources,
        top_topics=topic_cards,
        top_authors=top_authors,
        top_tags=top_tags,
        generated_at=utcnow(),
    )
    if production_cache_enabled():
        _overview_cache.set(cache_key, result)
    return result


@router.get("/following", response_model=FollowingFeedResponse)
async def following(
    limit: int = Query(default=6, ge=1, le=12),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FollowingFeedResponse:
    """A social feed, not a recommendation engine.

    It asks three concrete questions: what did the authors I follow publish,
    what appeared in directions I subscribe to, and which watched threads
    moved? Empty lists are valid — the UI explains how to fill them.
    """
    tenant_id = require_tenant_id()
    author_names = list(
        (
            await db.execute(
                select(AuthorFollow.author_name).where(
                    AuthorFollow.tenant_id == tenant_id,
                    AuthorFollow.user_id == current_user.id,
                )
            )
        )
        .scalars()
        .all()
    )
    disciplines = list(
        (
            await db.execute(
                select(DisciplineSubscription.discipline).where(
                    DisciplineSubscription.tenant_id == tenant_id,
                    DisciplineSubscription.user_id == current_user.id,
                )
            )
        )
        .scalars()
        .all()
    )
    watch_rows = (
        await db.execute(
            select(ForumTopicFollow.topic_id, ForumTopicFollow.last_read_at).where(
                ForumTopicFollow.tenant_id == tenant_id,
                ForumTopicFollow.user_id == current_user.id,
            )
        )
    ).all()
    watched_topic_ids = [tid for tid, _ in watch_rows]
    watch_read_at = {tid: read_at for tid, read_at in watch_rows}

    followed_owner_ids: set[int] = set()
    if author_names:
        users = (
            (
                await db.execute(
                    select(User).where(
                        User.tenant_id == tenant_id,
                        User.deleted_at.is_(None),
                        or_(User.username.in_(author_names), User.display_name.in_(author_names)),
                    )
                )
            )
            .scalars()
            .all()
        )
        followed_owner_ids = {user.id for user in users}

    resource_conditions = []
    if followed_owner_ids:
        resource_conditions.append(Resource.owner_id.in_(followed_owner_ids))
    if disciplines:
        resource_conditions.append(Resource.discipline.in_(disciplines))
    resources: list[Resource] = []
    if resource_conditions:
        resources = list(
            (
                await db.execute(
                    select(Resource)
                    .where(
                        Resource.tenant_id == tenant_id,
                        *public_conditions(),
                        or_(*resource_conditions),
                    )
                    .order_by(Resource.publish_at.desc(), Resource.id.desc())
                    .limit(limit)
                )
            )
            .scalars()
            .all()
        )

    topic_conditions = []
    if followed_owner_ids:
        topic_conditions.append(ForumTopic.author_id.in_(followed_owner_ids))
    if watched_topic_ids:
        topic_conditions.append(ForumTopic.id.in_(watched_topic_ids))
    topics: list[ForumTopic] = []
    if topic_conditions:
        topics = list(
            (
                await db.execute(
                    select(ForumTopic)
                    .where(
                        ForumTopic.tenant_id == tenant_id,
                        ForumTopic.deleted_at.is_(None),
                        ForumTopic.moderation_status.in_(
                            ("published", "approved", "auto_approved")
                        ),
                        or_(*topic_conditions),
                    )
                    .order_by(func.coalesce(ForumTopic.last_reply_at, ForumTopic.created_at).desc())
                    .limit(limit)
                )
            )
            .scalars()
            .all()
        )

    series_cards: list[FollowingSeriesCard] = []
    if followed_owner_ids:
        owned_lists = list(
            (
                await db.execute(
                    select(ReadingList)
                    .where(
                        ReadingList.tenant_id == tenant_id,
                        ReadingList.user_id.in_(followed_owner_ids),
                        ReadingList.visibility == "public",
                    )
                    .options(selectinload(ReadingList.items).selectinload(ReadingListItem.resource))
                    .order_by(ReadingList.updated_at.desc(), ReadingList.id.desc())
                    .limit(limit)
                )
            )
            .scalars()
            .all()
        )
        issue_ids = {
            int(item.resource.issue_id)
            for rl in owned_lists
            for item in rl.items
            if item.resource is not None and item.resource.issue_id is not None
        }
        public_issue_ids = await visible_issue_ids(db, tenant_id, issue_ids)
        series_owners = await _user_map(db, {rl.user_id for rl in owned_lists if rl.user_id})
        for rl in owned_lists:
            public_items = [
                item
                for item in rl.items
                if item.resource is not None
                and is_public(item.resource)
                and (
                    item.resource.issue_id is None
                    or int(item.resource.issue_id) in public_issue_ids
                )
            ]
            if not public_items:
                continue
            owner = series_owners.get(rl.user_id)
            series_cards.append(
                FollowingSeriesCard(
                    id=rl.id,
                    name=rl.name,
                    description=rl.description,
                    item_count=len(public_items),
                    owner_username=owner.username if owner else None,
                    owner_display_name=owner.display_name if owner else None,
                    updated_at=rl.updated_at,
                    preview_titles=[
                        item.resource.short_title or item.resource.title
                        for item in public_items[:3]
                    ],
                )
            )

    return FollowingFeedResponse(
        resources=await _resource_cards(db, resources, limit=limit),
        topics=await _topic_cards(
            db,
            topics,
            limit=limit,
            unread_ids={
                row.id
                for row in topics
                if row.id in watch_read_at
                and row.last_reply_at is not None
                and (watch_read_at[row.id] is None or row.last_reply_at > watch_read_at[row.id])
            },
        ),
        series=series_cards,
        followed_authors=len(followed_owner_ids),
        subscribed_disciplines=len(disciplines),
        followed_topics=len(watched_topic_ids),
        generated_at=utcnow(),
    )


@router.get("/first-lines", response_model=FirstLinesResponse)
async def first_lines(
    limit: int = Query(default=5, ge=1, le=8),
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_current_user_optional),
) -> FirstLinesResponse:
    """An index of first lines for the newest published works.

    Someone with ten minutes and no title in mind chooses by how a piece
    begins, how long it takes and whether people are already talking about it.
    Openings and margin quotes are body text: they are returned only to viewers
    who may read manuscripts. Everyone else gets the author's own summary,
    reading time and the size of the conversation, which are public.
    """
    tenant_id = require_tenant_id()
    shows_openings = viewer_can_read_bodies(viewer)
    # 排序键是库里的生成列 sort_at（= coalesce(publish_at, created_at)），
    # 与 ix_resources_tenant_sort 对得上；口径不变，只是别让 ORDER BY 里
    # 现算表达式、索引没法用。
    order = Resource.sort_at
    rows = list(
        (
            await db.execute(
                select(Resource)
                .where(Resource.tenant_id == tenant_id, *public_conditions())
                .order_by(order.desc(), Resource.id.desc())
                .limit(limit)
            )
        )
        .scalars()
        .all()
    )
    total_works = int(
        (
            await db.execute(
                select(func.count(Resource.id)).where(
                    Resource.tenant_id == tenant_id, *public_conditions()
                )
            )
        ).scalar_one()
        or 0
    )
    openings = await openings_for(
        db,
        tenant_id=tenant_id,
        resources=[(row.id, row.title or "", row.abstract or "") for row in rows],
    )

    ids = [row.id for row in rows]
    margin_counts: dict[int, int] = {}
    latest: dict[int, ForumTopic] = {}
    if ids:
        visible = ForumTopic.moderation_status.in_(("published", "approved", "auto_approved"))
        for paper_id, count in (
            await db.execute(
                select(ForumTopic.paper_id, func.count(ForumTopic.id))
                .where(
                    ForumTopic.tenant_id == tenant_id,
                    ForumTopic.deleted_at.is_(None),
                    ForumTopic.paper_id.in_(ids),
                    visible,
                )
                .group_by(ForumTopic.paper_id)
            )
        ).all():
            margin_counts[int(paper_id)] = int(count)
        for topic in (
            (
                await db.execute(
                    select(ForumTopic)
                    .where(
                        ForumTopic.tenant_id == tenant_id,
                        ForumTopic.deleted_at.is_(None),
                        ForumTopic.paper_id.in_(ids),
                        visible,
                    )
                    .order_by(
                        func.coalesce(ForumTopic.last_reply_at, ForumTopic.created_at).desc(),
                        ForumTopic.id.desc(),
                    )
                    .limit(len(ids) * 8)
                )
            )
            .scalars()
            .all()
        ):
            latest.setdefault(int(topic.paper_id), topic)

    owners = await _user_map(db, {row.owner_id for row in rows if row.owner_id})
    cards: list[FirstLineCard] = []
    for row in rows:
        owner = owners.get(row.owner_id) if row.owner_id else None
        found = openings.get(row.id)
        topic = latest.get(row.id)
        cards.append(
            FirstLineCard(
                id=row.id,
                title=row.title,
                short_title=row.short_title,
                author_name=(
                    (owner.display_name or owner.username)
                    if owner
                    else ((row.authors or ["佚名"])[0])
                ),
                author_username=owner.username if owner else None,
                content_track=row.content_track,
                content_genre=row.content_genre,
                discipline=row.discipline,
                year=row.year,
                published_at=row.publish_at or row.created_at,
                note=_plain_excerpt(row.preview or row.abstract or "", 160),
                opening=found.text if (found and shows_openings) else None,
                lang=found.lang if found else None,
                reading_minutes=(found.minutes or None) if found else None,
                margin_count=margin_counts.get(row.id, 0),
                margin_latest=(
                    FirstLineMargin(
                        topic_id=topic.id,
                        title=topic.title,
                        quote=topic.passage_quote if shows_openings else None,
                    )
                    if topic is not None
                    else None
                ),
            )
        )
    return FirstLinesResponse(
        data=cards,
        total_works=total_works,
        shows_openings=shows_openings,
        generated_at=utcnow(),
    )


class HotCard(BaseModel):
    rank: int
    topic_id: int
    title: str
    kind: str
    reply_count: int
    agree_count: int
    view_count: int
    score: float
    age_hours: float
    last_activity_at: datetime


class HotResponse(BaseModel):
    window: Literal["24h", "7d"]
    generated_at: datetime
    items: list[HotCard]


def _hours_since(now: datetime, then: datetime) -> float:
    """小时数，兼容 DB 读回来的 naive datetime 与 aware 的 utcnow。"""
    if then.tzinfo is None:
        then = then.replace(tzinfo=now.tzinfo)
    return max((now - then).total_seconds() / 3600, 0.1)


@router.get("/hot", response_model=HotResponse)
async def hot(
    window: Literal["24h", "7d"] = Query(default="7d"),
    limit: int = Query(default=20, ge=5, le=50),
    db: AsyncSession = Depends(get_db),
    _viewer: User | None = Depends(get_current_user_optional),
) -> HotResponse:
    """站内热榜：24 小时与 7 天两个窗口。

    分数必须随时间衰减，否则老帖的累计回帖会永久压住新内容：
        score = (回帖*2 + 赞同 + 有用*0.8 + 浏览*0.1) / (小时数 + 2)^1.5
    浏览只给 0.1，点开不等于认可——和知乎热榜把"浏览"当弱信号是一个道理。
    只收窗口内有活动的帖子（新发或新回），内容少时榜会短，这是诚实的，
    比塞一批没人看的旧帖凑数强。
    """
    tenant_id = require_tenant_id()
    now = utcnow()
    hours = 24 if window == "24h" else 168
    since = now - timedelta(hours=hours)
    topics = list(
        (
            await db.execute(
                select(ForumTopic)
                .where(
                    ForumTopic.tenant_id == tenant_id,
                    ForumTopic.deleted_at.is_(None),
                    ForumTopic.moderation_status.in_(("published", "approved", "auto_approved")),
                    or_(ForumTopic.last_reply_at >= since, ForumTopic.created_at >= since),
                )
                .limit(400)
            )
        )
        .scalars()
        .all()
    )
    if not topics:
        return HotResponse(window=window, generated_at=now, items=[])

    ids = [row.id for row in topics]
    reaction_rows = (
        await db.execute(
            select(ForumReaction.target_id, ForumReaction.kind, func.count(ForumReaction.id))
            .where(
                ForumReaction.tenant_id == tenant_id,
                ForumReaction.target_type == "topic",
                ForumReaction.target_id.in_(ids),
            )
            .group_by(ForumReaction.target_id, ForumReaction.kind)
        )
    ).all()
    agree: dict[int, int] = {}
    helpful: dict[int, int] = {}
    for target_id, kind, count in reaction_rows:
        if kind == "agree":
            agree[int(target_id)] = int(count)
        elif kind == "helpful":
            helpful[int(target_id)] = int(count)

    scored: list[tuple[float, datetime, ForumTopic]] = []
    for topic in topics:
        last = topic.last_reply_at or topic.created_at
        age = _hours_since(now, last)
        engagement = (
            (topic.reply_count or 0) * 2
            + agree.get(topic.id, 0)
            + helpful.get(topic.id, 0) * 0.8
            + (topic.view_count or 0) * 0.1
        )
        scored.append((engagement / ((age + 2) ** 1.5), last, topic))
    scored.sort(key=lambda item: (item[0], item[1]), reverse=True)
    # 原始分值随窗口衰减到 0.0x，直接 round(3) 会把长尾全压成 0.000，
    # 前端画出来的热度条条条一样长。这里按榜首归一化成 0–100 的相对热度，
    # 排序仍在原始分值上做，归一化只影响展示。
    top_score = scored[0][0] if scored else 0.0

    return HotResponse(
        window=window,
        generated_at=now,
        items=[
            HotCard(
                rank=index + 1,
                topic_id=topic.id,
                title=topic.title,
                kind=topic.kind,
                reply_count=topic.reply_count or 0,
                agree_count=agree.get(topic.id, 0),
                view_count=topic.view_count or 0,
                score=round(score / top_score * 100, 1) if top_score > 0 else 0.0,
                age_hours=round(_hours_since(now, topic.last_reply_at or topic.created_at), 1),
                last_activity_at=topic.last_reply_at or topic.created_at,
            )
            for index, (score, _last, topic) in enumerate(scored[:limit])
        ],
    )
