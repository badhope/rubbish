"""No SMTP in author requests, safe replay and revalidation of review invitations."""

from datetime import timedelta
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from conftest import register_reviewer
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import email
from app.core.config import settings
from app.core.time import utcnow
from app.domain.notifications import email_outbox
from app.domain.notifications.models import EmailDigestRecord
from app.domain.review.models import ReviewAssignment
from app.domain.submission.review_reminders import run_overdue_reminders
from app.models import User


def _fake_mail(monkeypatch: pytest.MonkeyPatch) -> AsyncMock:
    sender = AsyncMock()
    monkeypatch.setattr(settings, "email_review_digest_enabled", True)
    for module in (email, email_outbox):
        monkeypatch.setattr(module, "smtp_configured", lambda: True)
        monkeypatch.setattr(module, "get_email_sender", lambda: sender)
    return sender.send


async def _post(client: AsyncClient, author: dict, key: str, title: str) -> dict:
    result = await client.post(
        "/api/submissions",
        json={
            "title": title,
            "type": "paper",
            "track": "serious",
            "authors": ["testuser"],
            "year": 2026,
            "discipline": "computer-science",
            "abstract": "审稿邀请在后台发送，不占用作者的请求。",
            "preview": "审稿通知验证。",
            "keywords": ["测试"],
        },
        headers={"Authorization": f"Bearer {author['token']}", "Idempotency-Key": key},
    )
    assert result.status_code == 201, result.text
    return result.json()


async def _outbox(db: AsyncSession) -> list[EmailDigestRecord]:
    return list(
        (
            await db.scalars(
                select(EmailDigestRecord)
                .where(EmailDigestRecord.event_type == "assigned")
                .order_by(EmailDigestRecord.id)
            )
        ).all()
    )


async def test_submission_replay_and_queue_send_once(
    client: AsyncClient,
    db_session: AsyncSession,
    admin_user: dict,
    test_user: dict,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await register_reviewer(client, admin_user, "sendrev", "sendrev@example.com")
    send = _fake_mail(monkeypatch)
    key = uuid4().hex
    first = await _post(client, test_user, key, "第一篇同一稿件")
    assert first["status"] == "under_review"
    for _ in range(6):
        again = await _post(client, test_user, key, "第一篇同一稿件")
        assert again["id"] == first["id"] and again["xp_awarded"] == 0
    rows = await _outbox(db_session)
    assert len(rows) == 1 and rows[0].status == "queued" and rows[0].attempts == 0
    tenant = rows[0].tenant_id
    with pytest.raises(email_outbox.EmailOutboxConflict):
        await email_outbox.retry_record(db_session, tenant_id=tenant, record_id=rows[0].id)
    # Another legitimate article assigned to the same person during the same sweep.
    second = await _post(client, test_user, uuid4().hex, "另一篇独立稿件")
    assert second["id"] != first["id"]
    rows = await _outbox(db_session)
    assert len(rows) == 2
    send.assert_not_awaited()
    rows[0].created_at = utcnow() - timedelta(hours=2)
    await db_session.commit()
    stats = await email_outbox.retry_due_emails(db_session, tenant_id=tenant)
    assert stats == {"checked": 2, "sent": 1, "failed": 0, "skipped": 1}
    assert [r.status for r in rows] == ["sent", "skipped_duplicate"]
    assert all(r.next_retry_at is None for r in rows)
    assert send.await_count == 1
    with pytest.raises(email_outbox.EmailOutboxConflict):
        await email_outbox.retry_record(db_session, tenant_id=tenant, record_id=rows[1].id)
    assert (await email_outbox.retry_due_emails(db_session, tenant_id=tenant))["checked"] == 0
    # Deduplication is based on delivery time, not when the email was queued.
    await _post(client, test_user, uuid4().hex, "第三篇")
    assert (await _outbox(db_session))[-1].status == "skipped_duplicate"
    assert send.await_count == 1


async def test_invitation_rechecks_recipient_and_state_before_delivery(
    client: AsyncClient,
    db_session: AsyncSession,
    admin_user: dict,
    test_user: dict,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    for i in range(5):
        await register_reviewer(client, admin_user, f"queuerev{i}", f"queuerev{i}@example.com")
    send = _fake_mail(monkeypatch)
    await _post(client, test_user, uuid4().hex, "投递前重新检查")
    rows = await _outbox(db_session)
    assert len(rows) == 5 and all(r.status == "queued" for r in rows)
    by_id = {a.reviewer_id: a for a in (await db_session.scalars(select(ReviewAssignment))).all()}
    by_id[rows[0].user_id].status = "cancelled"
    by_id[rows[1].user_id].status = "accepted"
    user = await db_session.get(User, rows[2].user_id)
    user.notification_prefs = {"email_review": False}
    other = await db_session.get(User, rows[3].user_id)
    other.email = "updated@example.com"
    await db_session.commit()
    stats = await email_outbox.retry_due_emails(db_session, tenant_id=rows[0].tenant_id)
    assert stats == {"checked": 5, "sent": 1, "failed": 0, "skipped": 4}
    assert [r.status for r in rows] == [
        "skipped_obsolete",
        "skipped_obsolete",
        "skipped_user_pref",
        "skipped_obsolete",
        "sent",
    ]
    assert all(r.next_retry_at is None for r in rows)
    assert send.await_count == 1
    assert send.await_args.kwargs["to"] == rows[4].recipient_email


async def test_legacy_mass_round_only_suppresses_unanswered_automatic_invite_mail(
    client: AsyncClient,
    db_session: AsyncSession,
    admin_user: dict,
    test_user: dict,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    for i in range(7):
        await register_reviewer(client, admin_user, f"oldrev{i}", f"oldrev{i}@example.com")
    send = _fake_mail(monkeypatch)
    first = await _post(client, test_user, uuid4().hex, "旧版超额派单")
    rows = list((await db_session.scalars(select(ReviewAssignment))).all())
    assert len(rows) == 5
    tenant = rows[0].tenant_id
    past = utcnow() - timedelta(days=16)
    for row in rows:
        row.invited_at = past
    rows[0].status = "accepted"
    rows[0].responded_at = past
    rows[1].status = "completed"
    rows[2].status = "declined"
    available = list(
        (
            await db_session.scalars(
                select(User).where(
                    User.username.like("oldrev%"), User.id.not_in([r.reviewer_id for r in rows])
                )
            )
        ).all()
    )
    for i, user in enumerate(available):
        db_session.add(
            ReviewAssignment(
                tenant_id=tenant,
                submission_id=first["id"],
                reviewer_id=user.id,
                invited_at=past,
                assigned_by=None if i == 0 else admin_user["user_id"],
                round=1,
                slot=6 + i,
                status="pending",
            )
        )
    await db_session.commit()
    # Old invitations already in the queue must not go out either.
    assert (await email_outbox.retry_due_emails(db_session, tenant_id=tenant))["sent"] == 0
    send.assert_not_awaited()
    result = await run_overdue_reminders(db_session, tenant_id=tenant)
    assert result == {"checked": 5, "reminded": 5, "emailed": 2}
    accepted = await db_session.get(User, rows[0].reviewer_id)
    assert {c.kwargs["to"] for c in send.await_args_list} == {accepted.email, available[1].email}
    assert (
        rows[0].status == "accepted"
        and rows[1].status == "completed"
        and rows[3].status == "pending"
    )
    assert (await run_overdue_reminders(db_session, tenant_id=tenant))["reminded"] == 0
    assert send.await_count == 2
