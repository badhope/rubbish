"""每篇刊出文章的持久预览资产。

背景：2.0 把原始上传件退役后，Word 下载件一直在请求里实时生成，PDF
只在临时缓存里出现。结果是"文章页能读、后台却拿不出一份稳定的
Word/PDF"，临时缓存被清理后更无法审计。

本模块把规范化 DOCX 与 PDF 写进 storage，并把 key、生成时间、正文指纹
和失败原因落到 ``resources``。发布时自动生成；存量由回填任务补齐；
下载与内联预览优先读持久文件，缺失时再自愈。
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
from dataclasses import dataclass
from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.storage import get_storage
from app.domain.catalog.export_meta import docx_meta_for_resource
from app.domain.catalog.models import Resource
from app.domain.catalog.preview_render import prepare_markdown, render_docx
from app.domain.submission.export_docs import docx_to_pdf
from app.domain.submission.models import Submission
from app.domain.submission.reading import pick_manuscript
from app.domain.submission.security import ensure_file_servable

DOCX_MEDIA = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
PDF_MEDIA = "application/pdf"


@dataclass(slots=True)
class PreviewResult:
    resource_id: int
    docx_path: str | None
    pdf_path: str | None
    docx_bytes: int
    pdf_bytes: int
    source_sha256: str
    cached: bool
    pdf_error: str | None = None


def preview_key(resource: Resource, ext: str) -> str:
    """稳定、可枚举的 storage key；资源删除时按这两个 key 清理。"""
    return f"previews/{resource.tenant_id}/{resource.id}/preview.{ext}"


def source_sha256(md_text: str, resource: Resource) -> str:
    """正文 + 会影响版面的题录字段。只改下载计数不会让预览失效。"""
    meta = docx_meta_for_resource(resource, md_text)
    payload = {
        "md": md_text,
        "title": meta.title,
        "authors": list(meta.authors),
        "affiliations": list(meta.affiliations),
        "abstract": meta.abstract,
        "keywords": list(meta.keywords),
        "doi": meta.doi,
        "site_id": meta.site_id,
        "volume": meta.volume,
        "issue": meta.issue,
        "pages": meta.pages,
        "year": meta.year,
        "track": meta.track,
        "license": meta.license,
        "funding": meta.funding,
        "data_availability": meta.data_availability,
        "coi_statement": meta.coi_statement,
        "author_contributions": meta.author_contributions,
    }
    raw = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _prepared_hash(raw: str, resource: Resource, submission: Submission) -> str:
    return source_sha256(prepare_markdown(raw, resource, submission), resource)


async def _source_markdown(submission: Submission) -> str:
    data = await get_storage().load(submission.markdown_path or "")
    return data.decode("utf-8", errors="replace")


async def _existing_ok(resource: Resource, source_hash: str) -> bool:
    if not resource.preview_docx_path or not resource.preview_pdf_path:
        return False
    if resource.preview_source_sha256 != source_hash:
        return False
    storage = get_storage()
    try:
        docx_ok, pdf_ok = await asyncio.gather(
            storage.exists(resource.preview_docx_path),
            storage.exists(resource.preview_pdf_path),
        )
    except Exception:
        return False
    return bool(docx_ok and pdf_ok)


async def ensure_resource_preview(
    db: AsyncSession,
    resource: Resource,
    *,
    force: bool = False,
) -> PreviewResult:
    """确保资源有一份可用的 DOCX + PDF，并落库路径。

    成功不在这里 commit：发布流程与 HTTP 请求各自控制事务。生成失败会
    写 ``preview_error`` 但不会 raise，调用方仍能返回正文阅读。
    """
    submission = await pick_manuscript(db, resource.id, resource.tenant_id)
    if submission is None:
        raise ValueError("resource has no submission with markdown")
    ensure_file_servable(submission)
    raw_md = await _source_markdown(submission)
    source_hash = await asyncio.to_thread(_prepared_hash, raw_md, resource, submission)

    if not force and await _existing_ok(resource, source_hash):
        # 旧版本生成失败过、后来资产已补齐：缓存命中即清掉历史错误，
        # 否则后台巡检会一直把这篇列为“错误”。
        if resource.preview_error:
            resource.preview_error = None
            await db.flush()
        return PreviewResult(
            resource_id=resource.id,
            docx_path=resource.preview_docx_path,
            pdf_path=resource.preview_pdf_path,
            docx_bytes=0,
            pdf_bytes=0,
            source_sha256=source_hash,
            cached=True,
        )

    storage = get_storage()
    docx_key = preview_key(resource, "docx")
    pdf_key = preview_key(resource, "pdf")
    docx = b""
    try:
        docx, _ = await asyncio.to_thread(render_docx, raw_md, resource, submission)
    except Exception as exc:
        resource.preview_error = f"DOCX 生成失败：{type(exc).__name__}: {exc}"[:500]
        # Previous assets can contain text removed during a revision.
        if resource.preview_source_sha256 != source_hash:
            resource.preview_docx_path = None
            resource.preview_pdf_path = None
            resource.preview_built_at = None
            resource.preview_source_sha256 = None
        return PreviewResult(
            resource_id=resource.id,
            docx_path=resource.preview_docx_path,
            pdf_path=resource.preview_pdf_path,
            docx_bytes=0,
            pdf_bytes=0,
            source_sha256=source_hash,
            cached=False,
            pdf_error=resource.preview_error,
        )

    await storage.save(docx_key, docx, content_type=DOCX_MEDIA)
    resource.preview_docx_path = docx_key

    pdf = b""
    pdf_error: str | None = None
    try:
        pdf = await asyncio.to_thread(docx_to_pdf, docx)
        await storage.save(pdf_key, pdf, content_type=PDF_MEDIA)
        resource.preview_pdf_path = pdf_key
    except Exception as exc:
        pdf_error = f"PDF 生成失败：{type(exc).__name__}: {exc}"[:500]
        # 旧 PDF 若存在也不冒充新版本：清空路径，巡检会列为缺失。
        resource.preview_pdf_path = None

    resource.preview_built_at = datetime.now(UTC)
    resource.preview_source_sha256 = source_hash
    resource.preview_error = pdf_error
    await db.flush()
    return PreviewResult(
        resource_id=resource.id,
        docx_path=docx_key,
        pdf_path=resource.preview_pdf_path,
        docx_bytes=len(docx),
        pdf_bytes=len(pdf),
        source_sha256=source_hash,
        cached=False,
        pdf_error=pdf_error,
    )


async def prepare_direct_preview(tenant_id: UUID, resource_id: int) -> None:
    """Warm a published work after the response. The download path also heals a missed job."""
    from app.core.db import async_session_factory
    from app.core.keyed_lock import keyed_lock
    from app.core.tenant import TENANT_CONTEXT_VAR

    token = TENANT_CONTEXT_VAR.set(tenant_id)
    try:
        # Bound concurrent office processes per worker. Do not keep the author
        # transaction open or queue behind unrelated jobs with a checked-out connection.
        async with keyed_lock("direct-preview", "office"):
            async with async_session_factory() as db:
                resource = await db.scalar(
                    select(Resource)
                    .where(
                        Resource.tenant_id == tenant_id,
                        Resource.id == resource_id,
                        Resource.publication_status == "published",
                    )
                    .with_for_update(skip_locked=True)
                )
                if resource is None:
                    return
                await ensure_resource_preview(db, resource)
                await db.commit()
    except Exception:
        logging.getLogger(__name__).warning(
            "direct_preview_failed resource_id=%s", resource_id, exc_info=True
        )
    finally:
        TENANT_CONTEXT_VAR.reset(token)


async def preview_exists(resource: Resource, ext: str) -> bool:
    key = resource.preview_docx_path if ext == "docx" else resource.preview_pdf_path
    if not key:
        return False
    try:
        return await get_storage().exists(key)
    except Exception:
        return False


async def audit_preview_assets(
    db: AsyncSession,
    *,
    tenant_id: UUID,
    check_stale: bool = False,
    limit: int = 500,
) -> dict[str, object]:
    """后台巡检：缺失、失败、过期三类问题都要能定位到具体文章。"""
    resources = (
        (
            await db.execute(
                select(Resource)
                .where(Resource.tenant_id == tenant_id)
                .order_by(Resource.id.asc())
                .limit(limit)
            )
        )
        .scalars()
        .all()
    )
    rows: list[dict[str, object]] = []
    counts = {
        "total": len(resources),
        "docx_ready": 0,
        "pdf_ready": 0,
        "both_ready": 0,
        "missing_docx": 0,
        "missing_pdf": 0,
        "errors": 0,
        "stale": 0,
        "checked_stale": bool(check_stale),
    }
    storage = get_storage()
    for resource in resources:
        docx_key = resource.preview_docx_path
        pdf_key = resource.preview_pdf_path
        docx_ok = bool(docx_key) and await storage.exists(docx_key)  # type: ignore[arg-type]
        pdf_ok = bool(pdf_key) and await storage.exists(pdf_key)  # type: ignore[arg-type]
        stale = False
        if check_stale:
            submission = await pick_manuscript(db, resource.id, resource.tenant_id)
            if submission is not None:
                try:
                    raw = await _source_markdown(submission)
                    current = await asyncio.to_thread(_prepared_hash, raw, resource, submission)
                    stale = resource.preview_source_sha256 != current
                except Exception:
                    stale = True
        if docx_ok:
            counts["docx_ready"] += 1
        else:
            counts["missing_docx"] += 1
        if pdf_ok:
            counts["pdf_ready"] += 1
        else:
            counts["missing_pdf"] += 1
        if docx_ok and pdf_ok:
            counts["both_ready"] += 1
        if resource.preview_error:
            counts["errors"] += 1
        if stale:
            counts["stale"] += 1
        if not (docx_ok and pdf_ok) or stale or resource.preview_error:
            rows.append(
                {
                    "id": resource.id,
                    "title": resource.title,
                    "docx_ready": docx_ok,
                    "pdf_ready": pdf_ok,
                    "stale": stale,
                    "error": resource.preview_error,
                    "built_at": resource.preview_built_at.isoformat()
                    if resource.preview_built_at
                    else None,
                }
            )
        if len(rows) >= 100:
            # 巡检只用于定位，最多回 100 条；计数仍是全量。
            rows = rows[:100]
    return {"counts": counts, "rows": rows}
