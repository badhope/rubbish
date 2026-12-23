"""MCP tool registry for Rubbish.

One registry serves both the stdio bridge and the remote `/api/mcp` endpoint.
Every handler calls the same domain route function as the web UI, so role
gates, audit rows, notifications, quality gates and revision rules cannot be
bypassed by using a token instead of a browser session.
"""

from __future__ import annotations

import base64
import binascii
import io
import json
import re
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any
from urllib.parse import unquote, urlparse
from uuid import UUID

from fastapi import HTTPException, UploadFile, status
from fastapi.encoders import jsonable_encoder
from pydantic import ValidationError
from sqlalchemy import func, select

from app.api.levels import CURRENT_RULES_VERSION
from app.core.moderation import rejection_detail
from app.core.time import utcnow
from app.core.tracks import submission_content_track
from app.domain.review.models import ReviewAssignment
from app.domain.submission.models import Submission, SubmissionVersion
from app.domain.submission.similarity import check_against_site
from app.interfaces.http.ai.catalog_examples import tool_example
from app.interfaces.http.ai.scopes import (
    SCOPE_EDITORIAL_DECIDE,
    SCOPE_EDITORIAL_READ,
    SCOPE_EDITORIAL_TRIAGE,
    SCOPE_FORUM_READ,
    SCOPE_FORUM_WRITE,
    SCOPE_LABELS,
    SCOPE_PROFILE_READ,
    SCOPE_REVIEW_READ,
    SCOPE_REVIEW_WRITE,
    SCOPE_SUBMISSION_READ,
    SCOPE_SUBMISSION_WRITE,
    TokenIdentity,
    normalize_dt,
)
from app.interfaces.http.review.schemas import AssignmentCreate, ReviewSubmit
from app.interfaces.http.submission.responses import _get_or_404, _to_response
from app.interfaces.http.submission.schemas import (
    AuthorResponseUpdate,
    ResubmitRequest,
    SubmissionCreate,
    SubmissionDecision,
    SubmissionResponse,
    SubmissionUpdate,
    TriageRequest,
    WithdrawRequest,
)
from app.models import ApiToken, AuditLog, User

MAX_AI_SUBMISSIONS_PER_HOUR = 10
MAX_BODY_BYTES = 1_000_000
_STRONG_PLACEHOLDER_RE = re.compile(
    r"(?i)(lorem ipsum|^\s*(?:todo|tbd)\b|^\s*x{3,}\s*$|"
    r"^\s*[\[（(【]\s*(?:todo|tbd|待补[充填]?|x{3,})\s*[\]）)】]\s*$|"
    r"(?:占位符|placeholder)\s*[:：])",
    re.M,
)


def _has_placeholder(text: str) -> bool:
    """只拦“明显没写完”的形态，正文里讨论 TODO、引用 XXX 不算欠稿。"""
    return bool(text and _STRONG_PLACEHOLDER_RE.search(text))


_DANGEROUS_HTML_RE = re.compile(
    r"(?i)<\s*(?:script|iframe|object|embed)\b|javascript\s*:|on\w+\s*="
)


class ToolInputError(ValueError):
    """Bad arguments from the model; surfaced as a readable MCP error."""


@dataclass
class ToolContext:
    identity: TokenIdentity
    db: Any  # AsyncSession
    # The portal request is only used by tools that reuse a browser route
    # requiring client IP / user-agent (forum publishing). Tool calls made
    # outside HTTP (tests, scripts) may leave it empty; those tools then
    # return a readable error instead of inventing a fake request.
    request: Any | None = None

    @property
    def user(self) -> User:
        return self.identity.user

    @property
    def token(self) -> ApiToken:
        return self.identity.token

    @property
    def tenant_id(self) -> UUID:
        return self.identity.user.tenant_id


@dataclass(frozen=True)
class ToolSpec:
    name: str
    description: str
    input_schema: dict[str, Any]
    scopes: tuple[str, ...]
    handler: Callable[[ToolContext, dict[str, Any]], Awaitable[Any]]


def _text(value: Any) -> str:
    return str(value or "").strip()


def _required_text(args: dict[str, Any], key: str, *, max_length: int = 100_000) -> str:
    value = _text(args.get(key))
    if not value:
        raise ToolInputError(f"{key} 不能为空")
    if len(value) > max_length:
        raise ToolInputError(f"{key} 超过 {max_length} 字符上限")
    return value


def _optional_text(args: dict[str, Any], key: str, *, max_length: int = 100_000) -> str | None:
    value = args.get(key)
    if value is None:
        return None
    value = _text(value)
    if len(value) > max_length:
        raise ToolInputError(f"{key} 超过 {max_length} 字符上限")
    return value or None


def _required_int(args: dict[str, Any], key: str, *, minimum: int | None = None) -> int:
    try:
        value = int(args[key])
    except (KeyError, TypeError, ValueError) as exc:
        raise ToolInputError(f"{key} 必须是整数") from exc
    if minimum is not None and value < minimum:
        raise ToolInputError(f"{key} 必须 >= {minimum}")
    return value


def _optional_int(args: dict[str, Any], key: str, *, minimum: int | None = None) -> int | None:
    if key not in args or args.get(key) is None:
        return None
    return _required_int(args, key, minimum=minimum)


def _require_confirm(args: dict[str, Any], action: str) -> None:
    if args.get("confirm") is not True:
        raise ToolInputError(
            f"{action} 需要显式传 confirm=true；AI 必须确认这是用户授权的真实写操作，不能默认执行。"
        )


def _body_quality_errors(body_markdown: str, abstract: str, title: str) -> list[str]:
    errors: list[str] = []
    plain = re.sub(r"\s+", "", body_markdown)
    if len(body_markdown.encode("utf-8")) > MAX_BODY_BYTES:
        errors.append(f"正文超过 {MAX_BODY_BYTES} 字节上限")
    if len(plain) < 30:
        errors.append("正文有效内容不足 30 字；请提交完整文章，而不是占位稿")
    if len(abstract.strip()) < 20:
        errors.append("摘要少于 20 字；编辑器与读者需要可读的摘要")
    if len(title.strip()) < 2:
        errors.append("标题过短")
    if _DANGEROUS_HTML_RE.search(body_markdown):
        errors.append("正文包含脚本/危险 HTML，MCP 投稿不接受可执行页面代码")
    if _has_placeholder(body_markdown) or _has_placeholder(abstract):
        errors.append("正文或摘要仍有明显的占位/未完成标记（如整行 TODO、[待补充]、Lorem ipsum）")
    return errors


def _body_quality_warnings(
    body_markdown: str, abstract: str, title: str, keywords: list[str]
) -> list[str]:
    warnings: list[str] = []
    if len(re.sub(r"\s+", "", body_markdown)) < 300:
        warnings.append("正文少于 300 字；请确认这是完整的短文而不是提纲")
    if len(abstract.strip()) < 100:
        warnings.append("摘要少于 100 字；建议补充问题、方法与结论")
    if len(keywords) < 3:
        warnings.append("关键词少于 3 个；检索与分派会缺少信号")
    if title.strip().startswith(("论", "浅析", "试论")):
        warnings.append("标题以“论/浅析/试论”开头，站内规范更偏好一句人话标题")
    return warnings


def _quality_payload(
    title: str, abstract: str, body: str | None, keywords: list[str]
) -> tuple[list[str], list[str]]:
    errors: list[str] = []
    if len(abstract.strip()) < 20:
        errors.append("摘要少于 20 字；编辑器与读者需要可读的摘要")
    if len(title.strip()) < 2:
        errors.append("标题过短")
    if body:
        body_errors = _body_quality_errors(body, abstract, title)
        # 摘要/标题错误已在上面收集，避免重复提示。
        errors.extend(
            item for item in body_errors if "摘要少于" not in item and "标题过短" not in item
        )
    warnings = _body_quality_warnings(body or "", abstract, title, keywords) if body else []
    if not body and len(abstract.strip()) < 100:
        warnings.append("摘要少于 100 字；建议补充问题、方法与结论")
    if len(keywords) < 3:
        warnings.append("关键词少于 3 个；检索与分派会缺少信号")
    return errors, warnings


async def _latest_version(ctx: ToolContext, submission: Submission | SubmissionResponse) -> int:
    value = (
        await ctx.db.execute(
            select(func.max(SubmissionVersion.version)).where(
                SubmissionVersion.submission_id == submission.id,
                SubmissionVersion.tenant_id == ctx.tenant_id,
            )
        )
    ).scalar()
    return int(value or 1)


async def _latest_versions(ctx: ToolContext, ids: list[int]) -> dict[int, int]:
    if not ids:
        return {}
    rows = (
        await ctx.db.execute(
            select(SubmissionVersion.submission_id, func.max(SubmissionVersion.version))
            .where(
                SubmissionVersion.tenant_id == ctx.tenant_id,
                SubmissionVersion.submission_id.in_(ids),
            )
            .group_by(SubmissionVersion.submission_id)
        )
    ).all()
    return {int(sid): int(version) for sid, version in rows}


def _submission_summary(
    entry: Submission | SubmissionResponse, latest_version: int, *, replayed: bool = False
) -> dict[str, Any]:
    return {
        "id": entry.id,
        "title": entry.title,
        "status": entry.status,
        "type": entry.type,
        "track": entry.track,
        "content_track": submission_content_track(entry.type, entry.content_track),
        "latest_version": latest_version,
        "source": entry.source,
        "similarity_score": entry.similarity_score,
        "submitted_at": entry.submitted_at,
        "replayed": replayed,
    }


async def _context(ctx: ToolContext, args: dict[str, Any]) -> Any:
    from app.api.deps import effective_permission_role, user_role_names

    role = await effective_permission_role(ctx.db, ctx.user)
    return {
        "user": {
            "id": ctx.user.id,
            "username": ctx.user.username,
            "display_name": ctx.user.display_name,
            "is_admin": ctx.user.is_admin,
        },
        "permission_role": role,
        "roles": await user_role_names(ctx.db, ctx.user),
        "token": {
            "id": ctx.token.id,
            "name": ctx.token.name,
            "prefix": ctx.token.token_prefix,
            "scopes": ctx.identity.scopes,
        },
        "rules": {
            "current_version": CURRENT_RULES_VERSION,
            "acknowledged_version": ctx.user.rules_ack_version,
            "acknowledged": ctx.user.rules_ack_version == CURRENT_RULES_VERSION,
        },
    }


async def _rules(ctx: ToolContext, args: dict[str, Any]) -> Any:
    return {
        "version": CURRENT_RULES_VERSION,
        "acknowledged": ctx.user.rules_ack_version == CURRENT_RULES_VERSION,
        "ack_url": "/me?tab=settings&section=profile",
        "hard_rules": [
            "不编造数据、引用、图片出处；无法核查的材料要标为设定。",
            "虚构/讽刺写作必须在标题区或正文开头标出“虚构创作”。",
            "不点名真实个人、单位、病历、聊天记录；不碰隐私与名誉侵权。",
            "正文不含可执行脚本、iframe 或危险 HTML。",
            "MCP 投稿只进入编辑队列，不等于自动发表；发表仍由有终审权的人/Token 决定。",
        ],
        "tool_flow": [
            "先 get_context，确认身份、Token 作用域与规则确认状态。",
            "做研究先 search_papers / search_forum；读一篇用 get_paper / get_paper_fulltext；"
            "引用用 get_paper_citation。",
            "投稿前 preflight_submission（Word/PDF 用 preflight_submission_file），"
            "再 submit_paper / submit_paper_file。",
            "投稿后 list_my_submissions 核对状态；修回用 update/save_body/resubmit；"
            "已发表修订先 get_my_wallet 看积分，再 revise_published_submission。",
            "论坛帖子用 list_my_topics / publish_forum_topic / edit_my_topic / delete_my_topic。",
            "互评成员先 get_review_task 读匿名稿，submit_review_report 提交五维评分。",
            "编辑先 get_editor_workbench / list_triage_queue，decision 必带 expected_status 与 expected_latest_version。",
        ],
        "scopes": [{"scope": scope, "label": SCOPE_LABELS[scope]} for scope in SCOPE_LABELS],
    }


async def _ack_rules(ctx: ToolContext, args: dict[str, Any]) -> Any:
    _require_confirm(args, "确认发布规范")
    version = _required_text(args, "rules_version", max_length=20)
    if version != CURRENT_RULES_VERSION:
        raise ToolInputError(
            f"版本不匹配：当前规范是 {CURRENT_RULES_VERSION}，你传的是 {version}。请先 get_editorial_rules。"
        )
    ctx.user.rules_ack_version = CURRENT_RULES_VERSION
    ctx.user.rules_ack_at = utcnow()
    ctx.db.add(
        AuditLog(
            tenant_id=ctx.tenant_id,
            actor_user_id=ctx.user.id,
            action="ai.rules_ack",
            target_type="user",
            target_id=str(ctx.user.id),
            payload={"rules_version": CURRENT_RULES_VERSION, "via": "mcp"},
        )
    )
    await ctx.db.commit()
    return {"rules_version": CURRENT_RULES_VERSION, "acknowledged": True}


def _manuscript_fields(args: dict[str, Any], body: str | None) -> dict[str, Any]:
    data = {
        key: value
        for key, value in args.items()
        if key not in ("body_markdown", "confirm", "idempotency_key")
    }
    if data.get("type") == "tutorial" and not data.get("abstract") and body:
        data["abstract"] = body.strip()[:500]
    return data


async def _preflight(ctx: ToolContext, args: dict[str, Any]) -> Any:
    body = _optional_text(args, "body_markdown", max_length=MAX_BODY_BYTES)
    data = _manuscript_fields(args, body)
    try:
        parsed = SubmissionCreate.model_validate(data)
    except ValidationError as exc:
        return {
            "ok": False,
            "errors": [
                f"{'.'.join(str(p) for p in item['loc'])}: {item['msg']}" for item in exc.errors()
            ],
            "warnings": [],
            "similarity_score": None,
            "similarity_matches": [],
        }
    errors, warnings = _quality_payload(parsed.title, parsed.abstract, body, parsed.keywords or [])
    if not body and not (parsed.download_url or parsed.external_url):
        errors.append("必须提供 body_markdown，或 download_url/external_url 之一，不能只交题录")
    if errors:
        return {
            "ok": False,
            "errors": errors,
            "warnings": warnings,
            "similarity_score": None,
            "similarity_matches": [],
            "rules_acknowledged": ctx.user.rules_ack_version == CURRENT_RULES_VERSION,
        }
    blocked = rejection_detail(f"{parsed.title}\n{parsed.abstract}\n{body or ''}")
    if blocked is not None:
        return {
            "ok": False,
            "errors": [f"内容安全拦截：{blocked}"],
            "warnings": warnings,
            "similarity_score": None,
            "similarity_matches": [],
            "rules_acknowledged": ctx.user.rules_ack_version == CURRENT_RULES_VERSION,
        }
    score, matches = await check_against_site(
        ctx.db,
        ctx.tenant_id,
        title=parsed.title,
        abstract=parsed.abstract,
    )
    return {
        "ok": True,
        "errors": [],
        "warnings": warnings,
        "similarity_score": score,
        "similarity_matches": matches,
        "rules_acknowledged": ctx.user.rules_ack_version == CURRENT_RULES_VERSION,
        "next": "rules_ack_required"
        if ctx.user.rules_ack_version != CURRENT_RULES_VERSION
        else "submit_paper",
    }


async def _submit(ctx: ToolContext, args: dict[str, Any]) -> Any:
    return await submit_manuscript(ctx, args)


async def file_manuscript_body(ctx: ToolContext, original: UploadFile) -> str:
    from app.interfaces.http.submission.routes_files import convert_submission_preview

    converted = await convert_submission_preview(original, ctx.user)
    await original.seek(0)
    markdown = converted.get("markdown")
    if not isinstance(markdown, str) or not markdown.strip():
        raise HTTPException(422, "无法识别原件正文，请同时提供校对过的 Markdown 正文。")
    return markdown


async def submit_manuscript(
    ctx: ToolContext, args: dict[str, Any], original: UploadFile | None = None
) -> Any:
    _require_confirm(args, "投稿")
    key = _required_text(args, "idempotency_key", max_length=100)
    body = _optional_text(args, "body_markdown", max_length=MAX_BODY_BYTES)
    if ctx.user.rules_ack_version != CURRENT_RULES_VERSION:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "rules_ack_required",
                "version": CURRENT_RULES_VERSION,
                "message": "请先调用 acknowledge_rules（确认当前规范）再投稿。",
                "ack_url": "/me?tab=settings&section=profile",
            },
        )

    # Serialize retries from every token of this author, including a retry
    # that arrives before the first connection receives its response.
    await ctx.db.execute(select(User.id).where(User.id == ctx.user.id).with_for_update())
    existing = (
        await ctx.db.execute(
            select(Submission).where(
                Submission.tenant_id == ctx.tenant_id,
                Submission.submitted_by == ctx.user.id,
                Submission.client_ref == key,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        return _submission_summary(existing, await _latest_version(ctx, existing), replayed=True)

    if original is not None and body is None:
        body = await file_manuscript_body(ctx, original)
    try:
        parsed = SubmissionCreate.model_validate(_manuscript_fields(args, body))
    except ValidationError as exc:
        raise ToolInputError(
            "投稿字段校验失败："
            + "；".join(
                f"{'.'.join(str(p) for p in item['loc'])}: {item['msg']}" for item in exc.errors()
            )
        ) from exc
    errors, warnings = _quality_payload(parsed.title, parsed.abstract, body, parsed.keywords or [])
    if not body and not (parsed.download_url or parsed.external_url):
        errors.append("必须提供 body_markdown，或 download_url/external_url 之一，不能只交题录")
    if errors:
        raise ToolInputError("；".join(errors))

    blocked = rejection_detail(f"{parsed.title}\n{parsed.abstract}\n{body or ''}")
    if blocked is not None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=blocked)

    await ctx.db.refresh(ctx.token, attribute_names=["window_started_at", "window_count"])
    now = utcnow()
    started = normalize_dt(ctx.token.window_started_at)
    if started is None or now - started >= timedelta(hours=1):
        ctx.token.window_started_at = now
        ctx.token.window_count = 0
    if (ctx.token.window_count or 0) >= MAX_AI_SUBMISSIONS_PER_HOUR:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"该 Token 每小时最多投稿 {MAX_AI_SUBMISSIONS_PER_HOUR} 篇，请稍后再试",
        )

    from app.interfaces.http.submission.routes import _create_submission_record
    from app.interfaces.http.submission.routes_files import prepare_manuscript

    prepared = (
        await prepare_manuscript(ctx.db, ctx.user, original) if original is not None else None
    )
    submission = await _create_submission_record(
        ctx.db, ctx.user, parsed, body_markdown=body, snapshot=original is None
    )
    submission.source = "ai"
    submission.client_ref = key
    ctx.token.window_count = (ctx.token.window_count or 0) + 1
    ctx.db.add(
        AuditLog(
            tenant_id=ctx.tenant_id,
            actor_user_id=ctx.user.id,
            action="ai.submission.create",
            target_type="submission",
            target_id=str(submission.id),
            payload={
                "token_id": ctx.token.id,
                "client_ref": key,
                "similarity_score": submission.similarity_score,
                "has_body": bool(body),
            },
        )
    )
    if original is None:
        await ctx.db.commit()
    else:
        from app.domain.submission._helpers import _snapshot_submission, _try_delete_storage
        from app.interfaces.http.submission.routes_files import _stage_manuscript

        markdown_path = submission.markdown_path
        try:
            async with _stage_manuscript(
                ctx.db, submission, ctx.user, original, original_only=True, prepared=prepared
            ):
                await _snapshot_submission(ctx.db, submission, created_by=ctx.user.id)
                await ctx.db.commit()
        except Exception:
            await ctx.db.rollback()
            if markdown_path:
                await _try_delete_storage(markdown_path)
            raise
    await ctx.db.refresh(submission)
    result = _submission_summary(submission, await _latest_version(ctx, submission))
    result["warnings"] = warnings
    result["quality"] = "passed"
    return result


async def _list_own(ctx: ToolContext, args: dict[str, Any]) -> Any:
    limit = min(_optional_int(args, "limit", minimum=1) or 20, 50)
    stmt = select(Submission).where(
        Submission.tenant_id == ctx.tenant_id,
        Submission.submitted_by == ctx.user.id,
    )
    status_filter = _optional_text(args, "status_filter", max_length=32)
    if status_filter:
        stmt = stmt.where(Submission.status == status_filter)
    before = _optional_int(args, "before_id", minimum=1)
    if before:
        stmt = stmt.where(Submission.id < before)
    rows = (await ctx.db.execute(stmt.order_by(Submission.id.desc()).limit(limit))).scalars().all()
    versions = await _latest_versions(ctx, [row.id for row in rows])
    return {
        "data": [_submission_summary(row, versions.get(row.id, 1)) for row in rows],
        "count": len(rows),
    }


async def _get_own(ctx: ToolContext, args: dict[str, Any]) -> Any:
    submission_id = _required_int(args, "submission_id", minimum=1)
    entry = (
        await ctx.db.execute(
            select(Submission).where(
                Submission.id == submission_id,
                Submission.tenant_id == ctx.tenant_id,
                Submission.submitted_by == ctx.user.id,
            )
        )
    ).scalar_one_or_none()
    if entry is None:
        raise HTTPException(status_code=404, detail="不是你的作品，或作品不存在")
    latest = await _latest_version(ctx, entry)
    payload = _to_response(entry, {"latest_version": latest}).model_dump(mode="json")
    from app.domain.catalog.models import Resource
    from app.domain.catalog.visibility import is_public_resource

    resource = None
    if entry.resource_id is not None:
        resource = await ctx.db.scalar(
            select(Resource).where(
                Resource.tenant_id == ctx.tenant_id, Resource.id == entry.resource_id
            )
        )
    payload["resource_publication_status"] = resource.publication_status if resource else None
    payload["is_public"] = await is_public_resource(ctx.db, resource, ctx.tenant_id)
    if args.get("include_body") is True and entry.markdown_path:
        from app.core.storage import get_storage

        try:
            raw = await get_storage().load(entry.markdown_path)
            payload["body_markdown"] = raw.decode("utf-8", errors="replace")
        except FileNotFoundError:
            payload["body_markdown"] = ""
    return payload


async def _update_own(ctx: ToolContext, args: dict[str, Any]) -> Any:
    _require_confirm(args, "修改作品")
    submission_id = _required_int(args, "submission_id", minimum=1)
    patch = args.get("patch")
    if not isinstance(patch, dict) or not patch:
        raise ToolInputError("patch 必须是非空对象")
    try:
        body = SubmissionUpdate.model_validate(patch)
    except ValidationError as exc:
        raise ToolInputError(f"patch 字段校验失败：{exc.errors()}") from exc
    expected = _optional_int(args, "expected_latest_version", minimum=1)
    if expected is not None:
        entry = await _get_or_404(ctx.db, submission_id, lock=True)
        if entry.submitted_by != ctx.user.id:
            raise HTTPException(403, "只能修改自己的作品")
        if await _latest_version(ctx, entry) != expected:
            raise HTTPException(
                status_code=409, detail="作品版本已变化，请重新 get_my_submission 后再修改"
            )
    from app.interfaces.http.submission.routes import update_submission

    result = await update_submission(submission_id, body, ctx.user, ctx.db)
    return result.model_dump(mode="json")


async def _save_body(ctx: ToolContext, args: dict[str, Any]) -> Any:
    _require_confirm(args, "保存正文")
    submission_id = _required_int(args, "submission_id", minimum=1)
    content = _required_text(args, "content", max_length=MAX_BODY_BYTES)
    # 单独保存正文时没有题录，只做危险 HTML/占位检查；长度下限仍生效。
    if len(re.sub(r"\s+", "", content)) < 30:
        raise ToolInputError("正文有效内容不足 30 字")
    if _DANGEROUS_HTML_RE.search(content):
        raise ToolInputError("正文包含脚本/危险 HTML")
    if _has_placeholder(content):
        raise ToolInputError("正文仍有明显的占位/未完成标记（如整行 TODO、[待补充]、Lorem ipsum）")
    expected = _optional_int(args, "expected_latest_version", minimum=1)
    entry = await _get_or_404(ctx.db, submission_id, lock=True)
    if entry.submitted_by != ctx.user.id:
        raise HTTPException(status_code=403, detail="只能保存自己的作品正文")
    if expected is not None and await _latest_version(ctx, entry) != expected:
        raise HTTPException(status_code=409, detail="作品版本已变化，请重新读取后再保存")
    from app.interfaces.http.submission.routes import OnlineMarkdownBody, save_submission_markdown

    result = await save_submission_markdown(
        submission_id, OnlineMarkdownBody(content=content), ctx.user, ctx.db
    )
    return _submission_summary(result, await _latest_version(ctx, result))


async def _resubmit(ctx: ToolContext, args: dict[str, Any]) -> Any:
    _require_confirm(args, "重新提交")
    submission_id = _required_int(args, "submission_id", minimum=1)
    expected = _optional_int(args, "expected_latest_version", minimum=1)
    entry = await _get_or_404(ctx.db, submission_id, lock=True)
    if entry.submitted_by != ctx.user.id:
        raise HTTPException(status_code=403, detail="只能重新提交自己的作品")
    if expected is not None and await _latest_version(ctx, entry) != expected:
        raise HTTPException(status_code=409, detail="作品版本已变化，请重新读取后再重投")
    from app.interfaces.http.submission.routes import author_resubmit

    result = await author_resubmit(
        submission_id,
        ResubmitRequest(note=_optional_text(args, "note", max_length=5000)),
        ctx.user,
        ctx.db,
    )
    return _submission_summary(result, await _latest_version(ctx, result))


async def _respond(ctx: ToolContext, args: dict[str, Any]) -> Any:
    _require_confirm(args, "回复互评意见")
    submission_id = _required_int(args, "submission_id", minimum=1)
    response = _required_text(args, "response", max_length=20_000)
    from app.interfaces.http.submission.routes import author_response

    result = await author_response(
        submission_id, AuthorResponseUpdate(response=response), ctx.user, ctx.db
    )
    return _submission_summary(result, await _latest_version(ctx, result))


async def _withdraw(ctx: ToolContext, args: dict[str, Any]) -> Any:
    _require_confirm(args, "撤稿")
    submission_id = _required_int(args, "submission_id", minimum=1)
    reason = _required_text(args, "reason", max_length=2000)
    from app.interfaces.http.submission.routes import author_withdraw

    result = await author_withdraw(submission_id, WithdrawRequest(reason=reason), ctx.user, ctx.db)
    return _submission_summary(result, await _latest_version(ctx, result))


async def _list_assignments(ctx: ToolContext, args: dict[str, Any]) -> Any:
    status_filter = _optional_text(args, "status_filter", max_length=32)
    stmt = select(ReviewAssignment).where(
        ReviewAssignment.tenant_id == ctx.tenant_id,
        ReviewAssignment.reviewer_id == ctx.user.id,
    )
    if status_filter:
        stmt = stmt.where(ReviewAssignment.status == status_filter)
    rows = (
        (await ctx.db.execute(stmt.order_by(ReviewAssignment.invited_at.desc()).limit(50)))
        .scalars()
        .all()
    )
    return {
        "data": [
            {
                "assignment_id": row.id,
                "submission_id": row.submission_id,
                "status": row.status,
                "round": row.round,
                "slot": row.slot,
                "due_date": row.due_date,
                "completed_at": row.completed_at,
                "reminder_count": row.reminder_count,
            }
            for row in rows
        ],
        "count": len(rows),
    }


async def _review_task(ctx: ToolContext, args: dict[str, Any]) -> Any:
    assignment_id = _required_int(args, "assignment_id", minimum=1)
    from app.interfaces.http.review.routes import get_assignment_submission, get_my_assignment

    assignment = await get_my_assignment(assignment_id, ctx.user, ctx.db)
    submission = await get_assignment_submission(assignment_id, ctx.user, ctx.db)
    payload = submission.model_dump(mode="json")
    return {"assignment": assignment.model_dump(mode="json"), "submission": payload}


async def _accept_review(ctx: ToolContext, args: dict[str, Any]) -> Any:
    _require_confirm(args, "接受互评邀请")
    assignment_id = _required_int(args, "assignment_id", minimum=1)
    from app.interfaces.http.review.routes import accept_assignment

    result = await accept_assignment(assignment_id, ctx.user, ctx.db)
    return result.model_dump(mode="json")


async def _decline_review(ctx: ToolContext, args: dict[str, Any]) -> Any:
    _require_confirm(args, "拒绝互评邀请")
    assignment_id = _required_int(args, "assignment_id", minimum=1)
    from app.interfaces.http.review.routes import decline_assignment

    result = await decline_assignment(assignment_id, ctx.user, ctx.db)
    return result.model_dump(mode="json")


async def _submit_review(ctx: ToolContext, args: dict[str, Any]) -> Any:
    _require_confirm(args, "提交互评报告")
    assignment_id = _required_int(args, "assignment_id", minimum=1)
    recommendation = _required_text(args, "recommendation", max_length=32)
    scores = args.get("scores")
    if not isinstance(scores, dict):
        raise ToolInputError("scores 必须是对象，含 dimensions 五维评分")
    comments_to_author = _required_text(args, "comments_to_author", max_length=20_000)
    if len(comments_to_author) < 30:
        raise ToolInputError("comments_to_author 少于 30 字；请给作者可执行的修改说明")
    try:
        body = ReviewSubmit.model_validate(
            {
                "recommendation": recommendation,
                "scores": scores,
                "comments_to_editor": _optional_text(args, "comments_to_editor", max_length=20_000),
                "comments_to_author": comments_to_author,
                "is_anonymous": args.get("is_anonymous", True) is not False,
            }
        )
    except ValidationError as exc:
        raise ToolInputError(f"互评字段校验失败：{exc.errors()}") from exc
    from app.interfaces.http.review.routes import _normalize_review_scores, submit_review_report

    normalized = _normalize_review_scores(body.scores)
    for key, dimension in normalized["dimensions"].items():
        if len(str(dimension.get("reason") or "").strip()) < 10:
            raise ToolInputError(f"{key}: 必须写至少 10 字评分理由")
        if len(str(dimension.get("evidence") or "").strip()) < 10:
            raise ToolInputError(f"{key}: 必须写至少 10 字正文证据")
    result = await submit_review_report(assignment_id, body, ctx.user, ctx.db)
    return result.model_dump(mode="json")


async def _my_timeline(ctx: ToolContext, args: dict[str, Any]) -> Any:
    submission_id = _required_int(args, "submission_id", minimum=1)
    entry = await _get_or_404(ctx.db, submission_id)
    if entry.submitted_by != ctx.user.id:
        raise HTTPException(status_code=403, detail="只能查看自己作品的时间线")
    from app.interfaces.http.submission.routes_editor import submission_timeline

    return await submission_timeline(submission_id, ctx.user, ctx.db)


async def _my_reports(ctx: ToolContext, args: dict[str, Any]) -> Any:
    submission_id = _required_int(args, "submission_id", minimum=1)
    entry = await _get_or_404(ctx.db, submission_id)
    if entry.submitted_by != ctx.user.id:
        raise HTTPException(status_code=403, detail="只能查看自己作品的互评意见")
    from app.interfaces.http.submission.routes_editor import list_review_reports

    rows = await list_review_reports(submission_id, ctx.user, ctx.db)
    return [item.model_dump(mode="json") for item in rows]


async def _editor_submission(ctx: ToolContext, args: dict[str, Any]) -> Any:
    submission_id = _required_int(args, "submission_id", minimum=1)
    entry = await _get_or_404(ctx.db, submission_id)
    latest = await _latest_version(ctx, entry)
    payload = _to_response(entry, {"latest_version": latest}).model_dump(mode="json")
    if args.get("include_body") is True and entry.markdown_path:
        from app.core.storage import get_storage

        try:
            raw = await get_storage().load(entry.markdown_path)
            payload["body_markdown"] = raw.decode("utf-8", errors="replace")
        except FileNotFoundError:
            payload["body_markdown"] = ""
    return payload


async def _workbench(ctx: ToolContext, args: dict[str, Any]) -> Any:
    from app.interfaces.http.review.workbench import editor_workbench

    limit = min(_optional_int(args, "limit", minimum=1) or 5, 20)
    data = await editor_workbench(current_user=ctx.user, db=ctx.db)
    columns = data.get("columns")
    if isinstance(columns, dict):
        for column in columns.values():
            if not isinstance(column, dict):
                continue
            items = column.get("items")
            if isinstance(items, list):
                column["items"] = items[:limit]
                column["returned"] = min(len(items), limit)
                column["has_more"] = len(items) > limit
                column["page_size"] = limit
    data["hint"] = "四栏只返回最近 limit 条；需要更多请用对应栏目的分页列表接口。"
    return data


async def _triage_queue(ctx: ToolContext, args: dict[str, Any]) -> Any:
    from app.interfaces.http.submission.routes_editor import list_triage_queue

    page = _optional_int(args, "page", minimum=1) or 1
    page_size = min(_optional_int(args, "page_size", minimum=1) or 20, 100)
    result = await list_triage_queue(page=page, page_size=page_size, _=ctx.user, db=ctx.db)
    return result.model_dump(mode="json")


async def _reviewers(ctx: ToolContext, args: dict[str, Any]) -> Any:
    from app.interfaces.http.submission.routes_editor import list_reviewer_candidates

    result = await list_reviewer_candidates(
        limit=min(_optional_int(args, "limit", minimum=1) or 200, 200),
        submission_id=_optional_int(args, "submission_id", minimum=1),
        _=ctx.user,
        db=ctx.db,
    )
    return result.model_dump(mode="json")


async def _triage(ctx: ToolContext, args: dict[str, Any]) -> Any:
    _require_confirm(args, "基础检查")
    submission_id = _required_int(args, "submission_id", minimum=1)
    expected_status = _required_text(args, "expected_status", max_length=32)
    expected_latest = _required_int(args, "expected_latest_version", minimum=1)
    entry = await _get_or_404(ctx.db, submission_id)
    latest = await _latest_version(ctx, entry)
    if entry.status != expected_status or latest != expected_latest:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "stale_triage",
                "message": "作品状态或版本已变化，请重新读取后再做基础检查",
                "actual_status": entry.status,
                "actual_latest_version": latest,
            },
        )
    decision = _required_text(args, "decision", max_length=32)
    note = _optional_text(args, "note", max_length=2000) or ""
    from app.interfaces.http.submission.routes_editor import triage_submission

    result = await triage_submission(
        submission_id, TriageRequest(decision=decision, note=note), ctx.user, ctx.db
    )
    return result.model_dump(mode="json")


async def _assign(ctx: ToolContext, args: dict[str, Any]) -> Any:
    _require_confirm(args, "指派互评成员")
    submission_id = _required_int(args, "submission_id", minimum=1)
    expected_status = _required_text(args, "expected_status", max_length=32)
    expected_latest = _required_int(args, "expected_latest_version", minimum=1)
    entry = await _get_or_404(ctx.db, submission_id)
    latest = await _latest_version(ctx, entry)
    if entry.status != expected_status or latest != expected_latest:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "stale_assignment",
                "message": "作品状态或版本已变化，请重新读取后再分派",
                "actual_status": entry.status,
                "actual_latest_version": latest,
            },
        )
    reviewer_id = _required_int(args, "reviewer_id", minimum=1)
    due_date = args.get("due_date")
    if isinstance(due_date, str) and due_date:
        try:
            due_date = datetime.fromisoformat(due_date.replace("Z", "+00:00"))
        except ValueError as exc:
            raise ToolInputError("due_date 必须是 ISO 8601 时间") from exc
    from app.interfaces.http.submission.routes_editor import assign_reviewer

    result = await assign_reviewer(
        submission_id,
        AssignmentCreate(reviewer_id=reviewer_id, due_date=due_date),
        ctx.user,
        ctx.db,
    )
    return result.model_dump(mode="json")


async def _decide(ctx: ToolContext, args: dict[str, Any]) -> Any:
    _require_confirm(args, "终审决定")
    submission_id = _required_int(args, "submission_id", minimum=1)
    decision = _required_text(args, "decision", max_length=32)
    expected_status = _required_text(args, "expected_status", max_length=32)
    expected_latest = _required_int(args, "expected_latest_version", minimum=1)
    entry = await _get_or_404(ctx.db, submission_id)
    latest = await _latest_version(ctx, entry)
    if entry.status != expected_status or latest != expected_latest:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "stale_decision",
                "message": "作品状态或版本已变化，请重新读取后再决定",
                "actual_status": entry.status,
                "actual_latest_version": latest,
            },
        )
    note = _optional_text(args, "editor_note", max_length=5000)
    if decision in ("minor_revision", "major_revision", "reject") and (not note or len(note) < 10):
        raise ToolInputError("退回修改或不通过必须写至少 10 字 editor_note")
    if decision == "accept" and args.get("publication_status") not in ("published", "draft"):
        raise ToolInputError("通过必须显式指定 publication_status=published 或 draft")
    body = SubmissionDecision(
        decision=decision,
        editor_note=note,
        resource_id=_optional_int(args, "resource_id", minimum=1),
        publication_status=args.get("publication_status", "published"),
        force_accept_d_grade=args.get("force_accept_d_grade", False) is True,
        arbitration_note=_optional_text(args, "arbitration_note", max_length=5000),
        accept_after_revision=args.get("accept_after_revision", False) is True,
    )
    from app.interfaces.http.submission.routes_editor import editor_decision

    result = await editor_decision(submission_id, body, ctx.user, ctx.db)
    return _submission_summary(result, await _latest_version(ctx, result))


async def _timeline(ctx: ToolContext, args: dict[str, Any]) -> Any:
    submission_id = _required_int(args, "submission_id", minimum=1)
    from app.interfaces.http.submission.routes_editor import submission_timeline

    return await submission_timeline(submission_id, ctx.user, ctx.db)


async def _reports(ctx: ToolContext, args: dict[str, Any]) -> Any:
    submission_id = _required_int(args, "submission_id", minimum=1)
    from app.interfaces.http.submission.routes_editor import list_review_reports

    result = await list_review_reports(submission_id, ctx.user, ctx.db)
    return [item.model_dump(mode="json") for item in result]


# ---------------------------------------------------------------------------
# Academic discovery / reading / citation
# ---------------------------------------------------------------------------

MAX_MCP_FILE_BYTES = 8 * 1024 * 1024
MAX_CITATION_IDS = 20


def _site_url(path: str) -> str:
    from app.core.config import get_settings

    base = (get_settings().frontend_base_url or "https://rubbish.argjiemi.cn").rstrip("/")
    return f"{base}{path}"


def _paper_summary(resource: Any) -> dict[str, Any]:
    """A compact card for search results, not the whole catalog response."""
    return {
        "id": resource.id,
        "site_id": getattr(resource, "site_id", None),
        "slug": getattr(resource, "slug", None),
        "title": resource.title,
        "short_title": getattr(resource, "short_title", None),
        "type": resource.type,
        "content_track": getattr(resource, "content_track", None),
        "discipline": resource.discipline,
        "subdiscipline": getattr(resource, "subdiscipline", None),
        "year": resource.year,
        "authors": list(resource.authors or []),
        "venue": getattr(resource, "venue", None),
        "abstract": (getattr(resource, "abstract", "") or "")[:1200],
        "keywords": list(getattr(resource, "keywords", None) or []),
        "tags": list(getattr(resource, "tags", None) or []),
        "doi": getattr(resource, "doi", None),
        "url": _site_url(f"/catalog/{resource.id}"),
    }


async def _public_resource(ctx: ToolContext, resource_id: int) -> Any:
    from app.domain.catalog.models import Resource
    from app.domain.catalog.visibility import public_conditions

    resource = (
        await ctx.db.execute(
            select(Resource).where(
                Resource.id == resource_id,
                Resource.tenant_id == ctx.tenant_id,
                *public_conditions(),
            )
        )
    ).scalar_one_or_none()
    if resource is None:
        raise HTTPException(status_code=404, detail="论文不存在，或尚未公开")
    return resource


async def _paper_payload(ctx: ToolContext, resource_id: int) -> dict[str, Any]:
    from app.interfaces.http.catalog.routes import get_resource

    response = await get_resource(resource_id=resource_id, db=ctx.db, viewer=ctx.user)
    payload = response.model_dump(mode="json")
    payload["url"] = _site_url(f"/catalog/{resource_id}")
    payload["download_url"] = f"{_site_url(f'/api/catalog/{resource_id}/file')}"
    payload["citation_hint"] = (
        "用 get_paper_citation 取 BibTeX / RIS / GB/T 7714；引用时保留 site_id 或 DOI。"
    )
    return payload


async def _paper_fulltext(ctx: ToolContext, resource_id: int, max_chars: int) -> dict[str, Any]:
    from fastapi.responses import JSONResponse

    from app.interfaces.http.catalog.routes import get_resource_manuscript

    response = await get_resource_manuscript(
        resource_id=resource_id,
        if_none_match=None,
        db=ctx.db,
        viewer=ctx.user,
    )
    raw = bytes(response.body)
    media_type = str(getattr(response, "media_type", "") or "")
    if isinstance(response, JSONResponse) or "json" in media_type:
        try:
            detail = json.loads(raw.decode("utf-8", errors="replace"))
        except ValueError:
            detail = {"readable": False, "reason": raw.decode("utf-8", errors="replace")}
        return {"paper_id": resource_id, "readable": False, **detail}
    text = raw.decode("utf-8", errors="replace")
    total = len(text)
    clipped = text[:max_chars]
    return {
        "paper_id": resource_id,
        "readable": True,
        "content_type": media_type or "text/markdown",
        "chars": total,
        "truncated": total > len(clipped),
        "markdown": clipped,
        "download_url": _site_url(f"/api/catalog/{resource_id}/file"),
    }


def _gbt_citation(resource: Any, index: int) -> str:
    kind = {"paper": "J", "book": "M", "dataset": "DS", "tutorial": "EB/OL"}.get(
        str(resource.type), "Z"
    )
    authors = ", ".join(str(author) for author in (resource.authors or [])) or "佚名"
    venue = resource.venue or "Rubbish"
    entry = f"[{index}] {authors}. {resource.title}[{kind}]. {venue}, {resource.year}"
    if resource.volume:
        entry += f", {resource.volume}"
    if resource.issue:
        entry += f"({resource.issue})"
    if resource.pages:
        entry += f": {resource.pages}"
    entry += "."
    if resource.doi:
        entry += f" DOI: {resource.doi}."
    return entry


def _apa_citation(resource: Any) -> str:
    authors = ", ".join(str(author) for author in (resource.authors or [])) or "佚名"
    entry = f"{authors} ({resource.year}). {resource.title}."
    if resource.venue:
        entry += f" {resource.venue}"
        if resource.volume:
            entry += f", {resource.volume}"
        if resource.issue:
            entry += f"({resource.issue})"
        if resource.pages:
            entry += f", {resource.pages}"
        entry += "."
    if resource.doi:
        entry += f" https://doi.org/{resource.doi}"
    return entry


async def _citation_payload(ctx: ToolContext, args: dict[str, Any]) -> dict[str, Any]:
    # schema 把 style 标成 default=gbt7714，但处理器不能假设客户端一定会填；
    # 只给 paper_id 是最常见的调用方式，缺省时按 GB/T 7714 返回。
    raw_style = args.get("style") or args.get("format") or "gbt7714"
    style = str(raw_style).strip().lower().replace(" ", "_").replace("/", "_")
    aliases = {
        "gb_t_7714": "gbt7714",
        "gb_t7714": "gbt7714",
        "gbt_7714": "gbt7714",
        "gb7714": "gbt7714",
        "gb/t7714": "gbt7714",
    }
    style = aliases.get(style, style)
    if style not in ("bibtex", "ris", "gbt7714", "apa"):
        raise ToolInputError("style 只能是 bibtex、ris、gbt7714 或 apa")
    raw_ids = args.get("paper_ids")
    if not isinstance(raw_ids, list) or not raw_ids:
        single = args.get("paper_id")
        if single is not None:
            raw_ids = [single]
        else:
            raise ToolInputError("paper_ids 必须是非空数组")
    ids: list[int] = []
    for raw in raw_ids:
        try:
            value = int(raw)
        except (TypeError, ValueError) as exc:
            raise ToolInputError("paper_ids 只能包含整数") from exc
        if value < 1:
            raise ToolInputError("paper_ids 必须 >= 1")
        if value not in ids:
            ids.append(value)
    if len(ids) > MAX_CITATION_IDS:
        raise ToolInputError(f"一次最多导出 {MAX_CITATION_IDS} 篇")

    from app.domain.catalog.models import Resource
    from app.domain.catalog.visibility import public_conditions

    rows = (
        (
            await ctx.db.execute(
                select(Resource).where(
                    Resource.tenant_id == ctx.tenant_id,
                    Resource.id.in_(ids),
                    *public_conditions(),
                )
            )
        )
        .scalars()
        .all()
    )
    by_id = {row.id: row for row in rows}
    ordered = [by_id[paper_id] for paper_id in ids if paper_id in by_id]
    missing = [paper_id for paper_id in ids if paper_id not in by_id]
    if not ordered:
        raise HTTPException(status_code=404, detail="这些论文都不存在或尚未公开")

    if style in ("bibtex", "ris"):
        from app.domain.export.exporters import export_resources

        text = export_resources(style, ordered)
    elif style == "gbt7714":
        text = "\n".join(_gbt_citation(row, index) for index, row in enumerate(ordered, 1))
    else:
        text = "\n\n".join(_apa_citation(row) for row in ordered)

    return {
        "style": style,
        "paper_ids": [row.id for row in ordered],
        "missing_ids": missing,
        "citation": text,
        "items": [_paper_summary(row) for row in ordered],
    }


async def _search_papers(ctx: ToolContext, args: dict[str, Any]) -> Any:
    from app.interfaces.http.catalog.routes import list_resources

    page = _optional_int(args, "page", minimum=1) or 1
    page_size = min(_optional_int(args, "page_size", minimum=1) or 10, 30)
    result = await list_resources(
        type=_optional_text(args, "type", max_length=50),
        track=_optional_text(args, "track", max_length=20),
        paper_kind=_optional_text(args, "paper_kind", max_length=20),
        genre=_optional_text(args, "genre", max_length=20),
        discipline=_optional_text(args, "discipline", max_length=100),
        year=_optional_int(args, "year", minimum=1900),
        year_from=_optional_int(args, "year_from", minimum=1900),
        year_to=_optional_int(args, "year_to", minimum=1900),
        author=_optional_text(args, "author", max_length=100),
        owner=None,
        doi=_optional_text(args, "doi", max_length=200),
        volume=_optional_text(args, "volume", max_length=50),
        issue=_optional_text(args, "issue", max_length=50),
        issue_id=_optional_int(args, "issue_id", minimum=1),
        section=_optional_text(args, "section", max_length=40),
        issue_part=_optional_text(args, "issue_part", max_length=40),
        clc=_optional_text(args, "clc", max_length=10),
        tag=_optional_text(args, "tag", max_length=100),
        q=_optional_text(args, "q", max_length=80) or _optional_text(args, "query", max_length=80),
        page=page,
        page_size=page_size,
        count_only=False,
        sort=_optional_text(args, "sort", max_length=20),
        order=_optional_text(args, "order", max_length=10),
        seed=0,
        db=ctx.db,
        viewer=ctx.user,
    )
    return {
        "data": [_paper_summary(row) for row in result.data],
        "meta": result.meta.model_dump(mode="json"),
        "hint": "用 get_paper 读摘要，get_paper_fulltext 读正文，get_paper_citation 导出引用。",
    }


async def _get_paper(ctx: ToolContext, args: dict[str, Any]) -> Any:
    return await _paper_payload(ctx, _required_int(args, "paper_id", minimum=1))


async def _get_paper_fulltext(ctx: ToolContext, args: dict[str, Any]) -> Any:
    paper_id = _required_int(args, "paper_id", minimum=1)
    max_chars = min(_optional_int(args, "max_chars", minimum=1000) or 50_000, 200_000)
    return await _paper_fulltext(ctx, paper_id, max_chars)


async def _get_related_papers(ctx: ToolContext, args: dict[str, Any]) -> Any:
    from app.interfaces.http.catalog.routes import related_resources

    paper_id = _required_int(args, "paper_id", minimum=1)
    limit = min(_optional_int(args, "limit", minimum=1) or 4, 8)
    result = await related_resources(resource_id=paper_id, limit=limit, _viewer=ctx.user, db=ctx.db)
    return {
        "paper_id": paper_id,
        "data": [card.model_dump(mode="json") for card in result.data],
        "hint": "每条都带 reason；按 reason 判断它为什么相关，不要把它当引用证据。",
    }


async def _get_paper_citation(ctx: ToolContext, args: dict[str, Any]) -> Any:
    return await _citation_payload(ctx, args)


async def _search_thoughts(ctx: ToolContext, args: dict[str, Any]) -> Any:
    from app.interfaces.http.thoughts.routes import list_thoughts

    tab = _optional_text(args, "tab", max_length=10) or "latest"
    if tab not in ("latest", "hot"):
        raise ToolInputError("tab 只能是 latest 或 hot")
    page = _optional_int(args, "page", minimum=1) or 1
    page_size = min(_optional_int(args, "page_size", minimum=1) or 20, 50)
    result = await list_thoughts(
        tab=tab,  # type: ignore[arg-type]
        page=page,
        page_size=page_size,
        current_user=ctx.user,
        db=ctx.db,
    )
    return {"data": [item.model_dump(mode="json") for item in result.data], "meta": result.meta}


async def _publish_thought(ctx: ToolContext, args: dict[str, Any]) -> Any:
    _require_confirm(args, "发布短动态")
    from app.interfaces.http.thoughts.routes import ThoughtCreate, create_thought

    body = _required_text(args, "body", max_length=400)
    images = args.get("images") or []
    if not isinstance(images, list) or len(images) > 3:
        raise ToolInputError("images 最多 3 张图片链接")
    created = await create_thought(
        payload=ThoughtCreate(body=body, images=[str(x) for x in images]),
        current_user=ctx.user,
        db=ctx.db,
    )
    return {"thought": created.model_dump(mode="json"), "url": _site_url("/thoughts")}


async def _list_roundtables(ctx: ToolContext, args: dict[str, Any]) -> Any:
    from app.interfaces.http.roundtables.routes import list_roundtables

    rows = await list_roundtables(
        include_finished=bool(args.get("include_finished")),
        db=ctx.db,
    )
    return {
        "data": [r.model_dump(mode="json") for r in rows],
        "hint": "用 get_roundtable 查看某期圆桌的问题清单与开放时间。",
    }


async def _get_roundtable(ctx: ToolContext, args: dict[str, Any]) -> Any:
    from app.interfaces.http.roundtables.routes import get_roundtable

    row = await get_roundtable(
        roundtable_id=_required_int(args, "roundtable_id", minimum=1), db=ctx.db
    )
    payload = row.model_dump(mode="json")
    payload["url"] = _site_url(f"/roundtables/{row.id}")
    return payload


def _topic_summary(topic: Any) -> dict[str, Any]:
    board = getattr(topic, "board", None)
    author = getattr(topic, "author", None)
    return {
        "id": topic.id,
        "title": topic.title,
        "kind": getattr(topic, "kind", "discussion"),
        "board_slug": getattr(topic, "board_slug", None) or getattr(board, "slug", None),
        "board_name": getattr(topic, "board_name", None) or getattr(board, "name", None),
        "author": (
            getattr(author, "display_name", None) or getattr(author, "username", None) or None
        ),
        "reply_count": getattr(topic, "reply_count", 0),
        "answer_count": getattr(topic, "answer_count", 0),
        "view_count": getattr(topic, "view_count", 0),
        "created_at": getattr(topic, "created_at", None),
        "last_reply_at": getattr(topic, "last_reply_at", None),
        "url": _site_url(f"/forum/{topic.id}"),
    }


async def _search_forum(ctx: ToolContext, args: dict[str, Any]) -> Any:
    from app.interfaces.http.forum.routes import list_topics

    page = _optional_int(args, "page", minimum=1) or 1
    page_size = min(_optional_int(args, "page_size", minimum=1) or 10, 30)
    kind = _optional_text(args, "kind", max_length=20) or "all"
    if kind not in ("all", "discussion", "question"):
        raise ToolInputError("kind 只能是 all、discussion 或 question")
    sort = _optional_text(args, "sort", max_length=20) or "latest"
    if sort not in ("latest", "hot", "useful", "unanswered", "featured"):
        raise ToolInputError("sort 只能是 latest、hot、useful、unanswered 或 featured")
    result = await list_topics(
        board=_optional_text(args, "board", max_length=40),
        page=page,
        page_size=page_size,
        paper_id=_optional_int(args, "paper_id", minimum=1),
        kind=kind,  # type: ignore[arg-type]
        q=_optional_text(args, "q", max_length=80),
        stack=None,
        sort=sort,  # type: ignore[arg-type]
        include_pending=False,
        current_user=ctx.user,
        db=ctx.db,
    )
    return {
        "data": [_topic_summary(topic) for topic in result.data],
        "meta": result.meta,
        "hint": "用 get_forum_topic 读正文；论坛内容不是同行评议证据，引用时要标明来源。",
    }


async def _get_forum_topic(ctx: ToolContext, args: dict[str, Any]) -> Any:
    from app.interfaces.http.forum.routes import get_topic

    topic_id = _required_int(args, "topic_id", minimum=1)
    topic = await get_topic(topic_id=topic_id, db=ctx.db, current_user=ctx.user, count_view=False)
    payload = topic.model_dump(mode="json")
    payload["url"] = _site_url(f"/forum/{topic_id}")
    return payload


async def _get_author_profile(ctx: ToolContext, args: dict[str, Any]) -> Any:
    from app.api.users import get_public_profile

    username = _required_text(args, "username", max_length=50)
    profile = await get_public_profile(username=username, current_user=ctx.user, db=ctx.db)
    works = profile.get("works")
    topics = profile.get("topics")
    return {
        "user": profile.get("user"),
        "stats": profile.get("stats"),
        "works": works[:20] if isinstance(works, list) else [],
        "topics": topics[:10] if isinstance(topics, list) else [],
        "hint": "作品列表是公开目录；不要从互评角色或匿名稿反推作者身份。",
    }


# ---------------------------------------------------------------------------
# Author-side forum parity (CLI already supports these)
# ---------------------------------------------------------------------------


async def _list_my_topics(ctx: ToolContext, args: dict[str, Any]) -> Any:
    from app.interfaces.http.ai.author import my_topics

    limit = min(_optional_int(args, "limit", minimum=1) or 20, 50)
    return await my_topics(
        identity=ctx.identity,
        db=ctx.db,
        before_id=_optional_int(args, "before_id", minimum=1),
        limit=limit,
    )


async def _get_my_topic(ctx: ToolContext, args: dict[str, Any]) -> Any:
    from app.interfaces.http.ai.author import my_topic

    topic = await my_topic(
        topic_id=_required_int(args, "topic_id", minimum=1),
        identity=ctx.identity,
        db=ctx.db,
    )
    payload = topic.model_dump(mode="json")
    payload["url"] = _site_url(f"/forum/{topic.id}")
    return payload


async def _publish_my_topic(ctx: ToolContext, args: dict[str, Any]) -> Any:
    _require_confirm(args, "发布论坛主题")
    if ctx.request is None:
        raise ToolInputError("论坛发布工具只能通过 HTTP MCP 调用；缺少请求上下文")
    from app.interfaces.http.ai.author import publish_topic
    from app.interfaces.http.forum.routes import TopicCreate

    key = _required_text(args, "idempotency_key", max_length=100)
    allowed = {
        "kind",
        "title",
        "body",
        "is_fictional",
        "board_id",
        "board_slug",
        "paper_id",
        "toolbox_item_id",
        "passage",
        "cover_image_url",
        "project",
    }
    payload_data = {key_name: args[key_name] for key_name in allowed if key_name in args}
    try:
        payload = TopicCreate.model_validate(payload_data)
    except ValidationError as exc:
        raise ToolInputError(f"论坛主题字段校验失败：{exc.errors()}") from exc
    result = await publish_topic(
        request=ctx.request,
        payload=payload,
        identity=ctx.identity,
        db=ctx.db,
        key=key,
    )
    if hasattr(result, "model_dump"):
        result = result.model_dump(mode="json")
    return result


async def _edit_my_topic(ctx: ToolContext, args: dict[str, Any]) -> Any:
    _require_confirm(args, "修改论坛主题")
    from app.interfaces.http.ai.author import edit_topic
    from app.interfaces.http.forum.routes import TopicEditRequest

    allowed = {
        "title",
        "body",
        "board_id",
        "is_fictional",
        "paper_id",
        "clear_paper",
        "project",
        "cover_image_url",
    }
    payload_data = {key_name: args[key_name] for key_name in allowed if key_name in args}
    try:
        payload = TopicEditRequest.model_validate(payload_data)
    except ValidationError as exc:
        raise ToolInputError(f"论坛主题修改字段校验失败：{exc.errors()}") from exc
    result = await edit_topic(
        topic_id=_required_int(args, "topic_id", minimum=1),
        payload=payload,
        identity=ctx.identity,
        db=ctx.db,
    )
    return result.model_dump(mode="json")


async def _delete_my_topic(ctx: ToolContext, args: dict[str, Any]) -> Any:
    _require_confirm(args, "删除论坛主题")
    from app.interfaces.http.ai.author import delete_topic

    await delete_topic(
        topic_id=_required_int(args, "topic_id", minimum=1),
        identity=ctx.identity,
        db=ctx.db,
    )
    return {"deleted": True, "topic_id": _required_int(args, "topic_id", minimum=1)}


# ---------------------------------------------------------------------------
# Wallet, published revision and binary manuscript upload
# ---------------------------------------------------------------------------


async def _my_wallet(ctx: ToolContext, args: dict[str, Any]) -> Any:
    from app.domain.gamification import currency

    wallet = await currency.wallet_summary(ctx.db, ctx.user)
    return {
        "balance": wallet.get("balance"),
        "published_revision_cost": wallet.get("published_revision_cost"),
        "checked_in_today": wallet.get("checked_in_today"),
        "streak": wallet.get("streak"),
        "recent_transactions": wallet.get("recent", [])[:10],
        "hint": "修订已发表文章前先确认余额；revise_published_submission 会按次扣积分。",
    }


async def _revise_published(ctx: ToolContext, args: dict[str, Any]) -> Any:
    _require_confirm(args, "修订已发表文章")
    submission_id = _required_int(args, "submission_id", minimum=1)
    expected = _optional_int(args, "expected_latest_version", minimum=1)
    entry = await _get_or_404(ctx.db, submission_id, lock=True)
    if entry.submitted_by != ctx.user.id:
        raise HTTPException(status_code=403, detail="只能修订自己的已发表文章")
    if expected is not None and await _latest_version(ctx, entry) != expected:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "stale_revision",
                "message": "作品版本已变化，请重新 get_my_submission 后再修订",
            },
        )

    from app.interfaces.http.submission.routes import revise_published_submission
    from app.interfaces.http.submission.schemas import PublishedRevisionUpdate

    allowed = {
        "title",
        "authors",
        "year",
        "venue",
        "discipline",
        "subdiscipline",
        "keywords",
        "tags",
        "abstract",
        "preview",
        "license",
        "author_contributions",
        "funding",
        "coi_statement",
        "data_availability",
        "body_markdown",
        "change_note",
    }
    payload_data = {key_name: args[key_name] for key_name in allowed if key_name in args}
    try:
        payload = PublishedRevisionUpdate.model_validate(payload_data)
    except ValidationError as exc:
        raise ToolInputError(f"修订字段校验失败：{exc.errors()}") from exc
    result = await revise_published_submission(
        submission_id=submission_id,
        body=payload,
        current_user=ctx.user,
        db=ctx.db,
    )
    return result.model_dump(mode="json")


def _upload_from_args(ctx: ToolContext, args: dict[str, Any]) -> UploadFile:
    from starlette.datastructures import Headers
    from starlette.datastructures import UploadFile as StarletteUploadFile

    filename = _optional_text(args, "filename", max_length=200) or "manuscript.docx"
    raw_path = _optional_text(args, "file_path", max_length=1000)
    if raw_path:
        raise ToolInputError(
            "远程 MCP 不能读取客户端本地路径。请用 file_base64；本地 stdio 会替你读取 file_path。"
        )
    encoded = _optional_text(args, "file_base64", max_length=MAX_MCP_FILE_BYTES * 2)
    if not encoded:
        raise ToolInputError("缺少 file_base64（或本地 stdio 的 file_path）")
    try:
        data = base64.b64decode(re.sub(r"\s+", "", encoded), validate=True)
    except (ValueError, binascii.Error) as exc:
        raise ToolInputError("file_base64 不是合法的 Base64") from exc
    if not data:
        raise ToolInputError("上传文件为空")
    if len(data) > MAX_MCP_FILE_BYTES:
        raise ToolInputError(f"文件超过 {MAX_MCP_FILE_BYTES // (1024 * 1024)} MiB；大文件请用 CLI")
    content_type = (
        _optional_text(args, "content_type", max_length=100) or "application/octet-stream"
    )
    upload = StarletteUploadFile(
        file=io.BytesIO(data),
        size=len(data),
        filename=filename,
        headers=Headers({"content-type": content_type}),
    )
    return upload  # type: ignore[return-value]


def _without_file_args(args: dict[str, Any]) -> dict[str, Any]:
    return {
        key: value
        for key, value in args.items()
        if key not in ("file_base64", "file_path", "filename", "content_type")
    }


async def _preflight_file(ctx: ToolContext, args: dict[str, Any]) -> Any:
    upload = _upload_from_args(ctx, args)
    try:
        body = await file_manuscript_body(ctx, upload)
    finally:
        await upload.close()
    clean = _without_file_args(args)
    if not clean.get("abstract"):
        clean["abstract"] = body.strip()[:500]
    clean["body_markdown"] = body
    return await _preflight(ctx, clean)


async def _submit_file(ctx: ToolContext, args: dict[str, Any]) -> Any:
    upload = _upload_from_args(ctx, args)
    try:
        return await submit_manuscript(ctx, _without_file_args(args), original=upload)
    finally:
        await upload.close()


def _submission_schema(*, include_body: bool, include_idempotency: bool = False) -> dict[str, Any]:
    props: dict[str, Any] = {
        "title": {"type": "string", "maxLength": 1000},
        "track": {"type": "string", "enum": ["serious", "absurd"]},
        "publish_at": {"type": ["string", "null"], "format": "date-time"},
        "venue": {"type": "string"},
        "type": {
            "type": "string",
            "enum": ["paper", "book", "dataset", "tutorial"],
            "default": "paper",
        },
        "authors": {"type": "array", "items": {"type": "string"}, "minItems": 1},
        "author_affiliations": {"type": "array", "items": {"type": "string"}},
        "year": {"type": "integer"},
        "discipline": {"type": "string"},
        "subdiscipline": {"type": "string"},
        "article_section": {"type": "string"},
        "issue_part": {"type": "string"},
        "keywords": {"type": "array", "items": {"type": "string"}},
        "jel_codes": {"type": "array", "items": {"type": "string"}},
        "tags": {"type": "array", "items": {"type": "string"}},
        "abstract": {"type": "string", "maxLength": 20000},
        "preview": {"type": "string", "maxLength": 5000},
        "download_url": {"type": "string"},
        "external_url": {"type": "string"},
        "doi": {"type": "string"},
        "corresponding_author_email": {"type": "string"},
        "license": {"type": "string"},
        "author_contributions": {"type": "string"},
        "funding": {"type": "string"},
        "coi_statement": {"type": "string"},
        "data_availability": {"type": "string"},
        "confirm": {"type": "boolean"},
    }
    if include_body:
        props["body_markdown"] = {"type": "string", "maxLength": MAX_BODY_BYTES}
    if include_idempotency:
        props["idempotency_key"] = {"type": "string", "minLength": 8, "maxLength": 100}
    required = ["title", "authors", "year", "discipline", "abstract", "confirm"]
    if include_idempotency:
        required.append("idempotency_key")
    return {"type": "object", "properties": props, "required": required}


def _submission_file_schema(*, include_idempotency: bool = True) -> dict[str, Any]:
    schema = _submission_schema(include_body=False, include_idempotency=include_idempotency)
    schema["properties"].update(
        {
            "filename": {
                "type": "string",
                "maxLength": 200,
                "description": "原件文件名，如 manuscript.docx；保留扩展名以便识别格式",
            },
            "file_base64": {
                "type": "string",
                "description": "原件内容的 Base64；远程 MCP 上限 8 MiB，超大文件请用 CLI",
            },
            "file_path": {
                "type": "string",
                "description": "仅本地 stdio 使用；stdio 会读取后转成 file_base64",
            },
            "content_type": {"type": "string", "maxLength": 100},
        }
    )
    schema["properties"].pop("body_markdown", None)
    schema["required"] = [item for item in schema["required"] if item not in ("body_markdown",)]
    return schema


TOOL_SPECS: tuple[ToolSpec, ...] = (
    ToolSpec(
        "get_context",
        "读取当前 Token 的身份、角色、作用域、规则确认状态。任何工作流开始前先调用。",
        {"type": "object", "properties": {}},
        (SCOPE_PROFILE_READ,),
        _context,
    ),
    ToolSpec(
        "get_editorial_rules",
        "读取当前《写作与发布规范》版本、硬规则和推荐工具顺序。",
        {"type": "object", "properties": {}},
        (SCOPE_PROFILE_READ,),
        _rules,
    ),
    ToolSpec(
        "acknowledge_rules",
        "确认当前发布规范（写账号规则确认 + 审计）。只有用户明确要求代确认时才能调用。",
        {
            "type": "object",
            "properties": {
                "rules_version": {
                    "type": "string",
                    "description": "必须等于当前版本，先读 get_editorial_rules",
                },
                "confirm": {"type": "boolean", "description": "必须显式 true"},
            },
            "required": ["rules_version", "confirm"],
        },
        (SCOPE_SUBMISSION_WRITE,),
        _ack_rules,
    ),
    ToolSpec(
        "search_papers",
        "检索站内公开论文：关键词、学科、年份、作者、DOI、标签；返回题录、摘要与 site_id。",
        {
            "type": "object",
            "properties": {
                "q": {"type": "string", "maxLength": 80},
                "query": {
                    "type": "string",
                    "maxLength": 80,
                    "description": "q 的别名；二选一。",
                },
                "discipline": {"type": "string", "maxLength": 100},
                "type": {"type": "string", "maxLength": 50},
                "track": {"type": "string", "enum": ["paper", "essay"]},
                "paper_kind": {"type": "string", "enum": ["serious", "absurd"]},
                "genre": {
                    "type": "string",
                    "enum": ["joke", "fiction", "review", "guide", "essay", "poetry", "rant"],
                },
                "year": {"type": "integer", "minimum": 1900},
                "year_from": {"type": "integer", "minimum": 1900},
                "year_to": {"type": "integer", "minimum": 1900},
                "author": {"type": "string", "maxLength": 100},
                "doi": {"type": "string", "maxLength": 200},
                "tag": {"type": "string", "maxLength": 100},
                "clc": {"type": "string", "maxLength": 10},
                "page": {"type": "integer", "minimum": 1, "default": 1},
                "page_size": {"type": "integer", "minimum": 1, "maximum": 30, "default": 10},
                "sort": {
                    "type": "string",
                    "enum": [
                        "year",
                        "title",
                        "created_at",
                        "issue",
                        "published_at",
                        "random",
                        "popular",
                        "discussed",
                    ],
                },
                "order": {"type": "string", "enum": ["asc", "desc"]},
            },
        },
        (),
        _search_papers,
    ),
    ToolSpec(
        "get_paper",
        "读取一篇公开论文的完整题录、摘要、作者、关键词、下载入口与引用线索。",
        {
            "type": "object",
            "properties": {"paper_id": {"type": "integer", "minimum": 1}},
            "required": ["paper_id"],
        },
        (),
        _get_paper,
    ),
    ToolSpec(
        "get_paper_fulltext",
        "读取公开论文的 Markdown 正文；不可在线阅读时返回原因与下载入口。",
        {
            "type": "object",
            "properties": {
                "paper_id": {"type": "integer", "minimum": 1},
                "max_chars": {
                    "type": "integer",
                    "minimum": 1000,
                    "maximum": 200000,
                    "default": 50000,
                },
            },
            "required": ["paper_id"],
        },
        (),
        _get_paper_fulltext,
    ),
    ToolSpec(
        "get_related_papers",
        "读取一篇论文的站内相关研究；每条都带可解释的 reason，不当作引用证据。",
        {
            "type": "object",
            "properties": {
                "paper_id": {"type": "integer", "minimum": 1},
                "limit": {"type": "integer", "minimum": 1, "maximum": 8, "default": 4},
            },
            "required": ["paper_id"],
        },
        (),
        _get_related_papers,
    ),
    ToolSpec(
        "get_paper_citation",
        "按 BibTeX、RIS、GB/T 7714 或 APA 导出公开论文引用；缺字段会明确列出。",
        {
            "type": "object",
            "properties": {
                "paper_ids": {
                    "type": "array",
                    "items": {"type": "integer", "minimum": 1},
                    "minItems": 1,
                    "maxItems": MAX_CITATION_IDS,
                },
                "paper_id": {"type": "integer", "minimum": 1},
                "style": {
                    "type": "string",
                    "enum": ["bibtex", "ris", "gbt7714", "apa"],
                    "default": "gbt7714",
                },
                "format": {
                    "type": "string",
                    "enum": ["bibtex", "ris", "gbt7714", "apa"],
                    "description": "style 的别名；二选一。",
                },
            },
            "anyOf": [{"required": ["paper_ids"]}, {"required": ["paper_id"]}],
        },
        (),
        _get_paper_citation,
    ),
    ToolSpec(
        "search_forum",
        "检索站内公开论坛主题与讨论；论坛内容不是同行评议证据。",
        {
            "type": "object",
            "properties": {
                "q": {"type": "string", "maxLength": 80},
                "board": {"type": "string", "maxLength": 40},
                "kind": {"type": "string", "enum": ["all", "discussion", "question"]},
                "sort": {
                    "type": "string",
                    "enum": ["latest", "hot", "useful", "unanswered", "featured"],
                },
                "paper_id": {"type": "integer", "minimum": 1},
                "page": {"type": "integer", "minimum": 1, "default": 1},
                "page_size": {"type": "integer", "minimum": 1, "maximum": 30, "default": 10},
            },
        },
        (),
        _search_forum,
    ),
    ToolSpec(
        "get_forum_topic",
        "读取一个公开论坛主题的正文、作者、版块与关联作品。",
        {
            "type": "object",
            "properties": {"topic_id": {"type": "integer", "minimum": 1}},
            "required": ["topic_id"],
        },
        (),
        _get_forum_topic,
    ),
    ToolSpec(
        "get_author_profile",
        "读取公开作者主页：简介、统计、最近作品与讨论。",
        {
            "type": "object",
            "properties": {"username": {"type": "string", "maxLength": 50}},
            "required": ["username"],
        },
        (),
        _get_author_profile,
    ),
    ToolSpec(
        "preflight_submission",
        "投稿前干跑：字段校验、敏感词、站内相似度、正文质量与占位内容检查。不写库。",
        _submission_schema(include_body=True),
        (SCOPE_SUBMISSION_WRITE,),
        _preflight,
    ),
    ToolSpec(
        "submit_paper",
        "以当前账号投稿。正文写入 v1 版本快照；进入编辑队列，不会自动发表。",
        _submission_schema(include_body=True, include_idempotency=True),
        (SCOPE_SUBMISSION_WRITE,),
        _submit,
    ),
    ToolSpec(
        "preflight_submission_file",
        "上传 Word/PDF 前干跑：解析正文、字段校验、敏感词、站内相似度与质量检查。不写库。",
        _submission_file_schema(include_idempotency=False),
        (SCOPE_SUBMISSION_WRITE,),
        _preflight_file,
    ),
    ToolSpec(
        "submit_paper_file",
        "以 Word/PDF 原件投稿，同时从原件提取正文；进入编辑队列，不会自动发表。远程上限 8 MiB。",
        _submission_file_schema(include_idempotency=True),
        (SCOPE_SUBMISSION_WRITE,),
        _submit_file,
    ),
    ToolSpec(
        "list_my_submissions",
        "查看自己的投稿列表、状态、站内相似度与最新版本。",
        {
            "type": "object",
            "properties": {
                "status_filter": {"type": "string"},
                "before_id": {"type": "integer", "minimum": 1},
                "limit": {"type": "integer", "minimum": 1, "maximum": 50, "default": 20},
            },
        },
        (SCOPE_SUBMISSION_READ,),
        _list_own,
    ),
    ToolSpec(
        "get_my_submission",
        "读取自己的单篇作品；可要求返回 Markdown 正文。",
        {
            "type": "object",
            "properties": {
                "submission_id": {"type": "integer", "minimum": 1},
                "include_body": {"type": "boolean", "default": False},
            },
            "required": ["submission_id"],
        },
        (SCOPE_SUBMISSION_READ,),
        _get_own,
    ),
    ToolSpec(
        "get_my_submission_timeline",
        "作者查看自己作品的全流程时间线（匿名化互评成员）。",
        {
            "type": "object",
            "properties": {"submission_id": {"type": "integer", "minimum": 1}},
            "required": ["submission_id"],
        },
        (SCOPE_SUBMISSION_READ,),
        _my_timeline,
    ),
    ToolSpec(
        "get_my_submission_reports",
        "作者查看自己作品的互评意见（只给作者评论，不含审稿人身份）。",
        {
            "type": "object",
            "properties": {"submission_id": {"type": "integer", "minimum": 1}},
            "required": ["submission_id"],
        },
        (SCOPE_SUBMISSION_READ,),
        _my_reports,
    ),
    ToolSpec(
        "update_my_submission",
        "修改自己处于可编辑状态的作品题录。",
        {
            "type": "object",
            "properties": {
                "submission_id": {"type": "integer", "minimum": 1},
                "patch": {"type": "object", "description": "SubmissionUpdate 字段对象"},
                "expected_latest_version": {"type": "integer", "minimum": 1},
                "confirm": {"type": "boolean"},
            },
            "required": ["submission_id", "patch", "confirm"],
        },
        (SCOPE_SUBMISSION_WRITE,),
        _update_own,
    ),
    ToolSpec(
        "save_my_submission_body",
        "保存自己的 Markdown 正文（可编辑状态）。",
        {
            "type": "object",
            "properties": {
                "submission_id": {"type": "integer", "minimum": 1},
                "content": {"type": "string", "maxLength": MAX_BODY_BYTES},
                "expected_latest_version": {"type": "integer", "minimum": 1},
                "confirm": {"type": "boolean"},
            },
            "required": ["submission_id", "content", "confirm"],
        },
        (SCOPE_SUBMISSION_WRITE,),
        _save_body,
    ),
    ToolSpec(
        "resubmit_my_submission",
        "作者修回后重新提交，生成新版本并回到编辑队列。",
        {
            "type": "object",
            "properties": {
                "submission_id": {"type": "integer", "minimum": 1},
                "note": {"type": "string", "maxLength": 5000},
                "expected_latest_version": {"type": "integer", "minimum": 1},
                "confirm": {"type": "boolean"},
            },
            "required": ["submission_id", "confirm"],
        },
        (SCOPE_SUBMISSION_WRITE,),
        _resubmit,
    ),
    ToolSpec(
        "respond_to_reviewers",
        "作者逐条回复互评意见（Response to Reviewers）。",
        {
            "type": "object",
            "properties": {
                "submission_id": {"type": "integer", "minimum": 1},
                "response": {"type": "string", "maxLength": 20000},
                "confirm": {"type": "boolean"},
            },
            "required": ["submission_id", "response", "confirm"],
        },
        (SCOPE_SUBMISSION_WRITE,),
        _respond,
    ),
    ToolSpec(
        "withdraw_my_submission",
        "作者撤稿；保留版本、互评与审计。",
        {
            "type": "object",
            "properties": {
                "submission_id": {"type": "integer", "minimum": 1},
                "reason": {"type": "string", "minLength": 4, "maxLength": 2000},
                "confirm": {"type": "boolean"},
            },
            "required": ["submission_id", "reason", "confirm"],
        },
        (SCOPE_SUBMISSION_WRITE,),
        _withdraw,
    ),
    ToolSpec(
        "get_my_wallet",
        "读取积分余额、已发表修订价格与最近流水；修订已发表文章前先看一次。",
        {"type": "object", "properties": {}},
        (SCOPE_PROFILE_READ,),
        _my_wallet,
    ),
    ToolSpec(
        "revise_published_submission",
        "修订已发表文章：题录、作者、摘要与正文一起改，按次扣积分并同步公开页。必须 confirm=true。",
        {
            "type": "object",
            "properties": {
                "submission_id": {"type": "integer", "minimum": 1},
                "title": {"type": "string", "maxLength": 1000},
                "authors": {"type": "array", "items": {"type": "string"}, "minItems": 1},
                "year": {"type": "integer"},
                "venue": {"type": "string", "maxLength": 500},
                "discipline": {"type": "string", "maxLength": 100},
                "subdiscipline": {"type": "string", "maxLength": 100},
                "keywords": {"type": "array", "items": {"type": "string"}},
                "tags": {"type": "array", "items": {"type": "string"}},
                "abstract": {"type": "string", "maxLength": 20000},
                "preview": {"type": "string", "maxLength": 5000},
                "license": {"type": "string", "maxLength": 100},
                "author_contributions": {"type": "string", "maxLength": 5000},
                "funding": {"type": "string", "maxLength": 5000},
                "coi_statement": {"type": "string", "maxLength": 5000},
                "data_availability": {"type": "string", "maxLength": 5000},
                "body_markdown": {"type": "string", "maxLength": MAX_BODY_BYTES},
                "change_note": {"type": "string", "maxLength": 500},
                "expected_latest_version": {"type": "integer", "minimum": 1},
                "confirm": {"type": "boolean"},
            },
            "required": [
                "submission_id",
                "title",
                "authors",
                "year",
                "discipline",
                "abstract",
                "body_markdown",
                "confirm",
            ],
        },
        (SCOPE_SUBMISSION_WRITE,),
        _revise_published,
    ),
    ToolSpec(
        "list_my_topics",
        "查看自己署名的论坛主题、审核状态与时间。",
        {
            "type": "object",
            "properties": {
                "before_id": {"type": "integer", "minimum": 1},
                "limit": {"type": "integer", "minimum": 1, "maximum": 50, "default": 20},
            },
        },
        (SCOPE_FORUM_READ,),
        _list_my_topics,
    ),
    ToolSpec(
        "get_my_topic",
        "读取自己署名的一条论坛主题全文。",
        {
            "type": "object",
            "properties": {"topic_id": {"type": "integer", "minimum": 1}},
            "required": ["topic_id"],
        },
        (SCOPE_FORUM_READ,),
        _get_my_topic,
    ),
    ToolSpec(
        "publish_forum_topic",
        "以当前账号发布论坛主题或提问；必须 confirm=true 并带 idempotency_key。",
        {
            "type": "object",
            "properties": {
                "kind": {"type": "string", "enum": ["discussion", "question"]},
                "title": {"type": "string", "minLength": 2, "maxLength": 200},
                "body": {"type": "string", "maxLength": 20000},
                "is_fictional": {"type": "boolean"},
                "board_id": {"type": "integer", "minimum": 1},
                "board_slug": {"type": "string", "maxLength": 40},
                "paper_id": {"type": "integer", "minimum": 1},
                "toolbox_item_id": {"type": "integer", "minimum": 1},
                "passage": {"type": "object"},
                "cover_image_url": {"type": "string", "maxLength": 300},
                "project": {"type": "object"},
                "idempotency_key": {"type": "string", "minLength": 8, "maxLength": 100},
                "confirm": {"type": "boolean"},
            },
            "required": ["title", "confirm", "idempotency_key"],
        },
        (SCOPE_FORUM_WRITE,),
        _publish_my_topic,
    ),
    ToolSpec(
        "edit_my_topic",
        "修改自己署名的论坛主题；必须 confirm=true。",
        {
            "type": "object",
            "properties": {
                "topic_id": {"type": "integer", "minimum": 1},
                "title": {"type": "string", "minLength": 2, "maxLength": 200},
                "body": {"type": "string", "maxLength": 20000},
                "board_id": {"type": "integer", "minimum": 1},
                "is_fictional": {"type": "boolean"},
                "paper_id": {"type": "integer", "minimum": 1},
                "clear_paper": {"type": "boolean"},
                "project": {"type": "object"},
                "cover_image_url": {"type": "string", "maxLength": 300},
                "confirm": {"type": "boolean"},
            },
            "required": ["topic_id", "confirm"],
        },
        (SCOPE_FORUM_WRITE,),
        _edit_my_topic,
    ),
    ToolSpec(
        "delete_my_topic",
        "删除自己署名的论坛主题；必须 confirm=true。",
        {
            "type": "object",
            "properties": {
                "topic_id": {"type": "integer", "minimum": 1},
                "confirm": {"type": "boolean"},
            },
            "required": ["topic_id", "confirm"],
        },
        (SCOPE_FORUM_WRITE,),
        _delete_my_topic,
    ),
    ToolSpec(
        "list_my_review_assignments",
        "互评成员查看自己的邀请、截止时间和状态。",
        {
            "type": "object",
            "properties": {"status_filter": {"type": "string"}},
        },
        (SCOPE_REVIEW_READ,),
        _list_assignments,
    ),
    ToolSpec(
        "get_review_task",
        "互评成员读取一条分配任务和匿名稿正文。",
        {
            "type": "object",
            "properties": {"assignment_id": {"type": "integer", "minimum": 1}},
            "required": ["assignment_id"],
        },
        (SCOPE_REVIEW_READ,),
        _review_task,
    ),
    ToolSpec(
        "accept_review_assignment",
        "接受互评邀请（自动做作者同名/利益冲突检查）。",
        {
            "type": "object",
            "properties": {
                "assignment_id": {"type": "integer", "minimum": 1},
                "confirm": {"type": "boolean"},
            },
            "required": ["assignment_id", "confirm"],
        },
        (SCOPE_REVIEW_WRITE,),
        _accept_review,
    ),
    ToolSpec(
        "decline_review_assignment",
        "拒绝互评邀请并通知指派编辑。",
        {
            "type": "object",
            "properties": {
                "assignment_id": {"type": "integer", "minimum": 1},
                "confirm": {"type": "boolean"},
            },
            "required": ["assignment_id", "confirm"],
        },
        (SCOPE_REVIEW_WRITE,),
        _decline_review,
    ),
    ToolSpec(
        "submit_review_report",
        "提交五维/荒诞六维互评报告；AI 额外强制每维理由与正文证据各至少 10 字。",
        {
            "type": "object",
            "properties": {
                "assignment_id": {"type": "integer", "minimum": 1},
                "recommendation": {
                    "type": "string",
                    "enum": ["accept", "minor_revision", "major_revision", "reject"],
                },
                "scores": {"type": "object", "description": "含 rubric_version/track/dimensions"},
                "comments_to_editor": {"type": "string", "maxLength": 20000},
                "comments_to_author": {"type": "string", "minLength": 30, "maxLength": 20000},
                "is_anonymous": {"type": "boolean", "default": True},
                "confirm": {"type": "boolean"},
            },
            "required": [
                "assignment_id",
                "recommendation",
                "scores",
                "comments_to_author",
                "confirm",
            ],
        },
        (SCOPE_REVIEW_WRITE,),
        _submit_review,
    ),
    ToolSpec(
        "get_editor_workbench",
        "内容台四栏（待指派/互评中/修改中/待复核）的计数与最近条目；默认每栏 5 条。",
        {
            "type": "object",
            "properties": {
                "limit": {"type": "integer", "minimum": 1, "maximum": 20, "default": 5},
            },
        },
        (SCOPE_EDITORIAL_READ,),
        _workbench,
    ),
    ToolSpec(
        "list_triage_queue",
        "基础检查队列（最早提交优先）。",
        {
            "type": "object",
            "properties": {
                "page": {"type": "integer", "minimum": 1, "default": 1},
                "page_size": {"type": "integer", "minimum": 1, "maximum": 100, "default": 20},
            },
        },
        (SCOPE_EDITORIAL_READ,),
        _triage_queue,
    ),
    ToolSpec(
        "list_reviewer_candidates",
        "可指派的互评成员与可解释匹配分。",
        {
            "type": "object",
            "properties": {
                "submission_id": {"type": "integer", "minimum": 1},
                "limit": {"type": "integer", "minimum": 1, "maximum": 200, "default": 100},
            },
        },
        (SCOPE_EDITORIAL_READ,),
        _reviewers,
    ),
    ToolSpec(
        "triage_submission",
        "基础检查：送互评 / 退回修改 / 补材料 / 直接不通过。",
        {
            "type": "object",
            "properties": {
                "submission_id": {"type": "integer", "minimum": 1},
                "decision": {
                    "type": "string",
                    "enum": [
                        "send_to_review",
                        "return_for_revision",
                        "request_materials",
                        "desk_reject",
                    ],
                },
                "note": {"type": "string", "maxLength": 2000},
                "expected_status": {"type": "string"},
                "expected_latest_version": {"type": "integer", "minimum": 1},
                "confirm": {"type": "boolean"},
            },
            "required": [
                "submission_id",
                "decision",
                "expected_status",
                "expected_latest_version",
                "confirm",
            ],
        },
        (SCOPE_EDITORIAL_TRIAGE,),
        _triage,
    ),
    ToolSpec(
        "assign_reviewer",
        "给作品指派一位互评成员；作者、同名、利益冲突由服务端硬拦截。",
        {
            "type": "object",
            "properties": {
                "submission_id": {"type": "integer", "minimum": 1},
                "reviewer_id": {"type": "integer", "minimum": 1},
                "due_date": {"type": "string", "description": "ISO 8601，可选"},
                "expected_status": {"type": "string"},
                "expected_latest_version": {"type": "integer", "minimum": 1},
                "confirm": {"type": "boolean"},
            },
            "required": [
                "submission_id",
                "reviewer_id",
                "expected_status",
                "expected_latest_version",
                "confirm",
            ],
        },
        (SCOPE_EDITORIAL_TRIAGE,),
        _assign,
    ),
    ToolSpec(
        "get_editor_submission",
        "编辑读取任意作品的完整题录与状态；可附带 Markdown 正文。",
        {
            "type": "object",
            "properties": {
                "submission_id": {"type": "integer", "minimum": 1},
                "include_body": {"type": "boolean", "default": False},
            },
            "required": ["submission_id"],
        },
        (SCOPE_EDITORIAL_READ,),
        _editor_submission,
    ),
    ToolSpec(
        "get_submission_timeline",
        "作品全流程时间线（发布、版本、邀请、报告、作者回复、裁决）。",
        {
            "type": "object",
            "properties": {"submission_id": {"type": "integer", "minimum": 1}},
            "required": ["submission_id"],
        },
        (SCOPE_EDITORIAL_READ,),
        _timeline,
    ),
    ToolSpec(
        "get_submission_reports",
        "读取一篇作品的全部互评报告（编辑视角）。",
        {
            "type": "object",
            "properties": {"submission_id": {"type": "integer", "minimum": 1}},
            "required": ["submission_id"],
        },
        (SCOPE_EDITORIAL_READ,),
        _reports,
    ),
    ToolSpec(
        "decide_submission",
        "终审决定：通过/小改/大改/不通过。必须带 expected_status 与 expected_latest_version 防陈旧决策。",
        {
            "type": "object",
            "properties": {
                "submission_id": {"type": "integer", "minimum": 1},
                "decision": {
                    "type": "string",
                    "enum": ["accept", "minor_revision", "major_revision", "reject"],
                },
                "expected_status": {"type": "string"},
                "expected_latest_version": {"type": "integer", "minimum": 1},
                "editor_note": {"type": "string", "maxLength": 5000},
                "publication_status": {
                    "type": "string",
                    "enum": ["published", "draft"],
                    "default": "published",
                },
                "force_accept_d_grade": {"type": "boolean", "default": False},
                "accept_after_revision": {"type": "boolean", "default": False},
                "arbitration_note": {"type": "string", "maxLength": 5000},
                "confirm": {"type": "boolean"},
            },
            "required": [
                "submission_id",
                "decision",
                "expected_status",
                "expected_latest_version",
                "confirm",
            ],
        },
        (SCOPE_EDITORIAL_DECIDE,),
        _decide,
    ),
    ToolSpec(
        "search_thoughts",
        "浏览社区短动态（想法）：最新或热门，返回正文、配图、作者、赞数与评论数。",
        {
            "type": "object",
            "properties": {
                "tab": {"type": "string", "enum": ["latest", "hot"], "default": "latest"},
                "page": {"type": "integer", "minimum": 1, "default": 1},
                "page_size": {"type": "integer", "minimum": 1, "maximum": 50, "default": 20},
            },
        },
        (SCOPE_FORUM_READ,),
        _search_thoughts,
    ),
    ToolSpec(
        "publish_thought",
        "发布一条短动态（≤200 字、最多 3 张图，每日 10 条）。写操作，必须显式 confirm=true。",
        {
            "type": "object",
            "properties": {
                "body": {"type": "string", "minLength": 1, "maxLength": 200},
                "images": {"type": "array", "items": {"type": "string"}, "maxItems": 3},
                "confirm": {"type": "boolean"},
            },
            "required": ["body", "confirm"],
        },
        (SCOPE_FORUM_WRITE,),
        _publish_thought,
    ),
    ToolSpec(
        "list_roundtables",
        "列出社区圆桌专题（默认只返回进行中的），含标题、引子、开放时间与问题数。",
        {
            "type": "object",
            "properties": {"include_finished": {"type": "boolean", "default": False}},
        },
        (SCOPE_FORUM_READ,),
        _list_roundtables,
    ),
    ToolSpec(
        "get_roundtable",
        "读取一期圆桌专题的完整信息与问题清单（含回答数、已解决标记）。",
        {
            "type": "object",
            "properties": {"roundtable_id": {"type": "integer", "minimum": 1}},
            "required": ["roundtable_id"],
        },
        (SCOPE_FORUM_READ,),
        _get_roundtable,
    ),
)

_TOOL_BY_NAME = {tool.name: tool for tool in TOOL_SPECS}

# Public catalog grouping. Keep this explicit: a new tool must choose a shelf,
# otherwise the catalog page would silently bury it under "其他".
TOOL_GROUP_ORDER: tuple[tuple[str, str], ...] = (
    ("start", "开始之前"),
    ("research", "检索与阅读"),
    ("forum", "论坛"),
    ("writing", "写作与投稿"),
    ("review", "审稿"),
    ("editorial", "编辑与终审"),
    ("account", "账户与积分"),
)

_TOOL_GROUP: dict[str, str] = {
    "get_context": "start",
    "get_editorial_rules": "start",
    "acknowledge_rules": "start",
    "search_papers": "research",
    "get_paper": "research",
    "get_paper_fulltext": "research",
    "get_related_papers": "research",
    "get_paper_citation": "research",
    "get_author_profile": "research",
    "search_forum": "forum",
    "get_forum_topic": "forum",
    "search_thoughts": "forum",
    "publish_thought": "forum",
    "list_roundtables": "forum",
    "get_roundtable": "forum",
    "list_my_topics": "forum",
    "get_my_topic": "forum",
    "publish_forum_topic": "forum",
    "edit_my_topic": "forum",
    "delete_my_topic": "forum",
    "preflight_submission": "writing",
    "submit_paper": "writing",
    "preflight_submission_file": "writing",
    "submit_paper_file": "writing",
    "list_my_submissions": "writing",
    "get_my_submission": "writing",
    "get_my_submission_timeline": "writing",
    "get_my_submission_reports": "writing",
    "update_my_submission": "writing",
    "save_my_submission_body": "writing",
    "resubmit_my_submission": "writing",
    "respond_to_reviewers": "writing",
    "withdraw_my_submission": "writing",
    "revise_published_submission": "writing",
    "list_my_review_assignments": "review",
    "get_review_task": "review",
    "accept_review_assignment": "review",
    "decline_review_assignment": "review",
    "submit_review_report": "review",
    "get_editor_workbench": "editorial",
    "list_triage_queue": "editorial",
    "list_reviewer_candidates": "editorial",
    "triage_submission": "editorial",
    "assign_reviewer": "editorial",
    "get_editor_submission": "editorial",
    "get_submission_timeline": "editorial",
    "get_submission_reports": "editorial",
    "decide_submission": "editorial",
    "get_my_wallet": "account",
}

# Catalog honesty: the page may only offer "试跑" where a public, read-only
# call can succeed with a normal token and does not depend on the caller's
# private IDs. Everything else stays copy-only, with a note that the example
# uses demo identities.
READ_ONLY_TOOLS: frozenset[str] = frozenset(
    {
        "get_context",
        "get_editorial_rules",
        "search_papers",
        "get_paper",
        "get_paper_fulltext",
        "get_related_papers",
        "get_paper_citation",
        "get_author_profile",
        "search_forum",
        "get_forum_topic",
        "search_thoughts",
        "list_roundtables",
        "get_roundtable",
        "list_my_topics",
        "get_my_topic",
        "list_my_submissions",
        "get_my_submission",
        "get_my_submission_timeline",
        "get_my_submission_reports",
        "list_my_review_assignments",
        "get_review_task",
        "get_editor_workbench",
        "list_triage_queue",
        "list_reviewer_candidates",
        "get_editor_submission",
        "get_submission_timeline",
        "get_submission_reports",
        "get_my_wallet",
    }
)

TRYABLE_TOOLS: frozenset[str] = frozenset(
    {
        "get_context",
        "get_editorial_rules",
        "search_papers",
        "get_paper",
        "get_paper_fulltext",
        "get_related_papers",
        "get_paper_citation",
        "get_author_profile",
        "search_forum",
        "get_forum_topic",
        "search_thoughts",
        "list_roundtables",
        "get_roundtable",
    }
)

_ROLE_LABELS = {
    "user": "作者 / 成员",
    "reviewer": "互评成员",
    "editor": "编辑",
    "editor_in_chief": "主编 / 终审",
}


def _public_parameters(schema: dict[str, Any]) -> list[dict[str, Any]]:
    """Compact, display-only parameter rows; never expose the raw JSON Schema."""
    properties = schema.get("properties") if isinstance(schema, dict) else None
    if not isinstance(properties, dict):
        return []
    required = schema.get("required") if isinstance(schema, dict) else None
    required_names = set(required) if isinstance(required, list) else set()
    rows: list[dict[str, Any]] = []
    for name, prop in properties.items():
        if not isinstance(prop, dict):
            prop = {}
        kind = prop.get("type") or ("array" if "items" in prop else "value")
        if isinstance(kind, list):
            kind = " / ".join(str(item) for item in kind)
        enum = prop.get("enum")
        rows.append(
            {
                "name": str(name),
                "type": str(kind),
                "required": name in required_names,
                "description": str(prop.get("description") or "")[:400],
                "enum": [str(item) for item in enum[:10]] if isinstance(enum, list) else [],
            }
        )
    return rows


def public_tool_catalog() -> dict[str, Any]:
    """The human-readable MCP directory.

    This function is deliberately pure: it reads the in-process registry and
    returns names, descriptions and parameter summaries. It never returns a
    handler, credential, token or tenant-specific data, so it is safe to serve
    without authentication.
    """
    from app.interfaces.http.ai.prompts import list_prompts

    order = {key: index for index, (key, _label) in enumerate(TOOL_GROUP_ORDER)}
    prompts = list_prompts()
    tools: list[dict[str, Any]] = []
    for tool in TOOL_SPECS:
        group = _TOOL_GROUP.get(tool.name, "其他")
        tools.append(
            {
                "name": tool.name,
                "group": group,
                "description": tool.description,
                "role": _required_role(tool),
                "role_label": _ROLE_LABELS.get(_required_role(tool), _required_role(tool)),
                "scopes": list(tool.scopes),
                "parameters": _public_parameters(tool.input_schema),
                "example": tool_example(tool.name),
                "read_only": tool.name in READ_ONLY_TOOLS,
                "tryable": tool.name in TRYABLE_TOOLS,
            }
        )
    tools.sort(key=lambda item: (order.get(item["group"], 99), item["name"]))
    return {
        "tools": tools,
        "prompts": prompts,
        "resources": list(RESOURCE_TEMPLATES),
        "groups": [
            {"key": key, "label": label, "count": sum(1 for tool in tools if tool["group"] == key)}
            for key, label in TOOL_GROUP_ORDER
        ],
        "counts": {
            "tools": len(tools),
            "prompts": len(prompts),
            "resources": len(RESOURCE_TEMPLATES),
        },
    }


def _required_role(tool: ToolSpec) -> str:
    """工具所需的最低真实角色。

    直接调用路由函数会绕过 FastAPI 的 Depends；角色门禁必须在调度器
    再执行一次，否则“建 Token 时是编辑、后来被降级”的账号仍能继续裁决。
    """
    if SCOPE_EDITORIAL_DECIDE in tool.scopes:
        return "editor_in_chief"
    if SCOPE_EDITORIAL_READ in tool.scopes or SCOPE_EDITORIAL_TRIAGE in tool.scopes:
        return "editor"
    if SCOPE_REVIEW_READ in tool.scopes or SCOPE_REVIEW_WRITE in tool.scopes:
        return "reviewer"
    return "user"


def tools_for_scopes(scopes: list[str], role: str | None = None) -> list[dict[str, Any]]:
    from app.api.deps import PERMISSION_RANK

    items: list[dict[str, Any]] = []
    for tool in TOOL_SPECS:
        if not all(scope in scopes for scope in tool.scopes):
            continue
        if (
            role is not None
            and PERMISSION_RANK.get(role, 0) < PERMISSION_RANK[_required_role(tool)]
        ):
            continue
        items.append(
            {
                "name": tool.name,
                "description": tool.description,
                "inputSchema": tool.input_schema,
            }
        )
    return items


def _mcp_result(value: Any, *, is_error: bool = False) -> dict[str, Any]:
    return {
        "content": [
            {
                "type": "text",
                "text": json.dumps(
                    jsonable_encoder(value), ensure_ascii=False, separators=(",", ":")
                ),
            }
        ],
        "isError": is_error,
    }


async def execute_tool(
    ctx: ToolContext, name: str, arguments: dict[str, Any] | None
) -> dict[str, Any]:
    tool = _TOOL_BY_NAME.get(name)
    if tool is None:
        return _mcp_result({"error": f"未知工具：{name}"}, is_error=True)
    missing = [scope for scope in tool.scopes if scope not in ctx.identity.scopes]
    if missing:
        return _mcp_result(
            {
                "error": "missing_scope",
                "required": list(tool.scopes),
                "missing": missing,
                "message": "Token 权限不足，请到设置 → AI 接入重新授权。",
            },
            is_error=True,
        )
    # 直接调路由函数不会触发 Depends；真实角色必须在这里再验一次。
    from app.api.deps import PERMISSION_RANK, effective_permission_role

    actual_role = await effective_permission_role(ctx.db, ctx.user)
    required_role = _required_role(tool)
    if PERMISSION_RANK[actual_role] < PERMISSION_RANK[required_role]:
        return _mcp_result(
            {
                "error": "role_required",
                "required_role": required_role,
                "actual_role": actual_role,
                "message": "账号当前角色低于该工具要求；Token 作用域不能替代真实角色。",
            },
            is_error=True,
        )
    try:
        result = await tool.handler(ctx, dict(arguments or {}))
    except HTTPException as exc:
        detail = exc.detail
        return _mcp_result(
            {
                "error": detail if isinstance(detail, dict) else str(detail),
                "status": exc.status_code,
            },
            is_error=True,
        )
    except ToolInputError as exc:
        return _mcp_result({"error": str(exc), "status": 400}, is_error=True)
    except ValidationError as exc:
        return _mcp_result({"error": "参数校验失败", "details": exc.errors()}, is_error=True)
    except Exception as exc:  # keep the MCP process alive; log through caller
        return _mcp_result({"error": f"{type(exc).__name__}: {exc}", "status": 500}, is_error=True)
    return _mcp_result(result, is_error=False)


# ---------------------------------------------------------------------------
# MCP resources: stable context a client can attach without calling a tool
# ---------------------------------------------------------------------------

RESOURCE_TEMPLATES: tuple[dict[str, Any], ...] = (
    {
        "uriTemplate": "rubbish://paper/{paper_id}",
        "name": "论文题录与摘要",
        "description": "公开论文的题录、摘要、作者、关键词与下载入口。",
        "mimeType": "application/json",
    },
    {
        "uriTemplate": "rubbish://paper/{paper_id}/fulltext",
        "name": "论文正文",
        "description": "公开论文的 Markdown 正文；不可读时返回原因。",
        "mimeType": "text/markdown",
    },
    {
        "uriTemplate": "rubbish://topic/{topic_id}",
        "name": "论坛主题",
        "description": "公开论坛主题的正文、作者、版块与关联作品。",
        "mimeType": "application/json",
    },
    {
        "uriTemplate": "rubbish://author/{username}",
        "name": "作者主页",
        "description": "公开作者简介、统计、最近作品与讨论。",
        "mimeType": "application/json",
    },
    {
        "uriTemplate": "rubbish://submission/{submission_id}",
        "name": "我的投稿",
        "description": "当前 Token 所属账号的一条投稿；需要 submission:read。",
        "mimeType": "application/json",
    },
)


async def list_resources(ctx: ToolContext) -> list[dict[str, Any]]:
    """A small, stable index. Large collections stay behind tools."""
    resources: list[dict[str, Any]] = [
        {
            "uri": "rubbish://rules/current",
            "name": "当前写作与发布规范",
            "description": "硬规则、规范版本与工具顺序。",
            "mimeType": "application/json",
        },
        {
            "uri": "rubbish://papers/recent",
            "name": "最近公开论文",
            "description": "按发布时间排序的 10 篇公开论文卡片。",
            "mimeType": "application/json",
        },
    ]
    if SCOPE_PROFILE_READ in ctx.identity.scopes:
        resources.insert(
            1,
            {
                "uri": "rubbish://me/profile",
                "name": "我的身份与 Token",
                "description": "当前账号、角色、作用域与规范确认状态。",
                "mimeType": "application/json",
            },
        )
    if SCOPE_SUBMISSION_READ in ctx.identity.scopes:
        resources.append(
            {
                "uri": "rubbish://me/submissions",
                "name": "我的投稿",
                "description": "最近 10 条投稿及状态。",
                "mimeType": "application/json",
            }
        )
    if SCOPE_FORUM_READ in ctx.identity.scopes:
        resources.append(
            {
                "uri": "rubbish://me/topics",
                "name": "我的论坛主题",
                "description": "最近 10 条自己署名的主题。",
                "mimeType": "application/json",
            }
        )
    return resources


async def read_resource(ctx: ToolContext, uri: str) -> dict[str, Any]:
    parsed = urlparse(uri)
    if parsed.scheme != "rubbish":
        raise ToolInputError("资源 URI 必须以 rubbish:// 开头")
    host = (parsed.netloc or "").lower()
    parts = [unquote(part) for part in parsed.path.split("/") if part]

    def require(*scopes: str) -> None:
        missing = [scope for scope in scopes if scope not in ctx.identity.scopes]
        if missing:
            raise HTTPException(
                status_code=403,
                detail={
                    "error": "missing_scope",
                    "required": list(scopes),
                    "missing": missing,
                    "message": "Token 权限不足，请到设置 → AI 接入重新授权。",
                },
            )

    if host == "rules" and parts == ["current"]:
        value = await _rules(ctx, {})
        return _resource_content(uri, value, "application/json")
    if host == "me" and parts == ["profile"]:
        require(SCOPE_PROFILE_READ)
        value = await _context(ctx, {})
        return _resource_content(uri, value, "application/json")
    if host == "me" and parts == ["submissions"]:
        require(SCOPE_SUBMISSION_READ)
        value = await _list_own(ctx, {"limit": 10})
        return _resource_content(uri, value, "application/json")
    if host == "me" and parts == ["topics"]:
        require(SCOPE_FORUM_READ)
        value = await _list_my_topics(ctx, {"limit": 10})
        return _resource_content(uri, value, "application/json")
    if host == "papers" and parts == ["recent"]:
        value = await _search_papers(
            ctx, {"page_size": 10, "sort": "published_at", "order": "desc"}
        )
        return _resource_content(uri, value, "application/json")
    if host == "paper" and len(parts) in (1, 2):
        try:
            paper_id = int(parts[0])
        except ValueError as exc:
            raise ToolInputError("论文 id 必须是整数") from exc
        if len(parts) == 2 and parts[1] == "fulltext":
            value = await _paper_fulltext(ctx, paper_id, 50_000)
            return _resource_content(uri, value, "text/markdown")
        value = await _paper_payload(ctx, paper_id)
        return _resource_content(uri, value, "application/json")
    if host == "topic" and len(parts) == 1:
        try:
            topic_id = int(parts[0])
        except ValueError as exc:
            raise ToolInputError("主题 id 必须是整数") from exc
        value = await _get_forum_topic(ctx, {"topic_id": topic_id})
        return _resource_content(uri, value, "application/json")
    if host == "author" and len(parts) == 1:
        value = await _get_author_profile(ctx, {"username": parts[0]})
        return _resource_content(uri, value, "application/json")
    if host == "submission" and len(parts) == 1:
        require(SCOPE_SUBMISSION_READ)
        try:
            submission_id = int(parts[0])
        except ValueError as exc:
            raise ToolInputError("投稿 id 必须是整数") from exc
        value = await _get_own(ctx, {"submission_id": submission_id, "include_body": True})
        return _resource_content(uri, value, "application/json")
    raise ToolInputError(f"未知资源：{uri}")


def _resource_content(uri: str, value: Any, mime_type: str) -> dict[str, Any]:
    if isinstance(value, str):
        text = value
    else:
        text = json.dumps(jsonable_encoder(value), ensure_ascii=False, indent=2)
    return {"contents": [{"uri": uri, "mimeType": mime_type, "text": text}]}


__all__ = [
    "RESOURCE_TEMPLATES",
    "TOOL_SPECS",
    "ToolContext",
    "ToolSpec",
    "execute_tool",
    "list_resources",
    "read_resource",
    "tools_for_scopes",
]
