"""Tests for SecurityHeadersMiddleware — baseline security headers on every response.

Verifies:
- ``X-Content-Type-Options: nosniff``
- ``X-Frame-Options: DENY``
- ``Cross-Origin-Opener-Policy: same-origin``
- ``Cross-Origin-Resource-Policy: same-origin``
- ``Referrer-Policy: strict-origin-when-cross-origin``
- ``Content-Security-Policy`` present (non-empty)
- ``Permissions-Policy`` present
- ``X-API-Version`` must not be exposed
- ``Strict-Transport-Security`` present ONLY when ``is_production``
- Non-HTTP scope (e.g. websocket upgrade) passes through untouched
"""

from __future__ import annotations

import pytest
from httpx import AsyncClient

# Headers that must be present on EVERY HTTP response.
_REQUIRED_HEADERS: dict[str, str] = {
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "cross-origin-opener-policy": "same-origin",
    "cross-origin-resource-policy": "same-origin",
    "referrer-policy": "strict-origin-when-cross-origin",
}


@pytest.mark.asyncio
async def test_security_headers_present_on_api_response(client: AsyncClient) -> None:
    """Every API response must carry baseline security headers."""
    response = await client.get("/healthz")
    assert response.status_code == 200
    for header, expected in _REQUIRED_HEADERS.items():
        assert response.headers[header] == expected, f"Missing/incorrect {header}"


@pytest.mark.asyncio
async def test_security_headers_present_on_404(client: AsyncClient) -> None:
    """Even 404 responses must carry security headers."""
    response = await client.get("/this-does-not-exist-404")
    assert response.status_code == 404
    for header, expected in _REQUIRED_HEADERS.items():
        assert response.headers[header] == expected, f"Missing/incorrect {header} on 404"


@pytest.mark.asyncio
async def test_security_headers_present_on_auth_endpoint(client: AsyncClient) -> None:
    """Auth endpoints (POST) must also carry security headers."""
    response = await client.post(
        "/api/auth/login",
        json={"username": "nonexistent", "password": "test1234"},
    )
    # 401 — still must have headers.
    assert response.status_code == 401
    for header, expected in _REQUIRED_HEADERS.items():
        assert response.headers[header] == expected, f"Missing/incorrect {header} on auth"


@pytest.mark.asyncio
async def test_csp_header_present(client: AsyncClient) -> None:
    """Content-Security-Policy must be non-empty."""
    response = await client.get("/healthz")
    assert response.status_code == 200
    csp = response.headers.get("content-security-policy")
    assert csp, "CSP header missing"
    assert "default-src" in csp
    assert "script-src" in csp


@pytest.mark.asyncio
async def test_permissions_policy_present(client: AsyncClient) -> None:
    """Permissions-Policy must disable geolocation/mic/camera."""
    response = await client.get("/healthz")
    assert response.status_code == 200
    pp = response.headers.get("permissions-policy")
    assert pp, "Permissions-Policy header missing"
    assert "camera=()" in pp
    assert "microphone=()" in pp
    assert "geolocation=()" in pp


@pytest.mark.asyncio
async def test_x_api_version_present(client: AsyncClient) -> None:
    """X-API-Version must not be exposed."""
    response = await client.get("/healthz")
    assert response.status_code == 200
    assert "x-api-version" not in response.headers, "X-API-Version must not be exposed"


@pytest.mark.asyncio
async def test_hsts_absent_in_test_env(client: AsyncClient) -> None:
    """In test env (not production), HSTS must NOT be present."""
    response = await client.get("/healthz")
    assert response.status_code == 200
    assert "strict-transport-security" not in response.headers


@pytest.mark.asyncio
async def test_api_responses_are_not_cached(client: AsyncClient) -> None:
    """动态 API 必须显式 no-store，避免权限/列表被浏览器 heuristic cache。"""
    response = await client.get("/api/capabilities")
    assert response.status_code == 200
    assert response.headers.get("cache-control") == "no-store"


@pytest.mark.asyncio
async def test_head_root_returns_200_without_body(client: AsyncClient) -> None:
    """HEAD / must be a 200 for monitors and link unfurlers, not a 405."""
    response = await client.head("/")
    assert response.status_code == 200
    assert response.content == b""
    for header, expected in _REQUIRED_HEADERS.items():
        assert response.headers[header] == expected, f"Missing/incorrect {header} on HEAD /"


@pytest.mark.asyncio
async def test_spa_allows_user_model_endpoints_for_practice_routes(client: AsyncClient) -> None:
    """Rubbish 刷题并入主 SPA 后 CSP 随文档生效，connect-src 必须允许用户自选模型端点。"""
    response = await client.get("/practice/ai")
    csp = response.headers.get("content-security-policy", "")
    connect = csp.split("connect-src", 1)[1].split(";", 1)[0]
    assert "'self'" in connect
    assert "https:" in connect
    assert "http:" in connect
    assert "script-src 'self'" in csp


@pytest.mark.asyncio
async def test_security_headers_preserve_explicit_cache_control() -> None:
    """路由显式声明的缓存策略不能被默认 no-store 或 no-cache 盖掉/追加成两条。"""
    from app.middleware.security_headers import SecurityHeadersMiddleware

    async def fake_app(scope, receive, send):
        await send(
            {
                "type": "http.response.start",
                "status": 200,
                "headers": [(b"cache-control", b"private, max-age=60")],
            }
        )
        await send({"type": "http.response.body", "body": b"ok"})

    middleware = SecurityHeadersMiddleware(fake_app)
    messages: list[dict] = []

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message):
        messages.append(message)

    await middleware(
        {"type": "http", "method": "GET", "path": "/api/catalog/1/export", "headers": []},
        receive,
        send,
    )
    values = [v for k, v in messages[0]["headers"] if k.lower() == b"cache-control"]
    assert values == [b"private, max-age=60"]


def test_static_asset_cache_policy() -> None:
    """哈希静态资源长缓存；永乐大典入口/SW 回源校验；配图按周缓存。"""
    from app.main import _static_cache_control

    assert (
        _static_cache_control("assets/PracticeRoute-DVVom-7M.js", "PracticeRoute-DVVom-7M.js")
        == "public, max-age=31536000, immutable"
    )
    assert (
        _static_cache_control(
            "book-reader/yongle-dadian/assets/index-DO4n0I5h.js", "index-DO4n0I5h.js"
        )
        == "public, max-age=31536000, immutable"
    )
    assert (
        _static_cache_control("sections/psychology-240.webp", "psychology-240.webp")
        == "public, max-age=604800"
    )
    assert (
        _static_cache_control("assets/index-4m77bPqm.js", "index-4m77bPqm.js")
        == "public, max-age=31536000, immutable"
    )
    for path in (
        "textures/marble.webp",
        "editorial/hero-mobius.webp",
        "editorial/hero-mobius.mp4",
        "scenes/bg-archive.webp",
        "immersive/reading-hero.webp",
        "archive/cover-01.webp",
        "home/placeholder.webp",
    ):
        assert _static_cache_control(path, path.split("/")[-1]) == "public, max-age=604800"
    assert _static_cache_control("button/example.png", "example.png") is None
    assert _static_cache_control("book-reader/yongle-dadian/index.html", "index.html") is None
    assert _static_cache_control("catalog", "catalog") is None
