"""The editor sends only the resulting 16:9 crop, never a remote image URL."""

from __future__ import annotations

from base64 import b64decode
from binascii import Error

from app.core.images import image_pixel_size

BUILTIN_COVERS = frozenset(
    f"/sec6/news-{name}.webp" for name in ("name", "books", "inquiry", "assistant")
)
COVER_TYPES = {"data:image/jpeg;base64": "image/jpeg", "data:image/webp;base64": "image/webp"}
MAX_BYTES = 3 * 1024 * 1024
MAX_COVER_LENGTH = MAX_BYTES * 4 // 3 + 32


def parse_cover(value: str) -> tuple[str, bytes | None]:
    if not value or value in BUILTIN_COVERS:
        return value, None
    header, _, data = value.partition(",")
    mime = COVER_TYPES.get(header)
    if not mime or not data or len(value) > MAX_COVER_LENGTH:
        raise ValueError("invalid_news_cover")
    try:
        content = b64decode(data, validate=True)
    except (Error, ValueError) as exc:
        raise ValueError("invalid_news_cover") from exc
    if len(content) > MAX_BYTES or image_pixel_size(content, mime.split("/")[1]) != (1600, 900):
        raise ValueError("invalid_news_cover")
    return mime, content
