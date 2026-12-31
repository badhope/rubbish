"""Submission API routes — 作者侧（创建 / 查询 / 编辑 / 版本 / 删除 / 重投）。

编辑与互评侧见 routes_editor.py；文件上传下载见 routes_files.py。
本文件末尾通过底部 import 把三个路由文件注册到同一个 router 上
（FastAPI 拆分路由文件的惯例做法，避免循环导入）。
"""

from __future__ import annotations

import difflib
import hashlib
import logging
import mimetypes
from datetime import datetime
from pathlib import Path
from typing import Any, cast
from urllib.parse import quote
from uuid import UUID, uuid4

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    Header,
    HTTPException,
    Query,
    Response,
    status,
)
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.engine import CursorResult
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import (
    get_current_user,
    require_editor,
    require_tenant_id,
    user_has_editor_access,
)
from app.core.db import get_db
from app.core.keyed_lock import keyed_lock
from app.core.lists import normalize_string_list
from app.core.moderation import rejection_detail
from app.core.storage import get_storage
from app.core.time import utcnow
from app.core.tracks import submission_content_track
from app.domain.catalog.author_meta import sync_author_meta
from app.domain.catalog.models import Resource
from app.domain.catalog.visibility import is_public_resource
from app.domain.comments.models import Comment
from app.domain.follows.fanout import notify_publication
from app.domain.gamification.currency import (
    InsufficientCoins,
    charge_published_revision,
)
from app.domain.notifications import services as notifications
from app.domain.submission._helpers import (
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
    _materialize_resource_from_submission,
    _snapshot_submission,
    _try_delete_storage,
)
from app.domain.submission.editor_recipients import (
    editor_recipients as editor_recipients_for_tenant,
)
from app.domain.submission.models import (
    REVIEWING_STATUSES,
    REVISION_STATUSES,
    Submission,
    SubmissionDraft,
    SubmissionVersion,
)
from app.domain.submission.similarity import check_against_site
from app.interfaces.http.submission.responses import _get_or_404, _list_submissions, _to_response
from app.interfaces.http.submission.schemas import (
    MAX_BODY_MARKDOWN_CHARS,
    AuthorResponseUpdate,
    AuthorWorkbenchComment,
    AuthorWorkbenchItem,
    AuthorWorkbenchResponse,
    MessageResponse,
    PublishedRevisionResponse,
    PublishedRevisionUpdate,
    ResubmitRequest,
    ReworkResponseUpdate,
    SubmissionBatchCreate,
    SubmissionBatchItemResult,
    SubmissionBatchResponse,
    SubmissionCreate,
    SubmissionDraftPayload,
    SubmissionDraftResponse,
    SubmissionDraftState,
    SubmissionListResponse,
    SubmissionOverview,
    SubmissionResponse,
    SubmissionUpdate,
    SubmissionVersionListResponse,
    SubmissionVersionResponse,
    WithdrawRequest,
)
from app.models import AuditLog, User

router = APIRouter(prefix="/submissions", tags=["submissions"])
logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# 注册编辑/互评侧与文件侧路由（必须在 GET /{submission_id} 之前 import：
# FastAPI 按注册顺序匹配，静态路径（/pending、/me）必须先于路径参数注册）。
# 此处 router 与常量已就绪，子模块 `from .routes import router` 无循环导入。
# ---------------------------------------------------------------------------
from importlib import import_module as _import_module  # noqa: E402

# 子路由必须在 router 与常量就绪后导入：它们在本模块的 router 上继续
# 追加编辑/互评与文件端点。用 import_module 表达副作用注册，避免被
# 静态检查当成未使用导入删除。
_import_module("app.interfaces.http.submission.routes_editor")
_import_module("app.interfaces.http.submission.routes_files")


class StudioPdfRequest(BaseModel):
    """Studio 排版 PDF 的题录载荷：与网页预览同一套字段。"""

    title: str = ""
    authors: list[str] = Field(default_factory=list)
    affiliations: str | None = None
    abstract: str = ""
    keywords: list[str] = Field(default_factory=list)
    body: str = ""
    doi: str | None = None
    funding: str | None = None
    clc: str | None = None
    license: str | None = None
    track: str = "paper"


@router.post("/studio-pdf")
async def studio_pdf(
    payload: StudioPdfRequest,
    current_user: User = Depends(get_current_user),
) -> Response:
    """按 Studio 预览的题录顺序直接出 A4 PDF（不走 docx→LibreOffice）。"""
    from starlette.concurrency import run_in_threadpool

    from app.domain.submission.studio_pdf import render_studio_pdf

    if len(payload.body) > 300_000:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail="正文过长，无法生成排版 PDF",
        )
    meta = {
        "title": payload.title,
        "authors": payload.authors,
        "affiliations": payload.affiliations or "",
        "abstract": payload.abstract,
        "keywords": payload.keywords,
        "doi": payload.doi,
        "funding": payload.funding,
        "clc": payload.clc,
        "license": payload.license,
        "track": payload.track,
    }
    pdf = await run_in_threadpool(render_studio_pdf, meta, payload.body)
    filename = quote(f"{(payload.title or 'paper')[:40]}-排版.pdf")
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{filename}"},
    )


DRAFT_TTL_DAYS = 90


def _draft_state(draft: SubmissionDraft | None) -> SubmissionDraftState:
    if draft is None:
        return SubmissionDraftState(draft=None)
    from datetime import timedelta

    updated = draft.updated_at
    if updated.tzinfo is None:
        updated = updated.replace(tzinfo=utcnow().tzinfo)
    deadline = updated + timedelta(days=DRAFT_TTL_DAYS)
    left = (deadline - utcnow()).days
    return SubmissionDraftState(
        draft=SubmissionDraftResponse.model_validate(draft),
        days_left=max(left, 0),
        expired=left < 0,
        needs_renew=left <= 15,
    )


@router.post("/draft/refresh", response_model=SubmissionDraftState)
async def refresh_submission_draft(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SubmissionDraftState:
    """续存草稿：把 90 天到期时钟重置为今天。"""
    draft = (
        await db.execute(select(SubmissionDraft).where(SubmissionDraft.user_id == current_user.id))
    ).scalar_one_or_none()
    if draft is None:
        raise HTTPException(status_code=404, detail="没有可续存的草稿")
    draft.updated_at = utcnow()
    await db.commit()
    await db.refresh(draft)
    return _draft_state(draft)


@router.get("/draft", response_model=SubmissionDraftState)
async def get_submission_draft(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SubmissionDraftState:
    """作者当前的向导草稿；没有则返回 ``draft: null``，不 404。"""
    draft = (
        await db.execute(select(SubmissionDraft).where(SubmissionDraft.user_id == current_user.id))
    ).scalar_one_or_none()
    if draft is not None and draft.body and "data:image/" in draft.body:
        # 旧草稿可能缓存了导入转换给出的 data URI；恢复编辑前落成短地址。
        from app.domain.submission.import_images import externalize_embedded_images

        draft.body = await externalize_embedded_images(draft.body)
        await db.commit()
        await db.refresh(draft)
    return _draft_state(draft)


@router.put("/draft", response_model=SubmissionDraftState)
async def save_submission_draft(
    body: SubmissionDraftPayload,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SubmissionDraftState:
    """覆盖保存草稿（同一作者只保留一份，不产生版本噪音）。"""
    draft_body = body.body
    if draft_body and "data:image/" in draft_body:
        from app.domain.submission.import_images import externalize_embedded_images

        draft_body = await externalize_embedded_images(draft_body)
    draft = (
        await db.execute(select(SubmissionDraft).where(SubmissionDraft.user_id == current_user.id))
    ).scalar_one_or_none()
    if draft is None:
        draft = SubmissionDraft(
            tenant_id=current_user.tenant_id,
            user_id=current_user.id,
            payload=body.payload,
            body=draft_body,
        )
        db.add(draft)
    else:
        draft.payload = body.payload
        draft.body = draft_body
        draft.updated_at = utcnow()
    await db.commit()
    await db.refresh(draft)
    return _draft_state(draft)


@router.delete("/draft", response_model=MessageResponse)
async def delete_submission_draft(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    """删除草稿；幂等，没有草稿也返回成功。"""
    draft = (
        await db.execute(select(SubmissionDraft).where(SubmissionDraft.user_id == current_user.id))
    ).scalar_one_or_none()
    if draft is not None:
        await db.delete(draft)
        await db.commit()
    return MessageResponse(message="draft deleted")


async def _create_submission_record(
    db: AsyncSession,
    current_user: User,
    body: SubmissionCreate,
    *,
    body_markdown: str | None = None,
    snapshot: bool = True,
) -> Submission:
    """Validate and stage one submission; caller owns the transaction.

    Kept separate from the HTTP endpoint so the batch route can wrap each
    row in its own savepoint: one bad import must not roll back the rows
    that already passed moderation and similarity checks.
    """
    from app.api.levels import CURRENT_RULES_VERSION

    if current_user.rules_ack_version != CURRENT_RULES_VERSION:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "rules_ack_required",
                "version": CURRENT_RULES_VERSION,
                "message": "发布前请先阅读并确认《SI6 写作与发布规范》。",
            },
        )
    blocked = rejection_detail(f"{body.title}\n{body.abstract}")
    if blocked is not None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=blocked)
    similarity_score, similarity_matches = await check_against_site(
        db,
        current_user.tenant_id,
        title=body.title,
        abstract=body.abstract,
    )
    submission = Submission(
        tenant_id=current_user.tenant_id,
        submitted_by=current_user.id,
        status="pending",
        title=body.title,
        type=body.type,
        content_track=submission_content_track(body.type),
        track=body.track,
        authors=body.authors,
        author_affiliations=body.author_affiliations,
        year=body.year,
        venue=body.venue,
        discipline=body.discipline,
        subdiscipline=body.subdiscipline,
        article_section=body.article_section,
        issue_part=body.issue_part,
        keywords=body.keywords,
        jel_codes=body.jel_codes,
        clc_code=((body.clc_code or "").strip().upper()[:20] or None),
        tags=body.tags,
        abstract=body.abstract,
        preview=body.preview,
        download_url=str(body.download_url) if body.download_url else None,
        external_url=str(body.external_url) if body.external_url else None,
        doi=body.doi,
        corresponding_author_email=body.corresponding_author_email,
        license=body.license,
        author_contributions=body.author_contributions,
        funding=body.funding,
        coi_statement=body.coi_statement,
        data_availability=body.data_availability,
        publish_at=body.publish_at,
        similarity_score=similarity_score,
        similarity_matches=similarity_matches,
    )
    db.add(submission)
    await db.flush()  # 拿到 submission.id 供 v1 快照引用
    # AI/MCP 可以直接提交在线正文。正文必须在 v1 快照之前落盘，否则
    # “最初提交的正文”会从版本历史里消失，后续 diff 也失去了起点。
    if body_markdown:
        from uuid import uuid4

        rel_path = f"{submission.tenant_id}/{submission.id}/{uuid4().hex}.md"
        await get_storage().save(
            rel_path,
            body_markdown.encode("utf-8"),
            content_type="text/markdown",
        )
        submission.markdown_path = rel_path
    # v1 快照：保证「最初提交了什么」永远可查（版本历史从创建开始）
    if snapshot:
        await _snapshot_submission(db, submission, created_by=current_user.id)
    from app.domain.gamification import service as gamification

    await gamification.award(
        db, current_user, "submission.create", ref_type="submission", ref_id=str(submission.id)
    )
    return submission


def _batch_error(exc: HTTPException) -> tuple[str, str | None]:
    """Turn an HTTPException detail into a safe, user-readable batch result."""
    detail = exc.detail
    if isinstance(detail, dict):
        message = detail.get("message") or detail.get("detail") or "提交失败"
        code = detail.get("code")
        return str(message), str(code) if code else None
    return str(detail or "提交失败"), None


@router.post(
    "",
    response_model=SubmissionResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_submission(
    body: SubmissionCreate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    idempotency_key: UUID | None = Header(None, alias="Idempotency-Key"),
) -> SubmissionResponse:
    """Create a submission. Retrying the same author request must not publish or award XP twice."""
    if idempotency_key is None:
        return await _submit_once(body, current_user, db, background_tasks)

    # Same serialization as the MCP author tools on PostgreSQL. The local lock
    # also covers single-process SQLite, where FOR UPDATE is a no-op.
    tenant_id, author_id = current_user.tenant_id, current_user.id
    prefix = f"w:{idempotency_key.hex}:"
    fingerprint = hashlib.sha256(body.model_dump_json().encode("utf-8")).hexdigest()
    client_ref = prefix + fingerprint  # 99 chars, within the existing 100-char column.
    async with keyed_lock("web-submission", (tenant_id, author_id, idempotency_key)):
        await db.execute(
            select(User.id)
            .where(User.tenant_id == tenant_id, User.id == author_id)
            .with_for_update()
        )
        previous = await db.scalar(
            select(Submission).where(
                Submission.tenant_id == tenant_id,
                Submission.submitted_by == author_id,
                Submission.source == "web",
                Submission.client_ref.startswith(prefix),
            )
        )
        if previous is not None:
            if previous.client_ref != client_ref:
                raise HTTPException(409, "本次提交已处理，内容有变化，请先在「我的创作」核对原稿。")
            result = _to_response(previous)
            result.xp_awarded = 0
            return result
        return await _submit_once(body, current_user, db, background_tasks, client_ref)


async def _submit_once(
    body: SubmissionCreate,
    current_user: User,
    db: AsyncSession,
    background_tasks: BackgroundTasks,
    client_ref: str | None = None,
) -> SubmissionResponse:
    """Submit a record for editor review.

    发布零等级门槛：注册登录即可投（只要确认当版规范）。
    唯一前置是确认当版《写作与发布规范》（rules_ack_version，见下）——这是
    合规动作而非等级门槛；确认动作在个人中心 / gamification/onboarding/author，
    同时授予作者引导积分。
    """
    if body.publish_intent == "direct" and submission_content_track(body.type) != "essay":
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={
                "code": "review_required",
                "message": "研究长文、著作与数据集需要提交评审；自由创作（随笔、教程、评论等）可以直接发布。",
            },
        )

    previous_xp = current_user.xp
    created_markdown = body.body_markdown
    if created_markdown and "data:image/" in created_markdown:
        from app.domain.submission.import_images import externalize_embedded_images

        created_markdown = await externalize_embedded_images(created_markdown)
    submission = await _create_submission_record(
        db,
        current_user,
        body,
        body_markdown=created_markdown,
    )
    submission.client_ref = client_ref
    if body.publish_intent == "direct":
        now = utcnow()
        # 自由创作轨不走同行评审，但保留完整审计轨迹，并复用同一套物化路径：
        # Resource 仍是唯一公开作品本体，搜索、封面、通知与导出不会分叉。
        submission.review_waived_at = now
        submission.review_waived_by = current_user.id
        submission.review_waive_reason = "自由创作轨作者直接发布"
        submission.triaged_at = now
        submission.triaged_by = current_user.id
        submission.triage_status = "passed"
        submission.status = "accepted"
        submission.reviewed_at = now
        # Publish the text and audit record atomically. Conversion can take up
        # to 90 seconds and must not delay a successful publication receipt.
        resource = await _materialize_resource_from_submission(
            db, submission, prepare_preview=False
        )
        submission.resource_id = resource.id
        try:
            if await is_public_resource(db, resource, submission.tenant_id, now):
                await notify_publication(
                    db,
                    tenant_id=submission.tenant_id,
                    resources=[resource],
                    notify_authors=True,
                    event_type="published",
                )
                submission.publish_notified_at = now
        except Exception:
            logger.warning(
                "direct_publish_notify_failed submission_id=%s",
                submission.id,
                exc_info=True,
            )
    xp_awarded = current_user.xp - previous_xp
    await db.commit()
    await db.refresh(submission)
    if created_markdown and submission.markdown_path:
        # Word 核心件与 PDF 转换留给响应后的后台任务；投稿回执只等正文
        # 原文落库和审计/派单记录提交，不再被排版进程拖到客户端超时。
        from app.domain.submission.word_core_jobs import rebuild_submission_word_core

        background_tasks.add_task(
            rebuild_submission_word_core,
            submission.tenant_id,
            submission.id,
            created_markdown,
            submission.markdown_path,
        )
    if body.publish_intent != "direct":
        # 通过评审轨的作品按当前规则自动派给合格且无冲突的审稿人。
        # 派单失败不推翻已经落库的投稿，退回编辑
        # 工作台手动分配。
        from app.application.review_auto_dispatch import auto_assign_all_reviewers

        try:
            dispatched = await auto_assign_all_reviewers(db, submission)
            await db.refresh(submission)
            logger.info(
                "submission_auto_dispatched submission_id=%s created=%s",
                submission.id,
                dispatched.get("created_count", 0),
            )
        except Exception:
            logger.exception("submission_auto_dispatch_failed submission_id=%s", submission.id)
            await db.rollback()
            await db.refresh(submission)
    if body.publish_intent == "direct" and submission.resource_id and submission.markdown_path:
        from app.domain.catalog.preview_assets import prepare_direct_preview

        background_tasks.add_task(
            prepare_direct_preview, submission.tenant_id, submission.resource_id
        )
    result = _to_response(submission)
    result.xp_awarded = xp_awarded
    # Release the read transaction opened by refresh before running any
    # post-response work, even on versions with request-scoped DB dependencies.
    if db.in_transaction():
        await db.commit()
    return result


@router.post("/batch", response_model=SubmissionBatchResponse)
async def create_submissions_batch(
    payload: SubmissionBatchCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SubmissionBatchResponse:
    """Create up to 50 author submissions in one request.

    Each row gets its own savepoint and its own moderation / similarity
    checks.  Successes are committed together; a failed row is reported by
    index without hiding or rolling back the rows around it.  This is the
    same write path as ``POST /submissions`` — imports still enter the
    normal editor review queue, never straight into the public catalog.
    """
    from app.api.levels import CURRENT_RULES_VERSION

    if current_user.rules_ack_version != CURRENT_RULES_VERSION:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "rules_ack_required",
                "version": CURRENT_RULES_VERSION,
                "message": "发布前请先阅读并确认《SI6 写作与发布规范》。",
            },
        )

    results: list[SubmissionBatchItemResult] = []
    created_count = 0
    for index, item in enumerate(payload.items):
        try:
            async with db.begin_nested():
                submission = await _create_submission_record(db, current_user, item)
            created_count += 1
            results.append(
                SubmissionBatchItemResult(
                    index=index,
                    title=item.title[:200],
                    status="created",
                    submission_id=submission.id,
                )
            )
        except HTTPException as exc:
            message, code = _batch_error(exc)
            results.append(
                SubmissionBatchItemResult(
                    index=index,
                    title=item.title[:200],
                    status="failed",
                    error=message,
                    code=code,
                )
            )
        except Exception:  # one bad row must not fail the batch
            logger.exception("Batch submission item failed", extra={"batch_index": index})
            results.append(
                SubmissionBatchItemResult(
                    index=index,
                    title=item.title[:200],
                    status="failed",
                    error="服务器未能保存该条，请稍后重试",
                    code="internal_error",
                )
            )
    await db.commit()
    return SubmissionBatchResponse(
        created_count=created_count,
        failed_count=len(results) - created_count,
        results=results,
    )


@router.get("/me", response_model=SubmissionListResponse)
async def list_my_submissions(
    status_filter: str = Query(
        default=None,
        alias="status",
        pattern=r"^(reviewing|needs_revision|pending|under_review|major_revision|minor_revision|resubmitted|rework_requested|accepted|rejected|withdrawn)$",
    ),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SubmissionListResponse:
    """List the current user's own submissions."""
    query = select(Submission).where(
        Submission.submitted_by == current_user.id,
        Submission.tenant_id == current_user.tenant_id,
    )
    if status_filter == "reviewing":
        query = query.where(Submission.status.in_(REVIEWING_STATUSES))
    elif status_filter == "needs_revision":
        query = query.where(Submission.status.in_(REVISION_STATUSES))
    elif status_filter is not None:
        query = query.where(Submission.status == status_filter)
    return await _list_submissions(db, query, page, page_size)


_AUTHOR_ACTION_LABELS = {
    "major_revision": "按互评意见做大改",
    "minor_revision": "按意见做小改",
    "rework_requested": "按退回要求修改并重交",
}


def _author_is_overdue(due_at: datetime | None) -> bool:
    if due_at is None:
        return False
    now = utcnow()
    if due_at.tzinfo is None:
        due_at = due_at.replace(tzinfo=now.tzinfo)
    return due_at < now


@router.get("/me/workbench", response_model=AuthorWorkbenchResponse)
async def my_workbench(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AuthorWorkbenchResponse:
    """作者自己的工作台：只列需要动手的稿件和未回应的留言。

    不是编辑队列的复制品。普通作者打开工作台时，最想知道「哪篇要我改、
    哪条留言要我回」；已公开、审核中的稿子只给计数，不制造待办。
    """
    tenant_id = require_tenant_id()
    status_rows = (
        await db.execute(
            select(Submission.status, func.count(Submission.id))
            .where(
                Submission.tenant_id == tenant_id,
                Submission.submitted_by == current_user.id,
            )
            .group_by(Submission.status)
        )
    ).all()
    counts: dict[str, int] = {}
    for code, count in status_rows:
        counts[str(code)] = int(count)
    total = sum(counts.values())
    revision_count = sum(counts.get(code, 0) for code in REVISION_STATUSES)
    counts["total"] = total
    counts["revision"] = revision_count

    action_rows = (
        (
            await db.execute(
                select(Submission)
                .where(
                    Submission.tenant_id == tenant_id,
                    Submission.submitted_by == current_user.id,
                    Submission.status.in_(REVISION_STATUSES),
                )
                .order_by(Submission.updated_at.desc(), Submission.id.desc())
                .limit(8)
            )
        )
        .scalars()
        .all()
    )
    needs_action = [
        AuthorWorkbenchItem(
            submission_id=row.id,
            resource_id=row.resource_id,
            title=row.title,
            status=row.status,
            action_label=_AUTHOR_ACTION_LABELS.get(row.status, "修改并重交"),
            updated_at=row.updated_at,
            due_at=row.rework_due_at,
            overdue=_author_is_overdue(row.rework_due_at),
        )
        for row in action_rows
    ]

    owned_resource_ids = select(Resource.id).where(
        Resource.tenant_id == tenant_id,
        Resource.owner_id == current_user.id,
    )
    comment_filter = (
        Comment.tenant_id == tenant_id,
        Comment.resource_id.in_(owned_resource_ids),
        Comment.user_id != current_user.id,
        Comment.author_response.is_(None),
        Comment.status != "rejected",
    )
    unanswered_comment_count = int(
        (await db.execute(select(func.count(Comment.id)).where(*comment_filter))).scalar_one() or 0
    )
    comment_rows = (
        await db.execute(
            select(
                Comment.id,
                Comment.resource_id,
                Resource.title,
                Comment.body,
                Comment.kind,
                Comment.created_at,
            )
            .join(Resource, Resource.id == Comment.resource_id)
            .where(*comment_filter)
            .order_by(Comment.created_at.desc(), Comment.id.desc())
            .limit(5)
        )
    ).all()
    unanswered_comments = [
        AuthorWorkbenchComment(
            comment_id=comment_id,
            resource_id=resource_id,
            resource_title=title,
            body_excerpt=" ".join((body or "").split())[:120],
            kind=kind or "note",
            created_at=created_at,
        )
        for comment_id, resource_id, title, body, kind, created_at in comment_rows
    ]

    return AuthorWorkbenchResponse(
        counts=counts,
        needs_action_count=revision_count,
        needs_action=needs_action,
        unanswered_comment_count=unanswered_comment_count,
        unanswered_comments=unanswered_comments,
    )


@router.get("/overview", response_model=SubmissionOverview)
async def submission_overview(
    _: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> SubmissionOverview:
    """Return submission-record and unique-work counts for the content desk."""
    tenant_id = require_tenant_id()
    status_rows = (
        await db.execute(
            select(Submission.status, func.count(Submission.id))
            .where(Submission.tenant_id == tenant_id)
            .group_by(Submission.status)
        )
    ).all()
    status_counts = {str(code): int(count) for code, count in status_rows}
    total = sum(status_counts.values())

    accepted_count = status_counts.get("accepted", 0)
    accepted_resources = int(
        (
            await db.execute(
                select(func.count(func.distinct(Submission.resource_id))).where(
                    Submission.tenant_id == tenant_id,
                    Submission.status.in_(("accepted",)),
                    Submission.resource_id.is_not(None),
                )
            )
        ).scalar_one()
        or 0
    )
    resource_total = int(
        (
            await db.execute(
                select(func.count(func.distinct(Submission.resource_id))).where(
                    Submission.tenant_id == tenant_id,
                    Submission.resource_id.is_not(None),
                )
            )
        ).scalar_one()
        or 0
    )
    resource_status_rows = (
        await db.execute(
            select(Resource.publication_status, func.count(func.distinct(Submission.resource_id)))
            .join(Resource, Resource.id == Submission.resource_id)
            .where(
                Submission.tenant_id == tenant_id,
                Submission.resource_id.is_not(None),
            )
            .group_by(Resource.publication_status)
        )
    ).all()
    resource_status = {str(code): int(count) for code, count in resource_status_rows}

    # 返修稿数量必须和 revision 队列同一套条件：版本 v2+，且当前仍在
    # under_review / resubmitted。不能只看 status，否则首次互评会被算进去。
    revision_count = int(
        (
            await db.execute(
                select(func.count(Submission.id)).where(
                    Submission.tenant_id == tenant_id,
                    Submission.status.in_(("under_review", "resubmitted")),
                    Submission.id.in_(
                        select(SubmissionVersion.submission_id).where(
                            SubmissionVersion.tenant_id == tenant_id,
                            SubmissionVersion.version > 1,
                        )
                    ),
                )
            )
        ).scalar_one()
        or 0
    )

    return SubmissionOverview(
        total=total,
        status_counts=status_counts,
        resource_total=resource_total,
        accepted_resources=accepted_resources,
        published=resource_status.get("published", 0),
        draft=resource_status.get("draft", 0),
        duplicate_accepted=max(accepted_count - accepted_resources, 0),
        revision_count=revision_count,
    )


@router.get("/{submission_id}", response_model=SubmissionResponse)
async def get_submission(
    submission_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SubmissionResponse:
    """View a submission. Owner sees their own; admin or editor sees any."""
    entry = await _get_or_404(db, submission_id)
    if (
        entry.submitted_by != current_user.id
        and not current_user.is_admin
        and not await user_has_editor_access(db, current_user)
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied",
        )
    # 详情也必须带最大版本号。内容台列表/看板靠它识别 v2+ 返修稿；
    # 此前详情走默认 latest_version=1，导致看板打开决定弹层后看不到
    # “直接录用”开关，后端能力被前端误判成首次投稿。
    latest_version = int(
        (
            await db.execute(
                select(func.max(SubmissionVersion.version)).where(
                    SubmissionVersion.submission_id == entry.id,
                    SubmissionVersion.tenant_id == entry.tenant_id,
                )
            )
        ).scalar_one()
        or 1
    )
    response = _to_response(entry, {"latest_version": latest_version})
    # 历史原件的 file_path 可能还在，但对象已被 2.0 清理；详情页是作者
    # 真正会点“下载原件”的地方，这里以存储实际存在为准，避免死按钮。
    if response.has_original and entry.file_path:
        try:
            response.has_original = await get_storage().exists(entry.file_path)
        except Exception:
            response.has_original = False
    if entry.resource_id is not None:
        # 发布状态随详情下发：前端据此区分「已发表」与「发布前预览」。
        from app.domain.catalog.models import Resource

        response.resource_publication_status = (
            await db.execute(
                select(Resource.publication_status).where(
                    Resource.id == entry.resource_id,
                    Resource.tenant_id == entry.tenant_id,
                )
            )
        ).scalar_one_or_none()
    return response


@router.patch("/{submission_id}", response_model=SubmissionResponse)
async def update_submission(
    submission_id: int,
    body: SubmissionUpdate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SubmissionResponse:
    """作者修改自己的作品内容（补齐修回链路的缺口）。

    此前 major/minor revision 后作者只能翻状态「重投」，却改不了
    任何内容 —— 修回等于空转。此端点让作者在以下状态可编辑：

    - ``pending``：还没进入评审，随便改；
    - ``major_revision`` / ``minor_revision``：按互评意见修改，
      改完再点重投（重投时快照为新版本）。

    under_review 不可编辑：互评成员正在看的稿子不能被作者悄悄换掉。
    终态（accepted/rejected/withdrawn）不可编辑。
    """
    entry = await _get_or_404(db, submission_id)
    is_owner = entry.submitted_by == current_user.id
    is_staff = bool(current_user.is_admin) or await user_has_editor_access(db, current_user)
    if not is_owner and not is_staff:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the submitter or editorial staff can edit the submission",
        )
    if is_staff and not is_owner:
        # 编辑部可以介入任意未刊出的稿件（评审中/待修回/已退稿/已撤回都行），
        # 已刊出的文章统一走公开修订端点，避免绕过公开目录同步与审计。
        if entry.status == "accepted":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Accepted works must be edited through the published revision endpoint",
            )
    elif entry.status not in ("pending", "major_revision", "minor_revision", "rework_requested"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot edit submission in status '{entry.status}'",
        )
    updates = body.model_dump(exclude_unset=True)
    body_markdown = updates.pop("body_markdown", None)
    if body_markdown and "data:image/" in body_markdown:
        from app.domain.submission.import_images import externalize_embedded_images

        body_markdown = await externalize_embedded_images(body_markdown)
    if not updates and body_markdown is None:
        return _to_response(entry)
    if body_markdown is not None and not body_markdown.strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="正文不能为空",
        )
    if updates.get("type") and (updates["type"] != entry.type or entry.content_track is None):
        entry.content_track = submission_content_track(updates["type"])
    for field, value in updates.items():
        # AnyHttpUrl 落库前转 str，与 create 端点行为一致
        if field in ("download_url", "external_url") and value is not None:
            value = str(value)
        if field == "clc_code":
            value = (str(value) if value is not None else "").strip().upper()[:20] or None
        setattr(entry, field, value)
    # 标题/摘要/正文变了，敏感词与站内相似度都必须重算；否则详情页会继续
    # 展示旧分，编辑入口就等于绕过了发布时的风控。
    if "title" in updates or "abstract" in updates or body_markdown is not None:
        blocked = rejection_detail(f"{entry.title}\n{entry.abstract or ''}\n{body_markdown or ''}")
        if blocked is not None:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=blocked)
        score, matches = await check_against_site(
            db,
            entry.tenant_id,
            title=entry.title,
            abstract=entry.abstract or "",
            exclude_submission_id=entry.id,
        )
        entry.similarity_score = score
        entry.similarity_matches = matches
    old_md = entry.markdown_path
    if body_markdown is not None:
        from uuid import uuid4

        from app.core.storage import get_storage

        rel_path = f"{entry.tenant_id}/{entry.id}/{uuid4().hex}.md"
        await get_storage().save(
            rel_path, body_markdown.encode("utf-8"), content_type="text/markdown"
        )
        entry.markdown_path = rel_path
    if is_staff and not is_owner:
        db.add(
            AuditLog(
                tenant_id=entry.tenant_id,
                actor_user_id=current_user.id,
                action="submission.staff_edit",
                target_type="submission",
                target_id=str(entry.id),
                payload={
                    "status": entry.status,
                    "fields": sorted(updates.keys())
                    + (["body_markdown"] if body_markdown is not None else []),
                    "submitter_id": entry.submitted_by,
                },
            )
        )
    await db.commit()
    await db.refresh(entry)
    if body_markdown is not None:
        if old_md and old_md != entry.markdown_path:
            await _try_delete_storage(old_md)
        # 与 PUT /submissions/{id}/markdown 同一条链路：正文一改，Word 核心件
        # 在响应后重建；原文已经落盘，读取端先看原文，核心件完成后再切过去。
        from app.domain.submission.word_core_jobs import rebuild_submission_word_core

        if entry.markdown_path:
            background_tasks.add_task(
                rebuild_submission_word_core,
                entry.tenant_id,
                entry.id,
                body_markdown,
                entry.markdown_path,
            )
    return _to_response(entry)


@router.put(
    "/{submission_id}/published-revision",
    response_model=PublishedRevisionResponse,
)
async def revise_published_submission(
    submission_id: int,
    body: PublishedRevisionUpdate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PublishedRevisionResponse:
    """作者修订已经公开的文章，按次扣积分并同步公开目录。

    这条端点和 ``PATCH /submissions/{id}`` 分开，是为了把「刊前修改」与
    「公开后修订」两件事分清：后者会立即改变读者看到的页面，必须同时
    更新 submission、Resource 与正文，并在同一个事务里扣费。任何一步
    失败都整体回滚，不出现“扣了积分但文章没改”的半成品。
    """
    entry = await _get_or_404(db, submission_id)
    is_owner = entry.submitted_by == current_user.id
    is_staff = bool(current_user.is_admin) or await user_has_editor_access(db, current_user)
    if not is_owner and not is_staff:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the submitter or editorial staff can revise this published work",
        )
    if entry.status != "accepted" or entry.resource_id is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only accepted and published works can be revised here",
        )
    resource = (
        await db.execute(
            select(Resource).where(
                Resource.id == entry.resource_id,
                Resource.tenant_id == entry.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if resource is None or resource.publication_status != "published":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This work is not published yet",
        )

    title = body.title.strip()
    abstract = body.abstract.strip()
    authors = [name.strip() for name in body.authors if name and name.strip()]
    if not authors:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="At least one author is required",
        )
    preview = body.preview.strip() or abstract[:500]
    discipline = body.discipline.strip()
    subdiscipline = (body.subdiscipline or "").strip() or None
    venue = (body.venue or "").strip() or None
    tags = (
        normalize_string_list(body.tags, max_items=50)
        or normalize_string_list([discipline, subdiscipline], max_items=50)
        or []
    )
    keywords = normalize_string_list(body.keywords, max_items=50) or []
    body_markdown = body.body_markdown.strip()
    if not body_markdown:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Body cannot be empty",
        )
    if "data:image/" in body_markdown:
        from app.domain.submission.import_images import externalize_embedded_images

        body_markdown = await externalize_embedded_images(body_markdown)

    blocked = rejection_detail(f"{title}\n{abstract}\n{body_markdown}")
    if blocked is not None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=blocked)
    score, matches = await check_against_site(
        db,
        entry.tenant_id,
        title=title,
        abstract=abstract,
        exclude_submission_id=entry.id,
        exclude_resource_id=resource.id,
    )

    staff_override = bool(is_staff and not is_owner)
    if staff_override:
        # 编辑部/管理员介入已发表文章：不扣作者积分，也不动作者钱包。
        charged = {"cost": 0, "balance": int(current_user.coin_balance or 0)}
    else:
        try:
            charged = await charge_published_revision(
                db,
                current_user,
                submission_id=entry.id,
                note=(body.change_note or "").strip() or None,
            )
        except InsufficientCoins as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "code": "insufficient_coins",
                    "message": str(exc),
                    "balance": exc.balance,
                    "cost": exc.cost,
                },
            ) from exc

    from app.core.storage import get_storage

    rel_path = f"{entry.tenant_id}/{entry.id}/{uuid4().hex}.md"
    old_md = entry.markdown_path
    before_title = entry.title
    before_authors = list(entry.authors or [])
    saved = False
    try:
        await get_storage().save(
            rel_path, body_markdown.encode("utf-8"), content_type="text/markdown"
        )
        saved = True

        entry.title = title
        entry.authors = authors
        entry.year = body.year
        entry.venue = venue
        entry.discipline = discipline
        entry.subdiscipline = subdiscipline
        entry.keywords = keywords
        entry.tags = tags
        entry.abstract = abstract
        entry.preview = preview
        entry.license = (body.license or "").strip() or None
        entry.author_contributions = (body.author_contributions or "").strip() or None
        entry.funding = (body.funding or "").strip() or None
        entry.coi_statement = (body.coi_statement or "").strip() or None
        entry.data_availability = (body.data_availability or "").strip() or None
        entry.markdown_path = rel_path
        entry.similarity_score = score
        entry.similarity_matches = matches

        # 公开目录是读者实际看到的那一份：submission 改了而 Resource 没改，
        # 文章页会继续显示旧标题/旧摘要，作者会以为“保存没生效”。
        resource.title = title
        resource.authors = authors
        resource.year = body.year
        resource.venue = venue
        resource.discipline = discipline
        resource.subdiscipline = subdiscipline
        resource.tags = tags
        resource.keywords = keywords
        resource.abstract = abstract
        resource.preview = preview
        resource.license = entry.license
        resource.author_contributions = entry.author_contributions
        resource.funding = entry.funding
        resource.coi_statement = entry.coi_statement
        resource.data_availability = entry.data_availability
        # 按姓名保留原有 ORCID/认领位；新署名位从空白开始，不把旧认领
        # 错挂到改名后的另一个人身上。
        sync_author_meta(resource, preserve_meta=resource.authors_meta)
        # 读者端的「作者修订于」只认这一列；后台改评分不会刷新它，编辑部
        # 代改也不冒充作者修订。
        if not staff_override:
            resource.author_revised_at = utcnow()

        db.add(
            AuditLog(
                tenant_id=entry.tenant_id,
                actor_user_id=current_user.id,
                action=(
                    "submission.staff_revision"
                    if staff_override
                    else "submission.published_revision"
                ),
                target_type="submission",
                target_id=str(entry.id),
                payload={
                    "resource_id": resource.id,
                    "old_title": before_title,
                    "new_title": title,
                    "authors_changed": before_authors != authors,
                    "cost": charged["cost"],
                    "staff_override": staff_override,
                    "similarity_score": score,
                    "change_note": (body.change_note or "").strip() or None,
                },
            )
        )

        await db.commit()
        await db.refresh(entry)
    except Exception:
        await db.rollback()
        if saved:
            await _try_delete_storage(rel_path)
        raise

    await _try_delete_storage(old_md)
    # Word 核心件：先把新正文排成 Word，再由 Word 回读阅读缓存。
    # 失败不阻断修订结果，旧缓存/新 Markdown 仍可读，下次下载或后台自愈。
    from app.domain.submission.word_core_jobs import rebuild_submission_word_core

    if entry.markdown_path:
        background_tasks.add_task(
            rebuild_submission_word_core,
            entry.tenant_id,
            entry.id,
            body_markdown,
            entry.markdown_path,
        )
    return PublishedRevisionResponse(
        submission_id=entry.id,
        resource_id=entry.resource_id,
        cost=charged["cost"],
        balance=charged["balance"],
        updated_at=entry.updated_at,
    )


# ---------------------------------------------------------------------------
# 在线正文编辑器（2.0）：作者不依赖 Word/PDF 上传也能直接写/改正文。
# 正文以 Markdown 存入 storage（与上传转换产物同一条 markdown_path 通道），
# 阅读页 / Word 下载件 / JATS 导出自动继承，无需额外发布步骤。
# ---------------------------------------------------------------------------

MAX_ONLINE_BODY_BYTES = MAX_BODY_MARKDOWN_CHARS
_ONLINE_EDITABLE_STATUSES = ("pending", "major_revision", "minor_revision", "rework_requested")


class OnlineMarkdownBody(BaseModel):
    content: str = Field(min_length=1, max_length=MAX_ONLINE_BODY_BYTES)


async def _body_access_or_error(
    submission_id: int, current_user: User, db: AsyncSession, *, require_editable: bool
) -> Submission:
    entry = await _get_or_404(db, submission_id)
    is_staff = current_user.is_admin or await user_has_editor_access(db, current_user)
    if entry.submitted_by != current_user.id and not is_staff:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the submitter or editorial staff can access the body",
        )
    # 读取不限状态：互评期作者仍要能看自己的稿子与修改建议。
    # 写入门禁：编辑部改稿不受状态限制；作者本人仅在可编辑状态开放。
    if require_editable and not is_staff and entry.status not in _ONLINE_EDITABLE_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot edit submission body in status '{entry.status}'",
        )
    return entry


@router.get("/{submission_id}/markdown")
async def get_submission_markdown(
    submission_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """读取在线正文（作者本人 / 内容整理，不限作品状态）。"""
    entry = await _body_access_or_error(submission_id, current_user, db, require_editable=False)
    if not entry.markdown_path:
        return {"content": ""}
    from app.core.storage import get_storage

    try:
        data = await get_storage().load(entry.markdown_path)
    except FileNotFoundError:
        return {"content": ""}
    content = data.decode("utf-8", errors="replace")
    if "data:image/" in content:
        # 历史稿件（以及旧版 Word 核心件回读）会把图片内嵌成 data URI；
        # 读给编辑器前落成媒体库短地址并回写，避免整屏 base64 再次出现。
        from app.core.logging import get_logger
        from app.domain.submission.import_images import externalize_embedded_images

        content = await externalize_embedded_images(content)
        try:
            await get_storage().save(
                entry.markdown_path,
                content.encode("utf-8"),
                content_type="text/markdown; charset=utf-8",
            )
        except Exception:
            get_logger("rubbish.submission").warning(
                "submission_markdown_externalize_save_failed",
                submission_id=submission_id,
                exc_info=True,
            )
    return {"content": content}


@router.put("/{submission_id}/markdown")
async def save_submission_markdown(
    submission_id: int,
    body: OnlineMarkdownBody,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SubmissionResponse:
    """保存在线正文（作者可编辑状态 / 编辑部）。

    与 update_submission 同一权限门。每次保存写入新 storage key 并替换
    markdown_path，旧文件清理（与上传替换同一策略），避免孤儿对象。
    """
    from uuid import uuid4

    entry = await _body_access_or_error(submission_id, current_user, db, require_editable=True)
    from app.core.storage import get_storage
    from app.domain.submission.import_images import externalize_embedded_images

    content = body.content
    if "data:image/" in content:
        content = await externalize_embedded_images(content)

    rel_path = f"{entry.tenant_id}/{entry.id}/{uuid4().hex}.md"
    await get_storage().save(rel_path, content.encode("utf-8"), content_type="text/markdown")
    old_md = entry.markdown_path
    entry.markdown_path = rel_path
    await db.commit()
    await db.refresh(entry)
    await _try_delete_storage(old_md)
    # 正文一改，Word 核心件在响应后重建，阅读缓存随后从 Word 回读。
    from app.domain.submission.word_core_jobs import rebuild_submission_word_core

    background_tasks.add_task(
        rebuild_submission_word_core,
        entry.tenant_id,
        entry.id,
        content,
        entry.markdown_path,
    )
    return _to_response(entry)


@router.get(
    "/{submission_id}/versions",
    response_model=SubmissionVersionListResponse,
)
async def list_submission_versions(
    submission_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SubmissionVersionListResponse:
    """作品版本历史（v1 = 初次提交；之后每次重投一个版本）。

    可见方：作者本人、admin/editor。互评成员故意不给 —— 双盲模式下
    历史版本可能残留身份信息，且互评成员只需要看「当前版本」。
    """
    entry = await _get_or_404(db, submission_id)
    allowed = (
        entry.submitted_by == current_user.id
        or current_user.is_admin
        or await user_has_editor_access(db, current_user)
    )
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied",
        )
    rows = (
        (
            await db.execute(
                select(SubmissionVersion)
                .where(SubmissionVersion.submission_id == entry.id)
                .order_by(SubmissionVersion.version.desc())
            )
        )
        .scalars()
        .all()
    )
    return SubmissionVersionListResponse(
        data=[SubmissionVersionResponse.model_validate(v) for v in rows]
    )


@router.get("/{submission_id}/versions/{version}/diff")
async def diff_submission_version(
    submission_id: int,
    version: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """对比指定版本与上一版：正文行级 diff + 题录字段变更。"""
    entry = await _get_or_404(db, submission_id)
    allowed = (
        entry.submitted_by == current_user.id
        or current_user.is_admin
        or await user_has_editor_access(db, current_user)
    )
    if not allowed:
        raise HTTPException(status_code=403, detail="Access denied")
    rows = (
        (
            await db.execute(
                select(SubmissionVersion)
                .where(
                    SubmissionVersion.submission_id == entry.id,
                    SubmissionVersion.version.in_((version, version - 1)),
                )
                .order_by(SubmissionVersion.version)
            )
        )
        .scalars()
        .all()
    )
    current = next((r for r in rows if r.version == version), None)
    if current is None:
        raise HTTPException(status_code=404, detail="版本不存在")
    previous = next((r for r in rows if r.version == version - 1), None)
    left = (previous.body if previous and previous.body else "") if previous else ""
    right = current.body or ""
    body_diff = list(
        difflib.unified_diff(
            left.splitlines(),
            right.splitlines(),
            fromfile=f"v{previous.version}" if previous else "v0",
            tofile=f"v{current.version}",
            lineterm="",
            n=3,
        )
    )
    if len(body_diff) > 600:
        body_diff = [*body_diff[:600], "… diff 过长，已截断"]
    fields = (
        "title",
        "abstract",
        "preview",
        "keywords",
        "authors",
        "author_affiliations",
        "discipline",
        "subdiscipline",
        "doi",
    )
    before = (previous.payload if previous else {}) or {}
    after = current.payload or {}
    field_changes = []
    for key in fields:
        old = before.get(key)
        new = after.get(key)
        if old != new:
            field_changes.append({"field": key, "before": old, "after": new})
    return {
        "from_version": previous.version if previous else 0,
        "to_version": current.version,
        "body_diff": body_diff,
        "field_changes": field_changes,
        "has_body_diff": bool(left or right),
    }


@router.get("/{submission_id}/versions/{version}/file")
async def download_submission_version(
    submission_id: int,
    version: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    """下载某一历史版本的原件（作者本人 / 编辑 / 管理员）。"""
    entry = await _get_or_404(db, submission_id)
    allowed = (
        entry.submitted_by == current_user.id
        or current_user.is_admin
        or await user_has_editor_access(db, current_user)
    )
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied",
        )
    row = (
        await db.execute(
            select(SubmissionVersion).where(
                SubmissionVersion.submission_id == entry.id,
                SubmissionVersion.version == version,
            )
        )
    ).scalar_one_or_none()
    if row is None or not row.file_path:
        raise HTTPException(status_code=404, detail="该版本没有可下载的原件")
    from app.domain.submission.security import ensure_file_servable

    ensure_file_servable(row)
    try:
        data = await get_storage().load(row.file_path)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=404,
            detail="该版本原件已不在存储中，无法下载；当前版本仍可正常下载",
        ) from exc
    name = Path(str(row.file_path)).name or f"v{version}"
    media_type = mimetypes.guess_type(name)[0] or "application/octet-stream"
    return Response(
        content=data,
        media_type=media_type,
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(name)}"},
    )


@router.delete(
    "/{submission_id}",
    response_model=MessageResponse,
    status_code=status.HTTP_200_OK,
)
async def delete_submission(
    submission_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    """Delete a submission. Submitter may delete their own pending only.

    Approved/rejected submissions are immutable historical records and
    cannot be deleted by the submitter (admin can via direct DB access
    if needed; not exposed via API to keep the audit trail intact).
    """
    entry = await _get_or_404(db, submission_id)
    if entry.submitted_by != current_user.id and not current_user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied",
        )
    if entry.status != "pending":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot delete a reviewed submission",
        )
    file_path = entry.file_path
    markdown_path = entry.markdown_path
    tenant_id = entry.tenant_id
    submission_id = entry.id
    version_files = (
        (
            await db.execute(
                select(SubmissionVersion.file_path).where(
                    SubmissionVersion.submission_id == submission_id,
                    SubmissionVersion.tenant_id == tenant_id,
                    SubmissionVersion.file_path.is_not(None),
                )
            )
        )
        .scalars()
        .all()
    )
    await db.delete(entry)
    await db.commit()
    # 删除作品时应同步清理其存储文件，否则 PDF 在磁盘 / S3 上成为孤儿对象，
    # 既泄露删除行为的"残留"，也会让存储无限增长。除当前原件外，还要清
    # 在线 Markdown、旧版本原件、DOCX 解析失败侧车与规范 Word/PDF 缓存。
    from app.domain.submission.canonical_export import delete_canonical_exports
    from app.domain.submission.manuscript import needs_docx_storage_key

    stale = {path for path in (file_path, markdown_path, *version_files) if path}
    if file_path:
        stale.add(needs_docx_storage_key(file_path))
    for path in stale:
        await _try_delete_storage(path)
    await delete_canonical_exports(tenant_id, submission_id)
    from types import SimpleNamespace

    from app.domain.submission.word_core import delete_word_core

    await delete_word_core(SimpleNamespace(tenant_id=tenant_id, id=submission_id))
    return MessageResponse(message="Submission deleted")


@router.post(
    "/{submission_id}/withdraw",
    response_model=SubmissionResponse,
)
async def author_withdraw(
    submission_id: int,
    body: WithdrawRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SubmissionResponse:
    """作者主动撤稿：保留版本、互评报告和审计，不删除任何历史。"""
    entry = await _get_or_404(db, submission_id)
    if entry.submitted_by != current_user.id:
        raise HTTPException(status_code=403, detail="Only the submitter can withdraw")
    if entry.status in ("accepted", "rejected", "withdrawn"):
        raise HTTPException(
            status_code=400,
            detail=f"Cannot withdraw in terminal status '{entry.status}'",
        )
    from sqlalchemy import update as _update

    from app.domain.review.models import ReviewAssignment as _RA

    open_reviewer_ids = (
        (
            await db.execute(
                select(_RA.reviewer_id)
                .where(
                    _RA.submission_id == entry.id,
                    _RA.tenant_id == entry.tenant_id,
                    _RA.status.in_(("pending", "accepted")),
                )
                .distinct()
            )
        )
        .scalars()
        .all()
    )
    cancelled = (
        cast(
            "CursorResult[Any]",
            await db.execute(
                _update(_RA)
                .where(
                    _RA.submission_id == entry.id,
                    _RA.tenant_id == entry.tenant_id,
                    _RA.status.in_(("pending", "accepted")),
                )
                .values(status="cancelled")
            ),
        )
    ).rowcount or 0
    entry.status = "withdrawn"
    entry.withdrawn_at = utcnow()
    entry.withdrawn_reason = " ".join(body.reason.split()).strip()[:2000]
    entry.rework_due_at = None
    # 通知互评成员与编辑：任务不是凭空消失，而是作者明确撤稿。
    for reviewer_id in open_reviewer_ids:
        await notifications.create(
            db,
            tenant_id=entry.tenant_id,
            user_id=reviewer_id,
            type_="review.assignment_cancelled",
            title=f"互评任务已撤回：{entry.title}",
            body=f"作者已撤回作品 #{entry.id}，本轮互评任务关闭，无需再提交。",
            related_type="submission",
            related_id=str(entry.id),
        )
    editors = await editor_recipients_for_tenant(db, entry.tenant_id)
    for editor in editors:
        await notifications.create(
            db,
            tenant_id=entry.tenant_id,
            user_id=editor.id,
            type_="submission.withdrawn",
            title=f"作者已撤稿：{entry.title}",
            body=f"作品 #{entry.id} 已由作者撤回。\n原因：{entry.withdrawn_reason}",
            related_type="submission",
            related_id=str(entry.id),
        )
    db.add(
        AuditLog(
            tenant_id=entry.tenant_id,
            actor_user_id=current_user.id,
            action="submission.withdrawn",
            target_type="submission",
            target_id=str(entry.id),
            payload={
                "reason": entry.withdrawn_reason,
                "assignments_cancelled": cancelled,
                "reviewers_notified": len(open_reviewer_ids),
            },
        )
    )
    await db.commit()
    await db.refresh(entry)
    return _to_response(entry)


@router.put(
    "/{submission_id}/rework-response",
    response_model=SubmissionResponse,
)
async def author_rework_response(
    submission_id: int,
    body: ReworkResponseUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SubmissionResponse:
    """作者逐条回应退回要求；不改变作品状态，也不替代重投。"""
    entry = await _get_or_404(db, submission_id)
    if entry.submitted_by != current_user.id:
        raise HTTPException(status_code=403, detail="Only the submitter can respond")
    if entry.status != "rework_requested":
        raise HTTPException(status_code=400, detail="Not in rework_requested status")
    requirements = [dict(item) for item in (entry.rework_requirements or [])]
    if not requirements:
        raise HTTPException(status_code=409, detail="No structured requirements to respond to")
    by_id = {str(item.get("id")): item for item in requirements}
    seen: set[str] = set()
    for update in body.items:
        if update.requirement_id in seen:
            raise HTTPException(status_code=400, detail="Duplicate requirement id")
        seen.add(update.requirement_id)
        item = by_id.get(update.requirement_id)
        if item is None:
            raise HTTPException(status_code=400, detail="Requirement id not found")
        item["status"] = update.status
        item["response"] = " ".join(update.note.split()).strip()[:2000]
        item["updated_at"] = utcnow().isoformat()
    entry.rework_requirements = requirements
    await db.commit()
    await db.refresh(entry)
    return _to_response(entry)


@router.put(
    "/{submission_id}/response",
    response_model=SubmissionResponse,
)
async def author_response(
    submission_id: int,
    body: AuthorResponseUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SubmissionResponse:
    """作者逐条回复互评成员（Response to Reviewers）。

    与重投时的版本修改说明分开保存：编辑在裁决/查看作品时直接可见。
    仅作者本人、且作品至少有一份已完成互评报告时可写。
    """
    entry = await _get_or_404(db, submission_id)
    if entry.submitted_by != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the submitter can respond to reviewers",
        )
    if entry.status not in (
        "under_review",
        "major_revision",
        "minor_revision",
        "resubmitted",
        "rework_requested",
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot respond to reviewers in status '{entry.status}'",
        )
    from app.domain.review.models import ReviewAssignment as _RA
    from app.domain.review.models import ReviewReport as _RR

    completed = (
        await db.execute(
            select(func.count())
            .select_from(_RR)
            .join(_RA, _RR.assignment_id == _RA.id)
            .where(
                _RA.submission_id == entry.id,
                _RA.tenant_id == entry.tenant_id,
                _RA.status.in_(("completed", "cancelled")),
            )
        )
    ).scalar_one()
    if completed == 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="No completed review report to respond to yet",
        )
    text = (body.response or "").strip()
    entry.author_response = text or None
    entry.author_response_at = utcnow() if text else None
    await db.commit()
    await db.refresh(entry)
    return _to_response(entry)


@router.post(
    "/{submission_id}/resubmit",
    response_model=SubmissionResponse,
)
async def author_resubmit(
    submission_id: int,
    body: ResubmitRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SubmissionResponse:
    """作者收到 major_revision / minor_revision / rework_requested 后重新提交。

    将状态置为 under_review（编辑可再次分配/决断），并把当前（作者已
    通过 PATCH 修改过的）作品内容快照为新版本。可选 ``note`` 记录
    「针对互评意见做了哪些修改」，随版本一起存档并推送给编辑。

    仅作者本人可操作。``note`` 可省略，但请求体仍须是 JSON 对象。
    """
    entry = await _get_author_revision(db, submission_id, current_user.id)
    version = await _finish_resubmission(db, entry, current_user.id, body.note)
    await db.refresh(entry)
    # 返修重投取消了上一轮的互评任务，按当前规则指派新一轮审稿人；
    # 补材料后回到 triage 队列的稿子（resubmitted）仍等编辑做基础检查。
    if entry.status == "under_review":
        from app.application.review_auto_dispatch import auto_assign_all_reviewers

        try:
            dispatched = await auto_assign_all_reviewers(db, entry)
            await db.refresh(entry)
            logger.info(
                "submission_resubmit_auto_dispatched submission_id=%s created=%s",
                entry.id,
                dispatched.get("created_count", 0),
            )
        except Exception:
            logger.exception("submission_resubmit_auto_dispatch_failed submission_id=%s", entry.id)
            await db.rollback()
            await db.refresh(entry)
    return _to_response(entry, {"latest_version": version})


async def _get_author_revision(db: AsyncSession, submission_id: int, author_id: int) -> Submission:
    entry = await _get_or_404(db, submission_id, lock=True)
    if entry.submitted_by != author_id:
        raise HTTPException(status_code=403, detail="Only the submitter can resubmit")
    if entry.status not in ("major_revision", "minor_revision", "rework_requested"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot resubmit in status '{entry.status}'",
        )
    return entry


async def _finish_resubmission(
    db: AsyncSession, entry: Submission, author_id: int, note: str | None
) -> int:
    entry.status = "under_review"
    entry.rework_due_at = None
    # 补材料后重投：回到基础检查队列，而不是直接进入已送互评状态。
    if (entry.triage_status or "") == "materials":
        entry.status = "resubmitted"
        entry.triage_status = "pending"
        entry.triaged_at = None
        entry.triaged_by = None
        entry.triage_started_at = utcnow()
    # 作者修回后，上一轮的互评意见不能再计入新一轮闸门；否则“退回修改后
    # 重投”会拿旧通过意见直接放行。旧报告保留在 review_reports 里供
    # 追溯，但本轮 assignment 置 cancelled，必须重新分派互评。
    from sqlalchemy import update as _update

    from app.domain.review.models import ReviewAssignment as _RA

    _rounds = (
        await db.execute(
            select(func.max(_RA.round)).where(
                _RA.submission_id == entry.id,
                _RA.tenant_id == entry.tenant_id,
            )
        )
    ).scalar()
    if _rounds:
        await db.execute(
            _update(_RA)
            .where(
                _RA.submission_id == entry.id,
                _RA.tenant_id == entry.tenant_id,
                _RA.round == _rounds,
                _RA.status.in_(("pending", "accepted", "completed")),
            )
            .values(status="cancelled")
        )
    # 快照与状态变更同事务：避免「状态翻了但没留版本」的历史空洞
    snapshot = await _snapshot_submission(db, entry, created_by=author_id, note=note)
    # commit 后 ORM 对象过期，异步会话下惰性刷新会炸；版本号在 commit 前取出
    version_no = snapshot.version
    # 通知所有在岗编辑：作者已重投（与状态变更同事务，遵循 S-3）。
    # 过去这里只查 ``editor``，分区整理 / 副主管 / 内容策展 / 总协调都收不到；
    # 统一走 editor_recipients，并把 active admin 一起带上。
    editors = await editor_recipients_for_tenant(db, entry.tenant_id)
    notify_body = f"Submission #{entry.id}（v{version_no}）已进入 {entry.status}，请处理。"
    if note:
        notify_body += f"\n作者修改说明：{note}"
    for editor in editors:
        await notifications.create(
            db,
            tenant_id=entry.tenant_id,
            user_id=editor.id,
            type_="submission.resubmitted",
            title=f"作者已重新提交：{entry.title}",
            body=notify_body,
            related_type="submission",
            related_id=str(entry.id),
        )
    try:
        await db.commit()
    except IntegrityError as exc:
        # (submission_id, version) 唯一约束冲突 = 并发重投撞号
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Concurrent resubmit detected, please retry",
        ) from exc
    return version_no
