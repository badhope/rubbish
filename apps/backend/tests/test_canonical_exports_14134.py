"""1.41.34 稿件核心件回归：Word 只排一次，PDF 从它转出，原件原样可取。

线上反馈里“PDF 下载不了/内容被改掉”有两类来源：下载接口每次现场重排，
以及下载件与在线阅读不是同一份文字。这里把三条契约钉死：

1. 同一篇、同一版正文，连续下载 Word/PDF 必须拿到同一份字节；
2. PDF 必须是从这份 Word 转出的真 PDF；
3. 作者上传的原件按字节保留，``format=original`` 取回的就是上传的那份，
   互评成员不能借这个口绕过双盲。
"""

from __future__ import annotations

import json
from io import BytesIO
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from conftest import register_reviewer, register_user
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.storage import get_storage
from app.domain.submission.canonical_export import (
    CanonicalExportError,
    _fingerprint,
    _generated_keys,
    _keys,
    _sync_manifest,
    base_meta,
    delete_canonical_exports,
    ensure_canonical_export,
    prepare_download_markdown,
)
from app.domain.submission.models import Submission, SubmissionVersion
from app.models import Tenant


def test_cleanup_only_accepts_this_submissions_generated_files() -> None:
    name = "a" * 32
    docx = f"exports/one/9/{name}.docx"
    assert _generated_keys({"docx": docx, "pdf": f"exports/two/9/{name}.pdf"}, "one", 9) == [docx]
    assert _generated_keys({"docx": docx, "pdf": "uploads/original.pdf"}, "one", 90) == []
    assert _generated_keys({"docx": [], "pdf": "exports/one/9/original.pdf"}, "one", 9) == []
    assert _generated_keys(None, "one", 9) == []


@pytest.mark.asyncio
async def test_manifest_failure_preserves_previous_pair() -> None:
    entry = SimpleNamespace(tenant_id="one", id=9)
    old_docx, old_pdf = _keys(entry, "a" * 32)
    storage = AsyncMock()
    storage.load.return_value = json.dumps({"docx": old_docx, "pdf": old_pdf}).encode()
    storage.save.side_effect = OSError("temporarily unavailable")
    with pytest.raises(OSError):
        await _sync_manifest(storage, entry, *_keys(entry, "b" * 32), "canonical")
    storage.delete.assert_not_awaited()


MANUSCRIPT = """# 潮汐与港口调度

摘要：本文讨论潮汐窗口对港口调度的影响。

## 1 引言

潮差决定了可用泊位，调度表必须跟着潮汐走。

## 2 方法

我们把潮汐表与泊位占用记录按小时对齐。
"""


def _author_headers(user: dict) -> dict[str, str]:
    return {"Authorization": f"Bearer {user['token']}"}


def _make_docx(text: str) -> bytes:
    from docx import Document

    document = Document()
    document.add_heading("作者上传的原始 Word", level=1)
    document.add_paragraph(text)
    buffer = BytesIO()
    document.save(buffer)
    return buffer.getvalue()


async def _make_submission(db: AsyncSession, user: dict) -> Submission:
    tenant = (await db.execute(select(Tenant).where(Tenant.slug == "default"))).scalar_one()
    entry = Submission(
        tenant_id=tenant.id,
        submitted_by=int(user["user_id"]),
        title="潮汐与港口调度",
        type="paper",
        authors=["测试作者"],
        year=2026,
        discipline="计算机科学",
        tags=[],
        keywords=["调度"],
        jel_codes=[],
        abstract="本文讨论潮汐窗口对港口调度的影响。",
        preview="潮汐窗口与泊位调度。",
        status="pending",
    )
    db.add(entry)
    await db.flush()
    path = f"{tenant.id}/{entry.id}/manuscript.md"
    await get_storage().save(path, MANUSCRIPT.encode())
    entry.markdown_path = path
    await db.commit()
    await db.refresh(entry)
    return entry


async def test_pdf_failure_still_registers_word_and_cached_download_is_read_only(
    db_session: AsyncSession, test_user: dict
) -> None:
    """转换失败后，规范 Word 应可直接下载；删除投稿也必须能找到它。"""
    entry = await _make_submission(db_session, test_user)
    md = prepare_download_markdown(entry, MANUSCRIPT, anonymized=False)
    meta = base_meta(entry, md)
    storage = get_storage()
    key, _ = _keys(entry, _fingerprint(md, meta))
    with (
        patch("app.domain.submission.canonical_export.docx_to_pdf", side_effect=FileNotFoundError),
        pytest.raises(CanonicalExportError, match="可以先下载 Word"),
    ):
        await ensure_canonical_export(entry, md, meta, want_pdf=True)
    assert await storage.exists(key)
    tracked = AsyncMock(wraps=storage)
    with patch("app.domain.submission.canonical_export.get_storage", return_value=tracked):
        word = await ensure_canonical_export(entry, md, meta, want_pdf=False)
    assert word.docx_cached and word.docx == await storage.load(key)
    tracked.exists.assert_not_awaited()
    tracked.save.assert_not_awaited()
    assert tracked.load.await_count == 2  # Word 与清单，无重复的 HEAD 请求。
    await delete_canonical_exports(entry.tenant_id, entry.id)
    assert not await storage.exists(key)


@pytest.mark.asyncio
async def test_word_and_pdf_are_reused_and_pdf_comes_from_word(
    client: AsyncClient,
    db_session: AsyncSession,
    test_user: dict,
) -> None:
    entry = await _make_submission(db_session, test_user)
    headers = _author_headers(test_user)
    url = f"/api/submissions/{entry.id}/files"

    first_docx = await client.get(url, params={"format": "docx"}, headers=headers)
    assert first_docx.status_code == 200, first_docx.text
    assert first_docx.content.startswith(b"PK")
    second_docx = await client.get(url, params={"format": "docx"}, headers=headers)
    assert second_docx.status_code == 200, second_docx.text
    assert second_docx.content == first_docx.content, "第二次下载不能重新排一份 Word"

    first_pdf = await client.get(url, params={"format": "pdf"}, headers=headers)
    assert first_pdf.status_code == 200, first_pdf.text
    assert first_pdf.content.startswith(b"%PDF"), "PDF 必须是真文件"
    cached_storage = AsyncMock(wraps=get_storage())
    with patch("app.domain.submission.canonical_export.get_storage", return_value=cached_storage):
        second_pdf = await client.get(url, params={"format": "pdf"}, headers=headers)
    assert second_pdf.status_code == 200, second_pdf.text
    assert second_pdf.content == first_pdf.content, "第二次下载不能重新转一份 PDF"
    cached_storage.exists.assert_not_awaited()
    cached_storage.save.assert_not_awaited()
    assert cached_storage.load.await_count == 3  # Word、清单、PDF

    # 核心件确实落进了 storage，而不是每次只活在响应里。
    md = prepare_download_markdown(entry, MANUSCRIPT, anonymized=False)
    meta = base_meta(entry, md)
    fingerprint = _fingerprint(md, meta)
    docx_key, pdf_key = _keys(entry, fingerprint)
    assert await get_storage().exists(docx_key)
    assert await get_storage().exists(pdf_key)

    # 题录改了，旧核心件必须失效并清掉，不能继续拿旧标题的 Word。
    entry.title = "潮汐与港口调度（修订标题）"
    await db_session.commit()
    await db_session.refresh(entry)
    changed = await client.get(url, params={"format": "docx"}, headers=headers)
    assert changed.status_code == 200, changed.text
    changed_md = prepare_download_markdown(entry, MANUSCRIPT, anonymized=False)
    changed_meta = base_meta(entry, changed_md)
    changed_docx_key, _ = _keys(entry, _fingerprint(changed_md, changed_meta))
    assert changed_docx_key != docx_key
    assert await get_storage().exists(changed_docx_key)
    assert not await get_storage().exists(docx_key), "旧规范的 Word 应被清理"


@pytest.mark.asyncio
async def test_uploaded_original_is_kept_and_downloadable_but_not_for_reviewer(
    client: AsyncClient,
    db_session: AsyncSession,
    test_user: dict,
    admin_user: dict,
) -> None:
    entry = await _make_submission(db_session, test_user)
    headers = _author_headers(test_user)
    original = _make_docx("这是作者自己的排版，不能被转换稿覆盖。")

    upload = await client.post(
        f"/api/submissions/{entry.id}/files",
        files={
            "file": (
                "author-original.docx",
                original,
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
        headers=headers,
    )
    assert upload.status_code == 200, upload.text
    await db_session.refresh(entry)

    original_download = await client.get(
        f"/api/submissions/{entry.id}/files",
        params={"format": "original"},
        headers=headers,
    )
    assert original_download.status_code == 200, original_download.text
    assert original_download.content == original, "原件必须按字节原样返回"

    # 移动端票据也要带真实后缀，微信才肯把它当文件交给系统下载器。
    ticket_resp = await client.post(
        f"/api/submissions/{entry.id}/download-ticket",
        params={"format": "original", "inline": True},
        headers=headers,
    )
    assert ticket_resp.status_code == 200, ticket_resp.text
    ticket_url = ticket_resp.json()["url"]
    assert "-original.docx" in ticket_url
    ticketed = await client.get(ticket_url)
    assert ticketed.status_code == 200, ticketed.text
    assert ticketed.content == original

    canonical = await client.get(
        f"/api/submissions/{entry.id}/files",
        params={"format": "docx"},
        headers=headers,
    )
    assert canonical.status_code == 200, canonical.text
    assert canonical.content.startswith(b"PK")
    assert canonical.content != original, "规范 Word 必须是重排稿，不能冒充原件"

    reviewer = await register_reviewer(
        client, admin_user, "core_reviewer", "core-reviewer@example.com"
    )
    assign = await client.post(
        f"/api/submissions/{entry.id}/assignments",
        json={"reviewer_id": reviewer["user_id"]},
        headers={"Authorization": f"Bearer {admin_user['token']}"},
    )
    assert assign.status_code in (200, 201), assign.text
    assignment_id = assign.json()["id"]
    reviewer_headers = {"Authorization": f"Bearer {reviewer['token']}"}
    accept = await client.post(
        f"/api/review/assignments/{assignment_id}/accept", headers=reviewer_headers
    )
    assert accept.status_code == 200, accept.text

    denied = await client.get(
        f"/api/submissions/{entry.id}/files",
        params={"format": "original"},
        headers=reviewer_headers,
    )
    assert denied.status_code == 403, denied.text

    anonymous = await client.get(
        f"/api/submissions/{entry.id}/files",
        params={"format": "pdf"},
        headers=reviewer_headers,
    )
    assert anonymous.status_code == 200, anonymous.text
    assert anonymous.content.startswith(b"%PDF")


@pytest.mark.asyncio
async def test_markdown_only_submission_can_download_original_gate_rejects(
    client: AsyncClient,
    db_session: AsyncSession,
    test_user: dict,
) -> None:
    entry = await _make_submission(db_session, test_user)
    headers = _author_headers(test_user)

    missing = await client.get(
        f"/api/submissions/{entry.id}/files",
        params={"format": "original"},
        headers=headers,
    )
    assert missing.status_code == 404, missing.text

    outsider = await register_user(
        client, email="core-outsider@example.com", username="core_outsider"
    )
    denied = await client.get(
        f"/api/submissions/{entry.id}/files",
        params={"format": "original"},
        headers={"Authorization": f"Bearer {outsider['token']}"},
    )
    assert denied.status_code == 403, denied.text


def _make_pdf(text: str) -> bytes:
    import pymupdf

    document = pymupdf.open()
    page = document.new_page()
    page.insert_text((72, 72), text)
    payload = document.tobytes()
    document.close()
    return payload


@pytest.mark.asyncio
async def test_pdf_only_upload_is_archived_and_served_as_original(
    client: AsyncClient,
    db_session: AsyncSession,
    test_user: dict,
) -> None:
    """只传 PDF 的稿件也要留住原件；没有在线正文时明确告知，不冒充 Word。"""
    entry = await _make_submission(db_session, test_user)
    headers = _author_headers(test_user)
    original = _make_pdf("PDF only manuscript")

    upload = await client.post(
        f"/api/submissions/{entry.id}/files",
        files={"file": ("author.pdf", original, "application/pdf")},
        headers=headers,
    )
    assert upload.status_code == 200, upload.text

    original_download = await client.get(
        f"/api/submissions/{entry.id}/files",
        params={"format": "original"},
        headers=headers,
    )
    assert original_download.status_code == 200
    assert original_download.content == original

    pdf_download = await client.get(
        f"/api/submissions/{entry.id}/files",
        params={"format": "pdf"},
        headers=headers,
    )
    assert pdf_download.status_code == 200
    assert pdf_download.content == original

    word_download = await client.get(
        f"/api/submissions/{entry.id}/files",
        params={"format": "docx"},
        headers=headers,
    )
    assert word_download.status_code == 409
    assert "原件" in word_download.text


@pytest.mark.asyncio
async def test_canonical_and_anonymized_caches_do_not_evict_each_other(
    db_session: AsyncSession, test_user: dict
) -> None:
    """作者稿与互评匿名稿是两套缓存；交替生成不能互删。"""
    entry = await _make_submission(db_session, test_user)
    md = prepare_download_markdown(entry, MANUSCRIPT, anonymized=False)
    meta = base_meta(entry, md)
    canonical = await ensure_canonical_export(entry, md, meta, want_pdf=False)
    anon_meta = base_meta(entry, md)
    anon_meta.authors = ["[互评期间：作者信息已隐藏]"]
    anon_meta.affiliations = []
    anonymized = await ensure_canonical_export(
        entry, md, anon_meta, want_pdf=False, variant="anonymized"
    )
    assert canonical.docx_path != anonymized.docx_path
    assert await get_storage().exists(canonical.docx_path)
    assert await get_storage().exists(anonymized.docx_path), "匿名缓存被作者稿清理误删"

    # 再走一次作者稿，匿名稿仍在。
    again = await ensure_canonical_export(entry, md, meta, want_pdf=False)
    assert again.docx_path == canonical.docx_path
    assert await get_storage().exists(anonymized.docx_path)


@pytest.mark.asyncio
async def test_deleting_pending_submission_cleans_original_markdown_versions_and_exports(
    client: AsyncClient, db_session: AsyncSession, test_user: dict
) -> None:
    """删除投稿不能只删当前原件：Markdown、旧版本、Word/PDF 缓存都要清。"""
    entry = await _make_submission(db_session, test_user)
    headers = _author_headers(test_user)
    storage = get_storage()

    original_key = f"{entry.tenant_id}/{entry.id}/original.docx"
    version_key = f"{entry.tenant_id}/{entry.id}/old-version.docx"
    await storage.save(original_key, _make_docx("当前原件"))
    await storage.save(version_key, _make_docx("旧版本原件"))
    entry.file_path = original_key
    db_session.add(
        SubmissionVersion(
            tenant_id=entry.tenant_id,
            submission_id=entry.id,
            version=1,
            payload={"title": entry.title},
            file_path=version_key,
            created_by=int(test_user["user_id"]),
        )
    )
    await db_session.commit()
    await db_session.refresh(entry)

    md = prepare_download_markdown(entry, MANUSCRIPT, anonymized=False)
    meta = base_meta(entry, md)
    canonical = await ensure_canonical_export(entry, md, meta, want_pdf=True)
    anon = await ensure_canonical_export(entry, md, meta, want_pdf=False, variant="anonymized")
    assert await storage.exists(entry.markdown_path)  # type: ignore[arg-type]
    assert await storage.exists(canonical.docx_path)
    assert await storage.exists(canonical.pdf_path)  # type: ignore[arg-type]
    assert await storage.exists(anon.docx_path)

    deleted = await client.delete(f"/api/submissions/{entry.id}", headers=headers)
    assert deleted.status_code == 200, deleted.text
    for key in (
        original_key,
        version_key,
        entry.markdown_path,
        canonical.docx_path,
        canonical.pdf_path,
        anon.docx_path,
    ):
        assert key
        assert not await storage.exists(str(key)), f"删除后仍残留 {key}"


@pytest.mark.asyncio
async def test_submission_detail_does_not_advertise_missing_original(
    client: AsyncClient, db_session: AsyncSession, test_user: dict
) -> None:
    entry = await _make_submission(db_session, test_user)
    entry.file_path = f"{entry.tenant_id}/{entry.id}/missing-original.docx"
    await db_session.commit()
    response = await client.get(f"/api/submissions/{entry.id}", headers=_author_headers(test_user))
    assert response.status_code == 200, response.text
    assert response.json()["has_original"] is False
    assert response.json()["original_format"] == "docx"
