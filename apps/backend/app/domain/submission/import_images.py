"""把 PDF/Word 导入时抽取的图片落为媒体库短地址。

以前转换器直接把图片写成 ``![](data:image/jpeg;base64,...)`` 塞进 Markdown：
- 编辑器里是一整屏 base64，用户以为是乱码、找不到正文（反馈 #3214）；
- 一篇带几张截图的稿子就能超过 30 万字，保存/重建 Word 都很重（反馈 #3035）。

现在转换后统一调用 :func:`externalize_embedded_images`：图片通过项目已有的
``media/{purpose}/<128-bit-random>.<ext>`` 存储落盘，正文只保留
``/api/media/images/<name>`` 能力 URL（与编辑器上传图片同一通道）。
转换失败或图片不合法时降级成一句可读提示，绝不把 base64 再塞回编辑器。
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import re
from uuid import uuid4

from app.core.images import (
    IMAGE_MAX_BYTES,
    IMAGE_MIME_EXT,
    image_magic_ok,
    image_pixel_size,
    sniff_image_mime,
)
from app.core.logging import get_logger
from app.core.storage import get_storage

logger = get_logger("rubbish.import_images")

MEDIA_IMAGE_PREFIX = "/api/media/images/"
# 只有这四个格式会由媒体路由按扩展名回源；与 IMAGE_MIME_EXT 保持一致。
_MIME_ALIASES = {
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "pjpeg": "image/jpeg",
    "x-png": "image/png",
}
_DATA_URI_IMAGE = re.compile(
    r"!\[((?:[^\[\]]|\[[^\]]*\])*)\]\(data:image/([a-zA-Z0-9.+-]+);base64,([^)]*)\)"
)
_MEDIA_URL_RE = re.compile(
    rf"{re.escape(MEDIA_IMAGE_PREFIX)}[0-9a-f]{{32}}\.(?:png|jpg|gif|webp)"
)


def _normalise_mime(raw: str) -> str | None:
    value = raw.strip().lower()
    if value in _MIME_ALIASES:
        value = _MIME_ALIASES[value]
    elif not value.startswith("image/"):
        value = "image/" + value
    return value if value in IMAGE_MIME_EXT else None


def _decode_data_uri(raw_mime: str, encoded: str) -> tuple[bytes, str] | None:
    mime = _normalise_mime(raw_mime)
    if mime is None:
        return None
    compact = re.sub(r"\s+", "", encoded or "")
    if not compact:
        return None
    try:
        raw = base64.b64decode(compact + "=" * (-len(compact) % 4), validate=True)
    except (binascii.Error, ValueError):
        return None
    if not raw or not image_magic_ok(raw, mime):
        return None
    return raw, mime


def _shrink_oversized_image(raw: bytes, mime: str) -> tuple[bytes, str] | None:
    """把超过媒体上限的导入图压成 1600px 内的 JPEG；失败返回 None。"""
    try:
        import pymupdf

        ext = IMAGE_MIME_EXT[mime].lstrip(".")
        size = image_pixel_size(raw)
        scale = 1.0
        if size and max(size) > 1600:
            scale = 1600 / max(size)
        with pymupdf.open(stream=raw, filetype="jpeg" if ext == "jpg" else ext) as document:
            if document.page_count == 0:
                return None
            page = document.load_page(0)
            pixmap = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False)
            converted = bytes(pixmap.tobytes("jpeg", jpg_quality=82))
        if converted and len(converted) <= IMAGE_MAX_BYTES:
            return converted, "image/jpeg"
    except Exception:
        logger.info("import_image_shrink_failed mime=%s bytes=%s", mime, len(raw))
    return None


async def store_image_bytes(raw: bytes, *, purpose: str = "submission") -> str | None:
    """Store validated image bytes in media storage and return its short URL."""
    mime = sniff_image_mime(raw)
    if mime is None or not image_magic_ok(raw, mime):
        return None
    if len(raw) > IMAGE_MAX_BYTES:
        fitted = _shrink_oversized_image(raw, mime)
        if fitted is None:
            return None
        raw, mime = fitted
    name = f"{uuid4().hex}{IMAGE_MIME_EXT[mime]}"
    try:
        await get_storage().save(f"media/{purpose}/{name}", raw, content_type=mime)
    except Exception:
        logger.warning("import_image_store_failed mime=%s bytes=%s", mime, len(raw), exc_info=True)
        return None
    return f"{MEDIA_IMAGE_PREFIX}{name}"


def _placeholder(alt: str) -> str:
    title = (alt or "未命名").replace("[", "(").replace("]", ")").strip()[:80]
    return f"*[图片未能导入：{title}。请单独上传图片，或换一份文件重新导入。]*"


def media_image_urls(markdown: str) -> list[str]:
    """Return ``/api/media/images/...`` URLs in document order."""
    return _MEDIA_URL_RE.findall(markdown or "")


async def externalize_embedded_images(markdown: str) -> str:
    """Replace ``data:image/...`` Markdown images with hosted media URLs.

    Fast path is a single substring check, so normal submissions without
    inline base64 pay nothing. Identical images in one document share one
    uploaded URL. Any image that cannot be stored becomes a readable
    placeholder rather than leaking base64 back into the editor.
    """
    if not markdown or "data:image/" not in markdown:
        return markdown
    matches = list(_DATA_URI_IMAGE.finditer(markdown))
    if not matches:
        return markdown

    out: list[str] = []
    cache: dict[str, str] = {}
    hosted = 0
    failed = 0
    cursor = 0
    for match in matches:
        out.append(markdown[cursor : match.start()])
        cursor = match.end()
        alt, raw_mime, encoded = match.group(1), match.group(2), match.group(3)
        decoded = _decode_data_uri(raw_mime, encoded)
        if decoded is None:
            failed += 1
            out.append(_placeholder(alt))
            continue
        raw, _mime = decoded
        digest = hashlib.sha256(raw).hexdigest()
        url = cache.get(digest)
        if url is None:
            url = await store_image_bytes(raw)
            if url is not None:
                cache[digest] = url
        if url is None:
            failed += 1
            out.append(_placeholder(alt))
            continue
        hosted += 1
        out.append(f"![{alt}]({url})")
    out.append(markdown[cursor:])
    if hosted or failed:
        logger.info("import_images_externalized hosted=%s failed=%s", hosted, failed)
    return "".join(out)


__all__ = [
    "MEDIA_IMAGE_PREFIX",
    "externalize_embedded_images",
    "media_image_urls",
    "store_image_bytes",
]
