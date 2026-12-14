"""1.41.34 文章原件通道：规范稿与作者原件必须分开。"""

from __future__ import annotations

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.storage import get_storage
from app.domain.submission.models import Submission
from app.models import Tenant

_SAMPLE = {
    "type": "paper",
    "title": "原件通道测试",
    "authors": ["Alice Author"],
    "year": 2026,
    "venue": "Journal of Testing",
    "discipline": "computer-science",
    "tags": ["test"],
    "abstract": "abstract",
    "preview": "preview",
    "keywords": ["testing"],
    "language": "zh",
    "publication_status": "published",
}


async def _resource_with_original(
    client: AsyncClient,
    db: AsyncSession,
    admin_user: dict,
    *,
    status: str = "published",
    payload: bytes = b"%PDF-1.4 original author file",
    suffix: str = ".pdf",
) -> tuple[int, bytes]:
    response = await client.post(
        "/api/catalog",
        json={**_SAMPLE, "title": f"原件通道-{status}-{suffix}", "publication_status": status},
        headers={"Authorization": f"Bearer {admin_user['token']}"},
    )
    assert response.status_code == 201, response.text
    resource_id = int(response.json()["id"])

    tenant = (await db.execute(select(Tenant).where(Tenant.slug == "default"))).scalar_one()
    path = f"{tenant.id}/0/original_{resource_id}{suffix}"
    await get_storage().save(path, payload)
    db.add(
        Submission(
            tenant_id=tenant.id,
            resource_id=resource_id,
            submitted_by=int(admin_user["user_id"]),
            title="原件通道测试",
            type="paper",
            discipline="computer-science",
            authors=["Alice Author"],
            year=2026,
            abstract="abstract",
            preview="preview",
            tags=[],
            keywords=[],
            status="accepted",
            file_path=path,
        )
    )
    await db.commit()
    return resource_id, payload


@pytest.mark.asyncio
async def test_published_article_exposes_original_separately(
    client: AsyncClient, db_session: AsyncSession, admin_user: dict
) -> None:
    resource_id, payload = await _resource_with_original(client, db_session, admin_user)

    detail = await client.get(f"/api/catalog/{resource_id}")
    assert detail.status_code == 200, detail.text
    assert detail.json()["has_original"] is True

    original = await client.get(f"/api/catalog/{resource_id}/original")
    assert original.status_code == 200, original.text
    assert original.content == payload
    assert ".pdf" in original.headers.get("content-disposition", "")

    # 没有 Markdown 时 /file 也回原件，保证老稿至少有一条可用通道。
    legacy = await client.get(f"/api/catalog/{resource_id}/file")
    assert legacy.status_code == 200
    assert legacy.content == payload


@pytest.mark.asyncio
async def test_missing_original_is_not_advertised_as_downloadable(
    client: AsyncClient, db_session: AsyncSession, admin_user: dict
) -> None:
    """数据库还留着 file_path，但存储对象已经不在时，文章页不能显示死按钮。"""
    resource_id, _ = await _resource_with_original(client, db_session, admin_user)
    file_path = (
        await db_session.execute(
            select(Submission.file_path).where(Submission.resource_id == resource_id).limit(1)
        )
    ).scalar_one()
    assert file_path
    await get_storage().delete(file_path)

    detail = await client.get(f"/api/catalog/{resource_id}")
    assert detail.status_code == 200, detail.text
    assert detail.json()["has_original"] is False
    missing = await client.get(f"/api/catalog/{resource_id}/original")
    assert missing.status_code == 404
    assert "不在存储中" in missing.text


@pytest.mark.asyncio
async def test_draft_original_is_not_public(
    client: AsyncClient, db_session: AsyncSession, admin_user: dict
) -> None:
    resource_id, _ = await _resource_with_original(client, db_session, admin_user, status="draft")
    assert (await client.get(f"/api/catalog/{resource_id}/original")).status_code == 404
    assert (await client.get(f"/api/catalog/{resource_id}/file")).status_code == 404
    assert (await client.get(f"/api/catalog/{resource_id}/preview.pdf")).status_code == 404


@pytest.mark.asyncio
async def test_article_without_original_returns_clear_404(
    client: AsyncClient, admin_user: dict
) -> None:
    response = await client.post(
        "/api/catalog",
        json={**_SAMPLE, "title": "没有原件的文章"},
        headers={"Authorization": f"Bearer {admin_user['token']}"},
    )
    assert response.status_code == 201, response.text
    resource_id = response.json()["id"]
    missing = await client.get(f"/api/catalog/{resource_id}/original")
    assert missing.status_code == 404
    assert "规范 Word" in missing.text


@pytest.mark.asyncio
async def test_preview_pdf_route_serves_the_same_persistent_file(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """文章页 PDF 下载必须走预览同一份，不能再命中不存在的 /preview。"""
    from types import SimpleNamespace

    from app.interfaces.http.catalog import routes as catalog_routes

    async def fake_load(_db, _resource_id, _viewer):
        return SimpleNamespace(title="预览下载测试"), b"%PDF-1.4 same-as-preview"

    monkeypatch.setattr(catalog_routes, "_load_resource_preview_pdf", fake_load)
    response = await client.get("/api/catalog/1/preview.pdf")
    assert response.status_code == 200, response.text
    assert response.headers["content-type"].startswith("application/pdf")
    assert response.content.startswith(b"%PDF")
    assert ".pdf" in response.headers.get("content-disposition", "")
