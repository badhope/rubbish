"""反馈 #3035 / #3036 回归：长正文保存上限与安全响应头。

反馈 #3035：在线编辑器里正文含多张 base64 图片时约 114 万字符，旧上限
100 万字符导致保存时报「content: 内容超过最大长度」。创建、更新、在线
正文与已发表修订必须共用同一套 200 万字符上限。

反馈 #3036：补齐 COOP / CORP 安全头；反馈处理完成后同步把站务端旧反馈
通知标为已读，避免通知中心看起来一直堆着未处理反馈。
"""

from __future__ import annotations

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.notifications.models import Notification
from app.interfaces.http.submission.routes import MAX_ONLINE_BODY_BYTES, OnlineMarkdownBody
from app.interfaces.http.submission.schemas import (
    MAX_BODY_MARKDOWN_CHARS,
    PublishedRevisionUpdate,
    SubmissionUpdate,
)
from app.models import Tenant


def test_long_manuscript_body_is_accepted_by_all_editor_schemas() -> None:
    """#471 这类含多张内嵌图片的正文约 114 万字符，所有编辑入口都必须能保存。"""
    heavy_body = "a" * 1_137_656
    assert MAX_BODY_MARKDOWN_CHARS == 2_000_000
    assert MAX_ONLINE_BODY_BYTES == MAX_BODY_MARKDOWN_CHARS
    assert OnlineMarkdownBody(content=heavy_body).content == heavy_body
    assert SubmissionUpdate(body_markdown=heavy_body).body_markdown == heavy_body
    revision = PublishedRevisionUpdate(
        title="测试长正文",
        authors=["作者"],
        year=2026,
        discipline="computer-science",
        abstract="这是一段用于验证已发表修订正文长度上限的摘要。",
        body_markdown=heavy_body,
    )
    assert len(revision.body_markdown) == len(heavy_body)


@pytest.mark.asyncio
async def test_resolve_feedback_marks_old_staff_notifications_read(
    client: AsyncClient,
    db_session: AsyncSession,
    test_user: dict,
    admin_user: dict,
) -> None:
    tenant = (await db_session.execute(select(Tenant).where(Tenant.slug == "default"))).scalar_one()
    submitted = await client.post(
        "/api/catalog/feedback",
        json={
            "kind": "bug",
            "title": "测试反馈同步已读",
            "body": "提交一条测试反馈，验证处理完成后旧通知自动标为已读。",
            "page_url": "/forum?view=feedback",
        },
        headers={"Authorization": f"Bearer {test_user['token']}"},
    )
    assert submitted.status_code == 200, submitted.text
    feedback_id = submitted.json()["id"]

    staff_notice = Notification(
        tenant_id=tenant.id,
        user_id=admin_user["user_id"],
        type="site.feedback",
        title="站点反馈：测试反馈同步已读",
        related_type="feedback",
        related_id=str(feedback_id),
        is_read=False,
    )
    db_session.add(staff_notice)
    await db_session.commit()
    await db_session.refresh(staff_notice)

    resolved = await client.post(
        f"/api/catalog/feedback/{feedback_id}/resolve",
        json={"note": "已修复"},
        headers={"Authorization": f"Bearer {admin_user['token']}"},
    )
    assert resolved.status_code == 200, resolved.text
    await db_session.refresh(staff_notice)
    assert staff_notice.is_read is True

    user_notice = (
        await db_session.execute(
            select(Notification).where(
                Notification.user_id == test_user["user_id"],
                Notification.type == "site.feedback",
                Notification.related_id == str(feedback_id),
            )
        )
    ).scalar_one_or_none()
    assert user_notice is not None
    assert user_notice.is_read is False
