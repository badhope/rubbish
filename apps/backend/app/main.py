"""FastAPI application entrypoint.

Composes: lifespan (DB + modules) → middleware (tenant, security, CORS) →
core routers → module routers.
"""

from __future__ import annotations

import logging
import mimetypes
import os
import re
from collections.abc import AsyncIterator
from contextlib import AsyncExitStack, asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from sqlalchemy.ext.asyncio import AsyncSession
from tenacity import (
    before_sleep_log,
    retry,
    retry_if_exception_type,
    stop_after_attempt,
    wait_fixed,
)

from app import __version__
from app.api import (
    access,
    admin,
    auth,
    capabilities,
    gdpr,
    health,
    me,
    metrics,
    modules,
    privacy,
    seo,
    tenant_hosts,
    two_factor,
    users,
    webauthn,
)
from app.api.oidc import router as oidc_router
from app.core.academic_agent_bridge import (
    AcademicAgentContextMiddleware,
    configure_embedded_agent,
    embedded_agent_lifespan,
    get_agent_app,
)
from app.core.auth_wall import AuthWallMiddleware
from app.core.bootstrap import run_bootstrap
from app.core.config import settings
from app.core.db import check_db_connection, dispose_engine, get_db
from app.core.errors import DomainBlockedError
from app.core.logging import configure_logging, get_logger
from app.core.mainland_gate import MainlandGateMiddleware
from app.core.modules import load_all, registry
from app.core.monitoring import init_monitoring
from app.core.rate_limit_store import close_rate_limiter_store
from app.core.region_access import RegionAccessMiddleware
from app.core.tenant import TenantContextMiddleware
from app.domain.jobs.worker import register_handler, start_jobs_worker, stop_jobs_worker
from app.domain.release.scheduler import start_release_scheduler, stop_release_scheduler
from app.domain.submission.security import FileSecurityError
from app.domain.workflow_scheduler import start_workflow_scheduler, stop_workflow_scheduler
from app.middleware.csrf import CSRFMiddleware
from app.middleware.metrics import HTTPMetricsMiddleware
from app.middleware.rate_limit import RateLimitMiddleware
from app.middleware.security_headers import SecurityHeadersMiddleware

configure_logging()
logger = get_logger("rubbish.startup")


_HASHED_ASSET_RE = re.compile(r"-[A-Za-z0-9_-]{8,}\.[A-Za-z0-9]+$")
_STATIC_MEDIA_PREFIXES = (
    "sections/",
    "brand/",
    "textures/",
    "editorial/",
    "scenes/",
    "immersive/",
    "archive/",
    "home/",
    "stickers/",
    "templates/",
    "pdfjs/",
)


def _static_cache_control(full_path: str, filename: str) -> str | None:
    """缓存策略：带内容哈希的构建产物长缓存；静态配图按周；其余交给默认 no-cache。

    永乐大典阅读器挂在 ``/book-reader/<slug>/``，有自己的 ``assets/``。
    之前这些路径不属于根 ``/assets/``，被统一盖成 ``no-cache, must-revalidate``，
    每次打开都要回源校验几百 KB 的 JS/CSS。
    """
    normalized = full_path.lstrip("/")
    if "/assets/" in f"/{normalized}" and _HASHED_ASSET_RE.search(filename):
        return "public, max-age=31536000, immutable"
    if normalized.startswith(_STATIC_MEDIA_PREFIXES) or filename in {
        "favicon.svg",
        "favicon.ico",
        "apple-touch-icon.png",
    }:
        return "public, max-age=604800"
    return None


# Sentry must be initialised before the FastAPI app is constructed so its
# auto-instrumentation can wrap the ASGI app. No-op when DSN is unset.
init_monitoring()

# 在导入原智能体子应用之前先完成其环境变量配置。
configure_embedded_agent()


@retry(
    stop=stop_after_attempt(settings.db_startup_retries + 1),
    wait=wait_fixed(settings.db_startup_retry_delay),
    retry=retry_if_exception_type(Exception),
    before_sleep=before_sleep_log(logger, logging.WARNING),
    reraise=True,
)
async def _verify_db_with_retry() -> None:
    """Verify DB connectivity; tenacity retries up to ``db_startup_retries`` times."""
    await check_db_connection()
    logger.info("database_connection_verified")


async def _warn_if_db_role_bypasses_rls() -> None:
    """superuser 绕过 RLS（FORCE ROW LEVEL SECURITY 也无效）。

    生产以 superuser 连库时租户隔离形同虚设，打 error 级告警提示改用
    rubbish_app 角色（infra/pg-init/01-app-role.sh 或
    migrations-sql/20261117_rls_app_role.sql）。
    """
    from sqlalchemy import text

    from app.core.db import engine

    if engine.dialect.name != "postgresql":
        return
    async with engine.connect() as conn:
        is_super = await conn.scalar(
            text("SELECT rolsuper FROM pg_roles WHERE rolname = current_user")
        )
    if is_super:
        logger.error(
            "rls_bypassed_by_superuser",
            hint="应用以 superuser 连库，RLS 租户隔离不生效；请改用非 superuser "
            "角色 rubbish_app（见 DEPLOY.md 与 migrations-sql/20261117_rls_app_role.sql）",
        )


# Load enabled modules eagerly so their routers are available when the
# app is constructed. Module __init__ only registers manifests (no I/O),
# so this is safe to run at import time.
load_all()
logger.info(
    "modules_loaded",
    count=len(registry),
    names=[m for m in registry.all_metadata()],
)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Application lifespan: verify DB → bootstrap → yield → dispose."""
    if settings.is_production:
        for flag in (
            "csrf_enabled",
            "captcha_required_for_registration",
            "require_2fa_for_admin",
        ):
            if not getattr(settings, flag):
                logger.warning("hardening_disabled_in_production", flag=flag)
    if not settings.is_test:
        await _verify_db_with_retry()
        if settings.is_production:
            await _warn_if_db_role_bypasses_rls()
        await run_bootstrap()
        # Access switches live in tenants.settings and are read at the
        # request edge. Load them once after bootstrap creates the tenant;
        # admin writes refresh this snapshot immediately.
        from app.core.site_settings import refresh_access_policy

        try:
            await refresh_access_policy()
        except Exception:
            logger.exception("access_policy_load_failed")
        # 这两个调度器此前只定义了函数、没有在 lifespan 里启动；生产上
        # “定时发布”和“逾期提醒”因此永远不会触发。现在统一启动，并在
        # 退出时取消，避免测试进程残留后台任务。
        start_release_scheduler()
        start_workflow_scheduler()
        from app.interfaces.http.export.jobs import export_documents_job, export_issue_job

        register_handler("export.documents", export_documents_job)
        register_handler("export.issue", export_issue_job)
        start_jobs_worker()

    async with AsyncExitStack() as stack:
        if not settings.is_test:
            # 完整智能体（SI6 学术助手）与主进程共享生命周期。
            await stack.enter_async_context(embedded_agent_lifespan())
        try:
            yield
        finally:
            if not settings.is_test:
                await stop_workflow_scheduler()
                await stop_release_scheduler()
                await stop_jobs_worker()
                # Close the rate-limiter store (releases the Redis client) before
                # tearing down the engine / other resources that may depend on it.
                await close_rate_limiter_store()
                await dispose_engine()
                logger.info("database_engine_disposed")


# --- SPA 回落白名单 ---------------------------------------------------------
# 只有这些顶层路由才回落到 index.html。没有白名单时，任何拼错的地址
# （/this-page-does-not-exist）都会拿到 200 + 首页，搜索引擎会当有效页收录。
_RESERVED_SOFT_404 = frozenset({"docs", "openapi.json", "redoc", "docs/oauth2-redirect"})
# 已并入别处或下线的旧索引页；前缀仍服务详情页时，只拦截这个精确地址。
_RETIRED_EXACT_PATHS = frozenset(
    {
        "fields",
        "collections",
        "studio/moderation",
        "admin/community-ops",
        "auth",
        "u",
        "series",
        "submissions",
        "submissions/new",
        "submissions/pending",
        "practice/library",
        "practice/wrong",
        "practice/favorites",
        "practice/stats",
        "practice/history",
    }
)
_SPA_ROUTE_PREFIXES = frozenset(
    {
        "403",
        "about",
        "accessibility",
        "admin",
        # The section fronts, the guidelines and homepage news.
        "advances",
        "ai-lab",
        "guidelines",
        "inquiry",
        "news",
        "open",
        "perspectives",
        "rubbish",
        "atlas",
        "auth",
        "books",
        "catalog",
        "collections",
        "departments",
        "explore",
        "fields",
        "forgot-password",
        "issues",
        "forum",
        "toolbox",
        "clients",
        "appeals",
        "me",
        "messages",
        "login",
        "ops-print",
        "practice",
        "privacy",
        "thoughts",
        "register",
        "reading-groups",
        "reset-password",
        "restore-account",
        "search",
        "series",
        "share",
        "status",
        "submissions",
        "studio",
        "write",
        "tags",
        "verify-email",
        "guide",
        "u",
    }
)

app = FastAPI(
    title=settings.app_name,
    version=__version__,
    docs_url="/docs" if not settings.is_production else None,
    redoc_url="/redoc" if not settings.is_production else None,
    openapi_url="/openapi.json" if not settings.is_production else None,
    lifespan=lifespan,
)

# QA-only machine identity. No-op unless RUBBISH_QA_AUTOLOGIN_USER is set.
if settings.qa_autologin_user:
    from app.core.qa_auth import install_qa_auth

    install_qa_auth(app)


# --- Exception handlers ---


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    from app.core.tenant import REQUEST_ID_CTX

    request_id = REQUEST_ID_CTX.get()
    errors = []
    for err in exc.errors():
        loc = ".".join(str(part) for part in err.get("loc", []))
        errors.append(
            {
                "field": loc,
                "message": err.get("msg", "Invalid value"),
                "type": err.get("type", "value_error"),
            }
        )
    return JSONResponse(
        status_code=422,
        content={
            "status": 422,
            "title": "Validation error",
            "type": "https://httpstatuses.org/422",
            "instance": str(request.url.path),
            "detail": "Validation error",
            "errors": errors,
            "trace_id": request_id or "",
        },
        headers={"Content-Type": "application/problem+json"},
    )


@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException) -> JSONResponse:
    from app.core.tenant import REQUEST_ID_CTX

    request_id = REQUEST_ID_CTX.get()
    exc_headers = exc.headers or {}
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "status": exc.status_code,
            "title": "HTTP error",
            "type": f"https://httpstatuses.org/http-{exc.status_code}",
            "instance": str(request.url.path),
            "detail": exc.detail,
            "trace_id": request_id or "",
        },
        headers={
            **exc_headers,
            "Content-Type": "application/problem+json",
        },
    )


@app.exception_handler(DomainBlockedError)
async def domain_blocked_exception_handler(
    request: Request, exc: DomainBlockedError
) -> JSONResponse:
    from app.core.tenant import REQUEST_ID_CTX

    request_id = REQUEST_ID_CTX.get()
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "status": exc.status_code,
            "title": "Request blocked",
            "type": f"https://httpstatuses.org/http-{exc.status_code}",
            "instance": str(request.url.path),
            "detail": exc.detail,
            "trace_id": request_id or "",
        },
        headers={"Content-Type": "application/problem+json"},
    )


@app.exception_handler(FileSecurityError)
async def file_security_exception_handler(request: Request, exc: FileSecurityError) -> JSONResponse:
    from app.core.tenant import REQUEST_ID_CTX

    request_id = REQUEST_ID_CTX.get()
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "status": exc.status_code,
            "title": "File security",
            "type": f"https://httpstatuses.org/http-{exc.status_code}",
            "instance": str(request.url.path),
            "detail": exc.detail,
            "trace_id": request_id or "",
        },
        headers={"Content-Type": "application/problem+json"},
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    """Catch all unhandled exceptions; never leak stack traces to clients."""
    from app.core.tenant import REQUEST_ID_CTX

    request_id = REQUEST_ID_CTX.get()
    logger.error(
        "unhandled_exception",
        method=request.method,
        path=request.url.path,
        request_id=request_id,
        error=str(exc),
        exc_info=True,
    )
    detail = "Internal server error"
    if settings.debug:
        detail = f"{type(exc).__name__}: {exc}"
    return JSONResponse(status_code=500, content={"detail": detail})


# --- Middleware stack (note: FastAPI is LIFO — last added runs first) ---
#
# Execution order on inbound request (registered here bottom-up):
#   1. TenantContextMiddleware   (resolves tenant, sets request_id)
#   2. RateLimitMiddleware        (per-IP + per-auth-path throttling)
#   3. SecurityHeadersMiddleware (CSP, X-Frame, X-API-Version)
#   4. CORSMiddleware
#   5. TrustedHostMiddleware (production only)
# Tenant MUST run before auth, because auth depends on tenant scope.
app.add_middleware(CSRFMiddleware)
app.add_middleware(
    RateLimitMiddleware,
    default_per_minute=settings.rate_limit_per_minute,
    read_per_minute=settings.read_rate_limit_per_minute,
)
app.add_middleware(SecurityHeadersMiddleware)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=settings.cors_methods,
    allow_headers=settings.cors_headers,
    # The SPA reads Retry-After to back off on 429 and surfaces request IDs
    # in diagnostics. Browsers only expose simple response headers by
    # default, so name these explicitly (dev cross-origin; production is
    # same-origin and unaffected).
    expose_headers=["Retry-After", "X-Request-ID", "X-Trace-ID", "X-Has-More", "X-Next-Before-Id"],
)

if settings.is_production:
    from fastapi.middleware.trustedhost import TrustedHostMiddleware

    app.add_middleware(TrustedHostMiddleware, allowed_hosts=settings.allowed_hosts_list)

# Tenant must be outermost — register LAST so it runs first.
app.add_middleware(TenantContextMiddleware)

# 完整智能体请求携带 SI6 access token；把用户 id 放进 ContextVar，
# 供嵌入的学术工具读取当前用户的学术数据（AuthWall 在外层已验签）。
app.add_middleware(AcademicAgentContextMiddleware)

# HTTP metrics middleware — registers AFTER tenant so scope["route"] is
# populated by FastAPI's router, but before the app processes the request.
app.add_middleware(HTTPMetricsMiddleware)

# Global login wall: every business /api request needs a valid Bearer token,
# except the explicit sign-in/recovery/health allowlist.
app.add_middleware(AuthWallMiddleware)

# Regional access sits outside the auth wall: it sets the region cookie for
# the SPA, blocks anonymous restricted-region API calls, and lets overseas
# guests through to the read-only article/forum allowlist below.
app.add_middleware(RegionAccessMiddleware)

# Mainland gate is retained for emergency use but is off now that the site has
# a regional access policy. Register it last so, if re-enabled, it can still
# show its password page before the regional/auth layers run.
app.add_middleware(MainlandGateMiddleware)


# --- Core routers (always present) ---
# Health probes at root (Kubernetes convention) and under /api.
app.include_router(health.router)
app.include_router(access.router, include_in_schema=False)
app.include_router(health.api_router, prefix="/api")
# Metrics at root for Prometheus scrapers.
app.include_router(metrics.router)
# All other core routers under /api.
# Privacy is also mounted at root so it's accessible without /api prefix.
# 前端只保留 AppShell 版 /privacy。裸 HTML 版继续以 /api/privacy 提供，
# 但不再抢占根路由，否则直接打开 URL 和站内 <Link> 会看到两套不同文案。
app.include_router(privacy.router, prefix="/api")
# Feature availability for the SPA (email delivery, SSO, registration).
app.include_router(capabilities.router, prefix="/api")
# Crawler surface: robots.txt + sitemap.xml (must precede the SPA catch-all).
app.include_router(seo.router)
app.include_router(two_factor.router, prefix="/api")
app.include_router(gdpr.router, prefix="/api")
app.include_router(auth.router, prefix="/api")
app.include_router(users.router, prefix="/api")
app.include_router(me.router, prefix="/api")
app.include_router(admin.router, prefix="/api")
app.include_router(tenant_hosts.router, prefix="/api")
app.include_router(modules.router, prefix="/api")

# Discovery projection (catalog + forum + follows); read-only, no new tables.
from app.interfaces.http.explore.routes import router as explore_router  # noqa: E402

app.include_router(explore_router, prefix="/api")

# Unified public search across works, threads, members and tags.
from app.interfaces.http.search.routes import router as search_router  # noqa: E402

app.include_router(search_router, prefix="/api")

# Personal API tokens + MCP gateway (author / reviewer / editorial workflows).
# These routers authenticate `rbk_...` tokens themselves; the login wall
# below lets only that prefix through the two MCP-capable prefixes.
from app.interfaces.http.ai.routes import mcp_router  # noqa: E402
from app.interfaces.http.ai.routes import router as ai_router  # noqa: E402

app.include_router(ai_router, prefix="/api")
app.include_router(mcp_router, prefix="/api")

from app.api import telemetry  # noqa: E402

app.include_router(telemetry.router, prefix="/api")
# OAI-PMH 2.0 元数据收割端点（DOAJ/CNKI/图书馆联盟索引对接，根路径挂载）。
# WebAuthn / Passkeys as an alternative to TOTP 2FA.
app.include_router(webauthn.router, prefix="/api")
# OIDC routes always mount; each endpoint 503s when OIDC is not configured
# (default). This avoids a shape change when an operator flips the env flag.
app.include_router(oidc_router, prefix="/api")


# --- Module routers (loaded dynamically at startup) ---
for name, module_router in registry.all_routers():
    app.include_router(module_router, prefix="/api")
    logger.info("module_router_mounted", module=name, prefix=f"/api/{name}")

# --- 通用媒体上传（/api/media/images）：作品正文与论坛共用，
#     不把论文图片塞进论坛语义的路径里。 ---
from app.interfaces.http.media.routes import router as media_router  # noqa: E402

app.include_router(media_router, prefix="/api")
logger.info("module_router_mounted", module="media", prefix="/api/media")

# --- 互评成员/主编工作台（独立路由，与 review 模块主路由分开挂载，
#     路径前缀 /review/workbench 与 /editor/workbench） ---
from app.interfaces.http.review.workbench import router as workbench_router  # noqa: E402

app.include_router(workbench_router, prefix="/api")
logger.info("module_router_mounted", module="workbench", prefix="/api")

# --- 评论审核后台（/api/admin/comments）：comments 模块的 admin 子路由，
#     不经过模块 registry（registry 每模块只挂一个 router），这里显式挂载。
from app.interfaces.http.admin_preflight.routes import (  # noqa: E402
    router as admin_preflight_router,
)
from app.interfaces.http.comments.admin_routes import router as comments_admin_router  # noqa: E402

app.include_router(comments_admin_router, prefix="/api")
app.include_router(admin_preflight_router, prefix="/api")
logger.info("module_router_mounted", module="comments_admin", prefix="/api/admin/comments")


# --- SI6 学术助手：智能体内核挂在 /api/academic-agent ---
# 必须在 SPA catch-all 之前挂载；子应用的路由自带 /api 前缀，宿主挂载路径只负责
# 命名空间隔离。外层 AuthWall + AcademicAgentContextMiddleware 保证只有已登录
# 的 SI6 用户能访问，且每个用户的智能体数据按本地映射账号隔离。
app.mount("/api/academic-agent", get_agent_app())
logger.info("academic_agent_mounted", prefix="/api/academic-agent")


# HEAD / 给监控与社交抓取一个无 body 的 200；必须在 SPA catch-all 之前注册。
@app.head("/", include_in_schema=False)
async def root_head() -> Response:
    return Response(status_code=200)


# --- 单端口部署模式（RUBBISH_STATIC_DIR） ---
# 设置该环境变量后，FastAPI 直接托管前端构建产物（vite dist/），
# SPA 深链接（如 /resources/1）回退到 index.html。这让整个应用
# 以单端口 HTTP 服务部署到 Render/Railway/Fly/CF Tunnel 等平台，
# 无需为前端单独开静态托管。未设置时行为与原来完全一致（纯 API）。
# 作品文件目录：**故意不做静态挂载**。
#
# 这里曾经把 storage_path 以 StaticFiles 挂在 /uploads 上，任何人（含匿名、
# 含其他租户）拿到 /uploads/<uuid>.pdf 就能下载尚未公开的在互评件，
# 完全绕开 GET /api/submissions/{id}/files 里的作者/编辑/互评成员鉴权。
# 早期唯一的"保护"是 UUID 不可猜测，而链接会通过邮件、浏览器历史、
# Referer、前端 props 持续扩散，等于对核心资产（未发表手稿）开放越权读取。
#
# 现在作品文件只经鉴权端点流出（本地后端流式返回，S3 后端走短时预签名 302），
# 与 app/core/storage.py 的约定一致：本地文件绝不直连。
# 若确需直连，必须改为带 HMAC 过期签名的短时 URL 中间件，不得再裸挂目录。

# 注意：catch-all 必须注册在 root() 之前（否则 / 被 root 抢走）、
# 在所有 API/docs/health 路由之后（具体路由按注册顺序优先匹配）。
_static_dir_env = os.environ.get("RUBBISH_STATIC_DIR", "").strip()
if _static_dir_env:
    _static_root = Path(_static_dir_env).resolve()
    if _static_root.is_dir():
        _assets_dir = _static_root / "assets"
        if _assets_dir.is_dir():
            app.mount(
                "/assets",
                StaticFiles(directory=str(_assets_dir)),
                name="static-assets",
            )

        @app.get("/{full_path:path}", include_in_schema=False)
        async def spa_static_fallback(
            full_path: str,
            request: Request,
            db: AsyncSession = Depends(get_db),
        ) -> Response:
            # API / 文档 / 上传目录未命中时必须是真 404；SPA 只对真实存在的
            # 顶层路由回退，拼错地址不再返回 200 + 首页（软 404）。
            # Match the SPA's existing bookmark redirect on direct requests too.
            # Keep unknown subpaths on the static 404 and never forward a query.
            if full_path in {"mcp", "mcp/"}:
                return RedirectResponse(url="/clients?tab=mcp", status_code=307)
            top_segment = full_path.split("/", 1)[0]
            if (
                full_path.startswith("api/")
                or full_path == "api"
                or full_path.startswith("uploads/")
            ):
                raise HTTPException(status_code=404, detail="Not Found")
            candidate = (_static_root / full_path).resolve()
            # 先看是不是真实存在的静态文件（/covers/*.jpg、favicon、help.html
            # 都在静态根下）。这一步必须排在「未知顶层路由一律 404」之前，
            # 否则 /covers/** 会被当成未知路由 404 掉——线上表现为 278 篇
            # 文章的封面全部加载失败（列表缩略图空白、详情页大图变灰）。
            if full_path and candidate.is_relative_to(_static_root):
                # 自托管的整本在线书是带相对资源路径的独立静态站：
                # /book-reader/<slug>/ 必须落到它自己的 index.html，不能被
                # SPA 壳接走；无尾斜杠时先 307，否则 ./assets 会解析错层。
                if candidate.is_dir():
                    nested_index = candidate / "index.html"
                    if nested_index.is_file():
                        if not full_path.endswith("/"):
                            target = request.url.path + "/"
                            if request.url.query:
                                target += "?" + request.url.query
                            return RedirectResponse(url=target, status_code=307)
                        nested_cache = (
                            "no-cache" if full_path.split("/", 1)[0] in {"book-reader"} else None
                        )
                        return FileResponse(
                            str(nested_index),
                            media_type="text/html; charset=utf-8",
                            headers={"Cache-Control": nested_cache} if nested_cache else None,
                        )
                if candidate.is_file():
                    # WebP 不在 Python 的 mimetypes 默认表里（容器内没有
                    # /etc/mime.types 时尤其如此），明示一次，否则浏览器会
                    # 拿到 application/octet-stream 并触发下载而不是渲染。
                    media_type = mimetypes.guess_type(candidate.name)[0]
                    suffix = candidate.suffix.lower()
                    if media_type is None and suffix == ".webp":
                        media_type = "image/webp"
                    if media_type is None and suffix == ".webmanifest":
                        media_type = "application/manifest+json"
                    cache_control = _static_cache_control(full_path, candidate.name)
                    return FileResponse(
                        str(candidate),
                        media_type=media_type,
                        headers={"Cache-Control": cache_control} if cache_control else None,
                    )
            # SI6 刷题已并入主 SPA；旧静态资源目录 /practice/assets/*、manifest 等
            # 带扩展名的请求不再存在，必须返回真 404 而不是 SPA 壳。
            if full_path.startswith("practice/") and Path(full_path).suffix:
                raise HTTPException(status_code=404, detail="Not Found")
            index_file = _static_root / "index.html"
            # 未知的页面路径：状态码必须是 404（爬虫不能把拼错地址当首页），
            # 但浏览器里直接甩 problem+json 很难看。这里对「接受 HTML 的请求」
            # 返回 404 + 应用自己的 NotFound 页面，API 调用方仍拿 JSON。
            retired_exact = full_path.strip("/") in _RETIRED_EXACT_PATHS
            unknown_route = (
                bool(top_segment and top_segment not in _SPA_ROUTE_PREFIXES) or retired_exact
            )
            if unknown_route:
                accepts_html = "text/html" in request.headers.get("accept", "")
                if full_path not in _RESERVED_SOFT_404 and accepts_html and index_file.is_file():
                    html_text, _status = await seo.build_index_html(
                        index_file.read_text(encoding="utf-8"),
                        full_path,
                        request,
                        db,
                        not_found=True,
                    )
                    return Response(
                        content=html_text,
                        status_code=404,
                        media_type="text/html; charset=utf-8",
                    )
                raise HTTPException(status_code=404, detail="Not Found")
            if full_path in _RESERVED_SOFT_404:
                raise HTTPException(status_code=404, detail="Not Found")
            if index_file.is_file():
                # Per-route <title>/description/OG/citation tags: the SPA has
                # a single HTML shell, so crawlers would otherwise see the
                # same metadata on every article page.
                html_text, status = await seo.build_index_html(
                    index_file.read_text(encoding="utf-8"), full_path, request, db
                )
                return Response(
                    content=html_text,
                    media_type="text/html; charset=utf-8",
                    status_code=int(status),
                    headers={"Cache-Control": "private, no-store"}
                    if full_path.strip("/") in ("", "inquiry")
                    else None,
                )
            raise HTTPException(status_code=404, detail="Frontend build not found")

        logger.info("static_serving_enabled", static_dir=str(_static_root))
    else:
        logger.warning("static_dir_not_found", static_dir=_static_dir_env)


@app.get("/")
async def root() -> dict[str, str | None]:
    return {
        "name": "SI6 API",
        "version": __version__,
        # 生产环境 docs 已关闭，指向 /docs 会让健康检查/爬虫看到一个 404。
        "docs": None if settings.is_production else "/docs",
    }
