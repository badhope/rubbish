"""Submission API routes — 文件上传与下载（作者/编辑/互评成员）。

从 routes.py（52KB 单文件）拆出。router 来自 routes.py，本模块在其上
追加端点；注册顺序见 routes.py 文件末尾的底部 import。
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import mimetypes
import os
import re
import tempfile
import time
import zlib
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import (
    BackgroundTasks,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
    status,
)
from fastapi.responses import RedirectResponse, StreamingResponse
from sqlalchemy import select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import (
    get_current_user,
    get_current_user_optional,
    require_tenant_id,
    user_has_editor_access,
)
from app.core.antivirus import ScanResult
from app.core.contact_text import mask_contacts
from app.core.db import get_db
from app.core.rate_limit_store import get_rate_limiter_store
from app.core.storage import get_storage
from app.domain.review.models import ReviewAssignment
from app.domain.submission._helpers import _try_delete_storage
from app.domain.submission.manuscript import markdown_storage_key, needs_docx_storage_key
from app.domain.submission.models import Submission, SubmissionVersion
from app.interfaces.http.submission.responses import _get_or_404, _to_response
from app.interfaces.http.submission.routes import router
from app.interfaces.http.submission.schemas import (
    FormatReport,
    SubmissionCoverSelection,
    SubmissionResponse,
)
from app.models import AuditLog, User

# 扩展名白名单：字母数字加点，最多 12 字符（``.markdown`` 9 个）。
# 严格到这种程度是刻意的——这个值会进入存储 key 和下载响应头，
# 任何引号、分号、CR/LF 都会在那里变成注入面。
_EXT_PATTERN = re.compile(r"^\.[A-Za-z0-9]{1,12}$")

# 图库封面只接受站内自带的 60 张（10 门类 × 6 张）。路径直接写进
# Submission.cover_image，物化时原样复制给 Resource，因此不能让作者
# 传任意 URL 或跨目录路径。
_LIBRARY_COVER_PATTERN = re.compile(
    r"^/covers/(?:"
    r"computer-science|information-science|management|psychology|life-science|"
    r"physics|mathematics|humanities|ecology|social-science"
    r")-[1-6]\.jpg$"
)


def _safe_extension(filename: str) -> str:
    """从用户文件名提取可安全用于存储 key 与响应头的扩展名。

    不合规一律返回空串（丢弃扩展名），而不是截断或转义：截断可能留下
    半个控制字符序列，转义又会在下载文件名里出现奇怪的百分号。丢扩展名
    的代价只是 MIME 猜不准，而猜不准有 ``application/octet-stream`` 兜底。
    """
    ext = os.path.splitext(filename or "")[1]
    return ext if _EXT_PATTERN.match(ext) else ""


def _content_disposition(filename: str, *, inline: bool = False) -> str:
    """构造下载响应头，文件名按 RFC 5987 编码为 UTF-8。"""
    from urllib.parse import quote

    encoded = quote(filename, safe="")
    kind = "inline" if inline else "attachment"
    return f"{kind}; filename*=UTF-8''{encoded}"


_ORIGINAL_SUFFIXES = frozenset(
    {
        ".pdf",
        ".docx",
        ".doc",
        ".md",
        ".markdown",
        ".txt",
        ".tex",
        ".latex",
        ".ps",
        ".rtf",
        ".odt",
        ".bin",
    }
)


def _original_suffix(entry: Any) -> str:
    """原件的真实扩展名；只接受下载器认识的短后缀。"""
    suffix = Path(str(getattr(entry, "file_path", "") or "")).suffix.lower()
    if suffix in _ORIGINAL_SUFFIXES:
        return suffix
    return ".bin"


_ALLOWED_UPLOAD_MIMES = frozenset(
    {
        # 作品本体：PDF / Word / 纯文本 / Markdown / LaTeX 源文件 / PostScript
        "application/pdf",
        "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/postscript",
        "text/plain",
        "text/markdown",
        "text/x-markdown",
        "application/x-tex",
        "application/x-latex",
        # 富文本与幻灯片：互评成员常收到 .rtf / .odt / .pptx
        "application/rtf",
        "text/rtf",
        "application/vnd.oasis.opendocument.text",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        # 表格与数据：附录与可复现材料
        "application/vnd.ms-excel",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "text/csv",
        "application/json",
        "application/x-bibtex",
        # 图表：单独提交的高分辨率图（内容库常要求 300dpi 独立图文件）
        "image/png",
        "image/jpeg",
        "image/svg+xml",
        "image/tiff",
        # 代码与材料：源码压缩包、补充材料、Jupyter notebook
        "application/zip",
        "application/x-zip-compressed",
        "application/gzip",
        "application/x-tar",
        "application/x-7z-compressed",
        "application/x-ipynb+json",
    }
)
# 单文件 50 MB 上限：足够容纳 300 dpi 图集与源码包，又不会让上传走满
# 整个请求超时窗口。前端从 /capabilities 读取同一数值，避免两边写死不一致。
_MAX_UPLOAD_BYTES = 50 * 1024 * 1024  # 50 MB

# 每作者的自然日上传配额。限制的是“上传动作”而不是作品数：替换文件、
# 重投附件都算一次，防止有人把存储当网盘反复覆盖。数值按普通作者一
# 天正常投稿 + 两三次换稿估算，明显高于正常使用，但能挡住批量刷盘。
_UPLOAD_DAILY_FILE_LIMIT = 20
_UPLOAD_DAILY_BYTES_LIMIT = 250 * 1024 * 1024  # 250 MB / 自然日

# 预览转换是纯 CPU/内存工作，不落库、不占上传配额；没有频控时一个登录用户
# 可以反复提交 50 MB PDF 把工作线程和内存打满。两个限制都走统一限流存储：
# 生产配置 RUBBISH_REDIS_URL 后是跨进程共享的 Redis 桶，未配置时才退回进程
# 内内存实现。转换并发另外用 Redis 租约限制为全站 2 路，租约 120 秒自动过期。
_PREVIEW_WINDOW_SECONDS = 10 * 60
_PREVIEW_MAX_PER_WINDOW = 8
_CONVERT_LIMIT = 2
_CONVERT_LEASE_TTL_SECONDS = 120


async def _enforce_preview_rate(user_id: int, tenant_id: Any) -> None:
    store = get_rate_limiter_store()
    allowed, _depth = await store.hit_and_check(
        bucket_key=f"preview:convert:{tenant_id}:{user_id}",
        limit=_PREVIEW_MAX_PER_WINDOW,
        window_seconds=_PREVIEW_WINDOW_SECONDS,
    )
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="预览转换过于频繁，请稍后再试；已保存的稿件不受影响。",
        )


async def _convert_preview_guarded(contents: bytes, filename: str) -> Any:
    from app.domain.submission.manuscript import convert_manuscript_async

    store = get_rate_limiter_store()
    lease = await store.acquire_lease(
        bucket_key="preview:convert:global",
        limit=_CONVERT_LIMIT,
        ttl_seconds=_CONVERT_LEASE_TTL_SECONDS,
    )
    if lease is None:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="转换队列繁忙，请稍后再试。",
        )
    try:
        return await convert_manuscript_async(contents, filename)
    finally:
        await store.release_lease(bucket_key="preview:convert:global", token=lease)


async def _docx_to_pdf_guarded(contents: bytes) -> bytes:
    """Render a source DOCX under the same global conversion lease."""
    from app.domain.submission.export_docs import docx_to_pdf

    store = get_rate_limiter_store()
    lease = await store.acquire_lease(
        bucket_key="preview:convert:global",
        limit=_CONVERT_LIMIT,
        ttl_seconds=_CONVERT_LEASE_TTL_SECONDS,
    )
    if lease is None:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="转换队列繁忙，请稍后再试。",
        )
    try:
        return await asyncio.to_thread(docx_to_pdf, contents)
    finally:
        await store.release_lease(bucket_key="preview:convert:global", token=lease)


async def _enforce_upload_quota(db: AsyncSession, current_user: User, extra_bytes: int) -> None:
    """在落盘前检查作者当天的上传次数与字节数。

    只统计成功落盘的上传审计（``submission.file_upload``），失败/被拒的
    上传不占额度。按 Asia/Shanghai 自然日切分，和站内其他“今日”口径一致。
    """
    # PostgreSQL 下按“租户+用户”取事务级 advisory lock：两个并发上传
    # 同时读到 used=19 时，只能有一个先完成检查并落审计，另一个会看到 20。
    # 锁随本次请求的事务提交/回滚释放；只串行化同一用户，不影响其他作者。
    if db.get_bind().dialect.name == "postgresql":
        await db.execute(
            text("SELECT pg_advisory_xact_lock(:tenant_key, :user_key)"),
            {
                "tenant_key": zlib.crc32(str(current_user.tenant_id).encode()) & 0x7FFFFFFF,
                "user_key": int(current_user.id),
            },
        )
    local_now = datetime.now(ZoneInfo("Asia/Shanghai"))
    day_start = local_now.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(UTC)
    rows = (
        (
            await db.execute(
                select(AuditLog).where(
                    AuditLog.tenant_id == current_user.tenant_id,
                    AuditLog.actor_user_id == current_user.id,
                    AuditLog.action == "submission.file_upload",
                    AuditLog.created_at >= day_start,
                )
            )
        )
        .scalars()
        .all()
    )
    used_files = len(rows)
    used_bytes = sum(int((row.payload or {}).get("bytes") or 0) for row in rows)
    if used_files >= _UPLOAD_DAILY_FILE_LIMIT:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=(
                f"今日上传次数已达上限（{_UPLOAD_DAILY_FILE_LIMIT} 次/日）。"
                "请明天再试，或把多份材料合并为一个压缩包；已在站内的稿件不受影响。"
            ),
        )
    if used_bytes + extra_bytes > _UPLOAD_DAILY_BYTES_LIMIT:
        remaining_mb = max(0, (_UPLOAD_DAILY_BYTES_LIMIT - used_bytes) // (1024 * 1024))
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail=(
                f"今日上传流量不足：剩余约 {remaining_mb} MB，本次文件 {extra_bytes // (1024 * 1024)} MB。"
                "请把大文件放网盘/仓库后在表单里贴链接。"
            ),
        )


# 前端 accept 属性与错误文案共用这份扩展名清单（由 /capabilities 下发）。
_ALLOWED_UPLOAD_EXTENSIONS = (
    ".docx .doc .pdf .odt .rtf .txt .md .tex .ps "
    ".pptx .xls .xlsx .csv .json .bib "
    ".png .jpg .jpeg .svg .tif .tiff "
    ".zip .gz .tar .7z .ipynb"
).split()


async def _read_upload_for_conversion(file: UploadFile) -> tuple[bytes, str, str]:
    """校验上传并读取字节，返回 (contents, original_filename, actual_format)。

    只用于“提交前识别 / 原文件预览”两个无数据库端点，不落盘、不建作品。
    与正式上传共用同一扩展名白名单和 50MB 上限。
    """
    upload_name = file.filename or "upload"
    upload_ext = os.path.splitext(upload_name)[1].lower()
    if upload_ext not in set(_ALLOWED_UPLOAD_EXTENSIONS):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file type: {upload_ext or 'no extension'}",
        )
    contents = b""
    while True:
        chunk = await file.read(64 * 1024)
        if not chunk:
            break
        contents += chunk
        if len(contents) > _MAX_UPLOAD_BYTES:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail=f"File exceeds the {_MAX_UPLOAD_BYTES // (1024 * 1024)} MB limit.",
            )
    from app.domain.submission.fileformat import detect_format
    from app.domain.submission.security import assert_bytes_safe

    await assert_bytes_safe(contents, upload_name)
    detected = detect_format(contents, upload_name)
    return contents, upload_name, detected.actual


@router.post("/convert-preview")
async def convert_submission_preview(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
) -> dict[str, object]:
    """提交前把 Word/PDF 识别成 Markdown，回填编辑器。

    以前作者选完文件后，转换要到“提交成功”才在后台发生，编辑器仍是空的；
    作者无法校对识别结果。这里在选文件当下就跑同一条 ``convert_manuscript``
    管线，把 Markdown 返回给表单；正式提交时仍由上传端点再转换一次并落库，
    两次使用同一实现，不引入第二套解析口径。
    """
    await _enforce_preview_rate(current_user.id, current_user.tenant_id)
    contents, original_filename, actual_format = await _read_upload_for_conversion(file)
    result = await _convert_preview_guarded(contents, original_filename)
    warnings: list[str] = []
    if result.extension_mismatch:
        warnings.append("扩展名与实际格式不一致（已按文件头识别）")
    if result.needs_docx:
        warnings.append(result.reason or "无法识别为可编辑正文，请另存为 .docx 后重试")
    markdown = result.markdown or ""
    if markdown:
        from app.domain.submission.import_images import externalize_embedded_images

        markdown = await externalize_embedded_images(markdown)
    return {
        "markdown": markdown,
        "warnings": warnings,
        "actual_format": actual_format,
        "extension_mismatch": result.extension_mismatch,
        "needs_docx": result.needs_docx,
        "reason": result.reason,
    }


def _source_preview_dir() -> Path:
    path = Path(tempfile.gettempdir()) / "rubbish-source-preview"
    path.mkdir(parents=True, exist_ok=True)
    return path


_SOURCE_PREVIEW_TTL_SECONDS = 6 * 60 * 60
_SOURCE_PREVIEW_MAX_FILES = 200


def _prune_source_previews(now: float | None = None) -> None:
    """清理过期/超量的预览 PDF。

    token 是 PDF 内容哈希，同一份文件会复用；但登通过户反复上传不同文件
    会不断新增缓存。这里按 mtime 做 TTL + 数量上限，避免把 /tmp 堆满。
    """
    path = _source_preview_dir()
    try:
        files = [p for p in path.glob("*.pdf") if p.is_file()]
    except OSError:
        return
    current = time.time() if now is None else now
    remaining: list[tuple[float, Path]] = []
    for item in files:
        try:
            mtime = item.stat().st_mtime
        except OSError:
            continue
        if current - mtime > _SOURCE_PREVIEW_TTL_SECONDS:
            try:
                item.unlink()
            except OSError:
                pass
            continue
        remaining.append((mtime, item))
    for _mtime, item in sorted(remaining)[: max(0, len(remaining) - _SOURCE_PREVIEW_MAX_FILES)]:
        try:
            item.unlink()
        except OSError:
            pass


async def _uploaded_file_to_pdf(file: UploadFile) -> bytes:
    """与 /source-preview 同一条转换口径：PDF 原样、DOCX 转 PDF。"""
    contents, _original_filename, actual_format = await _read_upload_for_conversion(file)
    if actual_format == "pdf":
        return contents
    if actual_format == "docx":
        try:
            return await _docx_to_pdf_guarded(contents)
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=f"Word 原件转 PDF 失败：{exc}",
            ) from exc
    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="原件预览只支持 PDF / DOCX；老式 .doc、RTF 请先另存为 .docx。",
    )


@router.post("/source-preview/pages")
async def preview_uploaded_source_pages(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
) -> dict[str, object]:
    """提交前原件预览：先落一份 PDF，返回分页 PNG 的 token 与页数。

    和发表版文章页的「PDF 版式预览」走同一条分页 PNG 渲染链路，不再让
    发布页单独跑 pdf.js。页面图片由下面的 GET 端点按需渲染，避免一次
    返回几十张大图。
    """
    import pymupdf

    await _enforce_preview_rate(current_user.id, current_user.tenant_id)
    pdf_bytes = await _uploaded_file_to_pdf(file)
    token = hashlib.sha256(b"srcprev:" + pdf_bytes).hexdigest()[:32]
    cache_path = _source_preview_dir() / f"{token}.pdf"
    if not cache_path.exists():
        temp_path = cache_path.with_suffix(".tmp")
        temp_path.write_bytes(pdf_bytes)
        temp_path.replace(cache_path)
    _prune_source_previews()
    with pymupdf.open(cache_path) as document:
        pages = document.page_count
    return {"token": token, "pages": pages}


@router.get("/source-preview/{token}.pdf")
async def preview_uploaded_source_pdf(
    token: str,
    current_user: User = Depends(get_current_user),
) -> Response:
    """token 对应的预览 PDF，供“直接下载原件”兜底。"""
    from fastapi.responses import FileResponse

    if not re.fullmatch(r"[0-9a-f]{32}", token):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Preview not found")
    cache_path = _source_preview_dir() / f"{token}.pdf"
    if not cache_path.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Preview not found")
    return FileResponse(
        cache_path,
        media_type="application/pdf",
        headers={"Content-Disposition": 'inline; filename="source-preview.pdf"'},
    )


def _render_source_page_png(cache_path: Path, page: int) -> bytes:
    import pymupdf

    with pymupdf.open(cache_path) as document:
        if page < 1 or page > document.page_count:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Page not found")
        pixmap = document[page - 1].get_pixmap(matrix=pymupdf.Matrix(1.6, 1.6), alpha=False)
        png: bytes = pixmap.tobytes("png")
        return png


@router.get("/source-preview/{token}/{page}.png")
async def preview_uploaded_source_page(
    token: str,
    page: int,
    current_user: User = Depends(get_current_user),
) -> Response:
    """按需把缓存的预览 PDF 渲染成分页 PNG。"""

    if not re.fullmatch(r"[0-9a-f]{32}", token):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Preview not found")
    cache_path = _source_preview_dir() / f"{token}.pdf"
    if not cache_path.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Preview not found")
    try:
        # 渲染是同步 CPU 活：丢线程池，别在事件循环里画图。
        import asyncio

        png = await asyncio.to_thread(_render_source_page_png, cache_path, page)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"原件分页渲染失败：{exc}",
        ) from exc
    return Response(
        content=png,
        media_type="image/png",
        headers={"Cache-Control": "private, max-age=600"},
    )


@router.post("/source-preview")
async def preview_uploaded_source(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
) -> Response:
    """把作者上传的 Word/PDF 原样转成 PDF 流，用于提交前“原件预览”。

    这是识别结果的对照视图：用户能看到 Word 里真实排版/图片，再检查
    Markdown 是否漏段、错序或丢图。只接受 PDF / DOCX；老式 .doc 与 RTF
    返回明确错误，不静默换成别的格式。
    """
    await _enforce_preview_rate(current_user.id, current_user.tenant_id)
    contents, _original_filename, actual_format = await _read_upload_for_conversion(file)
    if actual_format == "pdf":
        pdf_bytes = contents
    elif actual_format == "docx":
        try:
            pdf_bytes = await _docx_to_pdf_guarded(contents)
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=f"Word 原件转 PDF 失败：{exc}",
            ) from exc
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="原件预览只支持 PDF / DOCX；老式 .doc、RTF 请先另存为 .docx。",
        )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": 'inline; filename="source-preview.pdf"'},
    )


async def _latest_snapshot(db: AsyncSession, entry: Submission) -> SubmissionVersion | None:
    result = await db.scalars(
        select(SubmissionVersion)
        .where(
            SubmissionVersion.submission_id == entry.id,
            SubmissionVersion.tenant_id == entry.tenant_id,
        )
        .order_by(SubmissionVersion.version.desc())
        .limit(1)
    )
    return result.first()


async def _convert_uploaded_manuscript(
    entry: Submission, contents: bytes, original_filename: str, rel_path: str
) -> tuple[str | None, list[str]]:
    from app.domain.submission.clc import parse_clc
    from app.domain.submission.manuscript import convert_manuscript_async

    result = await convert_manuscript_async(contents, original_filename)
    warnings: list[str] = []
    if result.extension_mismatch:
        warnings.append("扩展名与实际格式不一致（已按文件头识别）")
    markdown = result.markdown
    if markdown:
        from app.domain.submission.import_images import externalize_embedded_images

        markdown = await externalize_embedded_images(markdown)
    if result.needs_docx or not markdown:
        entry.markdown_path = None
        reason = result.reason or "无法在线阅读，请下载原件"
        # 把具体原因落侧car，阅读端点据此明确告知"不可在线阅读 + 可下载原件"。
        await get_storage().save(
            needs_docx_storage_key(rel_path),
            reason.encode("utf-8"),
            content_type="text/plain; charset=utf-8",
        )
        if result.reason:
            warnings.append(result.reason)
    else:
        md_key = markdown_storage_key(rel_path)
        await get_storage().save(md_key, markdown.encode("utf-8"), content_type="text/markdown")
        entry.markdown_path = md_key
        # 规范 Word 在事务提交后再预排：转换阶段落任何缓存，一旦后续
        # 版本快照失败回滚，缓存就会成为孤儿对象（回归测试会抓）。
        # 从正文 front-matter 解析中图分类号；非法值原样保留并标待校正。
        clc = parse_clc(markdown)
        if clc.code:
            entry.clc_code = clc.code
            entry.clc_label = clc.label
            if clc.status == "needs_correction":
                warnings.append(f"中图分类号 {clc.code} 格式待校正")
    return markdown, warnings


async def prepare_manuscript(
    db: AsyncSession,
    current_user: User,
    file: UploadFile,
    submission_id: int | None = None,
) -> tuple[bytes, ScanResult]:
    """Validate and scan before staging a new submission or changing an existing one."""
    # MIME 白名单 + 扩展名兜底：浏览器对 .md/.tex/.csv/.ipynb 报的
    # content-type 千奇百怪（从 application/octet-stream 到空串都有），
    # 只认 MIME 会把合法作品拒之门外。扩展名命中即放行。
    upload_name = file.filename or "upload"
    upload_ext = os.path.splitext(upload_name)[1].lower()
    mime_ok = file.content_type in _ALLOWED_UPLOAD_MIMES
    ext_ok = upload_ext in set(_ALLOWED_UPLOAD_EXTENSIONS)
    if not (mime_ok or ext_ok):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Unsupported file type: {file.content_type or 'unknown'} "
                f"({upload_ext or 'no extension'}). "
                f"Accepted: {' '.join(_ALLOWED_UPLOAD_EXTENSIONS)}"
            ),
        )

    contents = await file.read(_MAX_UPLOAD_BYTES + 1)
    if not contents:
        raise HTTPException(status_code=400, detail="The selected file is empty")
    if len(contents) > _MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail=(
                f"File exceeds the {_MAX_UPLOAD_BYTES // (1024 * 1024)} MB limit. "
                "Put large datasets or repositories on a hosting service and paste "
                "the link into the submission form instead."
            ),
        )

    await _enforce_upload_quota(db, current_user, len(contents))

    from app.domain.submission.security import scan_upload_or_reject

    scan = await scan_upload_or_reject(
        db,
        contents=contents,
        filename=upload_name,
        actor_id=current_user.id,
        tenant_id=current_user.tenant_id,
        submission_id=submission_id,
        kind="file",
    )
    return contents, scan


@asynccontextmanager
async def _stage_manuscript(
    db: AsyncSession,
    entry: Submission,
    current_user: User,
    file: UploadFile,
    *,
    original_only: bool = False,
    prepared: tuple[bytes, ScanResult] | None = None,
) -> AsyncIterator[tuple[str | None, list[str]]]:
    """Keep new objects only if the caller commits the manuscript and its version."""
    from app.domain.submission.security import scan_fields

    upload_name = file.filename or "upload"
    contents, scan = (
        prepared
        if prepared is not None
        else await prepare_manuscript(db, current_user, file, entry.id)
    )
    for field, value in scan_fields(scan).items():
        setattr(entry, field, value)
    entry.file_scan_attempts = 1

    rel_path = f"{entry.tenant_id}/{entry.id}/{uuid4().hex}{_safe_extension(upload_name)}"
    stored_type = (
        file.content_type or mimetypes.guess_type(upload_name)[0] or "application/octet-stream"
    )
    old_files = {key for key in (entry.file_path, entry.markdown_path) if key}
    if original_only:
        old_files.clear()
    if old_files:
        # A version keeps the exact original, including after a later replacement.
        archived = await db.scalars(
            select(SubmissionVersion.file_path).where(
                SubmissionVersion.submission_id == entry.id,
                SubmissionVersion.file_path.in_(old_files),
            )
        )
        old_files.difference_update(archived)
        if entry.file_path and entry.file_path in old_files:
            old_files.add(needs_docx_storage_key(entry.file_path))
    try:
        await get_storage().save(rel_path, contents, content_type=stored_type)
        entry.file_path = rel_path
        report: tuple[str | None, list[str]] = (None, [])
        if not original_only:
            report = await _convert_uploaded_manuscript(entry, contents, upload_name, rel_path)
        db.add(
            AuditLog(
                tenant_id=entry.tenant_id,
                actor_user_id=current_user.id,
                action="submission.file_upload",
                target_type="submission",
                target_id=str(entry.id),
                payload={"bytes": len(contents), "filename": upload_name},
            )
        )
        yield report
    except BaseException:
        for key in (rel_path, markdown_storage_key(rel_path), needs_docx_storage_key(rel_path)):
            await _try_delete_storage(key)
        raise
    for key in old_files:
        await _try_delete_storage(key)


def _upload_response(
    entry: Submission, version: int, report: tuple[str | None, list[str]]
) -> SubmissionResponse:
    resp = _to_response(entry, {"latest_version": version})
    markdown, warnings = report
    if markdown:
        from app.domain.submission.markdown_clean import analyze_structure

        resp.format_report = FormatReport.model_validate(analyze_structure(markdown))
    if warnings:
        resp.upload_warnings = warnings
    return resp


def _queue_prime_after_upload(
    background_tasks: BackgroundTasks,
    entry: Submission,
    report: tuple[str | None, list[str]],
) -> None:
    """事务提交后排队重建 Word 核心件，上传回执不等排版进程。"""
    markdown = report[0] if report else None
    if not markdown or not entry.markdown_path:
        return
    from app.domain.submission.word_core_jobs import rebuild_submission_word_core

    background_tasks.add_task(
        rebuild_submission_word_core,
        entry.tenant_id,
        entry.id,
        markdown,
        entry.markdown_path,
    )


@router.post("/{submission_id}/files", response_model=SubmissionResponse)
async def upload_submission_file(
    submission_id: int,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SubmissionResponse:
    entry = await _get_or_404(db, submission_id, lock=True)
    if entry.submitted_by != current_user.id:
        raise HTTPException(status_code=403, detail="Only the submitter can upload files")
    if entry.status not in (
        "pending",
        "under_review",
        "major_revision",
        "minor_revision",
        "rework_requested",
    ):
        raise HTTPException(
            status_code=400, detail=f"Cannot upload files in status '{entry.status}'"
        )
    latest = await _latest_snapshot(db, entry)
    version = latest.version if latest else 1
    async with _stage_manuscript(db, entry, current_user, file) as report:
        await db.commit()
    await db.refresh(entry)
    _queue_prime_after_upload(background_tasks, entry, report)
    return _upload_response(entry, version, report)


@router.post("/{submission_id}/resubmit-with-file", response_model=SubmissionResponse)
async def resubmit_with_file(
    submission_id: int,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    note: str | None = Form(None, max_length=5000),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SubmissionResponse:
    from app.interfaces.http.submission.routes import _finish_resubmission, _get_author_revision

    entry = await _get_author_revision(db, submission_id, current_user.id)
    async with _stage_manuscript(db, entry, current_user, file) as report:
        version = await _finish_resubmission(db, entry, current_user.id, note)
    await db.refresh(entry)
    _queue_prime_after_upload(background_tasks, entry, report)
    return _upload_response(entry, version, report)


@router.put("/{submission_id}/versions/{version}/file", response_model=SubmissionResponse)
async def attach_missing_revision_file(
    submission_id: int,
    version: int,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SubmissionResponse:
    """Attach a missing original to the current version without reconverting the author text."""
    entry = await _get_or_404(db, submission_id, lock=True)
    if entry.submitted_by != current_user.id:
        raise HTTPException(status_code=403, detail="Only the submitter can upload files")
    latest = await _latest_snapshot(db, entry)
    # A new online manuscript can enter review before the client attaches
    # the original. Version 1 must already have its own saved text, and the
    # same locking and one-time attachment rules apply as for later revisions.
    if latest is None or latest.version != version or latest.file_path or entry.file_path:
        raise HTTPException(status_code=409, detail="Expected the current missing original")
    if version == 1:
        if (
            entry.status not in ("pending", "under_review")
            or not entry.markdown_path
            or not latest.has_saved_body
        ):
            raise HTTPException(status_code=409, detail="Expected an online first submission")
    elif version < 2 or entry.status not in ("under_review", "resubmitted"):
        raise HTTPException(
            status_code=409,
            detail="Only the missing original of the current revision can be attached",
        )
    async with _stage_manuscript(db, entry, current_user, file, original_only=True):
        attached = await db.scalar(
            update(SubmissionVersion)
            .where(SubmissionVersion.id == latest.id, SubmissionVersion.file_path.is_(None))
            .values(
                file_path=entry.file_path,
                file_scan_status=entry.file_scan_status,
                file_scan_engine=entry.file_scan_engine,
                file_scan_signature=entry.file_scan_signature,
                file_scan_at=entry.file_scan_at,
                file_sha256=entry.file_sha256,
                file_scan_attempts=entry.file_scan_attempts,
            )
            .returning(SubmissionVersion.id)
        )
        if attached is None:
            raise HTTPException(status_code=409, detail="This version already has an original")
        await db.commit()
    await db.refresh(entry)
    return _to_response(entry, {"latest_version": version})


@router.post("/{submission_id}/cover", response_model=SubmissionResponse)
async def upload_submission_cover(
    submission_id: int,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SubmissionResponse:
    """作者上传封面图（替换式）。

    为什么允许作者自选封面：本站是双赛道内容库，荒诞稿的封面往往就是
    作品的一部分（一张梗图胜过一千字摘要）。不给作者这个入口，所有
    文章只能长成同一个样子。

    限制：仅作者本人；仅图片格式；≤5MB。未上传时前端按学科自动分配
    默认封面（covers.json 的精选图库），所以封面永远不为空。
    """
    entry = await _get_or_404(db, submission_id)
    if entry.submitted_by != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the submitter can upload a cover",
        )
    if entry.status in ("accepted", "rejected"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot change cover in status '{entry.status}'",
        )

    mime = (file.content_type or "").lower()
    if mime not in ("image/png", "image/jpeg", "image/webp"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="封面仅支持 PNG / JPEG / WebP",
        )
    contents = await file.read()
    if len(contents) > 5 * 1024 * 1024:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail="封面图不能超过 5MB",
        )
    from app.domain.submission.security import scan_upload_or_reject

    await scan_upload_or_reject(
        db,
        contents=contents,
        filename=file.filename or "cover",
        actor_id=current_user.id,
        tenant_id=entry.tenant_id,
        submission_id=entry.id,
        kind="cover",
    )
    ext = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp"}[mime]
    key = f"{entry.tenant_id}/{entry.id}/cover-{uuid4().hex}{ext}"
    await get_storage().save(key, contents, content_type=mime)

    old = entry.cover_image
    entry.cover_image = key
    await db.commit()
    await db.refresh(entry)
    await _try_delete_storage(old)
    return _to_response(entry)


@router.put("/{submission_id}/cover", response_model=SubmissionResponse)
async def select_submission_cover(
    submission_id: int,
    payload: SubmissionCoverSelection,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SubmissionResponse:
    """作者从站内图库选封面、调整图片不透明度，或清空选择回到学科默认图。

    只允许 ``/covers/<slug>-<1..6>.jpg`` 站内图；上传接口仍走
    ``POST /{id}/cover``。只传 ``opacity`` 时保留当前封面，仅改图片
    不透明度；显式传 ``cover_image: null`` 才会清空。清空后不立即写
    默认图，物化时按学科和资源 id 确定性回填。
    """
    entry = await _get_or_404(db, submission_id)
    if entry.submitted_by != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the submitter can choose a cover",
        )
    if entry.status in ("accepted", "rejected"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot change cover in status '{entry.status}'",
        )

    old = entry.cover_image
    cover_was_provided = "cover_image" in payload.model_fields_set
    if cover_was_provided:
        selected = (payload.cover_image or "").strip()
        if selected and not _LIBRARY_COVER_PATTERN.match(selected):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="封面只能从站内图库选择",
            )
        entry.cover_image = selected or None
    if payload.opacity is not None:
        entry.cover_opacity = round(float(payload.opacity), 2)

    await db.commit()
    await db.refresh(entry)
    if cover_was_provided and old and old != entry.cover_image and not old.startswith("/covers/"):
        await _try_delete_storage(old)
    return _to_response(entry)


async def _serve_stored_original(entry: Any, *, inline: bool = False) -> Response:
    """原样返回作者上传的文件，不做任何重排。

    这是“原件”通道，和规范 Word/PDF 分开：作者上传的 DOCX 带自己的版式、
    批注与修订痕迹，必须按字节保留；不能拿它冒充站内规范稿，也不能让
    双盲互评成员通过这个口拿到身份信息。权限由调用方先行判定。
    """
    if not entry.file_path:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="这篇稿件没有上传原件；规范 Word/PDF 仍可下载",
        )
    storage = get_storage()
    try:
        data = await storage.load(entry.file_path)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="原件已不在存储中；规范 Word/PDF 仍可下载",
        ) from exc
    except Exception as exc:
        import logging

        logging.getLogger(__name__).warning(
            "original_download_failed submission=%s", getattr(entry, "id", "?"), exc_info=True
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="原件暂时取不到，请稍后重试；规范 Word/PDF 仍可下载",
        ) from exc

    suffix = _original_suffix(entry)
    media_type = mimetypes.guess_type(f"original{suffix}")[0] or "application/octet-stream"
    title = re.sub(r'[\r\n"\\/:*?<>|]+', "-", str(getattr(entry, "title", "") or "")).strip()
    filename = f"{title[:60] or f'submission-{entry.id}'}-original{suffix}"
    return Response(
        content=data,
        media_type=media_type,
        headers={"Content-Disposition": _content_disposition(filename, inline=inline)},
    )


async def _generated_download(
    entry: Any,
    output_format: str,
    *,
    anonymized: bool,
    resource: Any = None,
    inline: bool = False,
) -> Response:
    """Build a submission download from its Markdown.

    Default format is Word.  This is also the double-blind path: instead of
    refusing the reviewer because no editor-uploaded anonymized PDF exists, we
    render an anonymized Word/PDF directly from the stored Markdown.
    """
    if not entry.markdown_path:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This submission has no online manuscript to generate a download from",
        )

    storage = get_storage()
    try:
        raw = await storage.load(entry.markdown_path)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Stored manuscript is missing",
        ) from exc

    # Published resources carry the calibrated title/abstract/keywords that the
    # web article and the public /export use.  A submission's own abstract can
    # still be the pre-normalization version (299 is the proof), so prefer the
    # resource metadata whenever the submission has been linked to one.
    canonical_title = getattr(resource, "title", None) or entry.title or ""
    canonical_abstract = (
        getattr(resource, "abstract", None) or getattr(entry, "abstract", None) or ""
    )
    canonical_authors = list(
        getattr(resource, "authors", None) or getattr(entry, "authors", None) or []
    )
    canonical_affiliations = list(
        getattr(resource, "affiliations", None) or getattr(entry, "affiliations", None) or []
    )
    canonical_keywords = list(
        getattr(resource, "keywords", None) or getattr(entry, "keywords", None) or []
    )
    if resource is not None:
        canonical_keywords += list(getattr(resource, "tags", None) or [])

    from app.domain.submission.canonical_export import (
        CanonicalExportError,
        anonymized_markdown,
        base_meta,
        ensure_canonical_export,
        redact_identity_text,
        strip_leading_title,
    )

    md = raw.decode("utf-8", errors="replace")
    md = strip_leading_title(md, canonical_title)
    if anonymized:
        md = anonymized_markdown(md)
        md = redact_identity_text(
            md,
            entry,
            names=canonical_authors,
            affiliations=canonical_affiliations,
        )
    else:
        # Even a non-blind download must not expose contact details.  Do not
        # replace author names here: the canonical Word is the author's own
        # copy and must carry their signature.
        md = mask_contacts(md)

    meta = base_meta(entry, md)
    meta.title = canonical_title or meta.title
    if anonymized:
        meta.authors = ["[互评期间：作者信息已隐藏]"]
        meta.affiliations = []
    else:
        meta.authors = canonical_authors
        meta.affiliations = canonical_affiliations
    if canonical_abstract:
        meta.abstract = (
            redact_identity_text(
                canonical_abstract,
                entry,
                names=canonical_authors,
                affiliations=canonical_affiliations,
            )
            if anonymized
            else canonical_abstract
        )
    if canonical_keywords:
        meta.keywords = canonical_keywords

    try:
        asset = await ensure_canonical_export(
            entry,
            md,
            meta,
            want_pdf=output_format == "pdf",
            variant="anonymized" if anonymized else "canonical",
        )
    except CanonicalExportError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc

    if output_format == "pdf":
        payload = asset.pdf
        media = "application/pdf"
        ext = "pdf"
    else:
        payload = asset.docx
        media = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        ext = "docx"

    if payload is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="PDF 暂时生成不了；Word 核心件是好的，可以先下载 Word",
        )

    # The title goes into RFC 5987 filename*; _content_disposition supplies an
    # ASCII fallback, so Chinese names survive the browser download.
    base = re.sub(r'[\r\n"\\/:*?<>|]+', "-", canonical_title.strip())[:60].strip(" -")
    filename = (
        f"{base or f'submission-{entry.id}'}-{'anonymized' if anonymized else 'manuscript'}.{ext}"
    )

    return Response(
        content=payload,
        media_type=media,
        headers={"Content-Disposition": _content_disposition(filename, inline=inline)},
    )


_DOWNLOAD_TICKET_TTL = 600


def _download_ticket_secret() -> bytes:
    from app.core.config import get_settings

    key = get_settings().secret_key
    raw = key.encode("utf-8") if isinstance(key, str) else key
    # 域分离：从主密钥派生专用票据密钥，避免同一密钥被 JWT/其他 HMAC
    # 协议直接重用（跨协议签名重用是一类经典的密钥管理缺陷）。
    return hmac.new(raw, b"rubbish-download-ticket-v1", hashlib.sha256).digest()


def _make_download_ticket(
    submission_id: int, user_id: int, file_format: str, tenant_id: str
) -> str:
    """短时下载票据：移动端浏览器/下载器带不上 Authorization 头时用。

    票据绑定作品、用户、格式、**租户**和到期时间，不携带用户密码或长期
    token；泄露后最多 10 分钟内可下载同一租户的同一份作品，且不能调用
    其他接口。租户段确保 A 租户的票据拿到 B 租户部署上即使 HMAC 正确也无效。
    """
    expires = int(time.time()) + _DOWNLOAD_TICKET_TTL
    payload = f"{submission_id}:{user_id}:{file_format}:{tenant_id}:{expires}"
    signature = hmac.new(
        _download_ticket_secret(), payload.encode("utf-8"), hashlib.sha256
    ).hexdigest()
    return base64.urlsafe_b64encode(f"{payload}:{signature}".encode()).decode("ascii")


def _verify_download_ticket(
    ticket: str, submission_id: int, file_format: str, tenant_id: str
) -> int | None:
    try:
        decoded = base64.urlsafe_b64decode(ticket.encode("ascii")).decode("utf-8")
        payload, signature = decoded.rsplit(":", 1)
        parts = payload.split(":")
        if len(parts) != 5:
            return None
        ticket_submission, ticket_user, ticket_format, ticket_tenant, expires_s = parts
        expected = hmac.new(
            _download_ticket_secret(), payload.encode("utf-8"), hashlib.sha256
        ).hexdigest()
        if not hmac.compare_digest(signature, expected):
            return None
        if int(ticket_submission) != submission_id or ticket_format != file_format:
            return None
        if not hmac.compare_digest(ticket_tenant, tenant_id):
            return None
        if int(expires_s) < int(time.time()):
            return None
        return int(ticket_user)
    except (ValueError, UnicodeDecodeError):
        return None


async def _can_access_submission_file(
    db: AsyncSession, entry: Any, user_id: int, user: User | None
) -> bool:
    if entry.submitted_by == user_id:
        return True
    if user is not None and await user_has_editor_access(db, user):
        return True
    assignment = (
        (
            await db.execute(
                select(ReviewAssignment).where(
                    ReviewAssignment.submission_id == entry.id,
                    ReviewAssignment.reviewer_id == user_id,
                    ReviewAssignment.status.in_(("pending", "accepted", "completed")),
                )
            )
        )
        .scalars()
        .first()
    )
    return assignment is not None


@router.post("/{submission_id}/download-ticket")
async def create_submission_download_ticket(
    submission_id: int,
    file_format: str = Query(default="pdf", alias="format", pattern="^(docx|pdf|original)$"),
    inline: bool = Query(default=True),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """给移动端换一条短时直链，避免 blob 下载在 iOS/微信里被撤销。"""
    entry = await _get_or_404(db, submission_id)
    if not entry.file_path and not entry.markdown_path:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This submission has no uploaded file or online manuscript",
        )
    if not await _can_access_submission_file(db, entry, current_user.id, current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this submission file",
        )
    if file_format == "original" and not (
        entry.submitted_by == current_user.id or await user_has_editor_access(db, current_user)
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="原件仅作者与编辑部可下载；互评请使用 Word/PDF 匿名稿",
        )
    from app.domain.submission.security import ensure_file_servable

    ensure_file_servable(entry)
    ticket = _make_download_ticket(entry.id, current_user.id, file_format, str(entry.tenant_id))
    if file_format == "original":
        # 原件的扩展名由上传文件决定，票据地址不再拼 .docx/.pdf，避免
        # 把 PDF 原件硬标成 Word。带真实后缀是为了让微信内置浏览器
        # 认出这是文件而不是网页；Content-Disposition 仍是最终文件名。
        suffix = _original_suffix(entry)
        return {
            "url": (
                f"/api/submissions/{entry.id}/files/{entry.id}-original{suffix}"
                f"?format=original&inline={str(inline).lower()}&ticket={ticket}"
            )
        }
    # 路径必须以 .pdf/.docx 结尾：微信内置浏览器按扩展名判断能否
    # 交给文件查看器/下载器；只靠 ?format=pdf 它经常当成网页不处理。
    return {
        "url": (
            f"/api/submissions/{entry.id}/files/{entry.id}.{file_format}"
            f"?inline={str(inline).lower()}&ticket={ticket}"
        )
    }


@router.get("/{submission_id}/files/{filename}")
async def download_submission_file_named(
    submission_id: int,
    filename: str,
    request: Request,
    ticket: str | None = Query(default=None),
    inline: bool = Query(default=False),
    current_user: User | None = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
) -> Response:
    """带扩展名的同一下载口，专供微信识别 .pdf/.docx 文件。"""
    suffix = os.path.splitext(filename)[1].lower()
    is_original = "-original" in os.path.splitext(filename)[0]
    if is_original:
        if suffix not in _ORIGINAL_SUFFIXES:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Unsupported original file suffix",
            )
    elif suffix not in (".pdf", ".docx"):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Unsupported file suffix",
        )
    return await download_submission_file(
        submission_id=submission_id,
        request=request,
        file_format="original" if is_original else suffix[1:],
        ticket=ticket,
        inline=inline,
        current_user=current_user,
        db=db,
    )


@router.get("/{submission_id}/files")
async def download_submission_file(
    submission_id: int,
    request: Request,
    file_format: str = Query(default="docx", alias="format", pattern="^(docx|pdf|md|original)$"),
    ticket: str | None = Query(default=None),
    inline: bool = Query(default=False),
    current_user: User | None = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
) -> Response:
    """下载作品文件。

    这里补上了此前缺失的链路终点：作品此前只能上传、无法取回，
    编辑与被指派的互评成员拿不到作者的 PDF，评审无从谈起。

    可访问方：
    - 作者本人
    - admin / editor
    - 该作品的被指派互评成员（assignment 处于 pending/accepted/completed）

    S3 后端会尽量返回 302 预签名直链（省一次服务端带宽）；本地后端
    与预签名失败时改为服务端流式返回，权限校验始终发生在这里。
    """
    entry = await _get_or_404(db, submission_id)
    if not entry.file_path and not entry.markdown_path:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This submission has no uploaded file or online manuscript",
        )

    actor: User | None
    if current_user is not None:
        actor = current_user
        if not await _can_access_submission_file(db, entry, actor.id, actor):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have access to this submission file",
            )
    elif ticket is not None:
        # 票据绑定租户：跨租户伪造即使 HMAC 正确也拒绝（5 段含 tenant_id）。
        actor_id = (
            _verify_download_ticket(ticket, entry.id, file_format, str(require_tenant_id())) or 0
        )
        if not actor_id:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Download ticket is invalid or expired",
            )
        # 兑换时复核 actor 仍属本租户且活跃，并**重新鉴权**：换发后若被
        # 撤派/撤权/禁用，票据不再放行——票据是短时直链，不是长期授权。
        actor = (
            await db.execute(
                select(User).where(
                    User.id == actor_id,
                    User.tenant_id == entry.tenant_id,
                    User.is_active.is_(True),
                )
            )
        ).scalar_one_or_none()
        if actor is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Download ticket is invalid or expired",
            )
        if not await _can_access_submission_file(db, entry, actor.id, actor):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have access to this submission file",
            )
    else:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
        )

    from app.domain.submission.security import ensure_file_servable

    ensure_file_servable(entry)

    # 作者/编辑持票可取回 Markdown 源文件（互评成员仍走匿名通道）。
    if file_format == "md" and (entry.file_path or entry.markdown_path):
        is_privileged_md = actor is not None and (
            entry.submitted_by == actor.id or await user_has_editor_access(db, actor)
        )
        if is_privileged_md:
            # 作者上传的 .md 原件优先（保留原始换行/字节）；没有原件时
            # 退回规范化后的在线阅读 Markdown。
            path = (
                entry.file_path
                if entry.file_path and str(entry.file_path).lower().endswith(".md")
                else entry.markdown_path
            )
            if not path:
                raise HTTPException(status_code=404, detail="No markdown source")
            data = await get_storage().load(path)
            return Response(
                content=data,
                media_type="text/markdown; charset=utf-8",
                headers={"Content-Disposition": f'attachment; filename="submission-{entry.id}.md"'},
            )

    # 双盲评审：原始上传文件不能交给互评成员。
    #
    # 旧实现要求编辑先上传一条 ``anonymized_file_url``，否则直接 403；线上
    # ``review_mode=double_blind``，但 328/329 都没有匿名稿，于是互评成员连
    # 作品都下载不了，整个评审流程卡死。现在改为**从 Markdown 现场生成**
    # 匿名 Word/PDF：不依赖外部 URL，也不会把原始 PDF 的元数据带出去。
    is_privileged = actor is not None and (
        entry.submitted_by == actor.id or await user_has_editor_access(db, actor)
    )
    needs_anonymized = False
    if not is_privileged:
        # 函数级导入：blinding 模块读取设置，保持与原实现一致的加载时机，
        # 规避潜在的模块环。
        from app.domain.review.blinding import get_review_mode

        mode = await get_review_mode(db, entry.tenant_id)
        needs_anonymized = mode == "double_blind"
        if needs_anonymized and not entry.markdown_path:
            anon_url = (entry.anonymized_file_url or "").strip()
            if anon_url.lower().startswith(("http://", "https://")):
                return RedirectResponse(anon_url, status_code=status.HTTP_302_FOUND)
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=(
                    "Double-blind review is enabled and this submission has no online "
                    "manuscript to anonymize. Ask the author to provide Markdown or the "
                    "editor to upload an anonymized version."
                ),
            )

    if file_format == "original":
        # 原件只给作者、编辑与管理员。互评成员即使有下载权，也只能拿匿名
        # 规范稿；否则双盲会被一份带作者属性的 DOCX/PDF 直接击穿。
        if not is_privileged:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="原件仅作者与编辑部可下载；互评请使用 Word/PDF 匿名稿",
            )
        return await _serve_stored_original(entry, inline=inline)

    # Canonical source of truth is the online Markdown: web article, Word and
    # PDF must render the same text and the same house layout.  Old uploads
    # (Word 2016/WPS PDFs) predate the normalization pass and are kept only as
    # an archival fallback when there is no Markdown at all.
    if not entry.markdown_path and entry.file_path:
        suffix = Path(str(entry.file_path)).suffix.lower().lstrip(".")
        if file_format != suffix:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"这篇稿件只有 .{suffix} 原件，暂时没有可转换的在线正文；"
                    "请先下载原件，或请作者补传可解析的 Word/Markdown"
                ),
            )
    serve_stored = not needs_anonymized and not entry.markdown_path and bool(entry.file_path)
    storage = get_storage()
    if serve_stored and entry.file_path:
        # The DB row can outlive the object on disk (old submissions were
        # converted to Markdown and the source PDF was pruned).  A presigned
        # URL would still be issued for such a missing key, and the PDF button
        # would die at the object store.  Check existence first; when the
        # original is gone, fall back to generating the requested format from
        # Markdown instead of returning 404.
        try:
            stored_exists = await storage.exists(entry.file_path)
        except Exception:
            stored_exists = False
        if not stored_exists:
            if entry.markdown_path:
                return await _generated_download(
                    entry, file_format, anonymized=needs_anonymized, inline=inline
                )
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Stored file is missing",
            )

    if not serve_stored:
        canonical_resource = None
        if getattr(entry, "resource_id", None):
            from app.domain.catalog.models import Resource

            canonical_resource = (
                await db.execute(select(Resource).where(Resource.id == entry.resource_id))
            ).scalar_one_or_none()
        return await _generated_download(
            entry,
            file_format,
            anonymized=needs_anonymized,
            resource=canonical_resource,
            inline=inline,
        )

    file_path = entry.file_path
    if not file_path:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Stored file is missing",
        )
    url = storage.presigned_url(file_path)
    if url:
        # S3 预签名 URL 直接重定向到对象存储；对象存储自身会依据客户端的
        # Range 头返回 206，无需在此追加（追加未签名的 range 参数会让
        # SigV4 签名失效，导致 SignatureDoesNotMatch → 403）。
        return RedirectResponse(url, status_code=status.HTTP_302_FOUND)

    try:
        data = await storage.load(file_path)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Stored file is missing",
        ) from exc

    filename = file_path.rsplit("/", 1)[-1]
    media_type = mimetypes.guess_type(filename)[0] or "application/octet-stream"

    # F9: HTTP Range 支持（本地后端）。解析 Range: bytes=start-end，
    # 返回 206 Partial Content + Content-Range 头。若 Range 非法或缺失，
    # 退回 200 全量流式。
    range_header = request.headers.get("Range")
    if range_header and range_header.startswith("bytes="):
        spec = range_header[len("bytes=") :]
        try:
            if "-" in spec:
                start_s, end_s = spec.split("-", 1)
                if not start_s:
                    # ``bytes=-500`` 是 **suffix-range**：最后 500 字节，
                    # 不是"从 0 到 500"。旧实现按后者处理，返回了前 501 字节
                    # ——语义正好相反，PDF 阅读器拖到末尾时会拿到开头的
                    # 内容，表现为"翻到最后一页画面却跳回封面"。
                    suffix_len = int(end_s) if end_s else 0
                    if suffix_len <= 0:
                        raise ValueError("invalid suffix range")
                    start = max(0, len(data) - suffix_len)
                    end = len(data) - 1
                else:
                    start = int(start_s)
                    end = int(end_s) if end_s else len(data) - 1
            else:
                start = int(spec)
                end = len(data) - 1
            start = max(start, 0)
            end = min(end, len(data) - 1)
            if start > end or start >= len(data):
                raise ValueError("invalid range")
            chunk = data[start : end + 1]
            return Response(
                content=chunk,
                status_code=status.HTTP_206_PARTIAL_CONTENT,
                media_type=media_type,
                headers={
                    "Content-Range": f"bytes {start}-{end}/{len(data)}",
                    "Accept-Ranges": "bytes",
                    "Content-Length": str(len(chunk)),
                    "Content-Disposition": _content_disposition(filename, inline=inline),
                },
            )
        except (ValueError, IndexError):
            # 非法 Range → 退回全量 200（不报错）
            pass

    return StreamingResponse(
        iter((data,)),
        media_type=media_type,
        headers={
            "Content-Disposition": _content_disposition(filename, inline=inline),
            "Accept-Ranges": "bytes",
        },
    )
