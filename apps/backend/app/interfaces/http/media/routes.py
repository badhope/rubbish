"""Generic media upload/read API for user-generated content.

Unlike the legacy ``/api/forum/images`` endpoint, this route is scoped by
purpose (``submission`` / ``forum`` / ``note``) so the same Markdown editor can be
used by authors and the community without lying about where the image
belongs. The URL is a random 128-bit name, so it is a capability URL;
the bytes are served with immutable cache headers.

Security assessment (capability URL, accepted design):
- 不可猜测：文件名是 ``uuid4().hex``（128 位随机），暴力枚举不可行。
- 无路径穿越：``IMAGE_NAME_RE`` 严格限定 ``^[0-9a-f]{32}\\.(png|jpg|gif|webp)$``，
  不含斜杠/多余点，读取时只拼固定 purpose 前缀。
- 内容核验：上传按 magic bytes 校验真实格式，仅允许图片 MIME，挡伪装上传。
- 公开读取是**有意为之**：文章/论坛正文要能直接嵌图，故 GET 不鉴权。
- 已接受的残余风险：能力 URL 不过期、持 URL 者即可读。这对「公开嵌图」
  是合适的；**不要**把私密/敏感文件走本端点——那需要带鉴权与短时效签名
  的独立下载通道，而非公开能力 URL。
"""

from __future__ import annotations

import asyncio
import logging
import threading
from uuid import uuid4

from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile, status

from app.api.deps import get_current_user
from app.core.images import (
    IMAGE_CACHE_HEADERS,
    IMAGE_MAX_BYTES,
    IMAGE_MIME_EXT,
    IMAGE_NAME_RE,
    THUMBNAIL_MAX_OUTPUT_PIXELS,
    THUMBNAIL_MAX_SOURCE_PIXELS,
    THUMBNAIL_QUALITY,
    image_magic_ok,
    image_mime_for_name,
    image_pixel_size,
    quantize_thumbnail_width,
    thumbnail_storage_key,
)
from app.core.storage import get_storage
from app.models import User

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/media", tags=["media"])

# 缩略图解码是 CPU + 内存操作；匿名请求可以把 5MB 图片打到 16MP。
# 每进程最多同时解两张，其余在 to_thread 里排队，避免内存峰值叠加。
_THUMBNAIL_DECODE_SLOTS = threading.BoundedSemaphore(2)


def _render_jpeg_thumbnail(contents: bytes, filename: str, width: int) -> bytes | None:
    with _THUMBNAIL_DECODE_SLOTS:
        return _render_jpeg_thumbnail_locked(contents, filename, width)


def _render_jpeg_thumbnail_locked(contents: bytes, filename: str, width: int) -> bytes | None:
    """把首帧缩到目标宽度并编码为 JPEG。

    PyMuPDF 已在依赖里（PDF 导出一致使用），能读 PNG/JPEG/GIF/WebP 的常见
    子集；读不了或本身就是小图时返回 None，由调用方继续发原图。放在线程池
    里跑，避免一张 2 MB 的 PNG 把事件循环卡住。
    """
    import pymupdf

    ext = filename.rsplit(".", 1)[-1].lower()
    filetype = "jpeg" if ext == "jpg" else ext
    try:
        with pymupdf.open(stream=contents, filetype=filetype) as document:
            if document.page_count == 0:
                return None
            page = document.load_page(0)
            # page.rect 是 PDF 点（72dpi），一张 1920px 的 PNG 在 PyMuPDF
            # 里是 1440pt。直接拿它和像素宽度比，会把 1600px 误判成“原图
            # 已经够小”，继续发 2MB 的 PNG。先读文件头里的真实像素宽度；
            # 不在解码前拦住超大图，5MB 的 PNG 可以声明成几万像素见方。
            source_size = image_pixel_size(contents, ext)
            if source_size is not None:
                source_width, source_height = source_size
                if source_width * source_height > THUMBNAIL_MAX_SOURCE_PIXELS:
                    return None
                output_height = width * source_height / source_width
            else:
                source_width = page.rect.width
                output_height = page.rect.height * width / max(1.0, page.rect.width)
            if source_width <= width:
                return None
            if width * output_height > THUMBNAIL_MAX_OUTPUT_PIXELS:
                return None
            scale = width / page.rect.width
            pixmap = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False)
            return bytes(pixmap.tobytes("jpeg", jpg_quality=THUMBNAIL_QUALITY))
    except Exception:
        # 缩略图是优化，不是正确性边界：解不了就退回原图，不能把图片读接口打成 500。
        logger.info(
            "media_thumbnail_failed",
            extra={"media_filename": filename, "media_width": width},
        )
        return None


@router.post("/images", status_code=status.HTTP_201_CREATED)
async def upload_media_image(
    file: UploadFile = File(...),
    purpose: str = Query(default="submission", pattern=r"^(submission|forum|note|feedback|shop)$"),
    _user: User = Depends(get_current_user),
) -> dict[str, str]:
    """Upload a PNG/JPEG/GIF/WebP and return a directly embeddable URL."""
    mime = (file.content_type or "").lower()
    ext = IMAGE_MIME_EXT.get(mime)
    if ext is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="只支持 PNG / JPEG / GIF / WebP 图片",
        )
    contents = await file.read()
    if not contents:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="图片为空")
    if len(contents) > IMAGE_MAX_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail="图片不能超过 5MB",
        )
    if not image_magic_ok(contents, mime):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="图片内容与格式不符",
        )
    name = f"{uuid4().hex}{ext}"
    await get_storage().save(f"media/{purpose}/{name}", contents, content_type=mime)
    return {"url": f"/api/media/images/{name}"}


@router.get("/images/{filename}")
async def get_media_image(
    filename: str,
    w: int | None = Query(
        default=None,
        ge=32,
        le=1600,
        description="可选缩略图宽度；只命中预设档位，原图不受影响。",
    ),
) -> Response:
    """Read a public media image; the random filename is the capability.

    ``?w=96`` returns a cached JPEG thumbnail. A 1920×1080, 2.3 MB avatar
    used to be downloaded in full inside a 44×44 circle; the thumbnail is a
    few KB and the original stays untouched for article bodies.
    """
    if not IMAGE_NAME_RE.match(filename):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="图片不存在")

    storage = get_storage()
    width = quantize_thumbnail_width(w) if w is not None else None
    if width is not None:
        thumb_key = thumbnail_storage_key(filename, width)
        try:
            thumbnail = await storage.load(thumb_key)
        except FileNotFoundError:
            thumbnail = None
        except Exception:
            # 缓存读失败不能把图片接口打成 500；继续按原图生成一次。
            logger.warning("media_thumbnail_cache_read_failed", exc_info=True)
            thumbnail = None
        if thumbnail is not None:
            return Response(
                content=thumbnail,
                media_type="image/jpeg",
                headers={**IMAGE_CACHE_HEADERS, "X-Image-Thumbnail": str(width)},
            )

    # Search the purpose prefixes; the URL carries only the filename.
    contents: bytes | None = None
    for purpose in ("submission", "forum", "note", "feedback", "shop"):
        try:
            contents = await storage.load(f"media/{purpose}/{filename}")
        except FileNotFoundError:
            continue
        break
    if contents is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="图片不存在")

    mime = image_mime_for_name(filename)
    if width is not None:
        thumbnail = await asyncio.to_thread(_render_jpeg_thumbnail, contents, filename, width)
        if thumbnail is not None:
            try:
                await storage.save(
                    thumbnail_storage_key(filename, width), thumbnail, content_type="image/jpeg"
                )
            except Exception:
                # S3 只读/配额满时仍要把图发出去，下回再尝试落缓存。
                logger.warning("media_thumbnail_cache_failed", exc_info=True)
            return Response(
                content=thumbnail,
                media_type="image/jpeg",
                headers={**IMAGE_CACHE_HEADERS, "X-Image-Thumbnail": str(width)},
            )

    return Response(content=contents, media_type=mime, headers=IMAGE_CACHE_HEADERS)
