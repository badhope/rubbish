"""Library API routes — member-curated reading lists.

Read/write split:

- Write endpoints (create / update / delete / add-remove item) are
  owner-only. The SELECT for ``list_id`` includes ``user_id == current_user.id``,
  so a missing-or-owned-by-someone-else list both surface as 404 (no existence
  leak).
- Read endpoints carry a visibility gate: the owner always reads; a
  ``public`` list is readable by anyone (anonymous included); a ``private``
  list owned by someone else surfaces as 403 (frontend jumps to login on
  403); a missing list still 404.

Adding/removing items is idempotent:

- Re-adding an existing resource returns the current list state (201).
- Removing a non-present resource returns 204 (no-op).

The (list_id, resource_id) uniqueness is enforced at the DB level;
the route checks first to skip the IntegrityError round-trip in the
common case, and falls back to rollback + return-current if a race
hits the constraint.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import and_, desc, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.deps import get_current_user, get_current_user_optional
from app.api.levels import require_reader
from app.core.db import get_db, paginate
from app.core.logging import get_logger
from app.core.tenant import get_current_tenant_id
from app.core.time import utcnow
from app.domain.catalog.models import Resource
from app.domain.catalog.visibility import (
    in_public_issue,
    is_public,
    public_conditions,
    visible_issue_ids,
)
from app.domain.library.models import ReadingList, ReadingListItem, SeriesSubscription
from app.domain.notifications import services as notifications
from app.interfaces.http.library.schemas import (
    MessageResponse,
    ReadingListCreate,
    ReadingListDetailResponse,
    ReadingListItemCreate,
    ReadingListItemResponse,
    ReadingListListResponse,
    ReadingListResponse,
    ReadingListUpdate,
    SeriesSubscriptionStatus,
)
from app.models import User

router = APIRouter(prefix="/reading-lists", tags=["library"])
logger = get_logger("rubbish.library")

DEFAULT_PAGE_SIZE = 20
MAX_PAGE_SIZE = 100


async def _load_owned_list(db: AsyncSession, list_id: int, user: User) -> ReadingList:
    """Load a list owned by ``user``; 404 if missing or owned by someone else.

    Eager-loads ``items.resource`` so the detail response serializes
    without N+1. Uses ``populate_existing`` so a reload after a commit
    reflects newly added/removed items instead of the identity-map cache.
    Filters by tenant too — a list_id from another tenant must 404.
    """
    rl = (
        await db.execute(
            select(ReadingList)
            .where(
                ReadingList.id == list_id,
                ReadingList.user_id == user.id,
                ReadingList.tenant_id == user.tenant_id,
            )
            .options(selectinload(ReadingList.items).selectinload(ReadingListItem.resource))
            .execution_options(populate_existing=True)
        )
    ).scalar_one_or_none()
    if rl is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Reading list not found",
        )
    return rl


async def _load_readable_list(db: AsyncSession, list_id: int, user: User | None) -> ReadingList:
    """Load a list for read: owner always readable; public readable by anyone.

    Private lists owned by someone else surface as 403 (frontend jumps to login
    on 403); a missing list still 404. Cross-tenant lists 404 as well.
    """
    tenant_id = get_current_tenant_id()
    rl = (
        await db.execute(
            select(ReadingList)
            .where(ReadingList.id == list_id)
            .where(
                ReadingList.tenant_id == tenant_id
                if tenant_id is not None
                else ReadingList.tenant_id.is_not(None)
            )
            .options(selectinload(ReadingList.items).selectinload(ReadingListItem.resource))
            .execution_options(populate_existing=True)
        )
    ).scalar_one_or_none()
    if rl is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Reading list not found",
        )
    if user is not None and rl.user_id == user.id:
        return rl
    if rl.visibility == "public":
        return rl
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="This reading list is private",
    )


async def _owner_map(db: AsyncSession, user_ids: set[int]) -> dict[int, tuple[str, str | None]]:
    """Batch-resolve list owners so the public index does not do N+1 queries."""
    if not user_ids:
        return {}
    rows = (
        await db.execute(
            select(User.id, User.username, User.display_name).where(User.id.in_(user_ids))
        )
    ).all()
    return {int(row[0]): (row[1], row[2]) for row in rows}


def _with_owner[PayloadT: (ReadingListResponse, ReadingListDetailResponse)](
    payload: PayloadT,
    rl: ReadingList,
    owners: dict[int, tuple[str, str | None]] | None,
) -> PayloadT:
    username, display_name = (owners or {}).get(rl.user_id, (None, None))
    if username is None:
        return payload
    return payload.model_copy(
        update={"owner_username": username, "owner_display_name": display_name}
    )


def _visible_items(rl: ReadingList, public_issue_ids: set[int]) -> list[ReadingListItemResponse]:
    """Only public catalog records may appear in a list shown to other readers."""
    return [
        ReadingListItemResponse.model_validate(item)
        for item in rl.items
        if is_public(item.resource)
        and (item.resource.issue_id is None or int(item.resource.issue_id) in public_issue_ids)
    ]


async def _subscriber_counts(
    db: AsyncSession, tenant_id: object, list_ids: set[int]
) -> dict[int, int]:
    """Bulk subscriber counts, one query for a page of lists."""
    if not list_ids:
        return {}
    rows = (
        await db.execute(
            select(
                SeriesSubscription.reading_list_id,
                func.count(SeriesSubscription.id),
            )
            .where(
                SeriesSubscription.tenant_id == tenant_id,
                SeriesSubscription.reading_list_id.in_(list_ids),
            )
            .group_by(SeriesSubscription.reading_list_id)
        )
    ).all()
    return {int(list_id): int(count) for list_id, count in rows}


async def _subscription_snapshot(
    db: AsyncSession, rl: ReadingList, user: User | None
) -> tuple[int, bool]:
    counts = await _subscriber_counts(db, rl.tenant_id, {rl.id})
    count = counts.get(rl.id, 0)
    if user is None or user.id == rl.user_id:
        return count, False
    subscribed = (
        await db.execute(
            select(SeriesSubscription.id).where(
                SeriesSubscription.tenant_id == rl.tenant_id,
                SeriesSubscription.user_id == user.id,
                SeriesSubscription.reading_list_id == rl.id,
            )
        )
    ).scalar_one_or_none()
    return count, subscribed is not None


async def _notify_series_update(db: AsyncSession, rl: ReadingList, resource_id: int) -> int:
    """Tell subscribers about one new public work in a public series."""
    resource = (
        await db.execute(
            select(Resource).where(
                Resource.id == resource_id,
                Resource.tenant_id == rl.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if resource is None:
        return 0
    subscribers = (
        await db.execute(
            select(SeriesSubscription.user_id).where(
                SeriesSubscription.tenant_id == rl.tenant_id,
                SeriesSubscription.reading_list_id == rl.id,
            )
        )
    ).scalars()
    sent = 0
    for user_id in subscribers:
        if int(user_id) == rl.user_id:
            continue
        created = await notifications.create(
            db,
            tenant_id=rl.tenant_id,
            user_id=int(user_id),
            type_="series.update",
            title=f"系列更新：{resource.title}",
            body=f"你订阅的《{rl.name}》新增了《{resource.title}》，可以按顺序继续读。",
            related_type="reading_list",
            related_id=str(rl.id),
        )
        if created is not None:
            sent += 1
    return sent


def _list_payload(
    rl: ReadingList,
    owners: dict[int, tuple[str, str | None]] | None,
    *,
    public_view: bool,
    public_issue_ids: set[int] | None = None,
    subscriber_count: int = 0,
) -> ReadingListResponse:
    payload = ReadingListResponse.model_validate(rl)
    payload = payload.model_copy(update={"subscriber_count": subscriber_count})
    if public_view:
        payload = payload.model_copy(
            update={"items": _visible_items(rl, public_issue_ids or set())}
        )
    return _with_owner(payload, rl, owners)


def _detail_payload(
    rl: ReadingList,
    user: User | None,
    owners: dict[int, tuple[str, str | None]] | None = None,
    *,
    public_issue_ids: set[int] | None = None,
    subscriber_count: int = 0,
    is_subscribed: bool = False,
) -> ReadingListDetailResponse:
    """Serialize a list with an explicit owner flag and public-only items.

    ``model_validate`` alone cannot know who is reading; without this flag the
    frontend defaults to owner and shows edit/remove controls on public lists
    owned by someone else. More importantly, a public list must not disclose
    the titles of resources that are still draft or scheduled.
    """
    payload = ReadingListDetailResponse.model_validate(rl)
    is_owner = bool(user is not None and rl.user_id == user.id)
    if not is_owner:
        payload = payload.model_copy(
            update={"items": _visible_items(rl, public_issue_ids or set())}
        )
    payload = payload.model_copy(
        update={
            "is_owner": is_owner,
            "subscriber_count": subscriber_count,
            "is_subscribed": is_subscribed,
        }
    )
    return _with_owner(payload, rl, owners)


@router.get("", response_model=ReadingListListResponse)
async def list_my_lists(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReadingListListResponse:
    """List the current user's reading lists, newest first."""
    # Eager-load items so item_count computes without per-row queries.
    base = (
        select(ReadingList)
        .where(
            ReadingList.user_id == current_user.id,
            ReadingList.tenant_id == current_user.tenant_id,
        )
        .options(selectinload(ReadingList.items))
    )
    rows, meta = await paginate(
        db,
        base,
        page=page,
        page_size=page_size,
        order_by=(desc(ReadingList.updated_at), ReadingList.id.asc()),
    )
    owners = await _owner_map(db, {rl.user_id for rl in rows})
    counts = await _subscriber_counts(db, current_user.tenant_id, {rl.id for rl in rows})
    return ReadingListListResponse(
        data=[
            _list_payload(
                rl,
                owners,
                public_view=False,
                subscriber_count=counts.get(rl.id, 0),
            )
            for rl in rows
        ],
        meta=meta,
    )


@router.get("/public", response_model=ReadingListListResponse)
async def list_public_lists(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
) -> ReadingListListResponse:
    """List public reading lists, newest first. Anonymous-friendly.

    Item counts and previews are filtered to publicly visible catalog records:
    a public list is a storefront, not a side channel for scheduled drafts.
    """
    tenant_id = get_current_tenant_id()
    base = select(ReadingList).where(ReadingList.visibility == "public")
    if tenant_id is not None:
        base = base.where(ReadingList.tenant_id == tenant_id)
    base = base.options(selectinload(ReadingList.items).selectinload(ReadingListItem.resource))
    rows, meta = await paginate(
        db,
        base,
        page=page,
        page_size=page_size,
        order_by=(desc(ReadingList.updated_at), ReadingList.id.asc()),
    )
    owners = await _owner_map(db, {rl.user_id for rl in rows})
    issue_ids = {
        int(item.resource.issue_id)
        for rl in rows
        for item in rl.items
        if item.resource is not None and item.resource.issue_id is not None
    }
    public_issues = (
        await visible_issue_ids(db, tenant_id, issue_ids) if tenant_id is not None else set()
    )
    counts = (
        await _subscriber_counts(db, tenant_id, {rl.id for rl in rows})
        if tenant_id is not None
        else {}
    )
    return ReadingListListResponse(
        data=[
            _list_payload(
                rl,
                owners,
                public_view=True,
                public_issue_ids=public_issues,
                subscriber_count=counts.get(rl.id, 0),
            )
            for rl in rows
        ],
        meta=meta,
    )


@router.get("/subscribed", response_model=ReadingListListResponse)
async def list_subscribed_series(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReadingListListResponse:
    """Public series this reader subscribes to, most recently subscribed first.

    A series that later turns private disappears from this shelf instead of
    exposing its current contents; the subscription row remains so turning it
    public again restores the relationship without re-subscribing.
    """
    base = (
        select(ReadingList)
        .join(
            SeriesSubscription,
            and_(
                SeriesSubscription.reading_list_id == ReadingList.id,
                SeriesSubscription.tenant_id == ReadingList.tenant_id,
                SeriesSubscription.user_id == current_user.id,
            ),
        )
        .where(
            ReadingList.tenant_id == current_user.tenant_id,
            ReadingList.visibility == "public",
        )
        .options(selectinload(ReadingList.items).selectinload(ReadingListItem.resource))
    )
    rows, meta = await paginate(
        db,
        base,
        page=page,
        page_size=page_size,
        order_by=(desc(SeriesSubscription.created_at), ReadingList.id.asc()),
    )
    owners = await _owner_map(db, {rl.user_id for rl in rows})
    issue_ids = {
        int(item.resource.issue_id)
        for rl in rows
        for item in rl.items
        if item.resource is not None and item.resource.issue_id is not None
    }
    public_issues = await visible_issue_ids(db, current_user.tenant_id, issue_ids)
    counts = await _subscriber_counts(db, current_user.tenant_id, {rl.id for rl in rows})
    return ReadingListListResponse(
        data=[
            _list_payload(
                rl,
                owners,
                public_view=True,
                public_issue_ids=public_issues,
                subscriber_count=counts.get(rl.id, 0),
            )
            for rl in rows
        ],
        meta=meta,
    )


async def _assert_public_series_allowed(db: AsyncSession, current_user: User) -> None:
    """公开专栏准入：发过至少 1 篇作品，且最多 3 个公开列表。

    创建和把已有私有列表改为公开必须共用同一套规则，否则可以先建私有再改公开绕过。
    """
    from app.domain.submission.models import Submission

    accepted_work = (
        await db.execute(
            select(Submission.id)
            .where(
                Submission.tenant_id == current_user.tenant_id,
                Submission.submitted_by == current_user.id,
                Submission.status == "accepted",
            )
            .limit(1)
        )
    ).scalar_one_or_none()
    if accepted_work is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="发布过至少 1 篇作品后才能创建公开专栏",
        )
    public_count = int(
        (
            await db.execute(
                select(func.count(ReadingList.id)).where(
                    ReadingList.tenant_id == current_user.tenant_id,
                    ReadingList.user_id == current_user.id,
                    ReadingList.visibility == "public",
                )
            )
        ).scalar_one()
    )
    if public_count >= 3:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="公开专栏最多创建 3 个",
        )


@router.post(
    "",
    response_model=ReadingListDetailResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_list(
    payload: ReadingListCreate,
    current_user: User = Depends(require_reader),
    db: AsyncSession = Depends(get_db),
) -> ReadingListDetailResponse:
    """Create a new reading list owned by the current user (L2+).

    公开专栏（visibility=public）规则：发过至少 1 篇作品才能开，最多 3 个；
    私人收藏列表不受这两个限制。
    """
    if (payload.visibility or "private") == "public":
        await _assert_public_series_allowed(db, current_user)
    rl = ReadingList(
        tenant_id=current_user.tenant_id,
        user_id=current_user.id,
        name=payload.name,
        description=payload.description,
        visibility=payload.visibility or "private",
    )
    db.add(rl)
    try:
        await db.flush()
        from app.domain.gamification import service as gamification

        await gamification.award(
            db, current_user, "library.create", ref_type="list", ref_id=str(rl.id)
        )
        await db.commit()
    except IntegrityError as exc:
        # (tenant, user, name) collision — same name already exists.
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A list with this name already exists",
        ) from exc
    # Reload with items eager-loaded (a fresh list has none, but this
    # keeps the response shape consistent with other endpoints).
    rl = await _load_owned_list(db, rl.id, current_user)
    return _detail_payload(rl, current_user)


@router.get("/item-ids")
async def my_library_resource_ids(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, list[int]]:
    """当前用户所有合集里出现过的作品 id，一次查完。

    详情页的「已收藏」按钮原先先拉 100 个合集，再逐个请求合集详情汇总；
    合集越多，首屏越多串行/并发请求。这里把汇总放到一条 SQL，前端只问一次。
    """
    rows = (
        await db.execute(
            select(ReadingListItem.resource_id)
            .join(ReadingList, ReadingList.id == ReadingListItem.reading_list_id)
            .where(
                ReadingList.user_id == current_user.id,
                ReadingList.tenant_id == current_user.tenant_id,
                ReadingListItem.tenant_id == current_user.tenant_id,
            )
            .distinct()
            .order_by(ReadingListItem.resource_id.asc())
        )
    ).scalars()
    return {"resource_ids": [int(resource_id) for resource_id in rows]}


@router.get("/{list_id}", response_model=ReadingListDetailResponse)
async def get_list(
    list_id: int,
    current_user: User | None = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
) -> ReadingListDetailResponse:
    """Get a single list with its items. Public lists are readable by anyone;
    private lists are owner-only (403 for other readers)."""
    rl = await _load_readable_list(db, list_id, current_user)
    owners = await _owner_map(db, {rl.user_id})
    is_owner = bool(current_user is not None and rl.user_id == current_user.id)
    public_issues: set[int] = set()
    if not is_owner:
        issue_ids = {
            int(item.resource.issue_id)
            for item in rl.items
            if item.resource is not None and item.resource.issue_id is not None
        }
        public_issues = await visible_issue_ids(db, rl.tenant_id, issue_ids)
    subscriber_count, is_subscribed = await _subscription_snapshot(db, rl, current_user)
    return _detail_payload(
        rl,
        current_user,
        owners,
        public_issue_ids=public_issues,
        subscriber_count=subscriber_count,
        is_subscribed=is_subscribed,
    )


@router.get("/{list_id}/subscription", response_model=SeriesSubscriptionStatus)
async def get_series_subscription(
    list_id: int,
    current_user: User | None = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
) -> SeriesSubscriptionStatus:
    """Public series status; anonymous callers see the count but not a subscription."""
    rl = await _load_readable_list(db, list_id, current_user)
    if rl.visibility != "public":
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Series not found")
    count, subscribed = await _subscription_snapshot(db, rl, current_user)
    return SeriesSubscriptionStatus(subscribed=subscribed, subscriber_count=count)


@router.post("/{list_id}/subscribe", response_model=SeriesSubscriptionStatus)
async def subscribe_series(
    list_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SeriesSubscriptionStatus:
    """Subscribe to a public series. Idempotent: subscribing twice is a no-op."""
    rl = await _load_readable_list(db, list_id, current_user)
    if rl.visibility != "public":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Series is private")
    if rl.user_id == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot subscribe to your own series",
        )
    existing = (
        await db.execute(
            select(SeriesSubscription.id).where(
                SeriesSubscription.tenant_id == current_user.tenant_id,
                SeriesSubscription.user_id == current_user.id,
                SeriesSubscription.reading_list_id == rl.id,
            )
        )
    ).scalar_one_or_none()
    if existing is None:
        db.add(
            SeriesSubscription(
                tenant_id=current_user.tenant_id,
                user_id=current_user.id,
                reading_list_id=rl.id,
            )
        )
        try:
            await db.commit()
        except IntegrityError:
            await db.rollback()
            # 并发重复订阅：rollback 过期了 rl/current_user，重取后再算快照。
            await db.refresh(current_user)
            rl = await _load_readable_list(db, list_id, current_user)
    count, _ = await _subscription_snapshot(db, rl, current_user)
    return SeriesSubscriptionStatus(subscribed=True, subscriber_count=count)


@router.delete("/{list_id}/subscribe", response_model=SeriesSubscriptionStatus)
async def unsubscribe_series(
    list_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SeriesSubscriptionStatus:
    """Unsubscribe. Idempotent: unsubscribing when not subscribed is a no-op."""
    rl = await _load_readable_list(db, list_id, current_user)
    if rl.visibility != "public":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Series is private")
    existing = (
        await db.execute(
            select(SeriesSubscription).where(
                SeriesSubscription.tenant_id == current_user.tenant_id,
                SeriesSubscription.user_id == current_user.id,
                SeriesSubscription.reading_list_id == rl.id,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        await db.delete(existing)
        await db.commit()
    count, _ = await _subscription_snapshot(db, rl, current_user)
    return SeriesSubscriptionStatus(subscribed=False, subscriber_count=count)


@router.patch("/{list_id}", response_model=ReadingListDetailResponse)
async def update_list(
    list_id: int,
    payload: ReadingListUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReadingListDetailResponse:
    """Update a list's name/description/visibility. Owner-only."""
    rl = await _load_owned_list(db, list_id, current_user)
    update_data = payload.model_dump(exclude_unset=True)
    # 私有改公开同样受公开专栏准入限制，不能成为绕过创建校验的后门。
    if update_data.get("visibility") == "public" and rl.visibility != "public":
        await _assert_public_series_allowed(db, current_user)
    for field, value in update_data.items():
        # description 允许清空成 null；name/visibility 是 NOT NULL，显式传
        # null 时忽略而不是把半条坏数据写进库。
        if value is None and field != "description":
            continue
        setattr(rl, field, value)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A list with this name already exists",
        ) from exc
    rl = await _load_owned_list(db, list_id, current_user)
    return _detail_payload(rl, current_user)


@router.delete("/{list_id}", response_model=MessageResponse)
async def delete_list(
    list_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    """Delete a list and all its items. Owner-only."""
    rl = await _load_owned_list(db, list_id, current_user)
    await db.delete(rl)
    await db.commit()
    return MessageResponse(message="Reading list deleted")


@router.post(
    "/{list_id}/items",
    response_model=ReadingListDetailResponse,
    status_code=status.HTTP_201_CREATED,
)
async def add_item(
    list_id: int,
    payload: ReadingListItemCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReadingListDetailResponse:
    """Add a resource to a list. Idempotent: re-adding is a no-op.

    Returns 201 even when the item already exists; the response body is
    the current list state either way.
    """
    rl = await _load_owned_list(db, list_id, current_user)

    # Verify the resource exists before linking (FK would catch this
    # with a 500, but a 404 is friendlier). Scope by tenant too — a
    # resource_id from another tenant must 404.
    # 只查 id 列（F5 列剪枝），存在性判断不需要整行。
    exists = (
        await db.execute(
            select(Resource.id).where(
                Resource.id == payload.resource_id,
                Resource.tenant_id == current_user.tenant_id,
                # 与公开面同口径：排期中的期号不能被加入阅读列表
                # （否则 201/404 的差异会泄露它存在）。
                *public_conditions(),
                in_public_issue(current_user.tenant_id),
            )
        )
    ).scalar_one_or_none()
    if exists is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Resource not found",
        )

    # Skip the IntegrityError round-trip in the common case; the unique
    # constraint still catches concurrent inserts.
    existing = (
        await db.execute(
            select(ReadingListItem).where(
                ReadingListItem.reading_list_id == rl.id,
                ReadingListItem.resource_id == payload.resource_id,
                ReadingListItem.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if existing is None:
        # The list is a product, not an immutable table: adding an item is
        # activity, so public sorting and "更新于" must move with it.
        rl.updated_at = utcnow()
        db.add(
            ReadingListItem(
                tenant_id=current_user.tenant_id,
                reading_list_id=rl.id,
                resource_id=payload.resource_id,
            )
        )
        try:
            await db.commit()
        except IntegrityError:
            # Race: another request added the same item. rollback expires every
            # ORM instance, so refresh the viewer before reloading the list.
            await db.rollback()
            await db.refresh(current_user)
        else:
            # Notify series subscribers only after the item is actually public.
            # Notification failure must not make a successful add look failed.
            if rl.visibility == "public":
                try:
                    await _notify_series_update(db, rl, payload.resource_id)
                    await db.commit()
                except Exception:
                    await db.rollback()
                    await db.refresh(current_user)
                    logger.exception(
                        "series_update_notify_failed list_id=%s resource_id=%s",
                        list_id,
                        payload.resource_id,
                    )

    # Reload to reflect the (possibly new) item set + eager-load resource.
    rl = await _load_owned_list(db, list_id, current_user)
    return _detail_payload(rl, current_user)


@router.delete(
    "/{list_id}/items/{resource_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def remove_item(
    list_id: int,
    resource_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Remove a resource from a list. Idempotent: removing a non-present
    resource is a no-op (still 204)."""
    rl = await _load_owned_list(db, list_id, current_user)
    item = (
        await db.execute(
            select(ReadingListItem).where(
                ReadingListItem.reading_list_id == rl.id,
                ReadingListItem.resource_id == resource_id,
                ReadingListItem.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if item is not None:
        rl.updated_at = utcnow()
        await db.delete(item)
        await db.commit()
