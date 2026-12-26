"""反馈 #3214：PDF/Word 导入图片不能把 base64 灌进编辑器。

转换链路会把图片写成 ``![](data:image/...;base64,...)``，导致带截图的 PDF
在 Markdown 编辑器里变成三十万字的 base64 墙。现在统一落成媒体库短地址，
并在 Word 核心件、编辑器读取与发布保存几个入口都兜底外置。
"""

from __future__ import annotations

import base64
from pathlib import Path
from types import SimpleNamespace

import pymupdf
from httpx import AsyncClient

from app.core.config import settings
from app.domain.submission.import_images import (
    externalize_embedded_images,
    media_image_urls,
)
from app.domain.submission.word_core import rebuild_word_core

_PNG_B64 = (
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
)


def _real_png(width: int = 320, height: int = 200) -> bytes:
    with pymupdf.open() as document:
        page = document.new_page(width=width, height=height)
        page.draw_rect(pymupdf.Rect(0, 0, width, height), fill=(0.2, 0.5, 0.8))
        return document.load_page(0).get_pixmap(alpha=False).tobytes("png")


def _pdf_with_text_and_image() -> bytes:
    png = _real_png()
    document = pymupdf.open()
    page = document.new_page(width=595, height=842)
    text = "这是一段用于测试导入的正文内容，介绍研究背景、方法、结果与讨论。" * 12
    page.insert_textbox(pymupdf.Rect(50, 50, 545, 600), text, fontname="china-s", fontsize=11)
    page.insert_image(pymupdf.Rect(50, 620, 250, 753), stream=png)
    return document.tobytes()


async def test_externalize_hosts_images_and_removes_base64(client: AsyncClient) -> None:
    png = _real_png()
    b64 = base64.b64encode(png).decode("ascii")
    markdown = (
        f"# 标题\n\n![截图](data:image/png;base64,{b64})\n\n"
        f"重复图：![再放一次](data:image/png;base64,{b64})\n"
        "坏图：![坏掉](data:image/png;base64,bm90LWEtcG5n)\n"
    )
    out = await externalize_embedded_images(markdown)
    assert "data:image/" not in out
    assert "YmFzZTY0" not in out
    urls = media_image_urls(out)
    assert len(urls) == 2
    assert urls[0] == urls[1]  # 同一图只落一份存储
    assert "图片未能导入" in out

    response = await client.get(urls[0])
    assert response.status_code == 200
    assert response.headers["content-type"] == "image/png"
    assert response.content == png


async def test_convert_preview_pdf_returns_media_urls_not_base64(
    client: AsyncClient, admin_user: dict
) -> None:
    response = await client.post(
        "/api/submissions/convert-preview",
        files={"file": ("带图测试.pdf", _pdf_with_text_and_image(), "application/pdf")},
        headers={"Authorization": f"Bearer {admin_user['token']}"},
    )
    assert response.status_code == 200, response.text
    payload = response.json()
    markdown = payload["markdown"]
    assert "测试导入的正文内容" in markdown
    assert "data:image/" not in markdown
    urls = media_image_urls(markdown)
    assert urls, markdown[:200]

    image = await client.get(urls[0])
    assert image.status_code == 200
    assert image.headers["content-type"] in {"image/jpeg", "image/png"}


def _entry() -> SimpleNamespace:
    return SimpleNamespace(
        id=9013214,
        tenant_id="test-3214",
        title="带图导入测试",
        authors=["测试作者"],
        author_affiliations=[],
        abstract="测试摘要。",
        keywords=["测试"],
        doi="",
        year="2026",
        license="",
        funding="",
        data_availability="",
        coi_statement="",
        author_contributions="",
        content_track="paper",
        type="paper",
        content_category="academic",
    )


async def test_rebuild_word_core_rehosts_inline_data_images() -> None:
    source = (
        "# 带图导入测试\n\n## 摘要\n\n测试摘要。\n\n## 正文\n\n正文段落。\n\n"
        f"![图 1 示意](data:image/png;base64,{_PNG_B64})\n"
    )
    result = await rebuild_word_core(_entry(), source, resource=None)
    assert "data:image/" not in result.markdown
    urls = media_image_urls(result.markdown)
    assert len(urls) == 1, result.markdown
    filename = urls[0].rsplit("/", 1)[-1]
    assert (Path(settings.storage_path) / "media" / "submission" / filename).is_file()
    assert len(result.images) == 1
