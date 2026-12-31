"""Pydantic schemas for the notifications module."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.core.schemas import MessageResponse, PaginationMeta


class NotificationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    type: str
    title: str
    body: str | None = None
    related_type: str | None = None
    related_id: str | None = None
    is_read: bool
    created_at: datetime


class NotificationListResponse(BaseModel):
    data: list[NotificationResponse]
    meta: PaginationMeta


class UnreadCountResponse(BaseModel):
    unread: int
    # 按消息分类的未读数，用于通知页分类标签上的小红点/数字。
    by_category: dict[str, int] = Field(default_factory=dict)


class ReadAllResponse(BaseModel):
    updated: int


__all__ = [
    "MessageResponse",
    "NotificationListResponse",
    "NotificationResponse",
    "PaginationMeta",
    "ReadAllResponse",
    "UnreadCountResponse",
]
