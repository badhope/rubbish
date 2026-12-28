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


@pytest.mark.asyncio
async def test_file_download_ranges_and_failed_counts(
    client: AsyncClient, db_session: AsyncSession, admin_user: dict
) -> None:
    from app.domain.catalog.models import Resource

    rid, data = await _resource_with_original(client, db_session, admin_user)
    url = f"/api/catalog/{rid}/file"
    count = select(Resource.download_count).where(Resource.id == rid)
    assert await db_session.scalar(count) == 0
    for header in ("bytes=90000-", "bytes=-0", "bytes=8-2", "bytes=1-3,5-6"):
        response = await client.get(url, headers={"Range": header})
        assert response.status_code == 416
        assert response.headers["content-range"] == f"bytes */{len(data)}"
    assert await db_session.scalar(count) == 0
    for header, start, end in [
        ("bytes=-4", len(data) - 4, len(data) - 1),
        ("bytes=2-6", 2, 6),
        ("bytes=3-", 3, len(data) - 1),
        ("bytes=0-90000", 0, len(data) - 1),
    ]:
        response = await client.get(url, headers={"Range": header})
        assert response.status_code == 206
        assert response.headers["content-range"] == f"bytes {start}-{end}/{len(data)}"
        assert response.content == data[start : end + 1]
        assert int(response.headers["content-length"]) == end - start + 1
    original = await db_session.scalar(
        select(Submission.file_path).where(Submission.resource_id == rid)
    )
    assert original
    await get_storage().delete(original)
    assert (await client.get(url)).status_code == 404
    assert await db_session.scalar(count) == 4


def _single_page_pdf() -> bytes:
    import pymupdf

    with pymupdf.open() as document:
        document.new_page(width=144, height=144)
        return document.tobytes()


@pytest.mark.asyncio
async def test_editor_cache_follows_current_source_and_scan(
    client: AsyncClient,
    db_session: AsyncSession,
    admin_user: dict,
    tmp_path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import hashlib

    monkeypatch.setenv("RUBBISH_EXPORT_CACHE_DIR", str(tmp_path))
    rid, payload = await _resource_with_original(
        client, db_session, admin_user, payload=_single_page_pdf()
    )
    submission = await db_session.scalar(select(Submission).where(Submission.resource_id == rid))
    assert submission and submission.file_path
    submission.file_sha256 = hashlib.sha256(payload).hexdigest()
    await db_session.commit()
    auth = {"Authorization": f"Bearer {admin_user['token']}"}
    url = f"/api/catalog/{rid}/source-preview"
    pages = await client.get(f"{url}/pages", headers=auth)
    assert pages.status_code == 200, pages.text
    assert pages.json()["mode"] == "original"
    assert pages.json()["pages"] == 1
    assert "no-store" in pages.headers["cache-control"]
    image = f"{url}/{pages.json()['token']}/1.png"
    first = await client.get(image, headers=auth)
    assert first.status_code == 200, first.text[:200]
    assert first.content.startswith(b"\x89PNG")
    assert "no-store" in first.headers["cache-control"]
    assert first.content == (await client.get(image, headers=auth)).content
    assert (await client.get(image)).status_code == 403
    assert (await client.get(image.replace("/1.png", "/2.png"), headers=auth)).status_code == 404
    submission.file_scan_status = "infected"
    await db_session.commit()
    assert (await client.get(image, headers=auth)).status_code == 451
    assert (await client.get(f"{url}/pages", headers=auth)).status_code == 451
    assert (await client.get(f"/api/catalog/{rid}/file")).status_code == 451
    submission.file_scan_status = "clean"
    await db_session.commit()
    await get_storage().delete(submission.file_path)
    assert (await client.get(image, headers=auth)).status_code == 404


@pytest.mark.asyncio
async def test_original_and_manuscript_are_selected_independently(
    client: AsyncClient,
    db_session: AsyncSession,
    admin_user: dict,
    tmp_path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from io import BytesIO

    import docx

    from app.domain.catalog.models import Resource
    from app.domain.forum.passages import load_manuscript_markdown
    from app.domain.submission import export_docs, studio_pdf

    monkeypatch.setenv("RUBBISH_EXPORT_CACHE_DIR", str(tmp_path))
    rid, payload = await _resource_with_original(client, db_session, admin_user)
    original = await db_session.scalar(select(Submission).where(Submission.resource_id == rid))
    assert original and original.file_path
    md = "## 章节\n\n后来提交的正文依然可读。"
    md_path = f"{original.tenant_id}/0/second_{rid}.md"
    core_path = f"{original.tenant_id}/0/second_{rid}.docx"
    await get_storage().save(md_path, md.encode())
    doc = docx.Document()
    doc.add_paragraph(md)
    blob = BytesIO()
    doc.save(blob)
    await get_storage().save(core_path, blob.getvalue())
    second = Submission(
        tenant_id=original.tenant_id,
        resource_id=rid,
        submitted_by=int(admin_user["user_id"]),
        title="后来的正文",
        type="paper",
        discipline="computer-science",
        authors=["Alice"],
        year=2026,
        abstract="abstract",
        preview="preview",
        tags=[],
        keywords=[],
        status="accepted",
        markdown_path=md_path,
        core_docx_path=core_path,
    )
    db_session.add(second)
    await db_session.commit()
    url = f"/api/catalog/{rid}"
    auth = {"Authorization": f"Bearer {admin_user['token']}"}
    assert "后来提交的正文依然可读" in (await client.get(url + "/manuscript")).text
    assert (
        await load_manuscript_markdown(db_session, tenant_id=original.tenant_id, resource_id=rid)
        == md
    )
    assert (await client.get(url + "/file")).content == blob.getvalue()
    assert (await client.get(url + "/original")).content == payload
    word = url + "/export?format=docx"
    first = await client.get(word)
    assert first.status_code == 200, first.text[:200]
    assert first.headers["x-export-cache"] == "miss"
    assert first.content.startswith(b"PK")
    assert (await client.get(word)).headers["x-export-cache"] == "hit"
    etag = {"If-None-Match": first.headers["etag"]}
    assert (await client.get(word, headers=etag)).status_code == 304
    pdf = _single_page_pdf()
    monkeypatch.setattr(export_docs, "docx_to_pdf", lambda *_: pdf)
    monkeypatch.setattr(studio_pdf, "render_studio_pdf", lambda *_: pdf)
    exported = await client.get(url + "/export?format=pdf")
    assert exported.content == pdf
    header = {"If-None-Match": exported.headers["etag"]}
    assert (await client.get(url + "/export?format=info", headers=header)).json() == {"pages": 1}
    image = await client.get(url + "/export?format=png", headers=header)
    assert image.content.startswith(b"\x89PNG")
    await get_storage().delete(original.file_path)
    source = await client.get(url + "/source-preview/pages", headers=auth)
    assert source.status_code == 200, source.text
    assert source.json()["mode"] == "manuscript"
    png = f"{url}/source-preview/{source.json()['token']}/1.png"
    assert (await client.get(png, headers=auth)).status_code == 200
    resource = await db_session.get(Resource, rid)
    assert resource
    resource.title = "更新了题名"
    await db_session.commit()
    changed = await client.get(word, headers=etag)
    assert changed.status_code == 200
    assert changed.headers["etag"] != first.headers["etag"]
    assert (await client.get(png, headers=auth)).status_code == 404
    second.file_scan_status = "infected"
    await db_session.commit()
    assert (
        await load_manuscript_markdown(db_session, tenant_id=original.tenant_id, resource_id=rid)
        is None
    )
    for path in ("/file", "/export?format=docx", "/preview.pdf", "/manuscript", "/img/1"):
        assert (await client.get(url + path)).status_code == 451


@pytest.mark.asyncio
async def test_unreadable_preview_is_a_client_error(
    client: AsyncClient,
    db_session: AsyncSession,
    admin_user: dict,
    tmp_path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("RUBBISH_EXPORT_CACHE_DIR", str(tmp_path))
    rid, _ = await _resource_with_original(client, db_session, admin_user)
    auth = {"Authorization": f"Bearer {admin_user['token']}"}
    response = await client.get(f"/api/catalog/{rid}/source-preview/pages", headers=auth)
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_concurrent_preview_build_and_retry(tmp_path) -> None:
    import asyncio

    from app.domain.catalog.preview_cache import cached_preview

    path = tmp_path / "preview.pdf"
    calls = 0

    def build() -> bytes:
        nonlocal calls
        calls += 1
        return b"complete"

    def broken() -> bytes:
        raise RuntimeError("conversion failed")

    with pytest.raises(RuntimeError, match="conversion failed"):
        await cached_preview(path, broken)
    assert not path.exists()
    results = await asyncio.gather(*(cached_preview(path, build) for _ in range(6)))
    assert results == [path] * 6
    assert calls == 1
    assert list(tmp_path.iterdir()) == [path]
    assert path.read_bytes() == b"complete"


@pytest.mark.parametrize("publication", ["published", "draft"])
async def test_images_respect_drafts_edits_and_quarantine(
    client: AsyncClient, db_session: AsyncSession, admin_user: dict, publication: str
) -> None:
    import base64

    rid, _ = await _resource_with_original(client, db_session, admin_user, status=publication)
    submission = await db_session.scalar(select(Submission).where(Submission.resource_id == rid))
    assert submission
    path = f"{submission.tenant_id}/imgs/{rid}/body.md"
    submission.markdown_path = path
    await db_session.commit()

    async def store_image(data: bytes) -> None:
        image = base64.b64encode(data).decode("ascii")
        await get_storage().save(path, f"![图](data:image/png;base64,{image})".encode())

    await store_image(b"first")
    url = f"/api/catalog/{rid}/img/1"
    headers: dict[str, str] = {}
    if publication == "draft":
        assert (await client.get(url)).status_code == 404
        headers["Authorization"] = f"Bearer {admin_user['token']}"
    first = await client.get(url, headers=headers)
    assert first.content == b"first"
    assert "private" in first.headers["cache-control"]
    if publication == "draft":
        assert "no-store" in first.headers["cache-control"]
    headers["If-None-Match"] = first.headers["etag"]
    assert (await client.get(url, headers=headers)).status_code == 304
    await store_image(b"changed")
    assert (await client.get(url, headers=headers)).content == b"changed"
    submission.file_scan_status = "infected"
    await db_session.commit()
    assert (await client.get(url, headers=headers)).status_code == 451
