"""CSRF protection via the double-submit-cookie pattern.

When ``settings.csrf_enabled`` is True, every state-changing request
(POST/PUT/PATCH/DELETE) targeting a non-API route must include an
``X-CSRF-Token`` header that matches the value of the ``csrf`` cookie.

We deliberately only enforce CSRF on cookie-authenticated endpoints
(``/api/auth/refresh``, ``/api/auth/logout``). Bearer-authenticated
endpoints are immune by design: there is no cookie to forge.

The middleware also issues the cookie if the client lacks one yet, so
a freshly loaded SPA can immediately use it for its first POST.

Mitigations to consider before relying on this for production:

* ``SameSite=Lax`` (default) already protects same-origin POSTs that
  originate from cross-origin GET contexts; double-submit is
  defence-in-depth for older browsers and cross-site POSTs.
* Sub-domains must NOT share an origin with the API or the cookie is
  trivially forged.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response

from app.core.config import settings
from app.core.csrf import (
    CSRF_COOKIE_NAME,
    CSRF_HEADER_NAME,
    csrf_token_for,
    new_csrf_token,
    set_csrf_cookie,
)
from app.core.logging import get_logger

logger = get_logger("rubbish.csrf")

# Methods that change state and need a CSRF check.
_UNSAFE_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})

# Routes that use cookie authentication (refresh cookie / logout
# cookie cleanup). Endpoints that *only* accept bearer tokens (e.g.
# /api/protected/*) are immune by design.
_PROTECTED_PREFIXES = (
    "/api/auth/refresh",
    "/api/auth/logout",
    "/api/auth/revoke-all",
)


def _response_can_carry_csrf(response: Response) -> bool:
    """Only HTML/JSON responses need a readable CSRF token.

    Static JS/CSS/font/image responses are cacheable assets. Sending a fresh
    Set-Cookie from them both defeats shared caching and rotates the token
    while the SPA is still loading; skip them entirely.
    """
    content_type = response.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    return content_type in {
        "text/html",
        "application/xhtml+xml",
        "application/json",
        "application/problem+json",
    }


def _request_seed(request: Request) -> str | None:
    """Stable per-session seed visible at this request, if any.

    Authenticated API calls carry the bearer token; ``/api/auth/*`` calls also
    carry the HttpOnly refresh cookie. Deriving the CSRF value from that seed
    means parallel cold-start responses for one session issue the same token
    instead of overwriting each other's cookie with different random values.
    """
    authorization = request.headers.get("authorization", "").strip()
    if authorization.lower().startswith("bearer "):
        return authorization
    refresh = request.cookies.get(settings.refresh_token_cookie_name)
    if refresh:
        return refresh
    return None


def _issue_csrf_for(request: Request, response: Response) -> None:
    seed = _request_seed(request)
    token = csrf_token_for(seed) if seed else new_csrf_token()
    set_csrf_cookie(response, token)


def _ensure_csrf_cookie(request: Request, response: Response) -> None:
    """Make sure the response sets a csrf cookie the client can echo back.

    Reuse the cookie the browser already sent instead of minting a new token
    on every safe response. For a browser with no cookie yet (legacy session
    from before this release), derive the token from its session seed so a
    burst of parallel GETs cannot race and overwrite each other.
    """
    if CSRF_COOKIE_NAME in response.headers.get("set-cookie", "").lower():
        return
    if request.cookies.get(CSRF_COOKIE_NAME):
        return
    if not _response_can_carry_csrf(response):
        return
    _issue_csrf_for(request, response)


class CSRFMiddleware(BaseHTTPMiddleware):
    """Reject unsafe requests whose ``X-CSRF-Token`` does not match the cookie.

    Disabled when ``settings.csrf_enabled`` is False. Logged on
    enforcement so we can spot misconfigured frontends before users do.
    """

    async def dispatch(
        self,
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        if not settings.csrf_enabled:
            return await call_next(request)
        if request.method not in _UNSAFE_METHODS:
            # 安全方法（GET/HEAD/OPTIONS）在响应里下发 csrf cookie。
            # 修复前 _ensure_csrf_cookie 从未被调用（死代码），客户端没有任何
            # 途径拿到 cookie，于是一旦 csrf_enabled=True，所有受保护的写请求
            # 都会 403 —— 刷新、登出全挂，等于"开了就坏"。
            response = await call_next(request)
            _ensure_csrf_cookie(request, response)
            return response
        if not any(request.url.path.startswith(p) for p in _PROTECTED_PREFIXES):
            return await call_next(request)

        # 匿名访客没有 refresh cookie：不存在可被 CSRF 利用的会话凭据，
        # 直接交给 /auth/refresh 返回 204，避免冷启动首页时被 403 卡住。
        if (
            request.url.path == "/api/auth/refresh"
            and not request.cookies.get(settings.refresh_token_cookie_name)
        ):
            return await call_next(request)

        cookie_token = request.cookies.get(CSRF_COOKIE_NAME)
        header_token = request.headers.get(CSRF_HEADER_NAME)
        if (
            not cookie_token
            or not header_token
            or not _constant_time_eq(cookie_token, header_token)
        ):
            logger.warning(
                "csrf_rejected",
                method=request.method,
                path=request.url.path,
                has_cookie=bool(cookie_token),
                has_header=bool(header_token),
            )
            # 同源 SPA 自愈：把与当前会话绑定的 csrf 值重新下发，前端读到新
            # cookie 后重试一次即可；并发的多个失败请求也得到同一个确定值，
            # 不会再次互相覆盖。跨站请求同样拿不到 refresh cookie 进入这里。
            rejected = Response(
                content='{"detail":"CSRF token missing or mismatched"}',
                status_code=403,
                media_type="application/json",
            )
            if request.cookies.get(settings.refresh_token_cookie_name):
                _issue_csrf_for(request, rejected)
            return rejected

        return await call_next(request)


def _constant_time_eq(a: str, b: str) -> bool:
    """Constant-time string comparison to avoid timing leaks."""
    import hmac

    return hmac.compare_digest(a.encode("utf-8"), b.encode("utf-8"))
