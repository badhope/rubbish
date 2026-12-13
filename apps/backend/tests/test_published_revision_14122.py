"""已发表文章的作者修订：扣积分、同步公开目录、正文一起更新。"""

from __future__ import annotations

import pytest
from conftest import auth_headers, register_user
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.catalog.models import Resource
from app.domain.submission.models import Submission
from app.models import AuditLog, Tenant, User


def _payload(title: str) -> dict:
    return {
        "title": title,
        "authors": ["Test Author", "Second Author"],
        "year": 2026,
        "venue": "Rubbish",
        "discipline": "humanities",
        "subdiscipline": "写作",
        "keywords": ["修订", "社区"],
        "tags": ["小问题", "写作"],
        "abstract": "修订后的摘要：作者可以改标题、作者、摘要和正文，但每次保存要花积分。",
        "preview": "修订后的入口预览。",
        "license": "CC BY 4.0",
        "author_contributions": "Test Author：写作与修订。",
        "funding": "",
        "coi_statement": "无利益冲突。",
        "data_availability": "数据在正文中。",
        "body_markdown": "# 修订后的正文\n\n这是作者保存的新版本，公开页应当立即读到这一版。\n",
        "change_note": "修正标题与一段事实",
    }


async def _published_fixture(
    db_session: AsyncSession, user_id: int
) -> tuple[Resource, Submission]:
    tenant = (await db_session.execute(select(Tenant).where(Tenant.slug == "default"))).scalar_one()
    resource = Resource(
        tenant_id=tenant.id,
        owner_id=user_id,
        type="paper",
        title="修订前的标题",
        authors=["Test Author"],
        year=2026,
        venue="Rubbish",
        discipline="humanities",
        tags=["写作"],
        abstract="修订前的摘要。",
        preview="修订前的预览。",
        publication_status="published",
    )
    db_session.add(resource)
    await db_session.flush()
    submission = Submission(
        tenant_id=tenant.id,
        submitted_by=user_id,
        resource_id=resource.id,
        status="accepted",
        title=resource.title,
        type="paper",
        authors=["Test Author"],
        year=2026,
        venue="Rubbish",
        discipline="humanities",
        tags=["写作"],
        keywords=[],
        jel_codes=[],
        abstract=resource.abstract,
        preview=resource.preview,
    )
    db_session.add(submission)
    await db_session.commit()
    await db_session.refresh(resource)
    await db_session.refresh(submission)
    return resource, submission


@pytest.mark.asyncio
async def test_author_revises_published_work_and_pays_once(
    client: AsyncClient, db_session: AsyncSession, test_user: dict
) -> None:
    resource, submission = await _published_fixture(db_session, test_user["user_id"])
    me = await db_session.get(User, test_user["user_id"])
    assert me is not None
    me.coin_balance = 25
    await db_session.commit()

    response = await client.put(
        f"/api/submissions/{submission.id}/published-revision",
        json=_payload("修订后的标题"),
        headers=auth_headers(test_user),
    )
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["cost"] == 10
    assert result["balance"] == 15
    assert result["resource_id"] == resource.id

    detail = await client.get(f"/api/catalog/{resource.id}")
    assert detail.status_code == 200, detail.text
    data = detail.json()
    assert data["title"] == "修订后的标题"
    assert data["authors"] == ["Test Author", "Second Author"]
    assert "修订后的摘要" in data["abstract"]

    manuscript = await client.get(f"/api/catalog/{resource.id}/manuscript")
    assert manuscript.status_code == 200, manuscript.text
    assert "作者保存的新版本" in manuscript.text

    # 站内相似度必须排除这篇文章自己，否则每次修订都会命中 100% 的“自己”。
    await db_session.refresh(submission)
    assert submission.similarity_score is not None
    assert submission.similarity_score < 100
    assert all(item["id"] != resource.id for item in submission.similarity_matches or [])
    audit = (
        await db_session.execute(
            select(AuditLog).where(
                AuditLog.action == "submission.published_revision",
                AuditLog.target_id == str(submission.id),
            )
        )
    ).scalar_one()
    assert audit.actor_user_id == test_user["user_id"]
    assert audit.payload["old_title"] == "修订前的标题"
    assert audit.payload["new_title"] == "修订后的标题"

    wallet = await client.get("/api/gamification/wallet", headers=auth_headers(test_user))
    assert wallet.status_code == 200
    assert wallet.json()["balance"] == 15
    assert wallet.json()["published_revision_cost"] == 10
    assert any(
        event["reason"] == "shop.published_revision" and event["delta"] == -10
        for event in wallet.json()["recent"]
    )

    # 余额不足：明确报错，且公开页保持上一次成功修订的内容。
    me.coin_balance = 5
    await db_session.commit()
    denied = await client.put(
        f"/api/submissions/{submission.id}/published-revision",
        json=_payload("不该落库的标题"),
        headers=auth_headers(test_user),
    )
    assert denied.status_code == 400, denied.text
    assert denied.json()["detail"]["code"] == "insufficient_coins"
    assert denied.json()["detail"]["cost"] == 10
    unchanged = (await client.get(f"/api/catalog/{resource.id}")).json()
    assert unchanged["title"] == "修订后的标题"


@pytest.mark.asyncio
async def test_only_author_can_revise_published_work(
    client: AsyncClient, db_session: AsyncSession, test_user: dict
) -> None:
    resource, submission = await _published_fixture(db_session, test_user["user_id"])
    stranger = await register_user(client, email="stranger@example.com", username="stranger")
    response = await client.put(
        f"/api/submissions/{submission.id}/published-revision",
        json=_payload("别人不能改"),
        headers=auth_headers(stranger),
    )
    assert response.status_code == 403, response.text
    detail = (await client.get(f"/api/catalog/{resource.id}")).json()
    assert detail["title"] == "修订前的标题"


@pytest.mark.asyncio
async def test_catalog_revision_entry_is_author_only_and_tracks_author_edits(
    client: AsyncClient, db_session: AsyncSession, test_user: dict
) -> None:
    """文章页入口只给作者，且「作者修订于」只由作者付费修订写入。

    读者拿不到 submission_id，就不会误点进别人的修订页；后台改评分等
    动作只刷新 updated_at，不能冒充「作者修订」。
    """
    resource, submission = await _published_fixture(db_session, test_user["user_id"])

    anonymous = (await client.get(f"/api/catalog/{resource.id}")).json()
    assert anonymous["revision_submission_id"] is None
    assert anonymous["author_revised_at"] is None

    mine = (
        await client.get(f"/api/catalog/{resource.id}", headers=auth_headers(test_user))
    ).json()
    assert mine["revision_submission_id"] == submission.id
    assert mine["author_revised_at"] is None

    stranger = await register_user(client, email="reader@example.com", username="reader")
    theirs = (
        await client.get(f"/api/catalog/{resource.id}", headers=auth_headers(stranger))
    ).json()
    assert theirs["revision_submission_id"] is None

    me = await db_session.get(User, test_user["user_id"])
    assert me is not None
    me.coin_balance = 25
    await db_session.commit()
    revised = await client.put(
        f"/api/submissions/{submission.id}/published-revision",
        json=_payload("作者改过标题"),
        headers=auth_headers(test_user),
    )
    assert revised.status_code == 200, revised.text

    after = (
        await client.get(f"/api/catalog/{resource.id}", headers=auth_headers(test_user))
    ).json()
    assert after["author_revised_at"] is not None
    assert after["revision_submission_id"] == submission.id
    # 读者视角仍然拿不到入口，但能看到作者修订时间。
    public_after = (await client.get(f"/api/catalog/{resource.id}")).json()
    assert public_after["revision_submission_id"] is None
    assert public_after["author_revised_at"] == after["author_revised_at"]
