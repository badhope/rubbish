"""下载件（Word/PDF）必须保留正文插图。

线上反馈：互评与下载的 PDF 里原文插图消失。根因是规范导出直接调用
``docx_template.build(md, meta)``，既没把 ``/api/catalog/{rid}/img/{n}``
本地化，也没传存储根目录；模板只能回环请求 localhost，被 TrustedHost
拦截后静默丢图，并且按正文/题录算出的指纹不变，旧的无图缓存会一直复用。
"""

from __future__ import annotations

import base64
import io
import struct
import zipfile
import zlib

import pymupdf
import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.storage import get_storage
from app.domain.submission.models import Submission
from app.models import Tenant

PNG_BYTES = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAKElEQVR4nO3PQQ0AMAgEscG/aFhA"
    "wU1SCTfN2d3d3d3d3d3d3d3d3d3d3d3d3f3nA7TqAn8VYQ5iAAAAAElFTkSuQmCC"
)


def _png(width: int, height: int, rgb: bytes) -> bytes:
    raw = b"".join(b"\x00" + rgb * width for _ in range(height))

    def chunk(kind: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data))
            + kind
            + data
            + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
        )

    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw))
        + chunk(b"IEND", b"")
    )


async def _submission_with_images(db: AsyncSession, user: dict) -> tuple[Submission, bytes]:
    tenant = (await db.execute(select(Tenant).where(Tenant.slug == "default"))).scalar_one()
    rid = 9001
    entry = Submission(
        tenant_id=tenant.id,
        submitted_by=int(user["user_id"]),
        title="带插图的核心件回归",
        type="paper",
        authors=["测试作者"],
        year=2026,
        discipline="计算机科学",
        tags=[],
        keywords=["插图"],
        jel_codes=[],
        abstract="本文验证下载件保留正文插图。",
        preview="下载件插图回归。",
        status="pending",
        resource_id=rid,
    )
    db.add(entry)
    await db.commit()
    await db.refresh(entry)
    png = _png(96, 64, b"\x20\x80\x60")
    md = (
        "# 带插图的核心件回归\n\n"
        "## 1 结果\n\n"
        "下图是本文的核心结果。\n\n"
        f"![图 1 核心结果图](/api/catalog/{rid}/img/1)\n\n"
        "图后正文继续。\n"
    )
    await get_storage().save(f"core/{tenant.id}/{entry.id}/derived.img/1.png", png)
    entry.markdown_path = f"{tenant.id}/{entry.id}/derived.md"
    await get_storage().save(entry.markdown_path, md.encode())
    await db.commit()
    await db.refresh(entry)
    return entry, png


@pytest.mark.asyncio
async def test_canonical_word_and_pdf_keep_catalog_images(
    client: AsyncClient,
    db_session: AsyncSession,
    test_user: dict,
) -> None:
    entry, png = await _submission_with_images(db_session, test_user)
    headers = {"Authorization": f"Bearer {test_user['token']}"}
    url = f"/api/submissions/{entry.id}/files"

    docx_resp = await client.get(url, params={"format": "docx"}, headers=headers)
    assert docx_resp.status_code == 200, docx_resp.text
    media = []
    with zipfile.ZipFile(io.BytesIO(docx_resp.content)) as zf:
        media = [zf.read(name) for name in zf.namelist() if name.startswith("word/media/")]
    assert png in media, "规范 Word 必须嵌入正文插图，而不只是模板刊头 logo"

    pdf_resp = await client.get(url, params={"format": "pdf"}, headers=headers)
    assert pdf_resp.status_code == 200, pdf_resp.text
    assert pdf_resp.content.startswith(b"%PDF")
    document = pymupdf.open(stream=pdf_resp.content, filetype="pdf")
    xrefs = {img[0] for page in document for img in page.get_images(full=True)}
    images = [document.extract_image(x) for x in xrefs]
    assert len(images) >= 2, "PDF 至少应包含刊头 logo 与正文插图"
    # LibreOffice 转 PDF 时会重采样，不比较原始字节；按尺寸确认 96x64 的正文插图在 PDF 里。
    assert any(img["width"] == 96 and img["height"] == 64 for img in images), images
    assert "图后正文继续" in "".join(page.get_text() for page in document)
