"""User self-management endpoints.

Admin user management (list/create/delete) lives in ``app.api.admin``.
"""

from __future__ import annotations

import re

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import (
    get_current_user,
    get_current_user_optional,
    require_tenant_id,
    user_role_names,
)
from app.core.db import get_db
from app.core.logging import get_logger
from app.core.security import hash_password, is_weak_password, verify_password
from app.domain.forum.contributions import contribution_counts
from app.models import User
from app.schemas import (
    UserResponse,
    UserUpdate,
)

router = APIRouter(prefix="/users", tags=["users"])

logger = get_logger("rubbish.users")


class NotificationPrefsPatch(BaseModel):
    in_app_comment: bool | None = None
    in_app_forum: bool | None = None
    in_app_review: bool | None = None
    in_app_submission: bool | None = None
    email_comment: bool | None = None
    email_forum: bool | None = None
    email_review: bool | None = None
    email_submission: bool | None = None
    in_app_release: bool | None = None
    in_app_publication: bool | None = None
    email_release: bool | None = None
    in_app_dm: bool | None = None
    email_dm: bool | None = None
    email_mention: bool | None = None
    email_accept: bool | None = None
    email_weekly: bool | None = None


class ChangePasswordRequest(BaseModel):
    # Body, not query string: passwords must never appear in URLs
    old_password: str = Field(min_length=1)
    new_password: str = Field(min_length=8, max_length=128)


@router.get("/me", response_model=UserResponse)
async def get_me(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> UserResponse:
    resp = UserResponse.model_validate(current_user)
    resp.roles = await user_role_names(db, current_user)
    from app.api.levels import CURRENT_RULES_VERSION, level_of

    resp.level = await level_of(db, current_user)
    resp.rules_accepted = current_user.rules_ack_version == CURRENT_RULES_VERSION
    return resp


@router.patch("/me", response_model=UserResponse)
async def update_me(
    payload: UserUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> UserResponse:
    """Allow a user to update their own email / username / active flag.

    Email change resets ``is_email_verified`` to False and triggers a new
    verification email (best effort) so the user can re-verify.

    Disabling your own account is permitted — it's the closest thing to
    "delete me" we offer without data-loss risk; an admin can re-enable.
    """
    # 自定义主题色是积分消费项：未解锁前只允许保持默认色。
    if (
        "accent_color" in payload.model_fields_set
        and payload.accent_color is not None
        and payload.accent_color.lower() != (current_user.accent_color or "").lower()
        and not current_user.accent_unlocked
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="自定义主题色需要先在积分中心解锁",
        )

    email_changed = payload.email is not None and payload.email != current_user.email
    if payload.email is not None:
        current_user.email = payload.email
    if email_changed:
        current_user.is_email_verified = False
    if payload.username is not None:
        current_user.username = payload.username
    if payload.is_active is not None:
        current_user.is_active = payload.is_active
    # bio：字段出现即写入（schema 已把空串归一为 None = 清除简介）；
    # 未提供（缺键）时不触碰，与 orcid 的 None-保持不变约定一致。
    if "bio" in payload.model_fields_set:
        current_user.bio = payload.bio
    # 受控学科标签：租户配置了词表才严格校验（与 catalog onto 宽松模式一致）。
    # 科目领域与审稿领域共用同一套 slug，但库存字段分开。
    from app.domain.catalog.models import Discipline

    known_disciplines: set[str] | None = None
    for field_name, label in (
        ("subject_disciplines", "科目领域"),
        ("reviewer_disciplines", "审稿领域"),
    ):
        if field_name not in payload.model_fields_set:
            continue
        values = getattr(payload, field_name)
        if not values:
            continue
        if known_disciplines is None:
            tenant_id = require_tenant_id()
            known_disciplines = set(
                (await db.execute(select(Discipline.slug).where(Discipline.tenant_id == tenant_id)))
                .scalars()
                .all()
            )
        if known_disciplines:
            unknown = [slug for slug in values if slug not in known_disciplines]
            if unknown:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail=f"未知{label}：{', '.join(unknown)}",
                )
    # 扩展资料：字段出现即写入，缺键保持不变。空串在 schema 层已归一为 None。
    for field in (
        "display_name",
        "real_name",
        "affiliation",
        "department",
        "academic_title",
        "research_interests",
        "subject_disciplines",
        "reviewer_tags",
        "reviewer_disciplines",
        "website",
        "google_scholar",
        "location",
        "avatar_url",
        "banner_url",
        "accent_color",
        "contact_email",
        "profile_visibility",
    ):
        if field in payload.model_fields_set:
            setattr(current_user, field, getattr(payload, field))
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email or username already taken in this tenant",
        ) from exc
    await db.refresh(current_user)

    if email_changed:
        try:
            from app.api.auth import _send_verification_email

            await _send_verification_email(current_user)
        except Exception:
            logger.warning(
                "post_email_change_verification_send_failed",
                user_id=current_user.id,
                exc_info=True,
            )

    resp = UserResponse.model_validate(current_user)
    resp.roles = await user_role_names(db, current_user)
    return resp


@router.get("/me/notification-preferences")
async def get_notification_preferences(
    current_user: User = Depends(get_current_user),
) -> dict[str, bool]:
    """当前用户的通知偏好（缺省值与用户显式设置合并后返回）。"""
    from app.domain.notifications.services import merged_prefs

    return merged_prefs(current_user)


@router.patch("/me/notification-preferences")
async def update_notification_preferences(
    payload: NotificationPrefsPatch,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    """只写入用户显式提交的键；其余保持默认或原值。"""
    from app.domain.notifications.services import merged_prefs

    current = merged_prefs(current_user)
    for key in payload.model_fields_set:
        value = getattr(payload, key)
        if value is not None:
            current[key] = bool(value)
    current_user.notification_prefs = current
    await db.commit()
    await db.refresh(current_user)
    return merged_prefs(current_user)


@router.post("/me/password", status_code=status.HTTP_204_NO_CONTENT)
async def change_password(
    payload: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Change the current user's password; bumps token_version + rtv.

    Both counters are bumped so outstanding access AND refresh tokens
    are invalidated — the user must re-authenticate on every device.
    """
    if not verify_password(payload.old_password, current_user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Current password is incorrect"
        )
    if is_weak_password(payload.new_password):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="这个口令太常见了，换一个少见一点的。",
        )
    current_user.hashed_password = hash_password(payload.new_password)
    current_user.token_version += 1
    current_user.refresh_token_version += 1
    await db.commit()


# Two-factor auth (TOTP) self-management lives at /api/auth/2fa/* (see
# app/api/two_factor.py) on the single, encrypted ``totp_*`` column group.
# The legacy /api/users/me/2fa/* plaintext path was removed; see migration
# 021_merge_two_factor.


# ---------------------------------------------------------------------------
# 公开个人主页
# ---------------------------------------------------------------------------

PUBLIC_PROFILE_WORKS_LIMIT = 12
PUBLIC_PROFILE_TOPICS_LIMIT = 6


def _public_user(user: User) -> dict[str, object]:
    """只输出可公开的资料；账号 email 永不进入公开响应。"""
    from app.domain.gamification.activity import level_for_xp, title_key_for_level

    activity_level = level_for_xp(int(user.xp or 0))
    return {
        "id": user.id,
        "username": user.username,
        "display_name": user.display_name,
        "avatar_url": user.avatar_url,
        "banner_url": user.banner_url,
        "accent_color": user.accent_color or "#2f5d46",
        "bio": user.bio,
        "affiliation": user.affiliation,
        "department": user.department,
        "academic_title": user.academic_title,
        "research_interests": user.research_interests,
        # 科目领域可以公开；审稿领域与能力标签不进公开响应，
        # 避免从“谁标了哪些审稿方向”反推匿名互评身份。
        "subject_disciplines": list(user.subject_disciplines or []),
        "location": user.location,
        "website": user.website,
        "google_scholar": user.google_scholar,
        "orcid": user.orcid,
        "contact_email": user.contact_email,
        # 活跃等级与称号是公开的参与记录，不带任何权限含义。
        "level": activity_level,
        "title_key": title_key_for_level(activity_level),
        "custom_title": (user.custom_title or "").strip() or None,
        "profile_frame": (user.profile_frame or "").strip() or None,
        "created_at": user.created_at.isoformat() if user.created_at else None,
    }


@router.get("/{username}/public")
async def get_public_profile(
    username: str,
    current_user: User | None = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """公开主页：资料 + 作品 + 论坛动态 + 关注/徽章统计。

    默认公开；``profile_visibility=private`` 时只有本人（或管理员）能看。
    访客版本不返回账号 email、密码、内部 id 列表等敏感字段。
    """
    from app.core.time import utcnow
    from app.domain.catalog.models import AuthorClaim, PageView, Resource
    from app.domain.follows.models import AuthorFollow
    from app.domain.forum.models import ForumBoard, ForumReply, ForumTopic
    from app.domain.gamification.showcase import public_wall
    from app.domain.submission.models import Submission

    tenant_id = require_tenant_id()
    user = (
        await db.execute(
            select(User).where(
                User.tenant_id == tenant_id,
                User.username == username,
                User.deleted_at.is_(None),
                User.is_active.is_(True),
            )
        )
    ).scalar_one_or_none()
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="用户不存在")

    is_owner = bool(current_user and current_user.id == user.id)
    is_admin_viewer = bool(current_user and current_user.is_admin)
    if (user.profile_visibility or "public") != "public" and not (is_owner or is_admin_viewer):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="该主页未公开")

    # 已发表作品：以 Resource 为主体，同时覆盖 accepted 投稿、主归属人
    # 与已批准的认领记录。历史认领数据可能缺少关联投稿行，只查 Submission
    # 会让作者的个人主页显示“作品 0”；三类归属统一按 resource 去重。
    author_resources = select(Submission.resource_id).where(
        Submission.tenant_id == tenant_id,
        Submission.submitted_by == user.id,
        Submission.status == "accepted",
        Submission.resource_id.is_not(None),
    )
    claimed_resources = select(AuthorClaim.resource_id).where(
        AuthorClaim.tenant_id == tenant_id,
        AuthorClaim.user_id == user.id,
        AuthorClaim.status == "approved",
    )
    work_filter = (
        Resource.tenant_id == tenant_id,
        Resource.publication_status == "published",
        or_(Resource.publish_at.is_(None), Resource.publish_at <= utcnow()),
        or_(
            Resource.owner_id == user.id,
            Resource.id.in_(author_resources),
            Resource.id.in_(claimed_resources),
        ),
    )
    rows = (
        (
            await db.execute(
                select(Resource)
                .where(*work_filter)
                .order_by(Resource.publish_at.desc(), Resource.id.desc())
                .limit(PUBLIC_PROFILE_WORKS_LIMIT)
            )
        )
        .scalars()
        .all()
    )
    # 阅读数与讨论数：都按作品 id 精确取，不做全表聚合——主页每次只渲
    # PUBLIC_PROFILE_WORKS_LIMIT 篇。阅读数来自 page_views(path=/catalog/{id})，
    # 讨论数取 forum_topics.paper_id 的主题数 + 回复数（主题本身算 1 分）。
    work_ids = [resource.id for resource in rows]
    path_map = {f"/catalog/{rid}": rid for rid in work_ids}
    read_map: dict[int, int] = {}
    discuss_map: dict[int, int] = {}
    if work_ids:
        for path, count in (
            await db.execute(
                select(PageView.path, func.count())
                .where(PageView.tenant_id == tenant_id)
                .where(PageView.path.in_(list(path_map)))
                .group_by(PageView.path)
            )
        ).all():
            rid = path_map.get(path)
            if rid is not None:
                read_map[rid] = int(count or 0)
        for paper_id, total in (
            await db.execute(
                select(ForumTopic.paper_id, func.sum(ForumTopic.reply_count + 1))
                .where(ForumTopic.tenant_id == tenant_id)
                .where(ForumTopic.paper_id.in_(work_ids))
                .where(ForumTopic.deleted_at.is_(None))
                .group_by(ForumTopic.paper_id)
            )
        ).all():
            if paper_id is not None:
                discuss_map[int(paper_id)] = int(total or 0)

    works = [
        {
            "id": resource.id,
            "title": resource.title,
            "type": resource.type,
            "cover_image": resource.cover_image,
            "published_at": (resource.publish_at.isoformat() if resource.publish_at else None),
            "authors": resource.authors or [],
            "discipline": resource.discipline,
            "read_count": read_map.get(resource.id, 0),
            "discuss_count": discuss_map.get(resource.id, 0),
        }
        for resource in rows
    ]
    works_count = (
        await db.execute(select(func.count(Resource.id)).where(*work_filter))
    ).scalar_one()

    topics = (
        await db.execute(
            select(ForumTopic, ForumBoard.slug, ForumBoard.name)
            .join(
                ForumBoard,
                ForumBoard.id == ForumTopic.board_id,
                isouter=True,
            )
            .where(
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.author_id == user.id,
                ForumTopic.deleted_at.is_(None),
            )
            .order_by(ForumTopic.created_at.desc())
            .limit(PUBLIC_PROFILE_TOPICS_LIMIT)
        )
    ).all()
    topics_count = (
        await db.execute(
            select(func.count(ForumTopic.id)).where(
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.author_id == user.id,
                ForumTopic.deleted_at.is_(None),
            )
        )
    ).scalar_one()
    replies_count = (
        await db.execute(
            select(func.count(ForumReply.id)).where(
                ForumReply.tenant_id == tenant_id,
                ForumReply.author_id == user.id,
                ForumReply.deleted_at.is_(None),
            )
        )
    ).scalar_one()

    # 关注按作者名匹配：现有 follows 表以字符串作者名为键，兼容历史目录。
    author_names = [name for name in (user.display_name, user.real_name, user.username) if name]
    followers_count = (
        (
            await db.execute(
                select(func.count(AuthorFollow.id)).where(
                    AuthorFollow.tenant_id == tenant_id,
                    AuthorFollow.author_name.in_(author_names),
                )
            )
        ).scalar_one()
        if author_names
        else 0
    )
    following_count = (
        await db.execute(
            select(func.count(AuthorFollow.id)).where(
                AuthorFollow.tenant_id == tenant_id,
                AuthorFollow.user_id == user.id,
            )
        )
    ).scalar_one()
    following = False
    if current_user and not is_owner and author_names:
        following = (
            await db.execute(
                select(AuthorFollow.id).where(
                    AuthorFollow.tenant_id == tenant_id,
                    AuthorFollow.user_id == current_user.id,
                    AuthorFollow.author_name.in_(author_names),
                )
            )
        ).scalar_one_or_none() is not None

    # 问答与想法（1.48.0）：主页新增两个标签，直接取本人公开发布的内容。
    from app.domain.thoughts.models import Thought

    qa_questions = (
        (
            await db.execute(
                select(ForumTopic)
                .where(
                    ForumTopic.tenant_id == tenant_id,
                    ForumTopic.author_id == user.id,
                    ForumTopic.kind == "question",
                    ForumTopic.deleted_at.is_(None),
                )
                .order_by(ForumTopic.created_at.desc())
                .limit(10)
            )
        )
        .scalars()
        .all()
    )
    qa_questions_count = (
        await db.execute(
            select(func.count(ForumTopic.id)).where(
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.author_id == user.id,
                ForumTopic.kind == "question",
                ForumTopic.deleted_at.is_(None),
            )
        )
    ).scalar_one()
    answer_rows = (
        await db.execute(
            select(ForumReply, ForumTopic)
            .join(ForumTopic, ForumTopic.id == ForumReply.topic_id)
            .where(
                ForumReply.tenant_id == tenant_id,
                ForumReply.author_id == user.id,
                ForumReply.deleted_at.is_(None),
                ForumReply.parent_id.is_(None),
                ForumTopic.kind == "question",
                ForumTopic.deleted_at.is_(None),
            )
            .order_by(ForumReply.created_at.desc())
            .limit(10)
        )
    ).all()
    answers_count = (
        await db.execute(
            select(func.count(ForumReply.id))
            .join(ForumTopic, ForumTopic.id == ForumReply.topic_id)
            .where(
                ForumReply.tenant_id == tenant_id,
                ForumReply.author_id == user.id,
                ForumReply.deleted_at.is_(None),
                ForumReply.parent_id.is_(None),
                ForumTopic.kind == "question",
                ForumTopic.deleted_at.is_(None),
            )
        )
    ).scalar_one()
    thought_rows = (
        (
            await db.execute(
                select(Thought)
                .where(
                    Thought.tenant_id == tenant_id,
                    Thought.author_id == user.id,
                    Thought.deleted_at.is_(None),
                )
                .order_by(Thought.created_at.desc())
                .limit(10)
            )
        )
        .scalars()
        .all()
    )
    thoughts_count = (
        await db.execute(
            select(func.count(Thought.id)).where(
                Thought.tenant_id == tenant_id,
                Thought.author_id == user.id,
                Thought.deleted_at.is_(None),
            )
        )
    ).scalar_one()

    from app.domain.certifications.models import FieldCertification

    certified_fields = list(
        (
            await db.execute(
                select(FieldCertification.discipline)
                .where(
                    FieldCertification.tenant_id == tenant_id,
                    FieldCertification.user_id == user.id,
                    FieldCertification.status == "approved",
                )
                .order_by(FieldCertification.reviewed_at.desc())
            )
        ).scalars()
    )
    badges, featured, primary = await public_wall(db, user)
    contributions = await contribution_counts(db, tenant_id=tenant_id, user_id=user.id)

    return {
        "user": _public_user(user),
        "is_owner": is_owner,
        "following": following,
        "stats": {
            "works": int(works_count or 0),
            "forum_topics": int(topics_count or 0),
            "forum_replies": int(replies_count or 0),
            "followers": int(followers_count or 0),
            "following": int(following_count or 0),
            "badges": len(badges),
            "questions": int(qa_questions_count or 0),
            "answers": int(answers_count or 0),
            "thoughts": int(thoughts_count or 0),
        },
        "contributions": contributions,
        "works": works,
        "topics": [
            {
                "id": topic.id,
                "title": topic.title,
                "board_id": topic.board_id,
                "board_slug": board_slug,
                "board_name": board_name,
                "reply_count": topic.reply_count,
                "created_at": topic.created_at.isoformat(),
                "last_activity_at": (topic.last_reply_at or topic.created_at).isoformat(),
                "excerpt": re.sub(r"\s+", " ", re.sub(r"[#>*_`\[\]]", "", topic.body)).strip()[
                    :120
                ],
            }
            for topic, board_slug, board_name in topics
        ],
        "questions": [
            {
                "id": t.id,
                "title": t.title,
                "answer_count": int(t.answer_count or 0),
                "accepted": bool(t.accepted_reply_id),
                "bounty_points": int(t.bounty_points or 0),
                "created_at": t.created_at.isoformat(),
            }
            for t in qa_questions
        ],
        "answers": [
            {
                "id": r.id,
                "body": re.sub(r"\s+", " ", re.sub(r"[#>*_`\[\]]", "", r.body)).strip()[:140],
                "created_at": r.created_at.isoformat(),
                "question_id": t.id,
                "question_title": t.title,
                "accepted": t.accepted_reply_id == r.id,
            }
            for r, t in answer_rows
        ],
        "certifications": certified_fields,
        "thoughts": [
            {
                "id": t.id,
                "body": t.body,
                "images": list(t.images or []),
                "like_count": int(t.like_count or 0),
                "reply_count": int(t.reply_count or 0),
                "created_at": t.created_at.isoformat(),
            }
            for t in thought_rows
        ],
        "badges": badges,
        "featured_badges": featured,
        "primary_badge": primary,
    }
