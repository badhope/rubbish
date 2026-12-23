"""1.20.57 公开面收口：排期期号不能从直链接口绕过。

目录列表/详情早已看 Issue.status，但文件、正文、图片、导出、评论和公开
书单此前只判断 Resource 自身。这里用一篇 publication_status=published、
publish_at 已到的文章挂到 scheduled 期号，锁住“直链也必须 404”。
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from conftest import auth_headers
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.catalog.models import Issue, Resource, Volume
from tests.test_catalog import _SAMPLE


async def test_scheduled_issue_direct_surfaces_are_not_public(
    client: AsyncClient,
    admin_user: dict,
    db_session: AsyncSession,
) -> None:
    r = await client.post(
        "/api/catalog",
        json={**_SAMPLE, "title": "排期期号直链回归"},
        headers={"Authorization": f"Bearer {admin_user['token']}"},
    )
    assert r.status_code == 201, r.text
    resource_id = int(r.json()["id"])

    resource = await db_session.get(Resource, resource_id)
    assert resource is not None
    volume = Volume(tenant_id=resource.tenant_id, number="S1")
    db_session.add(volume)
    await db_session.flush()
    issue = Issue(
        tenant_id=resource.tenant_id,
        volume_id=volume.id,
        number="1",
        status="scheduled",
        publish_at=datetime.now(UTC) + timedelta(days=30),
    )
    db_session.add(issue)
    await db_session.flush()
    resource.issue_id = issue.id
    await db_session.commit()

    # 公开面：详情、文件、正文、预览、评论都必须 404。
    assert (await client.get(f"/api/catalog/{resource_id}")).status_code == 404
    assert (await client.get(f"/api/catalog/{resource_id}/file")).status_code == 404
    assert (await client.get(f"/api/catalog/{resource_id}/manuscript")).status_code == 404
    assert (await client.get(f"/api/catalog/{resource_id}/preview/pages")).status_code == 404
    assert (await client.get(f"/api/comments?resource_id={resource_id}")).status_code == 404

    # 编辑/管理员仍可刊前预览详情，不受读者公开面影响。
    admin_detail = await client.get(
        f"/api/catalog/{resource_id}",
        headers={"Authorization": f"Bearer {admin_user['token']}"},
    )
    assert admin_detail.status_code == 200, admin_detail.text


async def test_public_reading_list_hides_scheduled_issue_item(
    client: AsyncClient,
    admin_user: dict,
    test_user: dict,
    db_session: AsyncSession,
) -> None:
    from app.domain.submission.models import Submission
    from app.models import User

    row = await db_session.get(User, int(test_user["user_id"]))
    db_session.add(
        Submission(
            tenant_id=row.tenant_id,
            resource_id=None,
            submitted_by=row.id,
            title="已发布作品",
            type="paper",
            authors=["Test"],
            year=2026,
            discipline="physics",
            tags=[],
            abstract="公开专栏资格测试。",
            preview="摘要",
            status="accepted",
        )
    )
    await db_session.commit()
    r = await client.post(
        "/api/catalog",
        json={**_SAMPLE, "title": "排期期号书单回归"},
        headers=auth_headers(admin_user),
    )
    assert r.status_code == 201, r.text
    resource_id = int(r.json()["id"])

    r = await client.post(
        "/api/reading-lists",
        json={"name": "排期书单", "visibility": "public"},
        headers=auth_headers(test_user),
    )
    assert r.status_code == 201, r.text
    list_id = int(r.json()["id"])

    r = await client.post(
        f"/api/reading-lists/{list_id}/items",
        json={"resource_id": resource_id},
        headers=auth_headers(test_user),
    )
    assert r.status_code == 201, r.text

    resource = await db_session.get(Resource, resource_id)
    assert resource is not None
    volume = Volume(tenant_id=resource.tenant_id, number="S2")
    db_session.add(volume)
    await db_session.flush()
    issue = Issue(
        tenant_id=resource.tenant_id,
        volume_id=volume.id,
        number="1",
        status="scheduled",
        publish_at=datetime.now(UTC) + timedelta(days=30),
    )
    db_session.add(issue)
    await db_session.flush()
    resource.issue_id = issue.id
    await db_session.commit()

    # 读者看到公开书单，但排期期号里的条目不应出现。
    reader_view = await client.get(f"/api/reading-lists/{list_id}")
    assert reader_view.status_code == 200, reader_view.text
    reader_items = reader_view.json()["items"]
    assert all(item["resource_id"] != resource_id for item in reader_items)

    # 所有者仍能看到自己的条目。
    owner_view = await client.get(f"/api/reading-lists/{list_id}", headers=auth_headers(test_user))
    assert owner_view.status_code == 200, owner_view.text
    assert any(item["resource_id"] == resource_id for item in owner_view.json()["items"])

    # 已排期的作品也不能再被加入书单，避免用 201/404 探测存在性。
    r = await client.post(
        f"/api/reading-lists/{list_id}/items",
        json={"resource_id": resource_id},
        headers=auth_headers(test_user),
    )
    assert r.status_code == 404, r.text


async def test_archived_issue_stays_public_history(
    client: AsyncClient,
    admin_user: dict,
    db_session: AsyncSession,
) -> None:
    r = await client.post(
        "/api/catalog",
        json={**_SAMPLE, "title": "归档期号历史回归"},
        headers={"Authorization": f"Bearer {admin_user['token']}"},
    )
    assert r.status_code == 201, r.text
    resource_id = int(r.json()["id"])

    resource = await db_session.get(Resource, resource_id)
    assert resource is not None
    volume = Volume(tenant_id=resource.tenant_id, number="A1")
    db_session.add(volume)
    await db_session.flush()
    issue = Issue(
        tenant_id=resource.tenant_id,
        volume_id=volume.id,
        number="1",
        status="archived",
        publish_at=datetime.now(UTC) - timedelta(days=2),
    )
    db_session.add(issue)
    await db_session.flush()
    resource.issue_id = issue.id
    await db_session.commit()

    assert (await client.get(f"/api/catalog/{resource_id}")).status_code == 200
    assert (await client.get(f"/api/comments?resource_id={resource_id}")).status_code == 200
    listing = await client.get("/api/catalog?limit=100")
    assert listing.status_code == 200, listing.text
    assert any(item["id"] == resource_id for item in listing.json()["data"])
