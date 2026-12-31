# mypy: ignore-errors
"""Forum API — 讨论问答（发帖 / 回帖 / 版主操作）。

权限模型
--------
- 读：公开（未登录也能浏览，论坛是社区的橱窗）
- 发帖/回帖：登录即可（不设积分门槛——参考前面身份体系 3.0 的原则）
- 置顶/锁定/删除他人帖子：编辑或管理员（版主权限）

版块设计：按用途分开的扁平版块（记录与复盘 / 组队招募 / 研究杂谈 / 资源与工具 /
招生与导师 / 创作生活 / 站务与反馈 / 文艺评论 / 项目会诊）。本刊是内容库社区，
不是大型论坛；版块只负责让帖子有归属，不靠多层子版制造空壳。
"""

from __future__ import annotations

import csv
import hashlib
import io
import re
from dataclasses import asdict
from datetime import UTC, datetime, timedelta
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import and_, case, delete, desc, func, or_, select, tuple_, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.api.deps import (
    PERMISSION_RANK,
    ROLE_EDITOR,
    effective_permission_role,
    get_current_user,
    get_current_user_optional,
    require_chief_editor,
    require_tenant_id,
    user_has_role,
)
from app.core.bootstrap import ensure_default_forum_boards
from app.core.config import get_settings
from app.core.csv_safety import write_csv_row
from app.core.db import get_db, paginate
from app.core.images import (
    IMAGE_CACHE_HEADERS,
    IMAGE_NAME_RE,
    image_mime_for_name,
)
from app.core.mainland_gate import client_ip
from app.core.moderation import assess_text, rejection_detail
from app.core.site_links import site_base_url
from app.core.storage import get_storage
from app.core.time import utcnow
from app.domain.catalog.models import Resource
from app.domain.catalog.visibility import public_conditions, viewer_can_read_bodies
from app.domain.forum import engagement, passages
from app.domain.forum import moderation_service as moderation
from app.domain.forum.models import (
    ForumAnswerInvite,
    ForumBoard,
    ForumPollVote,
    ForumReaction,
    ForumReply,
    ForumReport,
    ForumSurveyVote,
    ForumTopic,
    ForumTopicFollow,
)
from app.domain.forum.related import find_related
from app.domain.toolbox.models import ToolboxItem
from app.domain.users.badge import is_verified_badge
from app.models import AuditLog, User
from app.schemas import AdminPreflightItem, AdminPreflightResponse

router = APIRouter(prefix="/forum", tags=["forum"])


@router.get("/images/{filename}")
async def get_forum_image(filename: str) -> Response:
    """公开读取历史帖子里的论坛图片；文件名是 128 位随机串，不可枚举。"""
    if not IMAGE_NAME_RE.match(filename):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="图片不存在")
    try:
        contents = await get_storage().load(f"forum/{filename}")
    except FileNotFoundError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="图片不存在") from None
    mime = image_mime_for_name(filename)
    return Response(content=contents, media_type=mime, headers=IMAGE_CACHE_HEADERS)


class PassageIn(BaseModel):
    """A sentence or two selected in the linked work, in the author's words."""

    quote: str = Field(min_length=2, max_length=passages.QUOTE_MAX)
    prefix: str = Field(default="", max_length=passages.CONTEXT_MAX * 4)
    suffix: str = Field(default="", max_length=passages.CONTEXT_MAX * 4)


class PassageOut(BaseModel):
    quote: str
    prefix: str = ""
    suffix: str = ""


# 项目会诊只收代码仓库链接：开放任意 URL 会把版块变成外链投放区，
# 也不利于读者判断“点进去会到哪里”。自助 GitLab 等自有域名暂不收。
PROJECT_HOSTS = {
    "github.com",
    "www.github.com",
    "gitee.com",
    "www.gitee.com",
    "gitcode.com",
    "www.gitcode.com",
    "gitlab.com",
    "www.gitlab.com",
    "bitbucket.org",
    "www.bitbucket.org",
    "codeberg.org",
    "www.codeberg.org",
}


class ProjectIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    url: str = Field(min_length=10, max_length=500)
    stack: str | None = Field(default=None, max_length=120)
    focus: str = Field(min_length=2, max_length=300)

    @field_validator("url")
    @classmethod
    def _project_url(cls, value: str) -> str:
        from urllib.parse import urlparse

        cleaned = value.strip()
        parsed = urlparse(cleaned)
        if parsed.scheme not in {"http", "https"} or not parsed.hostname:
            raise ValueError("仓库地址必须是 http(s) 链接")
        if parsed.hostname.lower() not in PROJECT_HOSTS:
            raise ValueError("只收 GitHub、Gitee、GitCode、GitLab、Bitbucket、Codeberg 的仓库链接")
        if parsed.username or parsed.password:
            raise ValueError("仓库地址不要带账号密码")
        return cleaned

    @field_validator("stack", "focus")
    @classmethod
    def _clean_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = " ".join(value.split())
        return cleaned or None


class ProjectOut(BaseModel):
    url: str
    stack: str | None = None
    focus: str | None = None


class TopicCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # question 复用主题帖：顶层回帖是回答，楼中楼仍是评论。
    kind: Literal["discussion", "question"] = "discussion"
    # 问答悬赏（1.44.0）：0 表示不悬赏，否则为 5/10/20/50 之一，提问时冻结。
    bounty_points: int = Field(default=0, ge=0, le=50)
    title: str = Field(min_length=2, max_length=200)
    # 页边讨论可以只有一个问题：引文本身就是上下文，所以带 passage 时正文可空。
    body: str = Field(default="", max_length=20000)
    is_fictional: bool = False
    # 树形版块：board_id 或 board_slug 二选一；都不传时按内容自动落版块。
    board_id: int | None = Field(default=None, ge=1)
    board_slug: str | None = Field(default=None, max_length=40)
    paper_id: int | None = Field(default=None, ge=1)
    # 工具库条目：从工具详情页发起的讨论带上条目 id，工具页据此聚合。
    toolbox_item_id: int | None = Field(default=None, ge=1)
    passage: PassageIn | None = None
    # 可选封面；留空就是不配图。
    cover_image_url: str | None = Field(default=None, max_length=300)
    # 项目会诊的结构化信息；只有该版块使用，其它版块传了会被拒。
    project: ProjectIn | None = None
    # 可选投票；投票只作用于本主题，登录后可投。
    poll: PollIn | None = None
    # 可选多题问卷（F3）：与单题投票互斥；支持跳题、匿名开关与结果导出。
    survey: SurveyIn | None = None

    @model_validator(mode="after")
    def _body_or_passage(self) -> TopicCreate:
        if self.passage is None and len(self.body.strip()) < 2:
            raise ValueError("正文至少 2 个字")
        if self.passage is not None and self.paper_id is None:
            raise ValueError("页边讨论需要关联作品")
        return self


REACTION_KINDS = (
    "want",
    "claim",
    "agree",
    "helpful",
    "insightful",
    "interesting",
    "bookmark",
    "oppose",
    "not_helpful",
)

# 表态的中文名，用于通知文案；与前端按钮文案保持一致。
REACTION_LABELS = {
    "want": "同问",
    "claim": "我来写",
    "agree": "赞同",
    "helpful": "有帮助",
    "insightful": "受启发",
    "interesting": "有意思",
}

# @提及：只认行内 @用户名（用户名是字母数字下划线连字符或汉字，2–20 字）。
# 排除邮箱样式的 a@b.com：@ 前面不能紧贴单词字符或点号。
MENTION_RE = re.compile(r"(?<![\w.@])@([A-Za-z0-9_\-\u4e00-\u9fa5]{2,20})")


class PollIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question: str = Field(min_length=2, max_length=120)
    options: list[str] = Field(min_length=2, max_length=6)
    multiple: bool = False
    expires_at: datetime | None = None


class PollOut(BaseModel):
    question: str
    options: list[str]
    multiple: bool = False
    expires_at: datetime | None = None
    results: list[int] = Field(default_factory=list)
    total_votes: int = 0
    viewer_votes: list[int] = Field(default_factory=list)
    closed: bool = False


class PollVoteIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    option_indices: list[int] = Field(min_length=1, max_length=6)


class SurveyShowIf(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question_id: str = Field(min_length=1, max_length=32, pattern=r"^[A-Za-z0-9_-]+$")
    option_index: int = Field(ge=0, lt=8)


class SurveyQuestionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=32, pattern=r"^[A-Za-z0-9_-]+$")
    question: str = Field(min_length=2, max_length=200)
    options: list[str] = Field(min_length=2, max_length=8)
    multiple: bool = False
    show_if: SurveyShowIf | None = None


class SurveyIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    questions: list[SurveyQuestionIn] = Field(min_length=1, max_length=10)
    anonymous: bool = False
    expires_at: datetime | None = None


class SurveyQuestionOut(BaseModel):
    id: str
    question: str
    options: list[str]
    multiple: bool = False
    show_if: dict[str, object] | None = None
    counts: list[int] = Field(default_factory=list)
    total_votes: int = 0


class SurveyOut(BaseModel):
    questions: list[SurveyQuestionOut] = Field(default_factory=list)
    anonymous: bool = False
    expires_at: datetime | None = None
    closed: bool = False
    total_respondents: int = 0
    viewer_answers: dict[str, list[int]] = Field(default_factory=dict)


class SurveyVoteIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    answers: dict[str, list[int]] = Field(default_factory=dict)


class ReplyCreate(BaseModel):
    body: str = Field(min_length=1, max_length=10000)
    parent_id: int | None = Field(default=None, ge=1)


class AnswerInviteRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: str = Field(min_length=1, max_length=100)


class AuthorBrief(BaseModel):
    primary_badge: dict[str, object] | None = None
    id: int
    username: str
    display_name: str | None = None
    avatar_url: str | None = None
    # 官方认证蓝标（编辑部/管理员默认有）
    verified: bool = False


class ToolboxLinkOut(BaseModel):
    """帖子挂在工具库哪一条上：详情页给回工具页的入口，列表用类别定色。"""

    slug: str
    name: str
    category: str = "tool"


class TopicOut(BaseModel):
    xp_awarded: int | None = Field(default=None, exclude_if=lambda value: value is None)
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    body: str
    board_id: int
    is_fictional: bool = False
    cover_image_url: str | None = None
    board_slug: str | None = None
    board_name: str | None = None
    board_path: str | None = None
    kind: str = "discussion"
    is_pinned: bool
    is_featured: bool = False
    is_locked: bool
    reply_count: int
    answer_count: int = 0
    accepted_reply_id: int | None = None
    bounty_points: int = 0
    bounty_status: str = "none"
    bounty_reply_id: int | None = None
    bounty_expires_at: datetime | None = None
    bounty_awarded_at: datetime | None = None
    view_count: int = 0
    created_at: datetime
    last_reply_at: datetime | None
    paper_id: int | None = None
    toolbox_item_id: int | None = None
    toolbox_item: ToolboxLinkOut | None = None
    # 项目会诊的结构化项目卡；普通主题帖为 None。
    project: ProjectOut | None = None
    # 已被作者采纳的顶层反馈数；只给项目卡做社会证明，不把采纳当排名。
    project_accepted_count: int = 0
    # The quoted passage follows the work's own body visibility: viewers who
    # cannot open the manuscript get ``has_passage`` without the words.
    passage: PassageOut | None = None
    has_passage: bool = False
    moderation_status: str = "published"
    risk_score: int = 0
    manual_review_reason: str | None = None
    review_eta_at: datetime | None = None
    published_at: datetime | None = None
    reviewed_at: datetime | None = None
    author: AuthorBrief | None = None
    # 匿名内容（未登录发布）：前端据此署「匿名读者」，而不是「已注销用户」。
    anonymous: bool = False
    reactions: dict[str, int] = Field(default_factory=dict)
    viewer_reactions: list[str] = Field(default_factory=list)
    viewer_following: bool = False
    # 关注之后又有新楼层、且本人还没打开过这篇：列表上打一个未读点。
    viewer_unread: bool = False
    poll: PollOut | None = None
    survey: SurveyOut | None = None


class TopicListOut(BaseModel):
    data: list[TopicOut]
    meta: dict[str, object]


class LinkedWorkOut(BaseModel):
    """A public catalog record attached to a topic or recommended beside it."""

    id: int
    title: str
    short_title: str | None = None
    preview: str
    type: str
    discipline: str
    year: int
    authors: list[str] = Field(default_factory=list)
    reason: str | None = None
    # essay / paper：前端据此写“自由创作”还是“研究长文”，不再一律按 type 叫研究长文。
    content_track: str | None = None
    content_genre: str | None = None


class RelatedTopicOut(BaseModel):
    id: int
    title: str
    board_name: str | None = None
    board_path: str | None = None
    kind: str = "discussion"
    reply_count: int
    answer_count: int = 0
    last_reply_at: datetime | None = None
    reason: str


class TopicRelatedOut(BaseModel):
    """Linked work plus two independent discovery lists."""

    paper: LinkedWorkOut | None = None
    topics: list[RelatedTopicOut] = Field(default_factory=list)
    works: list[LinkedWorkOut] = Field(default_factory=list)


class ReplyOut(BaseModel):
    xp_awarded: int | None = Field(default=None, exclude_if=lambda value: value is None)
    model_config = ConfigDict(from_attributes=True)

    id: int
    topic_id: int
    parent_id: int | None = None
    body: str
    created_at: datetime
    edited_at: datetime | None = None
    # 子回复带上被回那句的摘录：只有 parent_id 的话，读者看不出在回哪句。
    parent_excerpt: str | None = None
    author: AuthorBrief | None = None
    reactions: dict[str, int] = Field(default_factory=dict)
    viewer_reactions: list[str] = Field(default_factory=list)
    # 项目会诊：作者采纳这条反馈的时间；其它版块恒为 None。
    project_accepted_at: datetime | None = None
    # 能不能改由后端算：角色号/版主、锁帖、是否作者，规则只写一处。
    viewer_can_edit: bool = False
    viewer_can_delete: bool = False
    collapsed: bool = False
    pinned: bool = False


async def _author_map(db: AsyncSession, user_ids: set[int]) -> dict[int, AuthorBrief]:
    """批量查作者，避免列表页 N+1。匿名内容没有 author_id，先剔掉 None。"""
    user_ids = {uid for uid in user_ids if uid is not None}
    if not user_ids:
        return {}
    rows = (
        await db.execute(
            select(
                User.id,
                User.username,
                User.display_name,
                User.avatar_url,
                User.is_verified,
                User.role,
                User.is_admin,
            ).where(User.id.in_(user_ids))
        )
    ).all()
    from app.domain.gamification.showcase import primary_medals

    medals = await primary_medals(db, require_tenant_id(), user_ids)
    return {
        r[0]: AuthorBrief(
            primary_badge=medals.get(r[0]),
            id=r[0],
            username=r[1],
            display_name=r[2],
            avatar_url=r[3],
            verified=is_verified_badge(r[4], r[5], r[6]),
        )
        for r in rows
    }


async def _notify_content_report_result(
    db: AsyncSession,
    *,
    tenant_id: int,
    report: object,
    actor_id: int,
    action: str,
    note: str | None,
) -> None:
    """评论/作品举报处置后给举报人回执；自己的举报不通知。"""
    reporter_id = getattr(report, "reporter_id", None)
    if reporter_id is None or reporter_id == actor_id:
        return
    from app.domain.notifications import services as notifications

    reason = getattr(report, "reason", "")
    if action == "dismiss":
        title = "你的举报未成立，内容保留"
        body = f"站务复核了「{reason}」这条举报，判断没有违反站规。"
    elif action == "suspend_author":
        title = "举报已处理：内容已移除，作者账号已暂停"
        body = f"针对「{reason}」的举报已核实并处置。"
    else:
        title = "举报已处理：内容已移除"
        body = f"针对「{reason}」的举报已核实，被举报内容已撤下。"
    if note:
        body += f"备注：{note[:120]}"
    related_type = "submission" if getattr(report, "target_type", None) == "submission" else None
    await notifications.create(
        db,
        tenant_id=tenant_id,
        user_id=reporter_id,
        type_="forum.report_result",
        title=title,
        body=body,
        related_type=related_type,
        related_id=str(report.target_id) if related_type else None,
    )


async def _reaction_summary(
    db: AsyncSession,
    *,
    target_type: str,
    target_ids: list[int],
    viewer_id: int | None,
) -> tuple[dict[int, dict[str, int]], dict[int, list[str]]]:
    """批量取反馈计数和当前用户已选状态，避免详情页 N+1。"""
    counts: dict[int, dict[str, int]] = {i: {k: 0 for k in REACTION_KINDS} for i in target_ids}
    viewers: dict[int, list[str]] = {i: [] for i in target_ids}
    if not target_ids:
        return counts, viewers
    rows = (
        await db.execute(
            select(ForumReaction.target_id, ForumReaction.kind, func.count())
            .where(
                ForumReaction.tenant_id == require_tenant_id(),
                ForumReaction.target_type == target_type,
                ForumReaction.target_id.in_(target_ids),
            )
            .group_by(ForumReaction.target_id, ForumReaction.kind)
        )
    ).all()
    for tid, kind, count in rows:
        if tid in counts and kind in counts[tid]:
            counts[tid][kind] = int(count)
    if viewer_id is not None:
        viewer_rows = (
            await db.execute(
                select(ForumReaction.target_id, ForumReaction.kind).where(
                    ForumReaction.tenant_id == require_tenant_id(),
                    ForumReaction.user_id == viewer_id,
                    ForumReaction.target_type == target_type,
                    ForumReaction.target_id.in_(target_ids),
                )
            )
        ).all()
        for tid, kind in viewer_rows:
            if tid in viewers:
                viewers[tid].append(kind)
    return counts, viewers


async def _board_index(db: AsyncSession, tenant_id: Any) -> dict[int, ForumBoard]:
    """当前租户全部版块，供列表页一次解析名称/路径，避免 N+1。"""
    rows = (
        (
            await db.execute(
                select(ForumBoard)
                .where(ForumBoard.tenant_id == tenant_id)
                .order_by(ForumBoard.sort_order, ForumBoard.id)
            )
        )
        .scalars()
        .all()
    )
    return {b.id: b for b in rows}


def _board_path(board: ForumBoard | None, index: dict[int, ForumBoard]) -> str | None:
    if board is None:
        return None
    names: list[str] = []
    seen: set[int] = set()
    cursor: ForumBoard | None = board
    while cursor is not None and cursor.id not in seen:
        seen.add(cursor.id)
        names.append(cursor.name)
        cursor = index.get(cursor.parent_id) if cursor.parent_id else None
    return " / ".join(reversed(names))


def _can_read_bodies(viewer: User | None) -> bool:
    """A quoted passage is part of the body, so it follows the body's rule."""
    return viewer_can_read_bodies(viewer)


def _passage_out(t: ForumTopic, show: bool) -> PassageOut | None:
    quote = getattr(t, "passage_quote", None)
    if not show or not quote:
        return None
    return PassageOut(
        quote=quote,
        prefix=getattr(t, "passage_prefix", None) or "",
        suffix=getattr(t, "passage_suffix", None) or "",
    )


# 允许（并鼓励）贴站外链接的板块：工具与资源推荐。
LINK_FRIENDLY_BOARDS = ("tools", "study")
ANON_LINK_LIMIT = 2
ANON_TOPIC_HOURLY_LIMIT = 3
ANON_REPLY_HOURLY_LIMIT = 10


def _guest_key(request: Request, tenant_id: object) -> str:
    """匿名访客的稳定短码：sha256(secret:tenant:ip)[:16]。

    只用于按 IP 限流和在界面上显示「匿名读者 · a1b2」，不可逆，也不进导出。
    未登录的请求拿不到用户 id，IP 是唯一能跨帖子关联的标识。
    """
    ip = client_ip(request)
    salt = get_settings().secret_key or "rubbish"
    return hashlib.sha256(f"{salt}:{tenant_id}:{ip}".encode()).hexdigest()[:16]


async def _anonymous_rate_guard(
    db: AsyncSession,
    *,
    model: type[ForumTopic] | type[ForumReply],
    tenant_id: object,
    guest_key: str,
    limit: int,
    kind: str,
) -> None:
    """匿名发帖限流：同一 IP 每小时限 N 条。

    登录用户不设上限（有账号可追责），匿名必须设，否则讨论区会立刻变成
    垃圾场。窗口按 created_at 回看 60 分钟，不做缓存。
    """
    since = utcnow() - timedelta(minutes=60)
    count = (
        await db.execute(
            select(func.count())
            .select_from(model)
            .where(
                model.tenant_id == tenant_id,  # type: ignore[attr-defined]
                model.guest_key == guest_key,  # type: ignore[attr-defined]
                model.created_at >= since,  # type: ignore[attr-defined]
            )
        )
    ).scalar_one()
    if count >= limit:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=(
                f"匿名{kind}每小时最多 {limit} 条。登录后不限，还能收到回复通知；"
                "如果只是想读，直接翻就行，不必非发言。"
            ),
        )


def _helpful_count() -> Any:
    """当前主题帖的「好用」票数，标量子查询。

    资源与工具板块用它排序：不改表结构，直接数 ``kind='helpful'`` 的
    反应。排序里再叠回复与浏览，避免一个早年的高票帖永远压着新推荐。
    """
    return (
        select(func.count(ForumReaction.id))
        .where(
            ForumReaction.target_type == "topic",
            ForumReaction.target_id == ForumTopic.id,
            ForumReaction.kind == "helpful",
        )
        .scalar_subquery()
    )


async def _toolbox_link_map(
    db: AsyncSession, tenant_id: object, topics: list[ForumTopic]
) -> dict[int, ToolboxLinkOut]:
    """列表里挂在哪条工具上的帖子，一次查出 slug/名字/分类，不为每帖打一轮库。"""
    ids = {int(t.toolbox_item_id) for t in topics if getattr(t, "toolbox_item_id", None)}
    if not ids:
        return {}
    rows = (
        await db.execute(
            select(
                ToolboxItem.id,
                ToolboxItem.slug,
                ToolboxItem.name,
                ToolboxItem.category,
            ).where(
                ToolboxItem.tenant_id == tenant_id,
                ToolboxItem.id.in_(ids),
                ToolboxItem.is_active.is_(True),
            )
        )
    ).all()
    return {
        int(row.id): ToolboxLinkOut(
            slug=str(row.slug), name=str(row.name), category=str(row.category)
        )
        for row in rows
    }


async def _project_accepted_counts(
    db: AsyncSession, tenant_id: Any, topic_ids: list[int]
) -> dict[int, int]:
    """一次查出每帖被采纳的顶层反馈数。

    采纳只落在顶层回复上；楼中楼即使被手工标过也不该抬高一帖的「已采纳」
    数字，所以这里用 parent_id IS NULL 收口。列表每页最多几十帖，一次
    GROUP BY 比逐帖 count 更稳。
    """
    if not topic_ids:
        return {}
    rows = (
        await db.execute(
            select(ForumReply.topic_id, func.count(ForumReply.id))
            .where(
                ForumReply.tenant_id == tenant_id,
                ForumReply.topic_id.in_(topic_ids),
                ForumReply.deleted_at.is_(None),
                ForumReply.parent_id.is_(None),
                ForumReply.project_accepted_at.is_not(None),
            )
            .group_by(ForumReply.topic_id)
        )
    ).all()
    return {int(topic_id): int(count) for topic_id, count in rows}


_STACK_SPLIT_RE = re.compile(r"[/,，、|·;；]+")


def _stack_tokens(value: str | None) -> list[str]:
    """把 ``FastAPI / React / PostgreSQL`` 拆成可筛选的单个技术栈。

    作者填的是自由文本，不做规范化写库；只按明确的分隔符拆，不按空格拆：
    ``Ruby on Rails`` 应该是一枚标签，而不是 ``Ruby``、``on``、``Rails``
    三枚。保留作者原来的大小写，排序时再忽略大小写。
    """
    if not value:
        return []
    return [token for token in (part.strip() for part in _STACK_SPLIT_RE.split(value)) if token]


def _clean_poll(payload: PollIn | None) -> dict[str, Any] | None:
    if payload is None:
        return None
    question = payload.question.strip()
    if len(question) < 2:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="投票问题至少 2 个字"
        )
    options: list[str] = []
    for raw in payload.options:
        option = raw.strip()
        if not option:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="投票选项不能为空"
            )
        if len(option) > 60:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="投票选项最多 60 个字"
            )
        if option in options:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="投票选项不能重复"
            )
        options.append(option)
    if len(options) < 2:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="至少需要 2 个投票选项"
        )
    expires_at = payload.expires_at
    if expires_at is not None:
        if expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=UTC)
        if expires_at <= utcnow():
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="投票截止时间必须晚于现在",
            )
    return {
        "question": question,
        "options": options,
        "multiple": bool(payload.multiple),
        "expires_at": expires_at.isoformat() if expires_at else None,
    }


def _clean_survey(payload: SurveyIn | None) -> dict[str, Any] | None:
    if payload is None:
        return None
    questions: list[dict[str, Any]] = []
    seen_ids: dict[str, int] = {}
    for raw in payload.questions:
        qid = raw.id.strip()
        if qid in seen_ids:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="问卷题目编号不能重复"
            )
        question = raw.question.strip()
        if len(question) < 2:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="问卷题目至少 2 个字"
            )
        options: list[str] = []
        for item in raw.options:
            option = item.strip()
            if not option:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="问卷选项不能为空"
                )
            if len(option) > 60:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="问卷选项最多 60 个字"
                )
            if option in options:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="问卷选项不能重复"
                )
            options.append(option)
        if len(options) < 2:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="每道题至少需要 2 个选项"
            )
        show_if: dict[str, Any] | None = None
        if raw.show_if is not None:
            ref_id = raw.show_if.question_id
            if ref_id not in seen_ids:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail="跳题条件只能引用前面的题目",
                )
            if raw.show_if.option_index >= seen_ids[ref_id]:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail="跳题条件引用的选项不存在",
                )
            show_if = {"question_id": ref_id, "option_index": raw.show_if.option_index}
        seen_ids[qid] = len(options)
        questions.append(
            {
                "id": qid,
                "question": question,
                "options": options,
                "multiple": bool(raw.multiple),
                "show_if": show_if,
            }
        )
    expires_at = payload.expires_at
    if expires_at is not None:
        if expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=UTC)
        if expires_at <= utcnow():
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="问卷截止时间必须晚于现在",
            )
    return {
        "questions": questions,
        "anonymous": bool(payload.anonymous),
        "expires_at": expires_at.isoformat() if expires_at else None,
    }


def _survey_questions(data: dict[str, Any]) -> list[dict[str, Any]]:
    raw = data.get("questions")
    return [item for item in raw if isinstance(item, dict)] if isinstance(raw, list) else []


def _survey_closed(data: dict[str, Any]) -> bool:
    raw_expires = data.get("expires_at")
    if not isinstance(raw_expires, str) or not raw_expires:
        return False
    try:
        expires_at = datetime.fromisoformat(raw_expires)
    except ValueError:
        return False
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=UTC)
    return expires_at <= utcnow()


async def _survey_out(
    db: AsyncSession, topic: ForumTopic, viewer_id: int | None
) -> SurveyOut | None:
    data = getattr(topic, "survey", None)
    if not isinstance(data, dict):
        return None
    questions = _survey_questions(data)
    if not questions:
        return None
    rows = (
        await db.execute(
            select(
                ForumSurveyVote.question_id,
                ForumSurveyVote.option_index,
                func.count(),
            )
            .where(
                ForumSurveyVote.tenant_id == topic.tenant_id,
                ForumSurveyVote.topic_id == topic.id,
            )
            .group_by(ForumSurveyVote.question_id, ForumSurveyVote.option_index)
        )
    ).all()
    counts_by_q: dict[str, dict[int, int]] = {}
    for qid, idx, count in rows:
        if isinstance(idx, int):
            counts_by_q.setdefault(str(qid), {})[idx] = int(count)
    total_respondents = int(
        await db.scalar(
            select(func.count(func.distinct(ForumSurveyVote.voter_key))).where(
                ForumSurveyVote.tenant_id == topic.tenant_id,
                ForumSurveyVote.topic_id == topic.id,
            )
        )
        or 0
    )
    viewer_answers: dict[str, list[int]] = {}
    if viewer_id is not None:
        vk = f"u:{viewer_id}"
        vrows = (
            await db.execute(
                select(
                    ForumSurveyVote.question_id,
                    ForumSurveyVote.option_index,
                )
                .where(
                    ForumSurveyVote.tenant_id == topic.tenant_id,
                    ForumSurveyVote.topic_id == topic.id,
                    ForumSurveyVote.voter_key == vk,
                )
                .order_by(ForumSurveyVote.option_index)
            )
        ).all()
        for qid, idx in vrows:
            viewer_answers.setdefault(str(qid), []).append(int(idx))
    out_questions: list[SurveyQuestionOut] = []
    for item in questions:
        qid = str(item.get("id") or "")
        options = [str(value) for value in (item.get("options") or [])]
        if not qid or len(options) < 2:
            continue
        q_counts = counts_by_q.get(qid, {})
        counts = [int(q_counts.get(i, 0)) for i in range(len(options))]
        out_questions.append(
            SurveyQuestionOut(
                id=qid,
                question=str(item.get("question") or ""),
                options=options,
                multiple=bool(item.get("multiple")),
                show_if=item.get("show_if") if isinstance(item.get("show_if"), dict) else None,
                counts=counts,
                total_votes=sum(counts),
            )
        )
    if not out_questions:
        return None
    expires_at: datetime | None = None
    raw_expires = data.get("expires_at")
    if isinstance(raw_expires, str) and raw_expires:
        try:
            expires_at = datetime.fromisoformat(raw_expires)
        except ValueError:
            expires_at = None
    return SurveyOut(
        questions=out_questions,
        anonymous=bool(data.get("anonymous")),
        expires_at=expires_at,
        closed=_survey_closed(data),
        total_respondents=total_respondents,
        viewer_answers=viewer_answers,
    )


async def _poll_out(db: AsyncSession, topic: ForumTopic, viewer_id: int | None) -> PollOut | None:
    data = getattr(topic, "poll", None)
    if not isinstance(data, dict):
        return None
    options = [str(item) for item in (data.get("options") or [])]
    if len(options) < 2:
        return None
    rows = (
        await db.execute(
            select(ForumPollVote.option_index, func.count())
            .where(
                ForumPollVote.tenant_id == topic.tenant_id,
                ForumPollVote.topic_id == topic.id,
            )
            .group_by(ForumPollVote.option_index)
        )
    ).all()
    results = [0] * len(options)
    for index, count in rows:
        if isinstance(index, int) and 0 <= index < len(results):
            results[index] = int(count)
    viewer_votes: list[int] = []
    if viewer_id is not None:
        viewer_votes = [
            int(value)
            for value in (
                await db.scalars(
                    select(ForumPollVote.option_index)
                    .where(
                        ForumPollVote.tenant_id == topic.tenant_id,
                        ForumPollVote.topic_id == topic.id,
                        ForumPollVote.user_id == viewer_id,
                    )
                    .order_by(ForumPollVote.option_index)
                )
            ).all()
        ]
    expires_at: datetime | None = None
    raw_expires = data.get("expires_at")
    if isinstance(raw_expires, str) and raw_expires:
        try:
            expires_at = datetime.fromisoformat(raw_expires)
        except ValueError:
            expires_at = None
    closed = bool(
        expires_at is not None
        and (expires_at.replace(tzinfo=UTC) if expires_at.tzinfo is None else expires_at)
        <= utcnow()
    )
    return PollOut(
        question=str(data.get("question") or ""),
        options=options,
        multiple=bool(data.get("multiple")),
        expires_at=expires_at,
        results=results,
        total_votes=sum(results),
        viewer_votes=viewer_votes,
        closed=closed,
    )


def _topic_out(
    t: ForumTopic,
    authors: dict[int, AuthorBrief],
    reactions: dict[str, int] | None = None,
    viewer_reactions: list[str] | None = None,
    boards: dict[int, ForumBoard] | None = None,
    viewer_following: bool = False,
    viewer_unread: bool = False,
    show_passage: bool = False,
    toolbox_item: ToolboxLinkOut | None = None,
    toolbox_items: dict[int, ToolboxLinkOut] | None = None,
    project_accepted_count: int = 0,
    poll: PollOut | None = None,
    survey: SurveyOut | None = None,
) -> TopicOut:
    board = boards.get(t.board_id) if boards and t.board_id else None
    return TopicOut(
        id=t.id,
        title=t.title,
        body=t.body,
        is_fictional=t.is_fictional,
        kind=getattr(t, "kind", "discussion") or "discussion",
        cover_image_url=getattr(t, "cover_image_url", None),
        board_id=t.board_id,
        board_slug=board.slug if board else None,
        board_name=board.name if board else None,
        board_path=_board_path(board, boards or {}),
        is_pinned=t.is_pinned,
        is_featured=getattr(t, "is_featured", False),
        is_locked=t.is_locked,
        reply_count=t.reply_count,
        answer_count=getattr(t, "answer_count", 0) or 0,
        accepted_reply_id=getattr(t, "accepted_reply_id", None),
        bounty_points=int(getattr(t, "bounty_points", 0) or 0),
        bounty_status=getattr(t, "bounty_status", "none") or "none",
        bounty_reply_id=getattr(t, "bounty_reply_id", None),
        bounty_expires_at=getattr(t, "bounty_expires_at", None),
        bounty_awarded_at=getattr(t, "bounty_awarded_at", None),
        view_count=getattr(t, "view_count", 0) or 0,
        created_at=t.created_at,
        last_reply_at=t.last_reply_at,
        paper_id=t.paper_id,
        toolbox_item_id=getattr(t, "toolbox_item_id", None),
        toolbox_item=toolbox_item
        or (
            (toolbox_items or {}).get(getattr(t, "toolbox_item_id", None) or 0)
            if toolbox_items
            else None
        ),
        project=(
            ProjectOut(url=t.project_url, stack=t.project_stack, focus=t.project_focus)
            if getattr(t, "project_url", None)
            else None
        ),
        project_accepted_count=project_accepted_count,
        passage=_passage_out(t, show_passage),
        has_passage=bool(getattr(t, "passage_quote", None)),
        moderation_status=getattr(t, "moderation_status", "published") or "published",
        risk_score=getattr(t, "risk_score", 0) or 0,
        manual_review_reason=getattr(t, "manual_review_reason", None),
        review_eta_at=getattr(t, "review_eta_at", None),
        published_at=getattr(t, "published_at", None),
        reviewed_at=getattr(t, "reviewed_at", None),
        author=authors.get(t.author_id),
        anonymous=t.author_id is None,
        reactions=reactions or {k: 0 for k in REACTION_KINDS},
        viewer_reactions=viewer_reactions or [],
        viewer_following=viewer_following,
        viewer_unread=viewer_unread,
        poll=poll,
        survey=survey,
    )


def _excerpt(text: str, limit: int = 140) -> str:
    """把被回复的那句压成一行摘录；长文只留开头，不切断英文单词。"""
    flat = " ".join((text or "").split())
    if len(flat) <= limit:
        return flat
    return flat[:limit].rstrip() + "…"


def _question_replies(topic: ForumTopic, before_id: int | None) -> Any:
    """Paginate answers by acceptance, quality and age, with comments adjacent to their root."""
    root = aliased(ForumReply)
    weights = {"agree": 4, "helpful": 3, "insightful": 3, "bookmark": 2, "interesting": 1}
    scores = (
        select(
            ForumReaction.target_id,
            func.sum(case(weights, value=ForumReaction.kind, else_=0)).label("score"),
        )
        .join(ForumReply, ForumReply.id == ForumReaction.target_id)
        .where(
            ForumReaction.target_type == "reply",
            ForumReaction.tenant_id == topic.tenant_id,
            ForumReply.tenant_id == topic.tenant_id,
            ForumReply.topic_id == topic.id,
            ForumReply.parent_id.is_(None),
            ForumReply.deleted_at.is_(None),
        )
        .group_by(ForumReaction.target_id)
        .subquery()
    )
    keys = (
        case((root.id == topic.accepted_reply_id, 0), else_=1),
        case((root.pinned_at.is_not(None), 0), else_=1),
        -func.coalesce(scores.c.score, 0),
        root.created_at,
        root.id,
        case((ForumReply.parent_id.is_(None), 0), else_=1),
        ForumReply.id,
    )
    query = (
        select(ForumReply)
        .join(root, root.id == func.coalesce(ForumReply.parent_id, ForumReply.id))
        .outerjoin(scores, scores.c.target_id == root.id)
        .where(
            ForumReply.topic_id == topic.id,
            ForumReply.tenant_id == topic.tenant_id,
            ForumReply.deleted_at.is_(None),
            root.topic_id == topic.id,
            root.tenant_id == topic.tenant_id,
            root.deleted_at.is_(None),
        )
    )
    if before_id is not None:
        anchor = query.with_only_columns(*keys).where(ForumReply.id == before_id).correlate(None)
        query = query.where(tuple_(*keys) > anchor.scalar_subquery())
    return query.order_by(*keys)


def _should_collapse(reactions: dict[str, int]) -> bool:
    positive = int(reactions.get("agree", 0)) + int(reactions.get("helpful", 0))
    negative = int(reactions.get("oppose", 0)) + int(reactions.get("not_helpful", 0))
    return negative >= 3 and negative >= positive * 2


def _reply_out(
    r: ForumReply,
    authors: dict[int, AuthorBrief],
    reactions: dict[str, int] | None = None,
    viewer_reactions: list[str] | None = None,
    *,
    can_edit: bool = False,
    can_delete: bool = False,
    parent_body: str | None = None,
) -> ReplyOut:
    return ReplyOut(
        id=r.id,
        topic_id=r.topic_id,
        parent_id=r.parent_id,
        body=r.body,
        created_at=r.created_at,
        edited_at=r.edited_at,
        parent_excerpt=_excerpt(parent_body) if parent_body else None,
        author=authors.get(r.author_id),
        anonymous=r.author_id is None,
        project_accepted_at=getattr(r, "project_accepted_at", None),
        reactions=reactions or {k: 0 for k in REACTION_KINDS},
        viewer_reactions=viewer_reactions or [],
        viewer_can_edit=can_edit,
        viewer_can_delete=can_delete,
        collapsed=_should_collapse(reactions or {}),
        pinned=bool(getattr(r, "pinned_at", None)),
    )


def _subtree_ids(boards: list[ForumBoard], root: ForumBoard) -> set[int]:
    """父板块筛选时把全部子板块一起带上；3 层也只需一次内存遍历。"""
    children: dict[int, list[ForumBoard]] = {}
    for b in boards:
        if b.parent_id is not None:
            children.setdefault(b.parent_id, []).append(b)
    ids: set[int] = set()
    stack = [root]
    while stack:
        cur = stack.pop()
        if cur.id in ids:
            continue
        ids.add(cur.id)
        stack.extend(children.get(cur.id, []))
    return ids


def _ancestor_ids(boards: list[ForumBoard], board: ForumBoard) -> set[int]:
    index = {b.id: b for b in boards}
    ids: set[int] = set()
    cur: ForumBoard | None = board
    while cur is not None and cur.id not in ids:
        ids.add(cur.id)
        cur = index.get(cur.parent_id) if cur.parent_id else None
    return ids


async def _resolve_board(
    db: AsyncSession,
    tenant_id: Any,
    *,
    board_id: int | None = None,
    board_slug: str | None = None,
) -> ForumBoard | None:
    stmt = select(ForumBoard).where(ForumBoard.tenant_id == tenant_id)
    if board_id is not None:
        stmt = stmt.where(ForumBoard.id == board_id)
    elif board_slug is not None:
        stmt = stmt.where(ForumBoard.slug == board_slug)
    else:
        return None
    return (await db.execute(stmt)).scalar_one_or_none()


VISIBLE_STATUS = ("published", "auto_approved", "approved")


def _visible_clause() -> Any:
    """公开列表/详情可见的主题。未回填的历史行按 published 处理。"""
    return or_(
        ForumTopic.moderation_status.in_(VISIBLE_STATUS),
        ForumTopic.moderation_status.is_(None),
    )


async def _is_moderator(db: AsyncSession, user: User | None) -> bool:
    if user is None:
        return False
    if user.is_admin:
        return True
    actual = await effective_permission_role(db, user)
    if PERMISSION_RANK.get(actual, 0) >= PERMISSION_RANK[ROLE_EDITOR]:
        return True
    return await user_has_role(db, user, ROLE_EDITOR)


async def _require_moderator(db: AsyncSession, user: User) -> None:
    if await _is_moderator(db, user):
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="需要编辑或管理员权限才能处理内容审核",
    )


async def _require_rule_admin(db: AsyncSession, user: User) -> None:
    if user.is_admin:
        return
    actual = await effective_permission_role(db, user)
    if PERMISSION_RANK.get(actual, 0) >= PERMISSION_RANK["editor_in_chief"]:
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="只有主编或管理员可以调整自动核验规则",
    )


def _auto_board_slug(title: str, body: str) -> str:
    """无版块选择时按内容做保守的确定性归类。

    只是把主题放进最接近的既有版块，不是内容理解模型；用户可以在发布前
    修改，运营也可以在人工核验时调整。
    """
    text = f"{title}\n{body}".lower()
    # 五个版块（1.46.0 合并）：招生、组队统一落在「招生与组队」。
    if any(
        term in text
        for term in (
            "找导师",
            "求导师",
            "寻导师",
            "套磁",
            "自荐信",
            "招生",
            "招硕士",
            "招博士",
            "招收",
            "博士后",
            "研究助理",
            "推免",
            "保研",
            "组队",
            "招募",
            "找队友",
            "合作",
            "一起做",
            "缺人",
        )
    ):
        return "admissions"
    if any(term in text for term in ("bug", "报错", "建议", "反馈", "打不开", "无法", "站务")):
        return "site"
    if any(
        term in text for term in ("影评", "书评", "剧评", "乐评", "文艺评论", "观后感", "读后感")
    ):
        return "life"
    if any(term in text for term in ("工具", "资源", "数据集", "文献库", "网站", "课程")):
        return "tools"
    # 其余默认落在「学习与科研」：复盘、实验、写作与提问都在这里。
    return "study"


COVER_PREFIXES = ("/uploads/", "/api/forum/images/", "/api/media/images/")


def _clean_cover(value: str | None) -> str | None:
    """封面只收站内上传路径。

    空字符串表示「清掉封面」，返回 None；外部 http(s) 链接直接拒绝——
    帖子封面会出现在列表和详情页，允许外链等于允许任何人插一张我们
    既校验不了、也随时会失效的图。
    """
    if value is None:
        return None
    raw = value.strip()
    if not raw:
        return None
    if not raw.startswith(COVER_PREFIXES):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="封面必须使用站内上传的图片",
        )
    if len(raw) > 300:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="封面地址过长"
        )
    return raw


@router.get("/topics", response_model=TopicListOut)
async def list_topics(
    # 树形版块 slug；父板块会聚合全部后代。
    board: str | None = Query(
        default=None,
        pattern=r"^[a-z0-9-]{2,40}$",
        description="树形版块 slug；父板块会聚合全部子板块",
    ),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    paper_id: int | None = Query(default=None, ge=1),
    kind: Literal["all", "discussion", "question"] = Query(
        default="all", description="all / 主题讨论 / 问题"
    ),
    q: str | None = Query(
        default=None, min_length=1, max_length=80, description="标题或正文关键词"
    ),
    stack: str | None = Query(
        default=None,
        min_length=1,
        max_length=40,
        description="项目会诊的技术栈 token；按 project_stack 子串匹配",
    ),
    sort: Literal["latest", "hot", "useful", "unanswered", "following", "featured"] = Query(
        default="latest"
    ),
    include_pending: bool = Query(default=False, description="运营端包含待人工核验主题"),
    current_user: User | None = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
) -> TopicListOut:
    """主题帖列表：置顶优先。

    latest 按最近活跃；hot 按回复与浏览加权；useful 额外把「好用」票数
    算进去（资源与工具板块用它，让真好用的东西自己浮上来）；unanswered
    只看零回应；following 只看当前用户关注的主题帖。
    """
    tenant_id = require_tenant_id()
    all_boards = (
        (
            await db.execute(
                select(ForumBoard)
                .where(ForumBoard.tenant_id == tenant_id)
                .order_by(ForumBoard.sort_order, ForumBoard.id)
            )
        )
        .scalars()
        .all()
    )
    stmt = select(ForumTopic).where(
        ForumTopic.tenant_id == tenant_id,
        ForumTopic.deleted_at.is_(None),
    )
    if include_pending:
        if current_user is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED, detail="登录后可查看待核验主题"
            )
        await _require_moderator(db, current_user)
    elif paper_id is not None and current_user is not None:
        # 作品页的页边：作者刚写下、还在人工核验的那条也要能看到自己的
        # （详情页本就对作者开放），其他人仍只看已公开的主题。
        stmt = stmt.where(
            or_(
                _visible_clause(),
                and_(
                    ForumTopic.author_id == current_user.id,
                    ForumTopic.moderation_status == "manual_review",
                ),
            )
        )
    else:
        stmt = stmt.where(_visible_clause())
    # 父板块筛选包含全部后代。归属只认 board_id，不再从旧 category 反推。
    board_root: ForumBoard | None = None
    if board:
        root = next((b for b in all_boards if b.slug == board), None)
        if root is None:
            return TopicListOut(
                data=[], meta={"total": 0, "page": page, "page_size": page_size, "total_pages": 0}
            )
        board_root = root
        stmt = stmt.where(ForumTopic.board_id.in_(_subtree_ids(list(all_boards), root)))
    # 技术栈筛选只在项目会诊开口；别的版块没有这个字段，传了会得到空列表，
    # 不如直接告诉调用方筛错了地方。
    if stack and board_root is not None and board_root.slug != "projects":
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="技术栈筛选只用于「项目会诊」版块",
        )
    if stack:
        if not board_root or board_root.slug != "projects":
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="技术栈筛选需要先进入「项目会诊」版块",
            )
        # ilike 的 %/_ 会变成通配符；技术栈是标签，不是 SQL 模式。
        if "%" in stack or "_" in stack:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="技术栈里不能带 % 或 _",
            )
        cleaned_stack = stack.strip()
        if not cleaned_stack:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="技术栈不能只有空白",
            )
        stmt = stmt.where(ForumTopic.project_stack.ilike(f"%{cleaned_stack}%"))
    if kind != "all":
        stmt = stmt.where(ForumTopic.kind == kind)
    if sort == "unanswered":
        stmt = stmt.where(
            or_(
                and_(ForumTopic.kind == "question", ForumTopic.answer_count == 0),
                and_(ForumTopic.kind != "question", ForumTopic.reply_count == 0),
            )
        )
    elif sort == "featured":
        stmt = stmt.where(ForumTopic.is_featured.is_(True))
    elif sort == "following":
        if current_user is None:
            return TopicListOut(
                data=[],
                meta={
                    "total": 0,
                    "page": page,
                    "page_size": page_size,
                    "total_pages": 0,
                },
            )
        followed_ids = (
            (
                await db.execute(
                    select(ForumTopicFollow.topic_id).where(
                        ForumTopicFollow.tenant_id == tenant_id,
                        ForumTopicFollow.user_id == current_user.id,
                    )
                )
            )
            .scalars()
            .all()
        )
        stmt = stmt.where(ForumTopic.id.in_(followed_ids))
    if paper_id is not None:
        stmt = stmt.where(ForumTopic.paper_id == paper_id)
    if q and q.strip():
        keyword = q.strip()
        stmt = stmt.where(
            or_(
                ForumTopic.title.ilike(f"%{keyword}%"),
                ForumTopic.body.ilike(f"%{keyword}%"),
            )
        )
    rows, meta = await paginate(
        db,
        stmt,
        page=page,
        page_size=page_size,
        order_by=(
            (
                desc(ForumTopic.is_pinned),
                desc(ForumTopic.reply_count * 2 + ForumTopic.view_count),
                desc(ForumTopic.last_reply_at),
            )
            if sort == "hot"
            else (
                desc(ForumTopic.is_pinned),
                desc(_helpful_count() * 3 + ForumTopic.reply_count * 2 + ForumTopic.view_count),
                desc(ForumTopic.last_reply_at),
            )
            if sort == "useful"
            else (
                desc(ForumTopic.is_pinned),
                desc(func.coalesce(ForumTopic.last_reply_at, ForumTopic.created_at)),
                ForumTopic.id.desc(),
            )
            if sort in ("latest", "following")
            else (
                desc(ForumTopic.is_pinned),
                ForumTopic.created_at.desc(),
                ForumTopic.id.desc(),
            )
        ),
    )
    authors = await _author_map(db, {r.author_id for r in rows})
    boards = {b.id: b for b in all_boards}
    reaction_counts, viewer_reactions = await _reaction_summary(
        db,
        target_type="topic",
        target_ids=[r.id for r in rows],
        viewer_id=current_user.id if current_user else None,
    )
    followed_topic_ids: set[int] = set()
    follow_read_at: dict[int, datetime | None] = {}
    if current_user is not None and rows:
        follow_rows = (
            await db.execute(
                select(
                    ForumTopicFollow.topic_id,
                    ForumTopicFollow.last_read_at,
                ).where(
                    ForumTopicFollow.tenant_id == tenant_id,
                    ForumTopicFollow.user_id == current_user.id,
                    ForumTopicFollow.topic_id.in_([r.id for r in rows]),
                )
            )
        ).all()
        followed_topic_ids = {tid for tid, _ in follow_rows}
        follow_read_at = {tid: read_at for tid, read_at in follow_rows}
    toolbox_items = await _toolbox_link_map(db, tenant_id, list(rows))
    project_counts = await _project_accepted_counts(db, tenant_id, [r.id for r in rows])
    # 筛选条只展示公开项目里出现过的 token；不看当前筛选值，否则选中
    # React 之后下拉里就只剩 React，用户没法改选别的。
    stack_options: list[str] = []
    if board_root is not None and board_root.slug == "projects":
        stack_rows = (
            (
                await db.execute(
                    select(ForumTopic.project_stack).where(
                        ForumTopic.tenant_id == tenant_id,
                        ForumTopic.deleted_at.is_(None),
                        ForumTopic.board_id.in_(_subtree_ids(list(all_boards), board_root)),
                        ForumTopic.project_stack.is_not(None),
                        _visible_clause(),
                    )
                )
            )
            .scalars()
            .all()
        )
        stack_options = sorted(
            {
                token
                for value in stack_rows
                for token in _stack_tokens(value)
                # 含 %/_ 的 token 会被筛选接口当成非法模式；不把它摆进筛选条。
                if "%" not in token and "_" not in token
            },
            key=str.lower,
        )[:24]
    return TopicListOut(
        data=[
            _topic_out(
                r,
                authors,
                reactions=reaction_counts.get(r.id),
                viewer_reactions=viewer_reactions.get(r.id),
                boards=boards,
                viewer_following=r.id in followed_topic_ids,
                viewer_unread=(
                    r.id in followed_topic_ids
                    and r.last_reply_at is not None
                    and (follow_read_at.get(r.id) is None or r.last_reply_at > follow_read_at[r.id])
                ),
                show_passage=_can_read_bodies(current_user),
                toolbox_items=toolbox_items,
                project_accepted_count=project_counts.get(r.id, 0),
            )
            for r in rows
        ],
        meta={
            "total": meta.total,
            "page": meta.page,
            "page_size": meta.page_size,
            "total_pages": meta.total_pages,
            "stacks": stack_options,
        },
    )


class ReplyHitOut(BaseModel):
    """搜索命中的一层楼：带上主题，让用户能直接跳过去看上下文。"""

    reply_id: int
    topic_id: int
    topic_title: str
    excerpt: str
    author_name: str
    author_username: str | None = None
    created_at: datetime


@router.get("/search/replies", response_model=list[ReplyHitOut])
async def search_replies(
    q: str = Query(min_length=2, max_length=60),
    limit: int = Query(default=8, ge=1, le=20),
    db: AsyncSession = Depends(get_db),
) -> list[ReplyHitOut]:
    """只在楼层正文里搜。标题和正文的搜索在列表接口上，这里补「讨论里提过」的那一层。

    只搜公开主题下的、未删除的楼层；命中太多时按时间倒序取最近的，
    不给一个「全部命中」的假总数。
    """
    tenant_id = require_tenant_id()
    rows = (
        await db.execute(
            select(ForumReply, ForumTopic)
            .join(ForumTopic, ForumTopic.id == ForumReply.topic_id)
            .where(
                ForumReply.tenant_id == tenant_id,
                ForumReply.deleted_at.is_(None),
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.deleted_at.is_(None),
                _visible_clause(),
                ForumReply.body.ilike(f"%{q.strip()}%"),
            )
            .order_by(ForumReply.created_at.desc(), ForumReply.id.desc())
            .limit(limit)
        )
    ).all()
    authors = await _author_map(db, {reply.author_id for reply, _ in rows})
    return [
        ReplyHitOut(
            reply_id=reply.id,
            topic_id=topic.id,
            topic_title=topic.title,
            excerpt=_excerpt(reply.body, limit=120),
            author_name=(
                (authors[reply.author_id].display_name or authors[reply.author_id].username)
                if reply.author_id in authors
                else "已注销用户"
            ),
            author_username=authors[reply.author_id].username
            if reply.author_id in authors
            else None,
            created_at=reply.created_at,
        )
        for reply, topic in rows
    ]


@router.get("/boards")
async def board_stats(
    include_inactive: bool = Query(default=False),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """树形版块及帖子数。

    ``tree`` 给前台按「父板块 → 子板块 → 子子板块」渲染。
    父板块的 ``total_topics`` 是整棵子树的合计。

    关闭的板块（``is_active=false``）默认不返回：它们发不了帖、也不该在
    选择器里占一个位置。运营要盘点时可以传 ``include_inactive=1``。
    """
    tenant_id = require_tenant_id()
    board_filter = select(ForumBoard).where(ForumBoard.tenant_id == tenant_id)
    if not include_inactive:
        board_filter = board_filter.where(ForumBoard.is_active.is_(True))
    boards = (
        (await db.execute(board_filter.order_by(ForumBoard.sort_order, ForumBoard.id)))
        .scalars()
        .all()
    )
    raw_counts = (
        await db.execute(
            select(
                ForumTopic.board_id,
                func.count(ForumTopic.id),
                func.max(func.coalesce(ForumTopic.last_reply_at, ForumTopic.created_at)),
            )
            .where(
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.deleted_at.is_(None),
                _visible_clause(),
            )
            .group_by(ForumTopic.board_id)
        )
    ).all()
    direct: dict[int, dict[str, object]] = {
        b.id: {"topics": 0, "last_active": None} for b in boards
    }
    for board_id, count, last in raw_counts:
        target = board_id if board_id in direct else None
        if target is None:
            continue
        direct[target]["topics"] = int(str(direct[target]["topics"])) + int(str(count))
        current = direct[target]["last_active"]
        if last is not None and (current is None or last > current):
            direct[target]["last_active"] = last

    flat: list[dict[str, object]] = []
    for b in boards:
        row = {
            "id": b.id,
            "parent_id": b.parent_id,
            "slug": b.slug,
            "name": b.name,
            "description": b.description,
            "sort_order": b.sort_order,
            "is_active": b.is_active,
            "topics": direct[b.id]["topics"],
            "last_active": direct[b.id]["last_active"],
        }
        if row["last_active"] is not None:
            row["last_active"] = row["last_active"].isoformat()  # type: ignore[union-attr]
        flat.append(row)

    by_parent: dict[int | None, list[dict[str, object]]] = {}
    for row in flat:
        by_parent.setdefault(row["parent_id"], []).append(row)

    def build(parent_id: int | None) -> list[dict[str, object]]:
        nodes: list[dict[str, object]] = []
        for row in by_parent.get(parent_id, []):
            children = build(row["id"])  # type: ignore[arg-type]
            own = int(str(row["topics"]))
            total = own + sum(int(str(c["total_topics"])) for c in children)
            node = dict(row)
            node["total_topics"] = total
            node["children"] = children
            last_values = [row["last_active"]] + [c["last_active"] for c in children]
            node["last_active"] = max([v for v in last_values if v], default=None)
            nodes.append(node)
        return nodes

    return {"tree": build(None), "total": len(flat)}


@router.get("/topics/bookmarks", response_model=TopicListOut)
async def list_bookmarked_topics(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=50),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TopicListOut:
    """当前用户收藏的主题帖，按收藏时间倒序。

    The bookmark action lives in the same reaction table as agree/helpful;
    this is its read side. It deliberately does not return replies, only the
    topic card a reader needs to decide whether to reopen it.
    """
    tenant_id = require_tenant_id()
    stmt = (
        select(ForumTopic)
        .join(
            ForumReaction,
            and_(
                ForumReaction.tenant_id == tenant_id,
                ForumReaction.target_id == ForumTopic.id,
                ForumReaction.target_type == "topic",
                ForumReaction.kind == "bookmark",
                ForumReaction.user_id == current_user.id,
            ),
        )
        .where(
            ForumTopic.tenant_id == tenant_id,
            ForumTopic.deleted_at.is_(None),
            _visible_clause(),
        )
    )
    rows, meta = await paginate(
        db,
        stmt,
        page=page,
        page_size=page_size,
        order_by=[ForumReaction.created_at.desc(), ForumTopic.id.desc()],
    )
    authors = await _author_map(db, {row.author_id for row in rows})
    boards = await _board_index(db, tenant_id)
    reaction_counts, viewer_reactions = await _reaction_summary(
        db,
        target_type="topic",
        target_ids=[row.id for row in rows],
        viewer_id=current_user.id,
    )
    followed_ids: set[int] = set()
    if rows:
        followed_ids = set(
            (
                await db.execute(
                    select(ForumTopicFollow.topic_id).where(
                        ForumTopicFollow.tenant_id == tenant_id,
                        ForumTopicFollow.user_id == current_user.id,
                        ForumTopicFollow.topic_id.in_([row.id for row in rows]),
                    )
                )
            )
            .scalars()
            .all()
        )
    return TopicListOut(
        data=[
            _topic_out(
                row,
                authors,
                reactions=reaction_counts.get(row.id),
                viewer_reactions=viewer_reactions.get(row.id),
                boards=boards,
                viewer_following=row.id in followed_ids,
                show_passage=_can_read_bodies(current_user),
            )
            for row in rows
        ],
        meta={
            "total": meta.total,
            "page": meta.page,
            "page_size": meta.page_size,
            "total_pages": meta.total_pages,
        },
    )


@router.get("/topics/{topic_id}", response_model=TopicOut)
async def get_topic(
    topic_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User | None = Depends(get_current_user_optional),
    count_view: bool = Query(default=True, include_in_schema=False),
) -> TopicOut:
    tenant_id = require_tenant_id()
    topic = (
        await db.execute(
            select(ForumTopic).where(
                ForumTopic.id == topic_id,
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if topic is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="主题帖不存在")
    visible = topic.moderation_status in VISIBLE_STATUS or topic.moderation_status is None
    if not visible and not (
        current_user is not None
        and (current_user.id == topic.author_id or await _is_moderator(db, current_user))
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="主题帖不存在")
    # 打开详情就算一次浏览；作者自己刷新不算，避免自增热度。
    # 必须用 SQL 层自增：先读再写（topic.view_count = topic.view_count + 1）在并发打开
    # 同一个帖子时会丢计数，阅读数越多丢得越明显。
    if count_view and (current_user is None or current_user.id != topic.author_id):
        await db.execute(
            update(ForumTopic)
            .where(ForumTopic.id == topic.id)
            .values(view_count=ForumTopic.view_count + 1)
        )
        await db.commit()
        # 只为本次响应展示正确数字；对象在 commit 后会过期。
        await db.refresh(topic, ["view_count"])
    if (
        getattr(topic, "kind", "discussion") == "question"
        and getattr(topic, "bounty_status", "none") == "escrowed"
        and getattr(topic, "bounty_expires_at", None) is not None
        and topic.bounty_expires_at <= utcnow()
    ):
        from app.domain.gamification.currency import refund_bounty

        await refund_bounty(db, topic, note=f"问题 #{topic.id} 悬赏 30 天未采纳，自动退回")
        await db.commit()
        await db.refresh(topic)
    authors = await _author_map(db, {topic.author_id})
    counts, viewers = await _reaction_summary(
        db,
        target_type="topic",
        target_ids=[topic.id],
        viewer_id=current_user.id if current_user else None,
    )
    boards = await _board_index(db, tenant_id)
    toolbox_item: ToolboxLinkOut | None = None
    if topic.toolbox_item_id is not None:
        box = (
            await db.execute(
                select(ToolboxItem.slug, ToolboxItem.name, ToolboxItem.category).where(
                    ToolboxItem.id == topic.toolbox_item_id,
                    ToolboxItem.tenant_id == tenant_id,
                    ToolboxItem.is_active.is_(True),
                )
            )
        ).first()
        if box is not None:
            toolbox_item = ToolboxLinkOut(
                slug=str(box.slug), name=str(box.name), category=str(box.category)
            )
    return _topic_out(
        topic,
        authors,
        counts.get(topic.id),
        viewers.get(topic.id),
        boards,
        show_passage=_can_read_bodies(current_user),
        toolbox_item=toolbox_item,
        project_accepted_count=(await _project_accepted_counts(db, tenant_id, [topic.id])).get(
            topic.id, 0
        ),
        poll=await _poll_out(db, topic, current_user.id if current_user else None),
        survey=await _survey_out(db, topic, current_user.id if current_user else None),
    )


@router.post("/topics/{topic_id}/poll/vote", response_model=PollOut)
async def vote_topic_poll(
    topic_id: int,
    payload: PollVoteIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PollOut:
    tenant_id = require_tenant_id()
    topic = (
        await db.execute(
            select(ForumTopic).where(
                ForumTopic.id == topic_id,
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if topic is None or topic.moderation_status not in VISIBLE_STATUS:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="主题帖不存在")
    data = getattr(topic, "poll", None)
    if not isinstance(data, dict):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="这个主题没有投票")
    options = data.get("options") or []
    multiple = bool(data.get("multiple"))
    indices = sorted(set(int(value) for value in payload.option_indices))
    if any(value < 0 or value >= len(options) for value in indices):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="投票选项不存在"
        )
    if not multiple and len(indices) != 1:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="这个投票只能单选"
        )
    current = await _poll_out(db, topic, current_user.id)
    if current is not None and current.closed:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="投票已截止")
    await db.execute(
        delete(ForumPollVote).where(
            ForumPollVote.tenant_id == tenant_id,
            ForumPollVote.topic_id == topic.id,
            ForumPollVote.user_id == current_user.id,
        )
    )
    for option_index in indices:
        db.add(
            ForumPollVote(
                tenant_id=tenant_id,
                topic_id=topic.id,
                user_id=current_user.id,
                option_index=option_index,
            )
        )
    await db.commit()
    result = await _poll_out(db, topic, current_user.id)
    assert result is not None
    return result


def _survey_visible(item: dict[str, Any], answers: dict[str, list[int]]) -> bool:
    cond = item.get("show_if")
    if not isinstance(cond, dict):
        return True
    ref_id = str(cond.get("question_id") or "")
    ref_idx = cond.get("option_index")
    return isinstance(ref_idx, int) and ref_idx in answers.get(ref_id, [])


@router.post("/topics/{topic_id}/survey/vote", response_model=SurveyOut)
async def vote_topic_survey(
    topic_id: int,
    payload: SurveyVoteIn,
    request: Request,
    current_user: User | None = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
) -> SurveyOut:
    tenant_id = require_tenant_id()
    topic = (
        await db.execute(
            select(ForumTopic).where(
                ForumTopic.id == topic_id,
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if topic is None or topic.moderation_status not in VISIBLE_STATUS:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="主题帖不存在")
    data = getattr(topic, "survey", None)
    if not isinstance(data, dict):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="这个主题没有问卷")
    anonymous_ok = bool(data.get("anonymous"))
    if not anonymous_ok and current_user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="这份问卷需要登录后作答"
        )
    if _survey_closed(data):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="问卷已截止")
    questions = _survey_questions(data)
    known_ids = {str(item.get("id") or "") for item in questions}
    unknown = [qid for qid in payload.answers if qid not in known_ids]
    if unknown:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="答卷包含不存在的题目"
        )
    cleaned: dict[str, list[int]] = {}
    for item in questions:
        qid = str(item.get("id") or "")
        options = item.get("options") or []
        raw = payload.answers.get(qid) or []
        indices = sorted(set(int(value) for value in raw))
        if any(value < 0 or value >= len(options) for value in indices):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="问卷选项不存在"
            )
        if _survey_visible(item, cleaned):
            if not indices:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail=f"请回答题目：{item.get('question') or qid}",
                )
            if not item.get("multiple") and len(indices) != 1:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail=f"「{item.get('question') or qid}」只能单选",
                )
            cleaned[qid] = indices
        elif indices:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="跳过的题目不应作答"
            )
    if current_user is not None:
        voter_key = f"u:{current_user.id}"
    else:
        ua = request.headers.get("user-agent", "")
        digest = hashlib.sha256(f"{client_ip(request)}|{ua}".encode()).hexdigest()[:24]
        voter_key = f"anon:{digest}"
    await db.execute(
        delete(ForumSurveyVote).where(
            ForumSurveyVote.tenant_id == tenant_id,
            ForumSurveyVote.topic_id == topic.id,
            ForumSurveyVote.voter_key == voter_key,
        )
    )
    for qid, indices in cleaned.items():
        for option_index in indices:
            db.add(
                ForumSurveyVote(
                    tenant_id=tenant_id,
                    topic_id=topic.id,
                    voter_key=voter_key,
                    question_id=qid,
                    option_index=option_index,
                )
            )
    await db.commit()
    result = await _survey_out(db, topic, current_user.id if current_user is not None else None)
    assert result is not None
    return result


@router.get("/topics/{topic_id}/survey/export")
async def export_topic_survey(
    topic_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    tenant_id = require_tenant_id()
    topic = (
        await db.execute(
            select(ForumTopic).where(
                ForumTopic.id == topic_id,
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if topic is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="主题帖不存在")
    if not (current_user.id == topic.author_id or await _is_moderator(db, current_user)):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="只有作者或版主可以导出结果"
        )
    survey = await _survey_out(db, topic, None)
    if survey is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="这个主题没有问卷")
    buf = io.StringIO()
    writer = csv.writer(buf)
    write_csv_row(writer, ["题目编号", "题目", "选项", "票数", "占该题选择比例"])
    for q in survey.questions:
        for index, option in enumerate(q.options):
            count = q.counts[index] if index < len(q.counts) else 0
            pct = f"{(count / q.total_votes * 100):.1f}%" if q.total_votes else "0.0%"
            write_csv_row(writer, [q.id, q.question, option, count, pct])
    body = "\ufeff" + buf.getvalue()
    return Response(
        content=body,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="survey-{topic.id}-results.csv"'},
    )


@router.get("/topics/{topic_id}/related", response_model=TopicRelatedOut)
async def get_topic_related(
    topic_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User | None = Depends(get_current_user_optional),
) -> TopicRelatedOut:
    """关联作品、同一作品的其它讨论，以及相近主题与延伸阅读。

    公开可读；待核验主题只对作者/版主开放，规则与详情页一致，避免关联
    接口成为未过审帖子的侧门。
    """
    tenant_id = require_tenant_id()
    topic = (
        await db.execute(
            select(ForumTopic).where(
                ForumTopic.id == topic_id,
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if topic is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="主题帖不存在")
    visible = topic.moderation_status in VISIBLE_STATUS or topic.moderation_status is None
    if not visible and not (
        current_user is not None
        and (current_user.id == topic.author_id or await _is_moderator(db, current_user))
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="主题帖不存在")

    paper, related_topics, related_works = await find_related(db, tenant_id=tenant_id, topic=topic)
    boards = await _board_index(db, tenant_id)
    return TopicRelatedOut(
        paper=(
            LinkedWorkOut(
                id=paper.id,
                title=paper.title,
                short_title=paper.short_title,
                preview=paper.preview,
                type=paper.type,
                discipline=paper.discipline,
                year=paper.year,
                authors=paper.authors or [],
                content_track=paper.content_track,
                content_genre=paper.content_genre,
            )
            if paper is not None
            else None
        ),
        topics=[
            RelatedTopicOut(
                id=row.id,
                title=row.title,
                board_name=(
                    boards[row.board_id].name if row.board_id and row.board_id in boards else None
                ),
                board_path=_board_path(boards.get(row.board_id) if row.board_id else None, boards),
                kind=getattr(row, "kind", "discussion") or "discussion",
                reply_count=row.reply_count,
                answer_count=getattr(row, "answer_count", 0) or 0,
                last_reply_at=row.last_reply_at,
                reason=reason,
            )
            for row, reason in related_topics
        ],
        works=[
            LinkedWorkOut(
                id=work.id,
                title=work.title,
                short_title=work.short_title,
                preview=work.preview,
                type=work.type,
                discipline=work.discipline,
                year=work.year,
                authors=work.authors or [],
                reason=reason,
                content_track=work.content_track,
                content_genre=work.content_genre,
            )
            for work, reason in related_works
        ],
    )


@router.get("/topics/{topic_id}/replies", response_model=list[ReplyOut])
async def list_replies(
    topic_id: int,
    response: Response,
    before_id: int | None = Query(default=None, ge=1, description="继续读取上一页返回的游标"),
    focus_id: int | None = Query(default=None, ge=1, description="取指定楼层及其根楼层"),
    limit: int = Query(default=80, ge=1, le=500),
    db: AsyncSession = Depends(get_db),
    current_user: User | None = Depends(get_current_user_optional),
) -> list[ReplyOut]:
    """楼层互动按时间正序返回（讨论要按上下文读，倒序会读不懂）。

    默认只取最近的一页（按 id 倒查再翻正），`before_id` 往更早翻：
    长帖不再一次把全部楼层拉给客户端。响应头 `X-Has-More` 表示前面还有。
    """
    tenant_id = require_tenant_id()
    topic = (
        await db.execute(
            select(ForumTopic).where(
                ForumTopic.id == topic_id,
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if topic is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="主题帖不存在")
    visible = topic.moderation_status in VISIBLE_STATUS or topic.moderation_status is None
    if not visible and not (
        current_user is not None
        and (current_user.id == topic.author_id or await _is_moderator(db, current_user))
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="主题帖不存在")
    conditions = [
        ForumReply.topic_id == topic_id,
        ForumReply.tenant_id == tenant_id,
        ForumReply.deleted_at.is_(None),
    ]
    is_question = getattr(topic, "kind", "discussion") == "question"
    if focus_id is not None:
        parent = (
            select(ForumReply.parent_id)
            .where(*conditions, ForumReply.id == focus_id)
            .scalar_subquery()
        )
        rows = list(
            (
                await db.scalars(
                    select(ForumReply)
                    .where(*conditions, or_(ForumReply.id == focus_id, ForumReply.id == parent))
                    .order_by(ForumReply.id)
                )
            ).all()
        )
        has_more = False
    else:
        if is_question:
            query = _question_replies(topic, before_id)
        else:
            if before_id is not None:
                conditions.append(ForumReply.id < before_id)
            query = select(ForumReply).where(*conditions).order_by(ForumReply.id.desc())
        page = list((await db.scalars(query.limit(limit + 1))).all())
        has_more = len(page) > limit
        rows = page[:limit]
        if has_more:
            response.headers["X-Next-Before-Id"] = str(rows[-1].id)
        if not is_question:
            rows.reverse()
    response.headers["X-Has-More"] = "1" if has_more else "0"
    authors = await _author_map(db, {r.author_id for r in rows})
    counts, viewers = await _reaction_summary(
        db,
        target_type="reply",
        target_ids=[r.id for r in rows],
        viewer_id=current_user.id if current_user else None,
    )
    moderator = await _is_moderator(db, current_user)
    viewer_id = current_user.id if current_user else None
    # 摘录要连被删的父楼一起查：父楼没了，回它的那句话仍该看得见。
    parent_ids = {r.parent_id for r in rows if r.parent_id}
    parent_bodies = {r.id: r.body for r in rows if r.id in parent_ids}
    missing = parent_ids - parent_bodies.keys()
    if missing:
        extra = (
            await db.execute(
                select(ForumReply.id, ForumReply.body).where(ForumReply.id.in_(missing))
            )
        ).all()
        parent_bodies.update({pid: body for pid, body in extra})
    return [
        _reply_out(
            r,
            authors,
            counts.get(r.id),
            viewers.get(r.id),
            can_edit=viewer_id is not None
            and (r.author_id == viewer_id or moderator)
            and not topic.is_locked,
            can_delete=viewer_id is not None and (r.author_id == viewer_id or moderator),
            parent_body=parent_bodies.get(r.parent_id) if r.parent_id else None,
        )
        for r in rows
    ]


@router.post("/topics", response_model=TopicOut, status_code=status.HTTP_201_CREATED)
async def create_topic(
    request: Request,
    payload: TopicCreate,
    current_user: User | None = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
) -> TopicOut:
    """发帖。登录用户署名；未登录以「匿名读者」发布（按 IP 限流）。

    讨论区是开放入口：不注册也能参与，否则第一次来的人只能看着。
    投稿（作品）仍然要求登录——那一步要署名、要能改稿、要收到审稿意见。
    """
    return await create_author_topic(request, payload, current_user, db)


async def create_author_topic(
    request: Request,
    payload: TopicCreate,
    current_user: User | None,
    db: AsyncSession,
    client_ref: str | None = None,
) -> TopicOut:
    poll_data = _clean_poll(payload.poll)
    if poll_data is not None and payload.survey is not None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="同一主题不能同时带投票和问卷"
        )
    survey_data = _clean_survey(payload.survey)
    if (poll_data is not None or survey_data is not None) and current_user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="发布投票或问卷需要先登录"
        )
    blocked = rejection_detail(
        "\n".join(
            part
            for part in (
                payload.title,
                payload.body,
                payload.project.url if payload.project else "",
                payload.project.stack if payload.project else "",
                payload.project.focus if payload.project else "",
                poll_data.get("question", "") if poll_data else "",
                " ".join(poll_data.get("options", [])) if poll_data else "",
                " ".join(
                    q["question"] + " " + " ".join(q["options"]) for q in survey_data["questions"]
                )
                if survey_data
                else "",
            )
            if part
        )
    )
    if blocked is not None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=blocked)
    tenant_id = require_tenant_id()
    if current_user is not None:
        from app.domain.community_ops.service import assert_can_post

        await assert_can_post(db, tenant_id, current_user.id)
        from app.domain.gamification.quota import enforce_daily_quota

        await enforce_daily_quota(
            db, current_user, "question" if payload.kind == "question" else "topic"
        )
    toolbox_item_id = payload.toolbox_item_id
    if toolbox_item_id is not None:
        active_item_id = await db.scalar(
            select(ToolboxItem.id).where(
                ToolboxItem.id == toolbox_item_id,
                ToolboxItem.tenant_id == tenant_id,
                ToolboxItem.is_active.is_(True),
            )
        )
        if active_item_id is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="工具条目不存在或已下线"
            )
    board_slug = payload.board_slug
    # 工具页开的讨论默认落在「资源与工具」板：从工具来的问题不该散到其他版块。
    if toolbox_item_id is not None and payload.board_id is None and board_slug is None:
        board_slug = "tools"
    board = await _resolve_board(db, tenant_id, board_id=payload.board_id, board_slug=board_slug)
    # 新库上「资源与工具」可能还没播种：工具来的讨论等不起一次自动归类。
    if board is None and toolbox_item_id is not None and payload.board_id is None:
        await ensure_default_forum_boards(db, tenant_id)
        board = await _resolve_board(db, tenant_id, board_slug="tools")
    if (payload.board_id is not None or payload.board_slug is not None) and board is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="版块不存在")
    # 用户不选分区时，系统按标题/正文自动落到最接近的既有版块。
    if board is None:
        inferred_slug = _auto_board_slug(payload.title, payload.body)
        board = await _resolve_board(db, tenant_id, board_slug=inferred_slug)
        if board is None:
            await ensure_default_forum_boards(db, tenant_id)
            board = await _resolve_board(db, tenant_id, board_slug="study")
    if board is None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="版块尚未初始化")
    if not board.is_active:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="版块已关闭")
    # 项目会诊要求登录：作者要能回帖、采纳反馈，也要为贴出的仓库负责。
    # 匿名帖没有账号可追，和“把仓库放上来”这件事不匹配。
    is_project_board = board.slug == "projects"
    if is_project_board:
        if current_user is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="项目会诊需要登录后发布，方便作者回帖与采纳反馈",
            )
        if payload.project is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="项目会诊需要填写仓库地址和希望被看的三件事",
            )
    elif payload.project is not None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="项目信息只能发布在「项目会诊」版块",
        )
    base_policy = await moderation.get_policy(db, tenant_id)
    policy = moderation.effective_policy(
        base_policy,
        board_slug=board.slug,
        role=(
            "admin"
            if current_user is not None and current_user.is_admin
            else (current_user.role if current_user is not None else "guest")
        ),
    )
    # 推荐工具/资源本来就要带链接：在「资源与工具」「研究杂谈」里把外链
    # 权重压下来，别让一条正常推荐卡进人工核验。匿名账号收紧到两链以内，
    # 超过直接拒——匿名没有账号可追责，放开等于欢迎投毒。
    weights = policy.weights
    if board.slug in LINK_FRIENDLY_BOARDS:
        weights = {**(policy.weights or {}), "external_link": 6}
    if current_user is None and board.slug in LINK_FRIENDLY_BOARDS:
        link_count = len(re.findall(r"https?://", payload.body or ""))
        if link_count > ANON_LINK_LIMIT:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=(f"匿名推荐最多带 {ANON_LINK_LIMIT} 个链接；要贴一整套书签，先登录再发。"),
            )
    assessment = assess_text(
        payload.title,
        payload.body,
        manual_threshold=policy.manual_threshold,
        auto_publish_enabled=policy.auto_publish_enabled,
        sla_minutes=policy.sla_minutes,
        weights=weights,
    )
    if assessment.action == "blocked":
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={"code": "content_blocked", "message": assessment.reason},
        )
    linked_paper_id = payload.paper_id
    if linked_paper_id is not None:
        linked = (
            await db.execute(
                select(Resource.id).where(
                    Resource.id == linked_paper_id,
                    Resource.tenant_id == tenant_id,
                    *public_conditions(),
                )
            )
        ).scalar_one_or_none()
        if linked is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="关联作品不存在或尚未公开",
            )
    passage_quote: str | None = None
    passage_prefix: str | None = None
    passage_suffix: str | None = None
    if payload.passage is not None and linked_paper_id is not None:
        # 引文署的是作者的名字：必须是正文里真有的话，不能借页边替作者“说”一句。
        passage_quote = passages.collapse(payload.passage.quote)
        manuscript = await passages.load_manuscript_markdown(
            db, tenant_id=tenant_id, resource_id=linked_paper_id
        )
        if manuscript is None or not passages.quote_in_text(passage_quote, manuscript):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail={
                    "code": "passage_not_found",
                    "message": "这段文字和作品正文对不上，请回到正文重新选择。",
                },
            )
        passage_prefix = passages.clean_context(payload.passage.prefix, keep="tail")
        passage_suffix = passages.clean_context(payload.passage.suffix, keep="head")
    review_status = "manual_review" if assessment.action == "manual_review" else "published"
    project_url: str | None = None
    project_stack: str | None = None
    project_focus: str | None = None
    if payload.project is not None:
        project_url = payload.project.url.strip()
        project_stack = (payload.project.stack or "").strip() or None
        project_focus = (payload.project.focus or "").strip()
        if len(project_focus) < 2:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="写清你希望别人先看什么，至少 2 个字",
            )
    now = utcnow()
    bounty_points = int(payload.bounty_points or 0)
    if bounty_points > 0:
        from app.domain.gamification.currency import BOUNTY_TIERS, bounty_expire_at

        if payload.kind != "question":
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="只有提问可以设置悬赏"
            )
        if bounty_points not in BOUNTY_TIERS:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="悬赏积分只能选 5 / 10 / 20 / 50",
            )
        if current_user is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED, detail="设置悬赏需要先登录"
            )
    guest_key = None
    if current_user is None:
        guest_key = _guest_key(request, tenant_id)
        await _anonymous_rate_guard(
            db,
            model=ForumTopic,
            tenant_id=tenant_id,
            guest_key=guest_key,
            limit=ANON_TOPIC_HOURLY_LIMIT,
            kind="发帖",
        )
    topic = ForumTopic(
        tenant_id=tenant_id,
        author_id=current_user.id if current_user is not None else None,
        client_ref=client_ref,
        guest_key=guest_key,
        title=payload.title.strip(),
        body=payload.body.strip(),
        kind=payload.kind,
        is_fictional=payload.is_fictional,
        cover_image_url=_clean_cover(payload.cover_image_url),
        board_id=board.id,
        paper_id=linked_paper_id,
        toolbox_item_id=toolbox_item_id,
        project_url=project_url,
        project_stack=project_stack,
        project_focus=project_focus,
        poll=poll_data,
        survey=survey_data,
        passage_quote=passage_quote,
        passage_prefix=passage_prefix,
        passage_suffix=passage_suffix,
        bounty_points=bounty_points,
        bounty_status="escrowed" if bounty_points > 0 else "none",
        bounty_expires_at=(bounty_expire_at(now) if bounty_points > 0 else None),
        moderation_status=review_status,
        risk_score=assessment.risk_score,
        moderation_signals=[asdict(signal) for signal in assessment.signals],
        manual_review_reason=assessment.reason if review_status == "manual_review" else None,
        review_eta_at=(
            now + timedelta(minutes=policy.sla_minutes)
            if review_status == "manual_review"
            else None
        ),
        published_at=now if review_status == "published" else None,
    )
    db.add(topic)
    await db.flush()
    if bounty_points > 0 and current_user is not None:
        from app.domain.gamification.currency import InsufficientCoins, escrow_bounty

        try:
            await escrow_bounty(db, current_user, topic_id=topic.id, amount=bounty_points)
        except InsufficientCoins as exc:
            await db.rollback()
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(exc.args[0]) if exc.args else "积分不足，无法设置悬赏",
            ) from exc
    await moderation.record_event(
        db,
        tenant_id=tenant_id,
        topic=topic,
        action=review_status,
        from_status="new",
        to_status=review_status,
        actor_id=None,
        note=assessment.reason,
        meta={
            "risk_score": assessment.risk_score,
            "signals": [asdict(s) for s in assessment.signals],
        },
    )
    author = (
        (await _author_map(db, {current_user.id})).get(current_user.id)
        if current_user is not None
        else None
    )
    await db.commit()
    await db.refresh(topic)
    viewer_id = current_user.id if current_user is not None else None
    topic_ref_id = topic.id
    xp_awarded = 0
    rolled_back = False
    # 只有已公开的主题才计入活跃经验/积分；待核验主题在人工通过后补记。
    # 匿名发帖没有账号可记，跳过经验与代币。
    if review_status == "published" and current_user is not None:
        try:
            from app.domain.gamification import service as gamification
            from app.domain.gamification.xp import XP_RULES

            if await gamification.award(
                db,
                current_user,
                "forum.topic",
                ref_type="forum_topic",
                ref_id=str(topic_ref_id),
                commit=True,
            ):
                xp_awarded = XP_RULES["forum.topic"]
        except Exception:
            # 奖励是 best-effort：rollback 会过期全部 ORM 实例，先刷新当前用户，
            # 且后续统一重载 topic/author，避免响应阶段 MissingGreenlet。
            await db.rollback()
            rolled_back = True
            await db.refresh(current_user)
        try:
            from app.domain.gamification import currency

            await currency.award(
                db,
                current_user,
                "forum.topic",
                ref_type="forum_topic",
                ref_id=str(topic_ref_id),
                commit=True,
            )
        except Exception:
            await db.rollback()
            rolled_back = True
            await db.refresh(current_user)
    if rolled_back:
        await db.refresh(topic)
        if viewer_id is not None:
            author = (await _author_map(db, {viewer_id})).get(viewer_id)
    boards = await _board_index(db, tenant_id)
    result = _topic_out(
        topic,
        {author.id: author} if author is not None else {},
        boards=boards,
        show_passage=True,
        poll=await _poll_out(db, topic, viewer_id),
        survey=await _survey_out(db, topic, viewer_id),
    )
    result.xp_awarded = xp_awarded
    return result


@router.post(
    "/topics/{topic_id}/replies",
    response_model=ReplyOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_reply(
    request: Request,
    topic_id: int,
    payload: ReplyCreate,
    current_user: User | None = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
) -> ReplyOut:
    """回帖。登录署名；普通讨论未登录也能回，按 IP 限流；项目会诊必须登录。"""
    tenant_id = require_tenant_id()
    if current_user is not None:
        from app.domain.community_ops.service import assert_can_post

        await assert_can_post(db, tenant_id, current_user.id)
    topic = (
        await db.execute(
            select(ForumTopic)
            .with_for_update()
            .where(
                ForumTopic.id == topic_id,
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if topic is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="主题帖不存在")
    if topic.moderation_status not in VISIBLE_STATUS and topic.moderation_status is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="主题帖还在核验，暂时不能参与楼层互动"
        )
    if topic.is_locked:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="该主题帖已锁定，无法回复"
        )
    # 项目会诊的反馈要能被作者采纳、给反馈者记经验；匿名楼没有账号可记，
    # 也会让「谁真的读了代码」失去可追溯性，所以这里收口为登录后才能回。
    if topic.project_url and current_user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="项目会诊的反馈需要登录后署名，作者才能采纳并记经验",
        )
    blocked = rejection_detail(payload.body)
    if blocked is not None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=blocked)

    parent_id = payload.parent_id
    is_root_answer = parent_id is None
    parent_author_id: int | None = None
    if parent_id is not None:
        parent = (
            await db.execute(
                select(ForumReply).where(
                    ForumReply.id == parent_id,
                    ForumReply.topic_id == topic_id,
                    ForumReply.tenant_id == tenant_id,
                    ForumReply.deleted_at.is_(None),
                )
            )
        ).scalar_one_or_none()
        if parent is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="被回复的楼层不存在")
        # 只保留两级：回复子楼时归到根楼，既保留上下文，又不会出现无限缩进。
        parent_id = parent.parent_id or parent.id
        parent_author_id = parent.author_id

    guest_key = None
    if current_user is None:
        guest_key = _guest_key(request, tenant_id)
        await _anonymous_rate_guard(
            db,
            model=ForumReply,
            tenant_id=tenant_id,
            guest_key=guest_key,
            limit=ANON_REPLY_HOURLY_LIMIT,
            kind="回帖",
        )
    if (
        current_user is not None
        and getattr(topic, "kind", "discussion") == "question"
        and is_root_answer
    ):
        from app.domain.gamification.quota import enforce_daily_quota

        await enforce_daily_quota(db, current_user, "answer")
    reply = ForumReply(
        tenant_id=tenant_id,
        topic_id=topic_id,
        author_id=current_user.id if current_user is not None else None,
        guest_key=guest_key,
        body=payload.body.strip(),
        parent_id=parent_id,
    )
    author = (
        (await _author_map(db, {current_user.id})).get(current_user.id)
        if current_user is not None
        else None
    )
    # 匿名回帖在通知与摘要里都署这个名，不暴露任何 IP 线索。
    sender_name = (
        (current_user.display_name or current_user.username)
        if current_user is not None
        else "匿名读者"
    )
    db.add(reply)
    # 反冗余计数与最近活跃时间在同一事务里更新；问题只把顶层计为回答。
    topic.reply_count += 1
    if is_root_answer:
        topic.answer_count += 1
    topic.last_reply_at = utcnow()
    await db.flush()
    # 回帖通知主题作者、被回复楼层作者和所有关注本帖的人；自己回自己不通知。
    from app.domain.notifications import services as notifications

    recipient_ids = {topic.author_id}
    if parent_author_id is not None:
        recipient_ids.add(parent_author_id)
    follower_ids = (
        (
            await db.execute(
                select(ForumTopicFollow.user_id).where(
                    ForumTopicFollow.tenant_id == tenant_id,
                    ForumTopicFollow.topic_id == topic_id,
                )
            )
        )
        .scalars()
        .all()
    )
    recipient_ids.update(follower_ids)
    recipient_ids.discard(None)
    if current_user is not None:
        recipient_ids.discard(current_user.id)
    if recipient_ids:
        recipients = (
            (await db.execute(select(User).where(User.id.in_(recipient_ids)))).scalars().all()
        )
        for recipient in recipients:
            prefs = notifications.merged_prefs(recipient)
            if prefs.get("in_app_forum"):
                await notifications.create(
                    db,
                    tenant_id=tenant_id,
                    user_id=recipient.id,
                    type_="forum.reply",
                    title=f"主题帖「{topic.title[:80]}」有新的楼层互动",
                    body=f"{sender_name}：{payload.body.strip()[:120]}",
                    # 「主题:楼层」而不是只指主题：点通知应该落在这一层，
                    # 而不是整篇的顶部再让用户自己滚。老数据（纯数字 id）
                    # 前端仍按主题处理，不强制迁移。
                    related_type="forum_topic_reply",
                    related_id=f"{topic.id}:{reply.id}",
                )
            if prefs.get("email_forum") and recipient.email:
                await notifications.record_email_digest(
                    db,
                    tenant_id=tenant_id,
                    user_id=recipient.id,
                    event_type="forum.reply",
                    recipient_email=recipient.email,
                    subject=f"科情六处：{topic.title[:80]} 有新的楼层互动",
                    text=f"{sender_name} 回复了主题帖「{topic.title[:80]}」：\n\n{payload.body.strip()[:500]}",
                    related_type="forum_topic",
                    related_id=str(topic.id),
                )
    # @提及：把被点到的人单独通知一次，类型独立（forum.mention），
    # 前端「提及」分类直接筛它，不与「有人回复了本帖」混在一起。
    mentioned = {name.lower() for name in MENTION_RE.findall(payload.body)}
    if current_user is not None:
        mentioned.discard((current_user.username or "").lower())
    if mentioned:
        mentioned_users = (
            (await db.execute(select(User).where(func.lower(User.username).in_(mentioned))))
            .scalars()
            .all()
        )
        for mentioned_user in mentioned_users:
            if current_user is not None and mentioned_user.id == current_user.id:
                continue
            prefs = notifications.merged_prefs(mentioned_user)
            if not prefs.get("in_app_forum"):
                continue
            await notifications.create(
                db,
                tenant_id=tenant_id,
                user_id=mentioned_user.id,
                type_="forum.mention",
                title=f"「{topic.title[:80]}」里有人提到了你",
                body=f"{sender_name}：{payload.body.strip()[:120]}",
                related_type="forum_topic_reply",
                related_id=f"{topic.id}:{reply.id}",
            )
            if mentioned_user.email:
                await notifications.record_email_digest(
                    db,
                    tenant_id=tenant_id,
                    user_id=mentioned_user.id,
                    event_type="forum.mention",
                    recipient_email=mentioned_user.email,
                    subject=f"「{topic.title[:60]}」里有人提到了你",
                    text=f"{sender_name} 在「{topic.title}」里提到了你：{payload.body.strip()[:300]}\n\n查看：{site_base_url()}/forum/{topic.id}",
                )

    await db.commit()
    await db.refresh(reply)
    viewer_id = current_user.id if current_user is not None else None
    viewer_present = current_user is not None
    reply_ref_id = reply.id
    quoted_body = parent.body if parent_id is not None else None
    is_locked = topic.is_locked
    xp_awarded = 0
    rolled_back = False
    # 回帖计入全站活跃经验；失败不影响回帖本身。匿名没有账号可记，跳过。
    if current_user is not None:
        try:
            from app.domain.gamification import service as gamification
            from app.domain.gamification.xp import XP_RULES

            if await gamification.award(
                db,
                current_user,
                "forum.reply",
                ref_type="forum_reply",
                ref_id=str(reply_ref_id),
                commit=True,
            ):
                xp_awarded = XP_RULES["forum.reply"]
        except Exception:
            await db.rollback()
            rolled_back = True
            await db.refresh(current_user)
    # 积分（与活跃经验是两套账）；失败不影响回帖本身。
    if current_user is not None:
        try:
            from app.domain.gamification import currency

            await currency.award(
                db,
                current_user,
                "forum.reply",
                ref_type="forum_reply",
                ref_id=str(reply_ref_id),
                commit=True,
            )
        except Exception:
            await db.rollback()
            rolled_back = True
            await db.refresh(current_user)
    if rolled_back:
        await db.refresh(reply)
        if viewer_id is not None:
            author = (await _author_map(db, {viewer_id})).get(viewer_id)
    result = _reply_out(
        reply,
        {author.id: author} if author is not None else {},
        {k: 0 for k in REACTION_KINDS},
        [],
        can_edit=viewer_present and not is_locked,
        can_delete=viewer_present,
        parent_body=quoted_body,
    )
    result.xp_awarded = xp_awarded
    return result


class ReplyEditRequest(BaseModel):
    body: str = Field(min_length=1, max_length=10000)


async def _reply_for_write(
    db: AsyncSession, tenant_id: int, topic_id: int, reply_id: int
) -> tuple[ForumTopic, ForumReply]:
    """读写楼层前的公共门：主题存在、楼层存在、都属于本租户。"""
    topic = (
        await db.execute(
            select(ForumTopic)
            .with_for_update()
            .where(
                ForumTopic.id == topic_id,
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if topic is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="主题帖不存在")
    reply = (
        await db.execute(
            select(ForumReply).where(
                ForumReply.id == reply_id,
                ForumReply.topic_id == topic_id,
                ForumReply.tenant_id == tenant_id,
                ForumReply.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if reply is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="楼层不存在")
    return topic, reply


@router.patch("/topics/{topic_id}/replies/{reply_id}", response_model=ReplyOut)
async def edit_reply(
    topic_id: int,
    reply_id: int,
    payload: ReplyEditRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReplyOut:
    """改自己的楼层。作者本人或版主；锁帖后只有版主能动。"""
    tenant_id = require_tenant_id()
    topic, reply = await _reply_for_write(db, tenant_id, topic_id, reply_id)
    moderator = await _is_moderator(db, current_user)
    if reply.author_id != current_user.id and not moderator:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="无权编辑该楼层")
    if topic.is_locked and not moderator:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="主题帖已锁定，无法编辑")
    body = payload.body.strip()
    if not body:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="内容不能为空"
        )
    blocked = rejection_detail(body)
    if blocked is not None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=blocked)
    reply.body = body
    reply.edited_at = utcnow()
    await db.commit()
    await db.refresh(reply)
    author = AuthorBrief(
        id=current_user.id,
        username=current_user.username,
        display_name=current_user.display_name,
        avatar_url=current_user.avatar_url,
    )
    return _reply_out(
        reply,
        {author.id: author},
        can_edit=not topic.is_locked or moderator,
        can_delete=True,
    )


@router.post("/topics/{topic_id}/invite")
async def invite_answer(
    topic_id: int,
    payload: AnswerInviteRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str | int | bool]:
    """提问者邀请一位用户回答；每个问题对同一个人只邀请一次。"""
    tenant_id = require_tenant_id()
    topic = (
        await db.execute(
            select(ForumTopic).where(
                ForumTopic.id == topic_id,
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if topic is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="问题不存在")
    if topic.kind != "question":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="只有问题帖可以邀请回答"
        )
    moderator = await _is_moderator(db, current_user)
    if topic.author_id != current_user.id and not moderator:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="只有提问者可以邀请回答")
    if topic.is_locked:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="问题已锁定，无法邀请")
    visible = topic.moderation_status in VISIBLE_STATUS or topic.moderation_status is None
    if not visible:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="问题还在核验，暂时不能邀请"
        )
    invitee = (
        await db.execute(
            select(User).where(
                func.lower(User.username) == payload.username.strip().lower(),
                User.tenant_id == tenant_id,
                User.deleted_at.is_(None),
                User.is_active.is_(True),
            )
        )
    ).scalar_one_or_none()
    if invitee is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="找不到这个用户")
    if invitee.id == current_user.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="不能邀请自己回答")
    already_answered = (
        await db.execute(
            select(ForumReply.id)
            .where(
                ForumReply.topic_id == topic_id,
                ForumReply.tenant_id == tenant_id,
                ForumReply.parent_id.is_(None),
                ForumReply.author_id == invitee.id,
                ForumReply.deleted_at.is_(None),
            )
            .limit(1)
        )
    ).scalar_one_or_none()
    if already_answered is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="对方已经回答过这个问题")
    existing = (
        await db.execute(
            select(ForumAnswerInvite.id).where(
                ForumAnswerInvite.tenant_id == tenant_id,
                ForumAnswerInvite.topic_id == topic_id,
                ForumAnswerInvite.invitee_id == invitee.id,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        return {
            "status": "already_invited",
            "topic_id": topic.id,
            "invitee_id": invitee.id,
            "already_invited": True,
        }
    topic_value = topic.id
    invitee_value = invitee.id
    invite = ForumAnswerInvite(
        tenant_id=tenant_id,
        topic_id=topic_id,
        inviter_id=current_user.id,
        invitee_id=invitee_value,
    )
    db.add(invite)
    try:
        await db.flush()
    except IntegrityError:
        # 并发下两个请求同时插入时，唯一约束仍然只留一条邀请。
        await db.rollback()
        return {
            "status": "already_invited",
            "topic_id": topic_value,
            "invitee_id": invitee_value,
            "already_invited": True,
        }
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=current_user.id,
            action="forum.answer.invite",
            target_type="forum_topic",
            target_id=str(topic.id),
            payload={"invitee_id": invitee_value, "moderator": moderator},
        )
    )
    from app.domain.notifications import services as notifications

    prefs = notifications.merged_prefs(invitee)
    if prefs.get("in_app_forum"):
        await notifications.create(
            db,
            tenant_id=tenant_id,
            user_id=invitee.id,
            type_="forum.answer_invite",
            title=f"邀请你回答：{topic.title[:80]}",
            body=f"{current_user.display_name or current_user.username} 邀请你回答这个问题。",
            related_type="forum_topic",
            related_id=str(topic.id),
        )
    await db.commit()
    return {
        "status": "invited",
        "topic_id": topic_value,
        "invitee_id": invitee_value,
        "already_invited": False,
    }


@router.post("/topics/{topic_id}/accept/{reply_id}")
async def accept_answer(
    topic_id: int,
    reply_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, int]:
    """提问者采纳一个顶层回答；版主可代为采纳，不能采纳评论。"""
    tenant_id = require_tenant_id()
    topic = (
        await db.execute(
            select(ForumTopic)
            .with_for_update()
            .where(
                ForumTopic.id == topic_id,
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if topic is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="问题不存在")
    if topic.kind != "question":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="只有问题帖可以采纳回答"
        )
    moderator = await _is_moderator(db, current_user)
    if topic.author_id != current_user.id and not moderator:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="只有提问者可以采纳回答")
    if topic.is_locked and not moderator:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="问题已锁定，无法采纳")
    reply = (
        await db.execute(
            select(ForumReply).where(
                ForumReply.id == reply_id,
                ForumReply.topic_id == topic_id,
                ForumReply.tenant_id == tenant_id,
                ForumReply.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if reply is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="回答不存在")
    if reply.parent_id is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="只能采纳顶层回答，不能采纳评论"
        )
    from app.domain.gamification import currency as bounty_currency

    previous_accepted = topic.accepted_reply_id
    switching = previous_accepted is not None and previous_accepted != reply.id
    if switching and int(getattr(topic, "bounty_points", 0) or 0) > 0:
        # 悬赏问题：采纳后 24 小时内允许改选一次；改选要把悬赏从原答主转给新答主。
        if moderator and topic.author_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN, detail="只有提问者可以改选采纳"
            )
        awarded_at = getattr(topic, "bounty_awarded_at", None)
        if topic.bounty_status == "awarded" and awarded_at is not None:
            from datetime import timedelta

            if awarded_at.tzinfo is None:
                awarded_at = awarded_at.replace(tzinfo=UTC)
            if utcnow() - awarded_at > timedelta(hours=bounty_currency.BOUNTY_SWITCH_HOURS):
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT, detail="采纳已超过 24 小时，不能再改选"
                )
        if int(getattr(topic, "bounty_switches", 0) or 0) >= 1:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT, detail="每个悬赏问题只能改选一次"
            )
        try:
            await bounty_currency.switch_bounty(db, topic, reply)
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
        topic.bounty_switches = int(getattr(topic, "bounty_switches", 0) or 0) + 1
    elif previous_accepted != reply.id and int(getattr(topic, "bounty_points", 0) or 0) > 0:
        try:
            await bounty_currency.award_bounty(db, topic, reply)
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    topic.accepted_reply_id = reply.id
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=current_user.id,
            action="forum.answer.accept",
            target_type="forum_reply",
            target_id=str(reply.id),
            payload={"topic_id": topic_id, "moderator": moderator},
        )
    )
    if reply.author_id != current_user.id:
        from app.domain.notifications import services as notifications

        answer_author = (
            await db.execute(select(User).where(User.id == reply.author_id))
        ).scalar_one_or_none()
        if answer_author is not None:
            prefs = notifications.merged_prefs(answer_author)
            if prefs.get("in_app_forum"):
                await notifications.create(
                    db,
                    tenant_id=tenant_id,
                    user_id=answer_author.id,
                    type_="forum.answer_accepted",
                    title=f"你的回答被采纳了：{topic.title[:80]}",
                    body=f"{current_user.display_name or current_user.username} 采纳了你的回答。",
                    related_type="forum_topic_reply",
                    related_id=f"{topic.id}:{reply.id}",
                )
                if answer_author.email:
                    await notifications.record_email_digest(
                        db,
                        tenant_id=tenant_id,
                        user_id=answer_author.id,
                        event_type="forum.answer_accepted",
                        recipient_email=answer_author.email,
                        subject=f"你的回答被采纳了：{topic.title[:60]}",
                        text=f"{current_user.display_name or current_user.username} 采纳了你在「{topic.title}」下的回答。\n\n查看：{site_base_url()}/forum/{topic.id}",
                    )
    await db.commit()
    return {"topic_id": topic.id, "accepted_reply_id": reply.id}


@router.post("/topics/{topic_id}/replies/{reply_id}/project-accept")
async def accept_project_feedback(
    topic_id: int,
    reply_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """项目作者采纳一条有帮助的反馈；同一楼只记一次，也只发一次经验。

    和问题帖的「采纳回答」分开：一个问题只选一个标准答案，一个项目可以
    同时采纳多条反馈；这里不写 ``accepted_reply_id``，而是给回复本身打时间。
    """
    tenant_id = require_tenant_id()
    topic = (
        await db.execute(
            select(ForumTopic)
            .with_for_update()
            .where(
                ForumTopic.id == topic_id,
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if topic is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="项目帖不存在")
    board = (
        await db.execute(
            select(ForumBoard).where(
                ForumBoard.id == topic.board_id,
                ForumBoard.tenant_id == tenant_id,
            )
        )
    ).scalar_one_or_none()
    if board is None or board.slug != "projects":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="只有项目会诊的帖子可以采纳反馈"
        )
    if topic.author_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="只有项目作者可以采纳反馈"
        )
    reply = (
        await db.execute(
            select(ForumReply).where(
                ForumReply.id == reply_id,
                ForumReply.topic_id == topic_id,
                ForumReply.tenant_id == tenant_id,
                ForumReply.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if reply is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="反馈不存在")
    if reply.parent_id is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="只能采纳顶层反馈，不能采纳楼中楼"
        )
    if reply.author_id is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="匿名反馈没有账号，无法记经验"
        )
    if reply.author_id == current_user.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="不能采纳自己的回复")
    if reply.project_accepted_at is not None:
        return {
            "topic_id": topic.id,
            "reply_id": reply.id,
            "accepted_at": reply.project_accepted_at.isoformat(),
            "xp_awarded": 0,
        }

    accepted_at = utcnow()
    reply.project_accepted_at = accepted_at
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=current_user.id,
            action="forum.project_review.accept",
            target_type="forum_reply",
            target_id=str(reply.id),
            payload={"topic_id": topic.id, "project_url": topic.project_url},
        )
    )
    xp_awarded = 0
    reply_author = (
        await db.execute(select(User).where(User.id == reply.author_id))
    ).scalar_one_or_none()
    if reply_author is not None:
        from app.domain.gamification import service as gamification
        from app.domain.gamification.xp import XP_RULES

        if await gamification.award(
            db,
            reply_author,
            "forum.project_review_accepted",
            ref_type="forum_reply",
            ref_id=str(reply.id),
            note="项目会诊：反馈被作者采纳",
        ):
            xp_awarded = XP_RULES["forum.project_review_accepted"]
        from app.domain.notifications import services as notifications

        prefs = notifications.merged_prefs(reply_author)
        if prefs.get("in_app_forum"):
            await notifications.create(
                db,
                tenant_id=tenant_id,
                user_id=reply_author.id,
                type_="forum.project_feedback_accepted",
                title=f"你的项目反馈被采纳了：{topic.title[:80]}",
                body=f"{current_user.display_name or current_user.username} 采纳了你的反馈。",
                related_type="forum_topic_reply",
                related_id=f"{topic.id}:{reply.id}",
            )
    await db.commit()
    return {
        "topic_id": topic.id,
        "reply_id": reply.id,
        "accepted_at": accepted_at.isoformat(),
        "xp_awarded": xp_awarded,
    }


async def _remove_reply(db: AsyncSession, topic: ForumTopic, reply: ForumReply) -> None:
    """The caller holds the topic lock. A second report on a removed reply is a no-op."""
    if reply.deleted_at is not None:
        return
    promoted = await db.execute(
        update(ForumReply)
        .where(
            ForumReply.topic_id == topic.id,
            ForumReply.tenant_id == topic.tenant_id,
            ForumReply.parent_id == reply.id,
            ForumReply.deleted_at.is_(None),
        )
        .values(parent_id=reply.parent_id)
    )
    reply.deleted_at = utcnow()
    topic.reply_count = max(0, topic.reply_count - 1)
    if reply.parent_id is None:
        topic.answer_count = max(0, topic.answer_count - 1 + promoted.rowcount)
    if topic.accepted_reply_id == reply.id:
        topic.accepted_reply_id = None


@router.delete("/topics/{topic_id}/replies/{reply_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_reply(
    topic_id: int,
    reply_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """软删自己的楼层。楼中楼被删时，下面的回复挂到上一层，不跟着一起消失。"""
    tenant_id = require_tenant_id()
    topic, reply = await _reply_for_write(db, tenant_id, topic_id, reply_id)
    moderator = await _is_moderator(db, current_user)
    if reply.author_id != current_user.id and not moderator:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="无权删除该楼层")
    if topic.is_locked and not moderator:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="主题帖已锁定，无法删除")
    await _remove_reply(db, topic, reply)
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=current_user.id,
            action="forum.reply.delete",
            target_type="forum_reply",
            target_id=str(reply.id),
            payload={"moderator": moderator, "topic_id": topic_id},
        )
    )
    await db.commit()


class TopicEditRequest(BaseModel):
    """Author-side edit. Moderator pin/lock has its own endpoint."""

    title: str | None = Field(default=None, min_length=2, max_length=200)
    # 页边讨论的正文可以为空（引文就是上下文）；普通主题仍至少 2 个字，见 edit_topic。
    body: str | None = Field(default=None, max_length=20000)
    board_id: int | None = Field(default=None, ge=1)
    is_fictional: bool | None = None
    # 作者可以在不改正文的情况下补挂/更换关联作品；clear_paper 与 paper_id 互斥。
    paper_id: int | None = Field(default=None, ge=1)
    clear_paper: bool = False
    # 项目会诊的作者可以修正仓库、技术栈和「希望被看的三件事」；
    # 普通版块的帖子传 project 会被拒，不能借编辑混进项目版块。
    project: ProjectIn | None = None
    # 传空字符串表示撤掉封面；不传表示不改。
    cover_image_url: str | None = Field(default=None, max_length=300)


class ModerateRequest(BaseModel):
    is_pinned: bool | None = None
    is_locked: bool | None = None
    is_featured: bool | None = None


@router.patch("/topics/{topic_id}/edit", response_model=TopicOut)
async def edit_topic(
    topic_id: int,
    payload: TopicEditRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TopicOut:
    """作者修改自己的帖子；锁定后只读，不能改。"""
    tenant_id = require_tenant_id()
    topic = (
        await db.execute(
            select(ForumTopic).where(
                ForumTopic.id == topic_id,
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if topic is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="主题帖不存在")
    if topic.author_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="只能编辑自己的主题帖")
    if topic.is_locked:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="主题帖已锁定，不能再编辑")
    if (
        payload.title is None
        and payload.body is None
        and payload.board_id is None
        and payload.is_fictional is None
        and payload.paper_id is None
        and payload.project is None
        and payload.cover_image_url is None
        and not payload.clear_paper
    ):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="没有要修改的内容")
    if payload.paper_id is not None and payload.clear_paper:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="关联作品与清除关联不能同时提交",
        )

    # 先校验封面，再动行：坏地址不应该留下半改的帖子。
    # 注意「没传」与「传空串清空」是两件事，不能都用 None 表示。
    cover_touched = payload.cover_image_url is not None
    new_cover = _clean_cover(payload.cover_image_url) if cover_touched else None
    new_title = payload.title.strip() if payload.title is not None else topic.title
    new_body = payload.body.strip() if payload.body is not None else topic.body
    # 前端编辑弹层会连标题正文一起提交；只改项目卡时这两个值没变，
    # 不能因为「字段传了」就把整篇帖子重新送审。
    title_changed = payload.title is not None and new_title != topic.title
    body_changed = payload.body is not None and new_body != topic.body
    if payload.title is not None or payload.body is not None:
        blocked = rejection_detail(f"{new_title}\n{new_body}")
        if blocked is not None:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=blocked)

    old_board = await _resolve_board(db, tenant_id, board_id=topic.board_id)
    old_board_slug = old_board.slug if old_board is not None else None
    new_board_id = topic.board_id
    new_board_slug = old_board_slug
    if payload.board_id is not None:
        board = await _resolve_board(db, tenant_id, board_id=payload.board_id)
        if board is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="版块不存在")
        if not board.is_active:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="版块已关闭")
        new_board_id = board.id
        new_board_slug = board.slug

    # 项目字段只能跟着「项目会诊」走：普通帖不能靠编辑分区混进去，
    # 项目帖搬到别的版块则把项目卡一并撤掉，避免在普通版块留下半张卡。
    new_project_url = topic.project_url
    new_project_stack = topic.project_stack
    new_project_focus = topic.project_focus
    if new_board_slug == "projects":
        if old_board_slug != "projects":
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="项目会诊需要仓库地址和希望被看的三件事，请重新发帖。",
            )
        if payload.project is not None:
            new_project_url = payload.project.url.strip()
            new_project_stack = (payload.project.stack or "").strip() or None
            new_project_focus = (payload.project.focus or "").strip()
            if len(new_project_focus) < 2:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail="项目会诊需要写清希望被看的三件事",
                )
        elif not new_project_url:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="项目会诊需要仓库地址和希望被看的三件事，请重新发帖。",
            )
    else:
        if payload.project is not None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="项目信息只能发布在「项目会诊」版块",
            )
        new_project_url = None
        new_project_stack = None
        new_project_focus = None

    # Resolve the linkage before mutating the row: a rejected paper must not
    # leave a half-applied topic in the session.
    new_paper_id = topic.paper_id
    if payload.clear_paper:
        new_paper_id = None
    elif payload.paper_id is not None:
        paper = (
            await db.execute(
                select(Resource).where(
                    Resource.id == payload.paper_id,
                    Resource.tenant_id == tenant_id,
                    *public_conditions(),
                )
            )
        ).scalar_one_or_none()
        if paper is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="关联作品不存在或尚未公开",
            )
        new_paper_id = paper.id

    # 引文属于原来那篇作品：换作品或取消关联时，页边引文一并撤下。
    keep_passage = new_paper_id is not None and new_paper_id == topic.paper_id
    has_passage = keep_passage and bool(topic.passage_quote)
    if len(new_body) < 2 and not has_passage:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="正文至少 2 个字",
        )

    topic.title = new_title
    topic.body = new_body
    topic.board_id = new_board_id
    topic.project_url = new_project_url
    topic.project_stack = new_project_stack
    topic.project_focus = new_project_focus
    topic.paper_id = new_paper_id
    if not keep_passage:
        topic.passage_quote = None
        topic.passage_prefix = None
        topic.passage_suffix = None
    if payload.is_fictional is not None:
        topic.is_fictional = payload.is_fictional
    if cover_touched:
        topic.cover_image_url = new_cover
    # 已公开或需修改的主题再次改正文时，重新进入人工核验，避免先通过再改成广告。
    if title_changed or body_changed:
        edit_board = await _resolve_board(db, tenant_id, board_id=new_board_id)
        base_policy = await moderation.get_policy(db, tenant_id)
        policy = moderation.effective_policy(
            base_policy,
            board_slug=edit_board.slug if edit_board is not None else new_board_slug,
            role="admin" if current_user.is_admin else current_user.role,
        )
        assessment = assess_text(
            new_title,
            new_body,
            manual_threshold=policy.manual_threshold,
            auto_publish_enabled=policy.auto_publish_enabled,
            sla_minutes=policy.sla_minutes,
            weights=policy.weights,
        )
        before_status = topic.moderation_status
        topic.moderation_status = "manual_review"
        topic.risk_score = assessment.risk_score
        topic.moderation_signals = [asdict(signal) for signal in assessment.signals]
        topic.manual_review_reason = assessment.reason
        topic.review_eta_at = utcnow() + timedelta(minutes=policy.sla_minutes)
        topic.sla_reminded_at = None
        topic.published_at = None
        await moderation.record_event(
            db,
            tenant_id=tenant_id,
            topic=topic,
            action="resubmitted",
            from_status=before_status,
            to_status="manual_review",
            actor_id=current_user.id,
            note="作者修改正文后重新提交，进入人工核验。",
            meta={"risk_score": assessment.risk_score},
        )
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=current_user.id,
            action="forum.edit",
            target_type="forum_topic",
            target_id=str(topic.id),
            payload={
                "title": topic.title,
                "board_id": topic.board_id,
                "paper_id": topic.paper_id,
                "project_url": topic.project_url,
                "project_stack": topic.project_stack,
                "project_focus": topic.project_focus,
            },
        )
    )
    await db.commit()
    await db.refresh(topic)
    authors = await _author_map(db, {topic.author_id})
    boards = await _board_index(db, tenant_id)
    return _topic_out(
        topic,
        authors,
        boards=boards,
        show_passage=True,
        project_accepted_count=(await _project_accepted_counts(db, tenant_id, [topic.id])).get(
            topic.id, 0
        ),
    )


@router.patch("/topics/{topic_id}", response_model=TopicOut)
async def moderate_topic(
    topic_id: int,
    payload: ModerateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TopicOut:
    """版主操作：置顶 / 锁定 / 精华。"""
    await _require_moderator(db, current_user)
    tenant_id = require_tenant_id()
    topic = (
        await db.execute(
            select(ForumTopic).where(ForumTopic.id == topic_id, ForumTopic.tenant_id == tenant_id)
        )
    ).scalar_one_or_none()
    if topic is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Topic not found")
    if payload.is_pinned is not None:
        topic.is_pinned = payload.is_pinned
    if payload.is_locked is not None:
        topic.is_locked = payload.is_locked
    if payload.is_featured is not None:
        topic.is_featured = payload.is_featured
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=current_user.id,
            action="forum.moderate",
            target_type="forum_topic",
            target_id=str(topic.id),
            payload={
                "is_pinned": topic.is_pinned,
                "is_locked": topic.is_locked,
                "is_featured": topic.is_featured,
            },
        )
    )
    await db.commit()
    await db.refresh(topic)
    authors = await _author_map(db, {topic.author_id})
    boards = await _board_index(db, tenant_id)
    return _topic_out(
        topic,
        authors,
        boards=boards,
        project_accepted_count=(await _project_accepted_counts(db, tenant_id, [topic.id])).get(
            topic.id, 0
        ),
    )


@router.get("/topics/{topic_id}/follow")
async def topic_follow_status(
    topic_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """Whether the current user watches this topic, plus total watchers."""
    tenant_id = require_tenant_id()
    topic = (
        await db.execute(
            select(ForumTopic.id).where(
                ForumTopic.id == topic_id,
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if topic is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="主题帖不存在")
    following = (
        await db.execute(
            select(ForumTopicFollow.id).where(
                ForumTopicFollow.tenant_id == tenant_id,
                ForumTopicFollow.user_id == current_user.id,
                ForumTopicFollow.topic_id == topic_id,
            )
        )
    ).scalar_one_or_none() is not None
    followers = (
        await db.execute(
            select(func.count(ForumTopicFollow.id)).where(
                ForumTopicFollow.tenant_id == tenant_id,
                ForumTopicFollow.topic_id == topic_id,
            )
        )
    ).scalar_one()
    return {"following": following, "followers_count": int(followers)}


@router.post("/topics/{topic_id}/follow", response_model=None)
async def follow_topic(
    topic_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """Watch a topic. Idempotent: following twice is a no-op."""
    tenant_id = require_tenant_id()
    topic = (
        await db.execute(
            select(ForumTopic.id).where(
                ForumTopic.id == topic_id,
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if topic is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="主题帖不存在")
    existing = (
        await db.execute(
            select(ForumTopicFollow.id).where(
                ForumTopicFollow.tenant_id == tenant_id,
                ForumTopicFollow.user_id == current_user.id,
                ForumTopicFollow.topic_id == topic_id,
            )
        )
    ).scalar_one_or_none()
    if existing is None:
        db.add(
            ForumTopicFollow(
                tenant_id=tenant_id,
                user_id=current_user.id,
                topic_id=topic_id,
                last_read_at=utcnow(),
            )
        )
        await db.commit()
    return await topic_follow_status(topic_id, current_user, db)


@router.post("/topics/{topic_id}/follow/read", response_model=None)
async def mark_topic_read(
    topic_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """把关注的这篇标为已读：进过一次帖子就清掉列表上的未读点。

    没关注的人也允许调用（比如从通知进来读一眼），只是无事可做。
    """
    tenant_id = require_tenant_id()
    follow = (
        await db.execute(
            select(ForumTopicFollow).where(
                ForumTopicFollow.tenant_id == tenant_id,
                ForumTopicFollow.user_id == current_user.id,
                ForumTopicFollow.topic_id == topic_id,
            )
        )
    ).scalar_one_or_none()
    if follow is not None:
        follow.last_read_at = utcnow()
        await db.commit()
    return {"following": follow is not None, "read": True}


@router.delete("/topics/{topic_id}/follow", response_model=None)
async def unfollow_topic(
    topic_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """Stop watching a topic. Idempotent: unfollowing twice is a no-op."""
    tenant_id = require_tenant_id()
    follow = (
        await db.execute(
            select(ForumTopicFollow).where(
                ForumTopicFollow.tenant_id == tenant_id,
                ForumTopicFollow.user_id == current_user.id,
                ForumTopicFollow.topic_id == topic_id,
            )
        )
    ).scalar_one_or_none()
    if follow is not None:
        await db.delete(follow)
        await db.commit()
    return await topic_follow_status(topic_id, current_user, db)


@router.delete("/topics/{topic_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_topic(
    topic_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """删除帖子（软删除）：作者本人或版主。"""
    tenant_id = require_tenant_id()
    topic = (
        await db.execute(
            select(ForumTopic).where(ForumTopic.id == topic_id, ForumTopic.tenant_id == tenant_id)
        )
    ).scalar_one_or_none()
    if topic is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Topic not found")
    is_moderator = current_user.is_admin or await user_has_role(db, current_user, ROLE_EDITOR)
    if topic.author_id != current_user.id and not is_moderator:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="无权删除该帖")
    topic.deleted_at = utcnow()
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=current_user.id,
            action="forum.delete",
            target_type="forum_topic",
            target_id=str(topic.id),
            payload={"moderator": is_moderator},
        )
    )
    await db.commit()


class MergeQuestionIn(BaseModel):
    target_id: int = Field(ge=1)


@router.post("/topics/{source_id}/merge")
async def merge_question(
    source_id: int,
    payload: MergeQuestionIn,
    current_user: User = Depends(require_chief_editor),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """把重复问题合并到主问题：回答迁移、关注与采纳状态合并，原问题软删。"""
    tenant_id = require_tenant_id()
    if source_id == payload.target_id:
        raise HTTPException(status_code=400, detail="不能合并到自己")
    source = (
        await db.execute(
            select(ForumTopic).where(
                ForumTopic.id == source_id,
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    target = (
        await db.execute(
            select(ForumTopic).where(
                ForumTopic.id == payload.target_id,
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if source is None or target is None:
        raise HTTPException(status_code=404, detail="问题不存在")
    if source.kind != "question" or target.kind != "question":
        raise HTTPException(status_code=400, detail="只能合并问题帖")
    replies = (
        (
            await db.execute(
                select(ForumReply).where(
                    ForumReply.topic_id == source.id, ForumReply.tenant_id == tenant_id
                )
            )
        )
        .scalars()
        .all()
    )
    moved = 0
    for r in replies:
        if r.deleted_at is not None:
            continue
        r.topic_id = target.id
        moved += 1
        if source.accepted_reply_id == r.id and target.accepted_reply_id is None:
            target.accepted_reply_id = r.id
    from app.domain.forum.models import ForumTopicFollow

    follows = (
        (
            await db.execute(
                select(ForumTopicFollow).where(
                    ForumTopicFollow.topic_id == source.id, ForumTopicFollow.tenant_id == tenant_id
                )
            )
        )
        .scalars()
        .all()
    )
    follower_ids = {f.user_id for f in follows}
    target_followers: set[int] = set()
    if follower_ids:
        target_followers = set(
            (
                await db.execute(
                    select(ForumTopicFollow.user_id).where(
                        ForumTopicFollow.topic_id == target.id,
                        ForumTopicFollow.user_id.in_(follower_ids),
                        ForumTopicFollow.tenant_id == tenant_id,
                    )
                )
            )
            .scalars()
            .all()
        )
    for f in follows:
        if f.user_id in target_followers:
            await db.delete(f)
        else:
            f.topic_id = target.id
    target.reply_count = int(target.reply_count or 0) + moved
    if target.kind == "question":
        target.answer_count = int(target.answer_count or 0) + sum(
            1 for r in replies if r.parent_id is None and r.deleted_at is None
        )
    source.deleted_at = utcnow()
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=current_user.id,
            action="forum.question.merge",
            target_type="forum_topic",
            target_id=str(source.id),
            payload={"target_id": target.id, "moved": moved},
        )
    )
    if source.author_id:
        from app.domain.notifications import services as notifications

        await notifications.create(
            db,
            tenant_id=tenant_id,
            user_id=source.author_id,
            type_="forum.question_merged",
            title=f"你的问题已合并到：{target.title[:80]}",
            body="回答与关注已并入主问题，原问题不再单独展示。",
            related_type="forum_topic",
            related_id=str(target.id),
        )
    await db.commit()
    return {"source_id": source.id, "target_id": target.id, "moved_replies": moved}


@router.post("/replies/{reply_id}/pin")
async def pin_reply(
    reply_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """提问者/楼主置顶自己主题下的回答；站务也可置顶。再次调用取消。"""
    tenant_id = require_tenant_id()
    reply = (
        await db.execute(
            select(ForumReply).where(
                ForumReply.id == reply_id,
                ForumReply.tenant_id == tenant_id,
                ForumReply.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if reply is None:
        raise HTTPException(status_code=404, detail="回答不存在")
    topic = (
        await db.execute(
            select(ForumTopic).where(
                ForumTopic.id == reply.topic_id, ForumTopic.tenant_id == tenant_id
            )
        )
    ).scalar_one_or_none()
    if topic is None:
        raise HTTPException(status_code=404, detail="主题不存在")
    if (
        current_user.id != topic.author_id
        and not current_user.is_admin
        and not await _is_moderator(db, current_user)
    ):
        raise HTTPException(status_code=403, detail="只有提问者或站务可以置顶回答")
    if reply.parent_id is not None:
        raise HTTPException(status_code=400, detail="只能置顶顶层回答")
    reply.pinned_at = None if reply.pinned_at else utcnow()
    await db.commit()
    return {"id": reply.id, "pinned": bool(reply.pinned_at)}


# ---------------------------------------------------------------------------
# 项目采纳 / 会诊
# ---------------------------------------------------------------------------
# 多维反馈（forum_reactions）
# ---------------------------------------------------------------------------


class ReactionToggle(BaseModel):
    target_type: Literal["topic", "reply"]
    target_id: int = Field(ge=1)
    kind: Literal[
        "want",
        "claim",
        "agree",
        "helpful",
        "insightful",
        "interesting",
        "bookmark",
        "oppose",
        "not_helpful",
    ]


class ReactionOut(BaseModel):
    target_type: str
    target_id: int
    kind: str
    active: bool
    counts: dict[str, int]


@router.post("/reactions/toggle", response_model=ReactionOut)
async def toggle_reaction(
    payload: ReactionToggle,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReactionOut:
    """赞同 / 有帮助 / 收藏：再点一次取消。

    不做“反对/踩”。知乎的多维反馈里，赞同与感谢是两件事：前者是
    “我同意”，后者是“这对我有用”；收藏则是“以后还要回看”。这三件事
    对学术讨论都有意义，且不会把少数意见踩下去。
    """
    tenant_id = require_tenant_id()
    if payload.target_type == "topic":
        target = (
            await db.execute(
                select(ForumTopic).where(
                    ForumTopic.id == payload.target_id,
                    ForumTopic.tenant_id == tenant_id,
                    ForumTopic.deleted_at.is_(None),
                )
            )
        ).scalar_one_or_none()
    else:
        target = (
            await db.execute(
                select(ForumReply).where(
                    ForumReply.id == payload.target_id,
                    ForumReply.tenant_id == tenant_id,
                    ForumReply.deleted_at.is_(None),
                )
            )
        ).scalar_one_or_none()
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="反馈对象不存在")
    # 「同问」和「我来写」都是问题的专属信号：回答楼层只保留有帮助/受启发等评价。
    if payload.kind in {"want", "claim"} and (
        payload.target_type != "topic" or getattr(target, "kind", None) != "question"
    ):
        label = REACTION_LABELS[payload.kind]
        raise HTTPException(status_code=400, detail=f"{label}只能点给问题")

    existing = (
        await db.execute(
            select(ForumReaction).where(
                ForumReaction.tenant_id == tenant_id,
                ForumReaction.user_id == current_user.id,
                ForumReaction.target_type == payload.target_type,
                ForumReaction.target_id == payload.target_id,
                ForumReaction.kind == payload.kind,
            )
        )
    ).scalar_one_or_none()
    if existing is None:
        db.add(
            ForumReaction(
                tenant_id=tenant_id,
                user_id=current_user.id,
                target_type=payload.target_type,
                target_id=payload.target_id,
                kind=payload.kind,
            )
        )
        active = True
    else:
        await db.delete(existing)
        active = False
    if active and payload.kind != "bookmark":
        await _notify_reaction(db, tenant_id, current_user, payload, target)
    await db.commit()

    counts, _ = await _reaction_summary(
        db,
        target_type=payload.target_type,
        target_ids=[payload.target_id],
        viewer_id=None,
    )
    return ReactionOut(
        target_type=payload.target_type,
        target_id=payload.target_id,
        kind=payload.kind,
        active=active,
        counts=counts.get(payload.target_id, {k: 0 for k in REACTION_KINDS}),
    )


async def _notify_reaction(
    db: AsyncSession,
    tenant_id: object,
    actor: User,
    payload: ReactionToggle,
    target: object,
) -> None:
    """有人给你的帖子或楼层点了表态，通知作者一次。

    通知放在同一事务里（与 reaction 行一起提交）；同一 (接收人, 目标, 文案)
    只会存在一条——反复取消/再点不会把作者的通知栏刷满。
    """
    from app.domain.notifications import services as notifications
    from app.domain.notifications.models import Notification

    label = REACTION_LABELS.get(payload.kind)
    if label is None:
        return
    author_id = getattr(target, "author_id", None)
    if not author_id or author_id == actor.id:
        return
    author = (await db.execute(select(User).where(User.id == author_id))).scalar_one_or_none()
    if author is None or not notifications.wants(author, "in_app_forum"):
        return

    if isinstance(target, ForumTopic):
        topic_id = target.id
        if payload.kind == "claim":
            suffix = "有人认领了"
        elif payload.kind == "want":
            suffix = "有人同问了"
        else:
            suffix = f"收到一个「{label}」"
        title = f"「{target.title[:60]}」{suffix}"
    else:
        topic_id = target.topic_id
        topic_row = (
            await db.execute(
                select(ForumTopic).where(
                    ForumTopic.id == target.topic_id,
                    ForumTopic.tenant_id == target.tenant_id,
                )
            )
        ).scalar_one_or_none()
        topic_title = topic_row.title[:60] if topic_row is not None else "主题帖"
        title = f"你在「{topic_title}」的楼层收到一个「{label}」"

    # 同问和认领都是“这个问题值得被回答”的公共信号：一个问题只提醒一次，
    # 不按每个同问/认领的人重复刷作者的 notification。
    body = (
        "有读者同问了这个问题"
        if payload.kind == "want"
        else "有人认领了这个问题，会试着写一篇"
        if payload.kind == "claim"
        else f"{actor.display_name or actor.username}"
    )
    # related_id 一律指向主题帖：通知点开应该落到那篇帖子上，而不是某个楼层 id。
    related_id = str(topic_id)
    existing = (
        await db.execute(
            select(Notification.id).where(
                Notification.tenant_id == author.tenant_id,
                Notification.user_id == author.id,
                Notification.type == "forum.reaction",
                Notification.related_id == related_id,
                Notification.body == body,
            )
        )
    ).first()
    if existing is not None:
        return
    await notifications.create(
        db,
        tenant_id=tenant_id,
        user_id=author.id,
        type_="forum.reaction",
        title=title,
        body=body,
        related_type="forum_topic",
        related_id=related_id,
    )


# ---------------------------------------------------------------------------
# 举报（forum_reports）
# ---------------------------------------------------------------------------


class ReportCreate(BaseModel):
    topic_id: int | None = None
    reply_id: int | None = None
    reason: str = Field(default="", max_length=200)
    category: Literal["ad", "abuse", "privacy", "infringement", "false", "other"] | None = None


class ReportOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    topic_id: int | None
    reply_id: int | None
    reason: str
    status: str
    created_at: datetime
    resolved_at: datetime | None = None
    source: str = "forum"
    target_type: str | None = None
    target_id: int | None = None
    target_excerpt: str | None = None
    target_author: AuthorBrief | None = None
    reporter: AuthorBrief | None = None


@router.post("/reports", response_model=ReportOut, status_code=status.HTTP_201_CREATED)
async def create_report(
    payload: ReportCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReportOut:
    """举报帖子或回复。登录即可。

    幂等：同一用户对同一对象（topic 或 reply）已有 open 举报时直接返回
    已存在的记录（HTTP 200 语义上是"已存在"，但用 201 也无妨——
    这里统一用 200 让前端区分"新提交"与"重复提交"）。
    """
    tenant_id = require_tenant_id()
    if payload.topic_id is None and payload.reply_id is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="必须指定 topic_id 或 reply_id",
        )
    # 校验目标存在且未软删
    if payload.topic_id is not None:
        topic = (
            await db.execute(
                select(ForumTopic).where(
                    ForumTopic.id == payload.topic_id,
                    ForumTopic.tenant_id == tenant_id,
                    ForumTopic.deleted_at.is_(None),
                )
            )
        ).scalar_one_or_none()
        if topic is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Topic not found")
    if payload.reply_id is not None:
        reply = (
            await db.execute(
                select(ForumReply).where(
                    ForumReply.id == payload.reply_id,
                    ForumReply.tenant_id == tenant_id,
                    ForumReply.deleted_at.is_(None),
                )
            )
        ).scalar_one_or_none()
        if reply is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Reply not found")

    # 幂等：查同一用户对同一对象是否已有 open 记录
    target_clause = (
        ForumReport.reply_id == payload.reply_id
        if payload.reply_id is not None
        else ForumReport.topic_id == payload.topic_id
    )
    existing = (
        await db.execute(
            select(ForumReport).where(
                ForumReport.tenant_id == tenant_id,
                ForumReport.reporter_id == current_user.id,
                ForumReport.status == "open",
                target_clause,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        # 重复举报：返回 200 + 已有记录，前端 toast 提示"已举报过"
        authors = await _author_map(db, {current_user.id})
        return ReportOut(
            id=existing.id,
            topic_id=existing.topic_id,
            reply_id=existing.reply_id,
            reason=existing.reason,
            status=existing.status,
            created_at=existing.created_at,
            resolved_at=existing.resolved_at,
            target_type="reply" if existing.reply_id else "topic",
            reporter=authors.get(current_user.id),
        )

    report = ForumReport(
        tenant_id=tenant_id,
        reporter_id=current_user.id,
        topic_id=payload.topic_id,
        reply_id=payload.reply_id,
        reason=((f"[{payload.category}] " if payload.category else "") + payload.reason.strip())[
            :200
        ],
    )
    db.add(report)
    await db.commit()
    await db.refresh(report)
    authors = await _author_map(db, {current_user.id})
    return ReportOut(
        id=report.id,
        topic_id=report.topic_id,
        reply_id=report.reply_id,
        reason=report.reason,
        status=report.status,
        created_at=report.created_at,
        resolved_at=report.resolved_at,
        target_type="reply" if report.reply_id else "topic",
        reporter=authors.get(current_user.id),
    )


@router.get("/reports", response_model=list[ReportOut])
async def list_reports(
    status_filter: str | None = Query(default="open", pattern=r"^(open|resolved|rejected)$"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_chief_editor),
) -> list[ReportOut]:
    """管理端：查看举报队列。仅管理员。"""
    tenant_id = require_tenant_id()
    stmt = select(ForumReport).where(ForumReport.tenant_id == tenant_id)
    if status_filter:
        stmt = stmt.where(ForumReport.status == status_filter)
    stmt = stmt.order_by(ForumReport.created_at.desc()).limit(200)
    rows = (await db.execute(stmt)).scalars().all()
    topic_ids = {r.topic_id for r in rows if r.topic_id}
    reply_ids = {r.reply_id for r in rows if r.reply_id}
    topics = (
        {
            t.id: t
            for t in (await db.execute(select(ForumTopic).where(ForumTopic.id.in_(topic_ids))))
            .scalars()
            .all()
        }
        if topic_ids
        else {}
    )
    replies = (
        {
            r.id: r
            for r in (await db.execute(select(ForumReply).where(ForumReply.id.in_(reply_ids))))
            .scalars()
            .all()
        }
        if reply_ids
        else {}
    )
    target_author_ids = {
        *(t.author_id for t in topics.values()),
        *(r.author_id for r in replies.values()),
    }
    authors = await _author_map(db, {r.reporter_id for r in rows} | target_author_ids)
    out: list[ReportOut] = []
    for r in rows:
        topic = topics.get(r.topic_id) if r.topic_id else None
        reply = replies.get(r.reply_id) if r.reply_id else None
        target = topic or reply
        excerpt = None
        if topic is not None:
            excerpt = f"{topic.title} · {topic.body[:120]}"
        elif reply is not None:
            excerpt = reply.body[:140]
        out.append(
            ReportOut(
                id=r.id,
                topic_id=r.topic_id,
                reply_id=r.reply_id,
                reason=r.reason,
                status=r.status,
                created_at=r.created_at,
                resolved_at=r.resolved_at,
                target_type="reply" if reply is not None else "topic",
                target_excerpt=excerpt,
                target_author=authors.get(target.author_id) if target is not None else None,
                reporter=authors.get(r.reporter_id),
            )
        )
    # 合并评论/发布举报：与论坛举报同一队列、同一套处置动作。
    from app.domain.comments.models import Comment
    from app.domain.submission.models import Submission
    from app.models import ContentReport

    content_stmt = select(ContentReport).where(ContentReport.tenant_id == tenant_id)
    if status_filter:
        content_stmt = content_stmt.where(ContentReport.status == status_filter)
    content_rows = (
        (await db.execute(content_stmt.order_by(ContentReport.created_at.desc()).limit(200)))
        .scalars()
        .all()
    )
    comment_ids = {r.target_id for r in content_rows if r.target_type == "comment"}
    submission_ids = {r.target_id for r in content_rows if r.target_type == "submission"}
    comments = (
        {
            c.id: c
            for c in (await db.execute(select(Comment).where(Comment.id.in_(comment_ids))))
            .scalars()
            .all()
        }
        if comment_ids
        else {}
    )
    submissions = (
        {
            x.id: x
            for x in (await db.execute(select(Submission).where(Submission.id.in_(submission_ids))))
            .scalars()
            .all()
        }
        if submission_ids
        else {}
    )
    content_author_ids = {
        *(c.user_id for c in comments.values()),
        *(x.submitted_by for x in submissions.values()),
    }
    content_authors = await _author_map(
        db, {r.reporter_id for r in content_rows} | content_author_ids
    )
    for r in content_rows:
        author_id: int | None = None
        excerpt: str | None = None
        if r.target_type == "comment":
            comment = comments.get(r.target_id)
            if comment is not None:
                author_id = comment.user_id
                excerpt = comment.body[:140]
        else:
            submission = submissions.get(r.target_id)
            if submission is not None:
                author_id = submission.submitted_by
                excerpt = f"{submission.title} · {submission.abstract[:120]}"
        out.append(
            ReportOut(
                id=r.id,
                topic_id=None,
                reply_id=None,
                source="content",
                target_type=r.target_type,
                target_id=r.target_id,
                reason=r.reason,
                status=r.status,
                created_at=r.created_at,
                resolved_at=r.resolved_at,
                target_excerpt=excerpt,
                target_author=content_authors.get(author_id) if author_id else None,
                reporter=content_authors.get(r.reporter_id),
            )
        )
    return out


class ContentReportCreate(BaseModel):
    target_type: Literal["comment", "submission"]
    target_id: int = Field(ge=1)
    reason: str = Field(min_length=1, max_length=200)
    category: Literal["ad", "abuse", "privacy", "infringement", "false", "other"] | None = None


@router.post("/content-reports", response_model=ReportOut, status_code=status.HTTP_201_CREATED)
async def create_content_report(
    payload: ContentReportCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReportOut:
    """举报评论或发布。登录即可；同一用户同一对象只保留一条 open。"""
    from app.domain.comments.models import Comment
    from app.domain.submission.models import Submission
    from app.models import ContentReport

    tenant_id = require_tenant_id()
    target_author_id: int
    excerpt: str
    if payload.target_type == "comment":
        target = (
            await db.execute(
                select(Comment).where(
                    Comment.id == payload.target_id, Comment.tenant_id == tenant_id
                )
            )
        ).scalar_one_or_none()
        if target is None or target.status == "rejected":
            raise HTTPException(status_code=404, detail="评论不存在")
        target_author_id = target.user_id
        excerpt = target.body[:140]
    else:
        target = (
            await db.execute(
                select(Submission).where(
                    Submission.id == payload.target_id,
                    Submission.tenant_id == tenant_id,
                )
            )
        ).scalar_one_or_none()
        if target is None:
            raise HTTPException(status_code=404, detail="作品不存在")
        is_staff = current_user.is_admin or await user_has_role(db, current_user, ROLE_EDITOR)
        if target.submitted_by != current_user.id and not is_staff:
            raise HTTPException(status_code=403, detail="无权举报该作品")
        target_author_id = target.submitted_by
        excerpt = f"{target.title} · {target.abstract[:120]}"
    if target_author_id == current_user.id:
        raise HTTPException(status_code=400, detail="不能举报自己的内容")

    existing = (
        (
            await db.execute(
                select(ContentReport).where(
                    ContentReport.tenant_id == tenant_id,
                    ContentReport.reporter_id == current_user.id,
                    ContentReport.target_type == payload.target_type,
                    ContentReport.target_id == payload.target_id,
                    ContentReport.status == "open",
                )
            )
        )
        .scalars()
        .first()
    )
    if existing is not None:
        authors = await _author_map(db, {existing.reporter_id, target_author_id})
        return ReportOut(
            id=existing.id,
            topic_id=None,
            reply_id=None,
            source="content",
            target_type=existing.target_type,
            target_id=existing.target_id,
            reason=existing.reason,
            status=existing.status,
            created_at=existing.created_at,
            resolved_at=existing.resolved_at,
            target_excerpt=excerpt,
            target_author=authors.get(target_author_id),
            reporter=authors.get(existing.reporter_id),
        )

    report = ContentReport(
        tenant_id=tenant_id,
        reporter_id=current_user.id,
        target_type=payload.target_type,
        target_id=payload.target_id,
        reason=((f"[{payload.category}] " if payload.category else "") + payload.reason.strip())[
            :200
        ],
        status="open",
    )
    db.add(report)
    await db.commit()
    await db.refresh(report)
    authors = await _author_map(db, {current_user.id, target_author_id})
    return ReportOut(
        id=report.id,
        topic_id=None,
        reply_id=None,
        source="content",
        target_type=report.target_type,
        target_id=report.target_id,
        reason=report.reason,
        status=report.status,
        created_at=report.created_at,
        resolved_at=report.resolved_at,
        target_excerpt=excerpt,
        target_author=authors.get(target_author_id),
        reporter=authors.get(report.reporter_id),
    )


@router.patch("/content-reports/{report_id}", response_model=ReportOut)
async def handle_content_report(
    report_id: int,
    payload: ReportAction,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_chief_editor),
) -> ReportOut:
    """评论/发布举报处置：驳回 / 下架 / 停用作者。"""
    from app.domain.comments.models import Comment
    from app.domain.submission.models import Submission
    from app.models import ContentReport

    tenant_id = require_tenant_id()
    report = (
        await db.execute(
            select(ContentReport).where(
                ContentReport.id == report_id, ContentReport.tenant_id == tenant_id
            )
        )
    ).scalar_one_or_none()
    if report is None:
        raise HTTPException(status_code=404, detail="举报不存在")
    if report.status != "open":
        raise HTTPException(status_code=409, detail="该举报已处理")
    author: User | None = None
    excerpt: str | None = None
    if report.target_type == "comment":
        target = (
            await db.execute(
                select(Comment).where(
                    Comment.id == report.target_id, Comment.tenant_id == tenant_id
                )
            )
        ).scalar_one_or_none()
        if target is None:
            raise HTTPException(status_code=404, detail="被举报评论已被删除")
        author = (
            await db.execute(select(User).where(User.id == target.user_id))
        ).scalar_one_or_none()
        excerpt = target.body[:140]
    else:
        target = (
            await db.execute(
                select(Submission).where(
                    Submission.id == report.target_id, Submission.tenant_id == tenant_id
                )
            )
        ).scalar_one_or_none()
        if target is None:
            raise HTTPException(status_code=404, detail="被举报作品已被删除")
        author = (
            await db.execute(select(User).where(User.id == target.submitted_by))
        ).scalar_one_or_none()
        excerpt = f"{target.title} · {target.abstract[:120]}"

    now = utcnow()
    if payload.action == "dismiss":
        report.status = "rejected"
    else:
        if report.target_type == "comment":
            target.status = "rejected"
            target.moderated_by = current_user.id
            target.moderated_at = now
            target.moderation_note = payload.note
        else:
            target.status = "rejected"
            target.admin_note = payload.note or "举报处置：下架"
            target.reviewed_at = now
        report.status = "resolved"
    report.resolved_at = now
    if payload.action == "suspend_author" and author is not None:
        if author.id != current_user.id:
            author.is_active = False
            author.token_version = (author.token_version or 0) + 1
            db.add(
                AuditLog(
                    tenant_id=tenant_id,
                    actor_user_id=current_user.id,
                    action="content.report.suspend_author",
                    target_type="user",
                    target_id=str(author.id),
                    payload={"report_id": report.id, "note": payload.note},
                )
            )
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=current_user.id,
            action=f"content.report.{payload.action}",
            target_type=report.target_type,
            target_id=str(report.target_id),
            payload={"report_id": report.id, "note": payload.note},
        )
    )
    await _notify_content_report_result(
        db,
        tenant_id=tenant_id,
        report=report,
        actor_id=current_user.id,
        action=payload.action,
        note=payload.note,
    )
    await db.commit()
    await db.refresh(report)
    authors = await _author_map(
        db, {report.reporter_id, author.id} if author is not None else {report.reporter_id}
    )
    return ReportOut(
        id=report.id,
        topic_id=None,
        reply_id=None,
        source="content",
        target_type=report.target_type,
        target_id=report.target_id,
        reason=report.reason,
        status=report.status,
        created_at=report.created_at,
        resolved_at=report.resolved_at,
        target_excerpt=excerpt,
        target_author=authors.get(author.id) if author is not None else None,
        reporter=authors.get(report.reporter_id),
    )


class ReportAction(BaseModel):
    action: Literal["dismiss", "remove_content", "suspend_author"]
    note: str | None = Field(default=None, max_length=500)


class ReportBatchDismiss(BaseModel):
    forum_ids: list[int] = Field(default_factory=list, max_length=200)
    content_ids: list[int] = Field(default_factory=list, max_length=200)
    note: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def _at_least_one(self) -> ReportBatchDismiss:
        if not self.forum_ids and not self.content_ids:
            raise ValueError("至少选择一条举报")
        return self


@router.post("/reports/batch-dismiss")
async def batch_dismiss_reports(
    payload: ReportBatchDismiss,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_chief_editor),
) -> dict[str, object]:
    """批量驳回同一批重复举报；只标记不成立，不动内容、不停用账号。

    单个驳回要回执、要审计；批量也照做，只是把重复的「同一条内容被反复举报」
    一次处理完，避免站务点几十次同样的按钮。
    """
    tenant_id = require_tenant_id()
    forum_ids = list(dict.fromkeys(payload.forum_ids))
    reports = (
        (
            await db.execute(
                select(ForumReport).where(
                    ForumReport.id.in_(forum_ids),
                    ForumReport.tenant_id == tenant_id,
                    ForumReport.status == "open",
                )
            )
        )
        .scalars()
        .all()
    )
    now = utcnow()
    from app.domain.notifications import services as notifications

    dismissed = 0
    for report in reports:
        report.status = "rejected"
        report.resolved_at = now
        db.add(
            AuditLog(
                tenant_id=tenant_id,
                actor_user_id=current_user.id,
                action="forum.report.dismiss",
                target_type="forum_report",
                target_id=str(report.id),
                payload={
                    "topic_id": report.topic_id,
                    "reply_id": report.reply_id,
                    "note": payload.note,
                    "batch": True,
                },
            )
        )
        if report.reporter_id != current_user.id:
            body = f"站务复核了「{report.reason}」这条举报，判断没有违反站规，内容保留。"
            if payload.note:
                body += f"备注：{payload.note[:120]}"
            await notifications.create(
                db,
                tenant_id=tenant_id,
                user_id=report.reporter_id,
                type_="forum.report_result",
                title="你的举报未成立，内容保留",
                body=body,
                related_type="forum_topic" if report.topic_id is not None else None,
                related_id=str(report.topic_id) if report.topic_id is not None else None,
            )
        dismissed += 1

    from app.models import ContentReport

    content_ids = list(dict.fromkeys(payload.content_ids))
    content_reports = (
        (
            await db.execute(
                select(ContentReport).where(
                    ContentReport.id.in_(content_ids),
                    ContentReport.tenant_id == tenant_id,
                    ContentReport.status == "open",
                )
            )
        )
        .scalars()
        .all()
    )
    content_dismissed = 0
    for report in content_reports:
        report.status = "rejected"
        report.resolved_at = now
        db.add(
            AuditLog(
                tenant_id=tenant_id,
                actor_user_id=current_user.id,
                action="content.report.dismiss",
                target_type="content_report",
                target_id=str(report.id),
                payload={
                    "target_type": report.target_type,
                    "target_id": report.target_id,
                    "note": payload.note,
                    "batch": True,
                },
            )
        )
        await _notify_content_report_result(
            db,
            tenant_id=tenant_id,
            report=report,
            actor_id=current_user.id,
            action="dismiss",
            note=payload.note,
        )
        content_dismissed += 1

    await db.commit()
    return {
        "dismissed": dismissed,
        "skipped": sorted(set(forum_ids) - {r.id for r in reports}),
        "content_dismissed": content_dismissed,
        "content_skipped": sorted(set(content_ids) - {r.id for r in content_reports}),
    }


@router.patch("/reports/{report_id}", response_model=ReportOut)
async def handle_report(
    report_id: int,
    payload: ReportAction,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_chief_editor),
) -> ReportOut:
    """举报处置：驳回 / 移除内容 / 暂停作者账号。

    - dismiss：举报不成立，标记 rejected，不动内容；
    - remove_content：软删被举报帖子或回复，标记 resolved；
    - suspend_author：停用被举报内容作者（token_version+1，立即踢下线），
      并移除内容。处罚本身写 AuditLog，后台可追溯。
    """
    tenant_id = require_tenant_id()
    report = (
        await db.execute(
            select(ForumReport)
            .with_for_update()
            .where(ForumReport.id == report_id, ForumReport.tenant_id == tenant_id)
        )
    ).scalar_one_or_none()
    if report is None:
        raise HTTPException(status_code=404, detail="举报不存在")
    if report.status != "open":
        raise HTTPException(status_code=409, detail="该举报已处理")

    topic = None
    reply = None
    if report.topic_id:
        topic = (
            await db.execute(
                select(ForumTopic).where(
                    ForumTopic.id == report.topic_id, ForumTopic.tenant_id == tenant_id
                )
            )
        ).scalar_one_or_none()
    if report.reply_id:
        reply = (
            await db.execute(
                select(ForumReply).where(
                    ForumReply.id == report.reply_id, ForumReply.tenant_id == tenant_id
                )
            )
        ).scalar_one_or_none()
    target = topic or reply
    if target is None:
        raise HTTPException(status_code=404, detail="被举报内容已被删除")

    now = utcnow()
    action = payload.action
    if action == "dismiss":
        report.status = "rejected"
        report.resolved_at = now
    else:
        if topic is not None:
            topic.deleted_at = now
        if reply is not None:
            parent_topic = (
                await db.scalars(
                    select(ForumTopic)
                    .where(ForumTopic.id == reply.topic_id, ForumTopic.tenant_id == tenant_id)
                    .with_for_update()
                )
            ).one()
            # Another moderator may have handled a different report on the same reply.
            await db.refresh(reply)
            await _remove_reply(db, parent_topic, reply)
        report.status = "resolved"
        report.resolved_at = now
    if action == "suspend_author":
        author = (
            await db.execute(select(User).where(User.id == target.author_id))
        ).scalar_one_or_none()
        if author is not None and author.id != current_user.id:
            author.is_active = False
            author.token_version = (author.token_version or 0) + 1
            db.add(
                AuditLog(
                    tenant_id=tenant_id,
                    actor_user_id=current_user.id,
                    action="forum.report.suspend_author",
                    target_type="user",
                    target_id=str(author.id),
                    payload={"report_id": report.id, "note": payload.note},
                )
            )
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=current_user.id,
            action=f"forum.report.{action}",
            target_type="forum_report",
            target_id=str(report.id),
            payload={
                "topic_id": report.topic_id,
                "reply_id": report.reply_id,
                "note": payload.note,
            },
        )
    )
    # 举报不是扔进黑洞：处理完回一条结果给举报人，说清楚是「删了」还是「不成立」。
    if report.reporter_id != current_user.id:
        from app.domain.notifications import services as notifications

        topic_ref = (
            topic.id if topic is not None else (reply.topic_id if reply is not None else None)
        )
        if action == "dismiss":
            title = "你的举报未成立，内容保留"
            body = f"站务看过「{report.reason}」这条举报，判断没有违反站规。"
        elif action == "suspend_author":
            title = "举报已处理：内容已移除，作者账号已暂停"
            body = f"针对「{report.reason}」的举报已核实并处置。"
        else:
            title = "举报已处理：内容已移除"
            body = f"针对「{report.reason}」的举报已核实，被举报内容已撤下。"
        if payload.note:
            body += f"备注：{payload.note[:120]}"
        await notifications.create(
            db,
            tenant_id=tenant_id,
            user_id=report.reporter_id,
            type_="forum.report_result",
            title=title,
            body=body,
            related_type="forum_topic" if topic_ref is not None else None,
            related_id=str(topic_ref) if topic_ref is not None else None,
        )
    await db.commit()
    await db.refresh(report)
    authors = await _author_map(db, {report.reporter_id, target.author_id})
    excerpt = (
        f"{topic.title} · {topic.body[:120]}"
        if topic is not None
        else (reply.body[:140] if reply is not None else None)
    )
    return ReportOut(
        id=report.id,
        topic_id=report.topic_id,
        reply_id=report.reply_id,
        reason=report.reason,
        status=report.status,
        created_at=report.created_at,
        resolved_at=report.resolved_at,
        target_type="reply" if reply is not None else "topic",
        target_excerpt=excerpt,
        target_author=authors.get(target.author_id),
        reporter=authors.get(report.reporter_id),
    )


# ---------------------------------------------------------------------------
# 版块管理（管理员）
# ---------------------------------------------------------------------------

_BOARD_SLUG = re.compile(r"^[a-z0-9-]{2,40}$")


class BoardCreate(BaseModel):
    parent_id: int | None = Field(default=None, ge=1)
    slug: str = Field(min_length=2, max_length=40)
    name: str = Field(min_length=1, max_length=60)
    description: str | None = Field(default=None, max_length=200)
    sort_order: int = Field(default=0, ge=0, le=9999)
    is_active: bool = True


class BoardUpdate(BaseModel):
    parent_id: int | None = Field(default=None, ge=1)
    slug: str | None = Field(default=None, min_length=2, max_length=40)
    name: str | None = Field(default=None, min_length=1, max_length=60)
    description: str | None = Field(default=None, max_length=200)
    sort_order: int | None = Field(default=None, ge=0, le=9999)
    is_active: bool | None = None


class BoardPreflightIn(BaseModel):
    """Permissive board draft; invalid fields must be reportable, not 422."""

    board_id: int | None = Field(default=None, ge=1)
    parent_id: int | None = Field(default=None, ge=1)
    slug: str = Field(default="", max_length=120)
    name: str = Field(default="", max_length=300)
    description: str | None = Field(default=None, max_length=500)
    sort_order: int = 0
    is_active: bool = True


def _board_preflight_result(items: list[AdminPreflightItem]) -> AdminPreflightResponse:
    if any(item.status == "fail" for item in items):
        return AdminPreflightResponse(
            status="fail", summary="有硬冲突，先修正再保存。", items=items
        )
    if any(item.status == "warn" for item in items):
        return AdminPreflightResponse(
            status="warn", summary="可以保存，但有几处要留意。", items=items
        )
    return AdminPreflightResponse(status="ok", summary="检查通过，可以保存。", items=items)


@router.post("/admin/boards/preflight", response_model=AdminPreflightResponse)
async def preflight_board(
    payload: BoardPreflightIn,
    _admin: User = Depends(require_chief_editor),
    db: AsyncSession = Depends(get_db),
) -> AdminPreflightResponse:
    """Read-only pre-save check for forum boards. Never writes or audits."""
    tenant_id = require_tenant_id()
    rows = (
        (
            await db.execute(
                select(ForumBoard)
                .where(ForumBoard.tenant_id == tenant_id)
                .order_by(ForumBoard.sort_order, ForumBoard.id)
            )
        )
        .scalars()
        .all()
    )
    by_id = {board.id: board for board in rows}
    items: list[AdminPreflightItem] = []

    name = payload.name.strip()
    name_ok = bool(name) and len(name) <= 60
    items.append(
        AdminPreflightItem(
            key="name",
            label="分区名称",
            status="ok" if name_ok else "fail",
            detail=(
                f"名称为「{name}」，共 {len(name)} 字。"
                if name_ok
                else "分区名称不能为空，也不能超过 60 字。"
            ),
        )
    )

    slug = payload.slug.strip().lower()
    slug_ok = bool(_BOARD_SLUG.match(slug))
    items.append(
        AdminPreflightItem(
            key="slug",
            label="slug 格式",
            status="ok" if slug_ok else "fail",
            detail=(
                f"slug `{slug}` 可用于 URL。"
                if slug_ok
                else "slug 只能是小写字母、数字、连字符，2–40 位。"
            ),
        )
    )

    sort_ok = 0 <= payload.sort_order <= 9999
    items.append(
        AdminPreflightItem(
            key="sort_order",
            label="排序值",
            status="ok" if sort_ok else "fail",
            detail=(
                f"排序值 {payload.sort_order} 会排在同级里。"
                if sort_ok
                else "排序值只能是 0–9999 的整数。"
            ),
        )
    )

    parent_id = payload.parent_id
    parent = by_id.get(parent_id) if parent_id is not None else None
    if parent_id is None:
        items.append(
            AdminPreflightItem(
                key="parent",
                label="父分区",
                status="ok",
                detail="这是一级分区。",
            )
        )
    elif parent is None:
        items.append(
            AdminPreflightItem(
                key="parent",
                label="父分区",
                status="fail",
                detail="父分区不存在，可能已被删除。",
            )
        )
    elif payload.board_id is not None and parent.id == payload.board_id:
        items.append(
            AdminPreflightItem(
                key="parent",
                label="父分区",
                status="fail",
                detail="分区不能挂到自己下面。",
            )
        )
    else:
        items.append(
            AdminPreflightItem(
                key="parent",
                label="父分区",
                status="ok",
                detail=f"父分区是「{parent.name}」。",
            )
        )

    # 父链不能回到自己；已经存在的坏环也要在这里显形。
    if parent is not None and payload.board_id is not None:
        cursor: ForumBoard | None = parent
        seen: set[int] = set()
        cyclic = False
        while cursor is not None:
            if cursor.id == payload.board_id:
                cyclic = True
                break
            if cursor.id in seen:
                cyclic = True
                break
            seen.add(cursor.id)
            cursor = by_id.get(cursor.parent_id) if cursor.parent_id else None
        if cyclic:
            items.append(
                AdminPreflightItem(
                    key="cycle",
                    label="父子层级",
                    status="fail",
                    detail="父链会形成循环，保存后这一支会从导航里消失。",
                )
            )
        else:
            items.append(
                AdminPreflightItem(
                    key="cycle",
                    label="父子层级",
                    status="ok",
                    detail="父链没有回到当前分区。",
                )
            )

    if slug_ok:
        duplicate = next(
            (board for board in rows if board.slug == slug and board.id != (payload.board_id or 0)),
            None,
        )
        items.append(
            AdminPreflightItem(
                key="slug_unique",
                label="slug 是否重复",
                status="fail" if duplicate is not None else "ok",
                detail=(
                    f"slug 已被「{duplicate.name}」占用。"
                    if duplicate is not None
                    else "slug 没有和其他分区重复。"
                ),
            )
        )

    if name:
        same_name = next(
            (
                board
                for board in rows
                if board.id != (payload.board_id or 0)
                and board.parent_id == parent_id
                and board.name.strip().casefold() == name.casefold()
            ),
            None,
        )
        if same_name is not None:
            items.append(
                AdminPreflightItem(
                    key="name_collision",
                    label="同级重名",
                    status="warn",
                    detail=f"同一父分区下还有「{same_name.name}」，读者可能分不清。",
                )
            )

    sibling_sort = next(
        (
            board
            for board in rows
            if board.id != (payload.board_id or 0)
            and board.parent_id == parent_id
            and board.sort_order == payload.sort_order
        ),
        None,
    )
    if sibling_sort is not None:
        items.append(
            AdminPreflightItem(
                key="sort_collision",
                label="排序值",
                status="warn",
                detail=f"排序值 {payload.sort_order} 与「{sibling_sort.name}」相同，先后可能不稳定。",
            )
        )

    if payload.is_active and parent is not None and not parent.is_active:
        items.append(
            AdminPreflightItem(
                key="parent_state",
                label="父分区状态",
                status="warn",
                detail="父分区当前停用，子分区启用后未必能从论坛入口看到。",
            )
        )

    if payload.board_id is not None and not payload.is_active:
        topic_count = (
            await db.execute(
                select(func.count(ForumTopic.id)).where(
                    ForumTopic.tenant_id == tenant_id,
                    ForumTopic.board_id == payload.board_id,
                )
            )
        ).scalar_one()
        if topic_count:
            items.append(
                AdminPreflightItem(
                    key="topic_state",
                    label="已有主题帖",
                    status="warn",
                    detail=f"这个分区还有 {int(topic_count)} 个主题帖；停用后帖子仍在，直链还能打开。",
                )
            )

    return _board_preflight_result(items)


@router.get("/admin/boards")
async def admin_list_boards(
    db: AsyncSession = Depends(get_db),
    _admin: User = Depends(require_chief_editor),
) -> dict[str, object]:
    """管理员版块列表（含停用项，方便恢复）。"""
    tenant_id = require_tenant_id()
    rows = (
        (
            await db.execute(
                select(ForumBoard)
                .where(ForumBoard.tenant_id == tenant_id)
                .order_by(ForumBoard.sort_order, ForumBoard.id)
            )
        )
        .scalars()
        .all()
    )
    return {
        "data": [
            {
                "id": b.id,
                "parent_id": b.parent_id,
                "slug": b.slug,
                "name": b.name,
                "description": b.description,
                "sort_order": b.sort_order,
                "is_active": b.is_active,
            }
            for b in rows
        ]
    }


@router.post("/admin/boards", status_code=status.HTTP_201_CREATED)
async def create_board(
    payload: BoardCreate,
    current_user: User = Depends(require_chief_editor),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    tenant_id = require_tenant_id()
    slug = payload.slug.strip().lower()
    if not _BOARD_SLUG.match(slug):
        raise HTTPException(status_code=422, detail="slug 只能是小写字母、数字、连字符（2-40 位）")
    if payload.parent_id is not None:
        parent = (
            await db.execute(
                select(ForumBoard).where(
                    ForumBoard.id == payload.parent_id, ForumBoard.tenant_id == tenant_id
                )
            )
        ).scalar_one_or_none()
        if parent is None:
            raise HTTPException(status_code=404, detail="父版块不存在")
    exists = (
        await db.execute(
            select(ForumBoard.id).where(ForumBoard.tenant_id == tenant_id, ForumBoard.slug == slug)
        )
    ).scalar_one_or_none()
    if exists is not None:
        raise HTTPException(status_code=409, detail="slug 已存在")
    board = ForumBoard(
        tenant_id=tenant_id,
        parent_id=payload.parent_id,
        slug=slug,
        name=payload.name.strip(),
        description=(payload.description or "").strip() or None,
        sort_order=payload.sort_order,
        is_active=payload.is_active,
    )
    db.add(board)
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=current_user.id,
            action="forum.board.create",
            target_type="forum_board",
            target_id=slug,
            payload={"name": board.name, "parent_id": payload.parent_id},
        )
    )
    await db.commit()
    await db.refresh(board)
    return {
        "id": board.id,
        "parent_id": board.parent_id,
        "slug": board.slug,
        "name": board.name,
        "description": board.description,
        "sort_order": board.sort_order,
        "is_active": board.is_active,
    }


@router.patch("/admin/boards/{board_id}")
async def update_board(
    board_id: int,
    payload: BoardUpdate,
    current_user: User = Depends(require_chief_editor),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    tenant_id = require_tenant_id()
    board = (
        await db.execute(
            select(ForumBoard).where(ForumBoard.id == board_id, ForumBoard.tenant_id == tenant_id)
        )
    ).scalar_one_or_none()
    if board is None:
        raise HTTPException(status_code=404, detail="版块不存在")
    before = {
        "parent_id": board.parent_id,
        "slug": board.slug,
        "name": board.name,
        "description": board.description,
        "sort_order": board.sort_order,
        "is_active": board.is_active,
    }
    if payload.parent_id is not None:
        if payload.parent_id == board.id:
            raise HTTPException(status_code=422, detail="版块不能挂到自己下面")
        parent = (
            await db.execute(
                select(ForumBoard).where(
                    ForumBoard.id == payload.parent_id, ForumBoard.tenant_id == tenant_id
                )
            )
        ).scalar_one_or_none()
        if parent is None:
            raise HTTPException(status_code=404, detail="父版块不存在")
        # 防环：父链上不能出现自己
        cursor: ForumBoard | None = parent
        seen: set[int] = set()
        while cursor is not None and cursor.id not in seen:
            if cursor.id == board.id:
                raise HTTPException(status_code=422, detail="父版块会形成循环")
            seen.add(cursor.id)
            cursor = (
                (
                    await db.execute(
                        select(ForumBoard).where(
                            ForumBoard.id == cursor.parent_id,
                            ForumBoard.tenant_id == tenant_id,
                        )
                    )
                ).scalar_one_or_none()
                if cursor.parent_id
                else None
            )
        board.parent_id = payload.parent_id
    if payload.name is not None:
        board.name = payload.name.strip()
    if payload.description is not None:
        board.description = payload.description.strip() or None
    if payload.sort_order is not None:
        board.sort_order = payload.sort_order
    if payload.is_active is not None:
        board.is_active = payload.is_active
    if payload.slug is not None:
        slug = payload.slug.strip().lower()
        if not _BOARD_SLUG.match(slug):
            raise HTTPException(
                status_code=422, detail="slug 只能是小写字母、数字、连字符（2-40 位）"
            )
        if slug != board.slug:
            exists = (
                await db.execute(
                    select(ForumBoard.id).where(
                        ForumBoard.tenant_id == tenant_id, ForumBoard.slug == slug
                    )
                )
            ).scalar_one_or_none()
            if exists is not None:
                raise HTTPException(status_code=409, detail="slug 已存在")
            board.slug = slug
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=current_user.id,
            action="forum.board.update",
            target_type="forum_board",
            target_id=str(board.id),
            payload={
                "before": before,
                "after": {
                    "parent_id": board.parent_id,
                    "slug": board.slug,
                    "name": board.name,
                    "description": board.description,
                    "sort_order": board.sort_order,
                    "is_active": board.is_active,
                },
            },
        )
    )
    await db.commit()
    await db.refresh(board)
    return {
        "id": board.id,
        "parent_id": board.parent_id,
        "slug": board.slug,
        "name": board.name,
        "description": board.description,
        "sort_order": board.sort_order,
        "is_active": board.is_active,
    }


@router.delete("/admin/boards/{board_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_board(
    board_id: int,
    current_user: User = Depends(require_chief_editor),
    db: AsyncSession = Depends(get_db),
) -> None:
    """删除空版块；有子版块或帖子时拒绝，避免帖子失去归属。"""
    tenant_id = require_tenant_id()
    board = (
        await db.execute(
            select(ForumBoard).where(ForumBoard.id == board_id, ForumBoard.tenant_id == tenant_id)
        )
    ).scalar_one_or_none()
    if board is None:
        raise HTTPException(status_code=404, detail="版块不存在")
    child_count = (
        await db.execute(
            select(func.count(ForumBoard.id)).where(
                ForumBoard.tenant_id == tenant_id, ForumBoard.parent_id == board.id
            )
        )
    ).scalar_one()
    topic_count = (
        await db.execute(
            select(func.count(ForumTopic.id)).where(
                ForumTopic.tenant_id == tenant_id, ForumTopic.board_id == board.id
            )
        )
    ).scalar_one()
    if child_count or topic_count:
        raise HTTPException(
            status_code=409,
            detail=f"版块下还有 {int(child_count)} 个子版块、{int(topic_count)} 个主题帖，不能直接删除",
        )
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=current_user.id,
            action="forum.board.delete",
            target_type="forum_board",
            target_id=str(board.id),
            payload={"slug": board.slug, "name": board.name},
        )
    )
    await db.delete(board)
    await db.commit()


# ---------------------------------------------------------------------------
# 新手任务与社区信用
# ---------------------------------------------------------------------------


@router.get("/starter")
async def get_forum_starter(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """新手四项的完成度与奖励领取状态。登录后即可查看。"""
    return await engagement.starter_summary(db, current_user)


@router.post("/starter/claim")
async def claim_forum_starter(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """四项都完成后领取 25 经验；重复领取只返回现状，不重复发奖。"""
    summary = await engagement.starter_summary(db, current_user)
    if summary["claimed"]:
        return summary
    if not summary["all_done"]:
        missing = summary["total"] - summary["completed"]
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"还有 {missing} 项没完成，完成后才能领取",
        )
    from app.domain.gamification import service as gamification

    await gamification.award(
        db,
        current_user,
        engagement.NEWBIE_REWARD_ACTION,
        ref_type=engagement.NEWBIE_REF_TYPE,
        ref_id=engagement.NEWBIE_REF_ID,
        note="完成论坛新手四项",
    )
    await gamification.evaluate_badges(db, current_user)
    await db.commit()
    return await engagement.starter_summary(db, current_user)


@router.get("/credit/me")
async def get_my_forum_credit(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """我的社区信用：分数、等级与最近的加减分来源。"""
    return await engagement.credit_summary(db, current_user)


# 子路由在文件末尾挂载：moderation.py 复用本模块的 _topic_out / _require_moderator /
# _require_rule_admin，只有等这些符号定义完毕再导入才不会循环导入。
from app.interfaces.http.forum.moderation import router as _moderation_router  # noqa: E402

router.include_router(_moderation_router)
