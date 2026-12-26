"""Shared image upload rules for user-generated content.

论坛、作品正文、后续的评论/消息都只接受浏览器能直接显示的四种位图。
SVG 不能收——SVG 可带脚本和外部引用，不能和正文 Markdown 共享同源执行权限。
"""

from __future__ import annotations

import io
import re

import filetype
import imagesize

IMAGE_MAX_BYTES = 5 * 1024 * 1024
IMAGE_MIME_EXT = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/gif": ".gif",
    "image/webp": ".webp",
}
IMAGE_NAME_RE = re.compile(r"^[0-9a-f]{32}\.(png|jpg|gif|webp)$")
IMAGE_EXT_MIME = {ext.lstrip("."): mime for mime, ext in IMAGE_MIME_EXT.items()}
IMAGE_CACHE_HEADERS = {"Cache-Control": "public, max-age=31536000, immutable"}

# 头像/列表缩略图只接受有限几档宽度：任意宽度都会生成一个新缓存对象，
# 放开整数会让一个匿名循环把磁盘打满。调用方取最接近的一档。
THUMBNAIL_WIDTHS = (32, 48, 64, 96, 128, 160, 192, 256, 384, 512, 768, 1024, 1280, 1600)
THUMBNAIL_QUALITY = 82
# 缩略图解码上限：5MB 的 PNG 可以声明成几万像素见方，直接丢给解码器
# 会把内存打穿。超过这个尺寸就不做缩略图，继续发原图。
THUMBNAIL_MAX_SOURCE_PIXELS = 16_000_000
THUMBNAIL_MAX_OUTPUT_PIXELS = 8_000_000


def sniff_image_mime(contents: bytes) -> str | None:
    """按文件头识别允许的四种位图 MIME；其它格式或空内容返回 None。"""
    if not contents:
        return None
    try:
        kind = filetype.guess(contents)
    except Exception:
        return None
    mime = getattr(kind, "mime", None)
    return mime if mime in IMAGE_MIME_EXT else None


def image_pixel_size(contents: bytes, ext: str | None = None) -> tuple[int, int] | None:
    """Read width/height from image headers without decoding pixels.

    ``imagesize`` previously replaced our own PNG/GIF/JPEG/WebP header
    parsers; it reads only the header and does not allocate the pixel
    buffer, so a crafted 5 MB image declaring 20k×20k cannot exhaust
    memory here. When ``ext`` is supplied the detected format must match
    that extension (callers use this after checking the upload MIME).
    """
    if ext is not None:
        normalized = ext.lower().lstrip(".")
        expected = {
            "png": "image/png",
            "gif": "image/gif",
            "jpg": "image/jpeg",
            "jpeg": "image/jpeg",
            "webp": "image/webp",
        }.get(normalized)
        if expected is None or sniff_image_mime(contents) != expected:
            return None
    try:
        width, height = imagesize.get(io.BytesIO(contents))
    except Exception:
        return None
    if width <= 0 or height <= 0:
        return None
    return int(width), int(height)


def quantize_thumbnail_width(width: int) -> int:
    """把请求宽度收敛到最近的标准档，避免缓存键无限膨胀。"""
    return min(THUMBNAIL_WIDTHS, key=lambda item: (abs(item - width), item))


def thumbnail_storage_key(filename: str, width: int) -> str:
    """缩略图不覆盖原图，按源文件名 + 宽度单独存一份。"""
    stem = filename.rsplit(".", 1)[0]
    return f"media/thumbs/{stem}.w{width}.jpg"


def image_magic_ok(contents: bytes, mime: str) -> bool:
    """Check the detected file type against the declared MIME.

    ``filetype`` verifies the magic bytes of the allowed bitmap formats;
    unlike trusting ``Content-Type`` this still rejects SVG/HTML renamed
    to ``.png``.
    """
    return mime in IMAGE_MIME_EXT and sniff_image_mime(contents) == mime


def image_mime_for_name(filename: str) -> str:
    """Resolve MIME only for the four allowed extensions (or raise KeyError)."""
    return IMAGE_EXT_MIME[filename.rsplit(".", 1)[1]]
