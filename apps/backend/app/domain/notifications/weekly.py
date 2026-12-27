"""每周通知摘要：把一周内未读的站内通知合并成一封邮件，周一发一次。

- 只发给已验证邮箱、且在偏好里开启 email_weekly 的用户；
- 按 (tenant, user, ISO 周) 幂等，同一周重复跑不会重复发；
- 没有未读通知的用户不发空邮件；
- 站内通知本身不删除、不改已读状态。
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import get_logger
from app.core.site_links import site_base_url
from app.core.time import utcnow
from app.domain.notifications.models import EmailDigestRecord, Notification
from app.models import User

logger = get_logger("rubbish.notifications.weekly")


async def run_weekly_notification_digest(
    db: AsyncSession,
    *,
    tenant_id: UUID,
    now: Any | None = None,
    force: bool = False,
) -> dict[str, int]:
    """生成并发送每周通知摘要。"""
    from app.core.config import settings

    current = now or utcnow()
    if not force and current.weekday() != 0:
        return {"due": 0, "sent": 0, "skipped": 0, "users": 0}
    if not settings.email_review_digest_enabled and not force:
        # 总闸关闭时不尝试外发，但也不报错。
        return {"due": 0, "sent": 0, "skipped": 0, "users": 0}

    iso = current.isocalendar()
    week_key = f"{iso.year}-W{iso.week:02d}"
    since = current - timedelta(days=7)

    users = (
        (
            await db.execute(
                select(User).where(
                    User.tenant_id == tenant_id,
                    User.is_active.is_(True),
                    User.email.is_not(None),
                )
            )
        )
        .scalars()
        .all()
    )
    stats = {"due": 0, "sent": 0, "skipped": 0, "users": 0}
    for user in users:
        if not user.email:
            continue
        from app.domain.notifications.services import merged_prefs

        if not merged_prefs(user).get("email_weekly", True):
            stats["skipped"] += 1
            continue
        already = (
            await db.execute(
                select(EmailDigestRecord.id).where(
                    EmailDigestRecord.tenant_id == tenant_id,
                    EmailDigestRecord.user_id == user.id,
                    EmailDigestRecord.event_type == "weekly.digest",
                    EmailDigestRecord.related_id == week_key,
                )
            )
        ).first()
        if already is not None:
            stats["skipped"] += 1
            continue
        rows = (
            (
                await db.execute(
                    select(Notification)
                    .where(
                        Notification.tenant_id == tenant_id,
                        Notification.user_id == user.id,
                        Notification.is_read.is_(False),
                        Notification.created_at >= since,
                    )
                    .order_by(Notification.created_at.desc())
                    .limit(30)
                )
            )
            .scalars()
            .all()
        )
        if not rows:
            continue
        stats["users"] += 1
        stats["due"] += len(rows)
        lines = [f"- {n.title}" + (f"：{n.body[:120]}" if n.body else "") for n in rows]
        text = (
            f"{user.display_name or user.username}，这是你本周在 Rubbish 的未读通知摘要（{len(rows)} 条）：\n\n"
            + "\n".join(lines)
            + f"\n\n登录查看：{site_base_url()}/messages\n"
            + "（可在「我的 → 通知设置」关闭每周摘要邮件）"
        )
        from app.domain.notifications.services import record_email_digest

        status = await record_email_digest(
            db,
            tenant_id=tenant_id,
            user_id=user.id,
            event_type="weekly.digest",
            recipient_email=user.email,
            subject=f"Rubbish 本周通知摘要（{len(rows)} 条）",
            text=text,
            related_type="weekly_digest",
            related_id=week_key,
        )
        if status == "sent":
            stats["sent"] += 1
        else:
            stats["skipped"] += 1
    await db.commit()
    logger.info("weekly_notification_digest", tenant_id=str(tenant_id), week=week_key, **stats)
    return stats
