"""Only the public projection may leave the owner's growth page."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.gamification.badges import BADGE_BY_KEY, badge_payload
from app.domain.gamification.models import UserAchievement
from app.models import User


def displayable(key: str) -> bool:
    spec = BADGE_BY_KEY.get(key)
    return spec is not None and not spec.secret


def preferences(value: dict[str, Any] | None, owned: set[str]) -> dict[str, Any]:
    value = value or {}
    allowed = {key for key in owned if displayable(key)}
    hidden = [key for key in value.get("hidden", []) if key in allowed]
    featured = [key for key in value.get("featured", []) if key in allowed and key not in hidden][
        :5
    ]
    primary = value.get("primary")
    return {
        "visible": value.get("visible", True),
        "featured": featured,
        "primary": primary if primary in featured else None,
        "hidden": hidden,
    }


async def public_wall(
    db: AsyncSession, user: User
) -> tuple[list[dict[str, object]], list[str], str | None]:
    settings = user.badge_showcase or {}
    if (
        not user.is_active
        or user.deleted_at
        or user.profile_visibility != "public"
        or not settings.get("visible", True)
    ):
        return [], [], None
    rows = (
        await db.execute(
            select(UserAchievement.badge_key, UserAchievement.unlocked_at)
            .where(UserAchievement.user_id == user.id, UserAchievement.tenant_id == user.tenant_id)
            .order_by(UserAchievement.unlocked_at.desc(), UserAchievement.id.desc())
        )
    ).all()
    prefs = preferences(settings, {key for key, _ in rows})
    wall = [
        {**badge_payload(BADGE_BY_KEY[key]), "unlocked_at": stamp.isoformat()}
        for key, stamp in rows
        if displayable(key) and key not in prefs["hidden"]
    ]
    return wall, prefs["featured"], prefs["primary"]


async def primary_medals(
    db: AsyncSession, tenant_id: UUID, ids: set[int]
) -> dict[int, dict[str, object]]:
    """One query per page, no author data for anonymous or private posts."""
    if not ids:
        return {}
    rows = await db.execute(
        select(User.id, User.badge_showcase, UserAchievement.badge_key, UserAchievement.unlocked_at)
        .join(
            UserAchievement,
            (UserAchievement.user_id == User.id)
            & (UserAchievement.tenant_id == User.tenant_id)
            & (UserAchievement.badge_key == User.badge_showcase["primary"].as_string()),
        )
        .where(
            User.tenant_id == tenant_id,
            User.id.in_(ids),
            User.is_active.is_(True),
            User.deleted_at.is_(None),
            User.profile_visibility == "public",
        )
    )
    return {
        uid: {**badge_payload(BADGE_BY_KEY[key]), "unlocked_at": when.isoformat()}
        for uid, settings, key, when in rows
        if displayable(key)
        and settings.get("visible", True)
        and key in settings.get("featured", [])
        and key not in settings.get("hidden", [])
    }


async def author_medals(
    db: AsyncSession, tenant_id: UUID, claimed: dict[int, str]
) -> dict[int, list[dict[str, object]]]:
    """Only an already identified, claimed author can have a featured shelf."""
    if not claimed:
        return {}
    rows = await db.execute(
        select(
            User.id,
            User.username,
            User.badge_showcase,
            UserAchievement.badge_key,
            UserAchievement.unlocked_at,
        )
        .join(
            UserAchievement,
            (UserAchievement.user_id == User.id) & (UserAchievement.tenant_id == User.tenant_id),
        )
        .where(
            User.tenant_id == tenant_id,
            User.id.in_(claimed),
            User.is_active.is_(True),
            User.deleted_at.is_(None),
            User.profile_visibility == "public",
            User.badge_showcase.is_not(None),
        )
    )
    shelves: dict[int, dict[str, dict[str, object]]] = {}
    order: dict[int, list[str]] = {}
    for uid, username, settings, key, when in rows:
        if claimed.get(uid) != username or not settings or not settings.get("visible", True):
            continue
        keys = settings.get("featured", [])
        if key in keys and displayable(key) and key not in settings.get("hidden", []):
            order[uid] = keys
            shelves.setdefault(uid, {})[key] = {
                **badge_payload(BADGE_BY_KEY[key]),
                "unlocked_at": when.isoformat(),
            }
    return {uid: [items[k] for k in order[uid][:5] if k in items] for uid, items in shelves.items()}


async def medal_rates(db: AsyncSession, tenant_id: UUID) -> dict[str, float]:
    active = (User.tenant_id == tenant_id, User.is_active.is_(True), User.deleted_at.is_(None))
    total = await db.scalar(select(func.count(User.id)).where(*active))
    if not total:
        return {}
    counts = await db.execute(
        select(UserAchievement.badge_key, func.count())
        .join(User, User.id == UserAchievement.user_id)
        .where(*active, UserAchievement.tenant_id == tenant_id)
        .group_by(UserAchievement.badge_key)
    )
    return {key: round(count * 100 / total, 2) for key, count in counts if displayable(key)}
