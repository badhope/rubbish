"""Personal API tokens, the MCP tool gateway and a remote MCP endpoint.

Auth model:
- `/api/ai/tokens/*`, `/api/ai/capabilities` use the normal browser session.
- Tool calls use a personal `rbk_...` token and never accept a password.
- `/api/mcp` speaks JSON-RPC 2.0 so a remote MCP client can use one URL.

The token is not a second permission system: every tool handler calls the
same domain route as the UI, so role gates, rules acknowledgement, moderation,
similarity checks, quality thresholds, snapshots and audit all still run.
"""

from __future__ import annotations

import secrets
from datetime import timedelta
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, status
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app import __version__ as SERVER_VERSION
from app.api.deps import effective_permission_role, get_current_user, require_tenant_id
from app.core.db import get_db
from app.core.time import utcnow
from app.interfaces.http.ai.author import router as author_router
from app.interfaces.http.ai.prompts import PromptInputError, get_prompt, list_prompts
from app.interfaces.http.ai.scopes import (
    ALL_SCOPES,
    SCOPE_LABELS,
    TOKEN_PREFIX,
    TokenIdentity,
    allowed_scopes_for_user,
    effective_scopes,
    get_api_token_identity,
    normalize_requested_scopes,
    scopes_for_role,
    token_hash,
)
from app.interfaces.http.ai.tools import (
    RESOURCE_TEMPLATES,
    ToolContext,
    ToolInputError,
    execute_tool,
    list_resources,
    public_tool_catalog,
    read_resource,
    tools_for_scopes,
)
from app.models import ApiToken, AuditLog, User

router = APIRouter(prefix="/ai", tags=["ai"])
router.include_router(author_router)
mcp_router = APIRouter(prefix="/mcp", tags=["mcp"])

PROTOCOL_VERSION = "2024-11-05"


class TokenCreate(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    scopes: list[str] | None = None
    expires_days: int = Field(default=90, ge=7, le=365)


class TokenUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=60)
    scopes: list[str] | None = None


class ToolCallBody(BaseModel):
    name: str
    arguments: dict[str, Any] = Field(default_factory=dict)


def _token_row(token: ApiToken) -> dict[str, Any]:
    now = utcnow()
    revoked = token.revoked_at is not None
    expired = token.expires_at is not None and token.expires_at <= now
    return {
        "id": token.id,
        "name": token.name,
        "prefix": token.token_prefix,
        "scopes": effective_scopes(token.scopes),
        "created_at": token.created_at,
        "last_used_at": token.last_used_at,
        "expires_at": token.expires_at,
        "revoked_at": token.revoked_at,
        "status": "revoked" if revoked else ("expired" if expired else "active"),
        "request_count": token.request_count,
    }


def _audit(
    db: AsyncSession, user: User, action: str, token_id: int, payload: dict[str, Any]
) -> None:
    db.add(
        AuditLog(
            tenant_id=user.tenant_id,
            actor_user_id=user.id,
            action=action,
            target_type="api_token",
            target_id=str(token_id),
            payload=payload,
        )
    )


@router.get("/capabilities")
async def capabilities(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    role = await effective_permission_role(db, current_user)
    allowed = scopes_for_role(role)
    base = str(request.base_url).rstrip("/")
    return {
        "permission_role": role,
        "allowed_scopes": [{"scope": scope, "label": SCOPE_LABELS[scope]} for scope in allowed],
        "all_scopes": [{"scope": scope, "label": SCOPE_LABELS[scope]} for scope in ALL_SCOPES],
        "remote_mcp_url": f"{base}/api/mcp",
        "transport": "streamable-http-json",
        "protocol_version": PROTOCOL_VERSION,
        "server_version": SERVER_VERSION,
        "auth": "Authorization: Bearer rbk_... 或 X-API-Key: rbk_...",
        "tools_count": len(tools_for_scopes(allowed)),
        "prompts_count": len(list_prompts()),
        "resources_count": len(RESOURCE_TEMPLATES),
        "capabilities": ["tools", "prompts", "resources"],
    }


@router.get("/tokens")
async def list_tokens(
    include_revoked: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    tenant_id = require_tenant_id()
    stmt = select(ApiToken).where(
        ApiToken.tenant_id == tenant_id,
        ApiToken.user_id == current_user.id,
    )
    if not include_revoked:
        stmt = stmt.where(ApiToken.revoked_at.is_(None))
    rows = (await db.execute(stmt.order_by(ApiToken.id.desc()))).scalars().all()
    return {"data": [_token_row(row) for row in rows], "count": len(rows)}


@router.post("/tokens", status_code=status.HTTP_201_CREATED)
async def create_token(
    body: TokenCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    tenant_id = require_tenant_id()
    role = await effective_permission_role(db, current_user)
    allowed = await allowed_scopes_for_user(db, current_user)
    try:
        scopes = normalize_requested_scopes(body.scopes, allowed)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if not scopes:
        raise HTTPException(status_code=422, detail="至少选择一个作用域")
    raw = TOKEN_PREFIX + secrets.token_urlsafe(36)
    row = ApiToken(
        tenant_id=tenant_id,
        user_id=current_user.id,
        name=body.name.strip(),
        token_hash=token_hash(raw),
        token_prefix=raw[:12],
        scopes=" ".join(scopes),
        expires_at=utcnow() + timedelta(days=body.expires_days),
    )
    db.add(row)
    await db.flush()
    _audit(db, current_user, "ai.token.create", row.id, {"scopes": scopes, "role": role})
    await db.commit()
    await db.refresh(row)
    return {
        "token": raw,
        "warning": "明文只显示这一次；服务端只保存 SHA-256。",
        **(await _token_detail(row, current_user, db)),
    }


async def _token_detail(row: ApiToken, user: User, db: AsyncSession) -> dict[str, Any]:
    require_tenant_id()
    allowed = await allowed_scopes_for_user(db, user)
    return {
        "id": row.id,
        "name": row.name,
        "prefix": row.token_prefix,
        "scopes": effective_scopes(row.scopes),
        "allowed_scopes": allowed,
        "expires_at": row.expires_at,
    }


@router.patch("/tokens/{token_id}")
async def update_token(
    token_id: int,
    body: TokenUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    tenant_id = require_tenant_id()
    row = (
        await db.execute(
            select(ApiToken).where(
                ApiToken.id == token_id,
                ApiToken.tenant_id == tenant_id,
                ApiToken.user_id == current_user.id,
                ApiToken.revoked_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Token 不存在或已撤销")
    allowed = await allowed_scopes_for_user(db, current_user)
    if body.name is not None:
        row.name = body.name.strip()
    if body.scopes is not None:
        try:
            scopes = normalize_requested_scopes(body.scopes, allowed)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        if not scopes:
            raise HTTPException(status_code=422, detail="至少保留一个作用域")
        row.scopes = " ".join(scopes)
    _audit(db, current_user, "ai.token.update", row.id, {"scopes": effective_scopes(row.scopes)})
    await db.commit()
    await db.refresh(row)
    return await _token_detail(row, current_user, db)


@router.delete("/tokens/{token_id}")
async def revoke_token(
    token_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    tenant_id = require_tenant_id()
    row = (
        await db.execute(
            select(ApiToken).where(
                ApiToken.id == token_id,
                ApiToken.tenant_id == tenant_id,
                ApiToken.user_id == current_user.id,
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Token 不存在")
    if row.revoked_at is None:
        row.revoked_at = utcnow()
        _audit(db, current_user, "ai.token.revoke", row.id, {"prefix": row.token_prefix})
        await db.commit()
    return {"id": row.id, "revoked": True}


@router.get("/me")
async def me(identity: TokenIdentity = Depends(get_api_token_identity)) -> dict[str, Any]:
    return {
        "user": {
            "id": identity.user.id,
            "username": identity.user.username,
            "display_name": identity.user.display_name,
        },
        "token": {
            "id": identity.token.id,
            "name": identity.token.name,
            "prefix": identity.token.token_prefix,
            "scopes": identity.scopes,
        },
        "rules": {
            "current_version": identity.user.rules_ack_version,
        },
    }


@router.get("/tools")
async def list_tools(
    identity: TokenIdentity = Depends(get_api_token_identity),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    role = await effective_permission_role(db, identity.user)
    return {"tools": tools_for_scopes(identity.scopes, role)}


@router.post("/tools/call")
async def call_tool(
    body: ToolCallBody,
    request: Request,
    background_tasks: BackgroundTasks,
    identity: TokenIdentity = Depends(get_api_token_identity),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    ctx = ToolContext(identity=identity, db=db, request=request, background_tasks=background_tasks)
    return await execute_tool(ctx, body.name, body.arguments)


# ---------------------------------------------------------------------------
# Remote MCP (JSON-RPC 2.0, streamable HTTP JSON responses)
# ---------------------------------------------------------------------------


def _rpc_error(request_id: Any, code: int, message: str, data: Any = None) -> dict[str, Any]:
    error: dict[str, Any] = {"code": code, "message": message}
    if data is not None:
        error["data"] = data
    return {"jsonrpc": "2.0", "id": request_id, "error": error}


def _rpc_result(request_id: Any, result: Any) -> dict[str, Any]:
    return {"jsonrpc": "2.0", "id": request_id, "result": result}


@mcp_router.get("/catalog")
async def mcp_catalog() -> dict[str, Any]:
    """Public directory of tools, prompts and resources.

    The authenticated ``tools/list`` stays scope-filtered. This endpoint only
    describes what can exist, so a reader can decide whether connecting a
    client is worth it before creating a token.
    """
    return {
        "server_version": SERVER_VERSION,
        "protocol_version": PROTOCOL_VERSION,
        "auth": "Authorization: Bearer rbk_... 或 X-API-Key: rbk_...",
        **public_tool_catalog(),
    }


@mcp_router.post("")
async def mcp_endpoint(
    request: Request,
    background_tasks: BackgroundTasks,
    identity: TokenIdentity = Depends(get_api_token_identity),
    db: AsyncSession = Depends(get_db),
) -> Response:
    try:
        payload = await request.json()
    except Exception:
        return JSONResponse(_rpc_error(None, -32700, "Parse error"), status_code=400)
    if not isinstance(payload, dict):
        return JSONResponse(_rpc_error(None, -32600, "Invalid Request"), status_code=400)
    method = payload.get("method")
    request_id = payload.get("id")
    params = payload.get("params") or {}
    if not isinstance(method, str):
        return JSONResponse(_rpc_error(request_id, -32600, "Invalid Request"), status_code=400)
    if request_id is None and method.startswith("notifications/"):
        return Response(status_code=202)

    if method == "initialize":
        return JSONResponse(
            _rpc_result(
                request_id,
                {
                    "protocolVersion": PROTOCOL_VERSION,
                    "capabilities": {
                        "tools": {"listChanged": False},
                        "prompts": {"listChanged": False},
                        "resources": {"subscribe": False, "listChanged": False},
                    },
                    "serverInfo": {"name": "si6-mcp", "version": SERVER_VERSION},
                    "instructions": (
                        "SI6 学术社区 MCP。做研究先 search_papers / search_forum，再 "
                        "get_paper / get_paper_fulltext；引用用 get_paper_citation。"
                        "写作先 get_context / get_editorial_rules，投稿前 preflight_submission；"
                        "审稿用 get_review_task 与 submit_review_report；编辑决定必须带 "
                        "expected_status 与 expected_latest_version。prompts 里有 literature_map、"
                        "paper_critique、citation_audit、revision_response、review_report、"
                        "submission_check 七条工作流。"
                    ),
                },
            )
        )
    if method == "ping":
        return JSONResponse(_rpc_result(request_id, {}))
    if method == "tools/list":
        role = await effective_permission_role(db, identity.user)
        return JSONResponse(
            _rpc_result(request_id, {"tools": tools_for_scopes(identity.scopes, role)})
        )
    if method == "tools/call":
        name = params.get("name") if isinstance(params, dict) else None
        arguments = params.get("arguments") if isinstance(params, dict) else None
        if not isinstance(name, str):
            return JSONResponse(
                _rpc_error(request_id, -32602, "tools/call 缺少 name"), status_code=400
            )
        result = await execute_tool(
            ToolContext(
                identity=identity, db=db, request=request, background_tasks=background_tasks
            ),
            name,
            arguments or {},
        )
        return JSONResponse(_rpc_result(request_id, result))
    if method == "resources/list":
        return JSONResponse(
            _rpc_result(
                request_id, {"resources": await list_resources(ToolContext(identity, db, request))}
            )
        )
    if method == "resources/templates/list":
        return JSONResponse(
            _rpc_result(request_id, {"resourceTemplates": list(RESOURCE_TEMPLATES)})
        )
    if method == "resources/read":
        uri = params.get("uri") if isinstance(params, dict) else None
        if not isinstance(uri, str) or not uri:
            return JSONResponse(
                _rpc_error(request_id, -32602, "resources/read 缺少 uri"), status_code=400
            )
        try:
            content = await read_resource(ToolContext(identity, db, request), uri)
        except (HTTPException, ToolInputError) as exc:
            detail = exc.detail if isinstance(exc, HTTPException) else str(exc)
            return JSONResponse(_rpc_error(request_id, -32602, "资源读取失败", detail))
        return JSONResponse(_rpc_result(request_id, content))
    if method == "prompts/list":
        return JSONResponse(_rpc_result(request_id, {"prompts": list_prompts()}))
    if method == "prompts/get":
        name = params.get("name") if isinstance(params, dict) else None
        arguments = params.get("arguments") if isinstance(params, dict) else None
        if not isinstance(name, str) or not name:
            return JSONResponse(
                _rpc_error(request_id, -32602, "prompts/get 缺少 name"), status_code=400
            )
        try:
            prompt = get_prompt(name, arguments if isinstance(arguments, dict) else {})
        except PromptInputError as exc:
            return JSONResponse(_rpc_error(request_id, -32602, str(exc)))
        return JSONResponse(_rpc_result(request_id, prompt))
    return JSONResponse(
        _rpc_error(request_id, -32601, f"Method not found: {method}"), status_code=200
    )


@mcp_router.get("")
async def mcp_get() -> Response:
    return JSONResponse(
        {"detail": "This MCP endpoint accepts JSON-RPC POST; SSE is not enabled."},
        status_code=405,
        headers={"Allow": "POST"},
    )
