"""Pydantic schemas for the comments module."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.core.schemas import PaginationMeta


class CommentCreate(BaseModel):
    """Body for POST /comments."""

    resource_id: int = Field(ge=1)
    body: str = Field(min_length=1, max_length=1000)
    # 不传时保持历史口径；前台新评论会显式传 question/supplement/challenge。
    kind: Literal["note", "question", "supplement", "challenge"] = "note"
    # 回复哪一条顶层评论；空表示直接对该资源留言。只能挂一层，见 create_comment。
    parent_id: int | None = Field(default=None, ge=1)


class CommentResponse(BaseModel):
    """One comment row as shown in the public thread.

    前台不暴露 status / moderated_by / moderation_note——评论者本人和普通
    读者不需要看到审核状态（被拒评论直接从列表过滤掉，pending 评论按
    正常评论展示，事后审核）。
    """

    id: int
    resource_id: int
    user_id: int
    author_name: str
    author_avatar_url: str | None = None
    # 官方认证蓝标（编辑部/管理员默认有）
    author_verified: bool = False
    primary_badge: dict[str, object] | None = None
    xp_awarded: int | None = Field(default=None, exclude_if=lambda value: value is None)
    body: str
    kind: Literal["note", "question", "supplement", "challenge"] = "note"
    parent_id: int | None = None
    author_response: str | None = None
    author_responded_at: datetime | None = None
    # 当前查看者是否能回应这条留言（仅资源作者或管理员）。
    can_respond: bool = False
    pinned: bool = False
    created_at: datetime


class CommentAuthorResponseCreate(BaseModel):
    """Body for POST /comments/{id}/response — one public author reply."""

    body: str = Field(min_length=1, max_length=1000)


class CommentListResponse(BaseModel):
    data: list[CommentResponse]
    meta: PaginationMeta


# ---------------------------------------------------------------------------
# 后台审核
# ---------------------------------------------------------------------------

ModerationAction = Literal["approve", "reject"]


class CommentModerateRequest(BaseModel):
    """Body for POST /api/admin/comments/{id}/moderate."""

    action: ModerationAction
    note: str | None = Field(default=None, max_length=500)


class AdminCommentRow(BaseModel):
    """后台列表一行：比前台多了审核状态、所属资源标题、审核人/时间/理由。"""

    id: int
    resource_id: int
    resource_title: str | None = None
    user_id: int
    author_name: str
    body: str
    kind: Literal["note", "question", "supplement", "challenge"] = "note"
    author_response: str | None = None
    status: Literal["pending", "published", "rejected"]
    moderation_note: str | None = None
    moderated_by: int | None = None
    moderated_by_name: str | None = None
    moderated_at: datetime | None = None
    created_at: datetime


class AdminCommentListResponse(BaseModel):
    data: list[AdminCommentRow]
    meta: PaginationMeta


class AdminCommentStatusCounts(BaseModel):
    """顶部状态筛选的计数徽标。"""

    pending: int = 0
    published: int = 0
    rejected: int = 0
