"""Tests for D2 (refresh-revoke-all) and D3 (CSRF middleware)."""

from __future__ import annotations

from typing import Any

import pytest
from httpx import AsyncClient

from app.core.config import settings


@pytest.mark.asyncio
async def test_revoke_all_kills_access_and_refresh(
    client: AsyncClient,
    test_user: dict[str, Any],
) -> None:
    """After /auth/revoke-all, both old access and old refresh fail."""
    access = test_user["token"]
    refresh = test_user["refresh_token"]

    # /me works.
    r = await client.get("/api/auth/me", headers={"Authorization": f"Bearer {access}"})
    assert r.status_code == 200

    # Revoke everything.
    r2 = await client.post("/api/auth/revoke-all", headers={"Authorization": f"Bearer {access}"})
    assert r2.status_code == 204

    # Old access token is dead (token_version bumped).
    r3 = await client.get("/api/auth/me", headers={"Authorization": f"Bearer {access}"})
    assert r3.status_code == 401

    # Old refresh token is dead (refresh_token_version bumped).
    r4 = await client.post("/api/auth/refresh", json={"refresh_token": refresh})
    assert r4.status_code == 401


@pytest.mark.asyncio
async def test_revoke_all_requires_auth(client: AsyncClient) -> None:
    r = await client.post("/api/auth/revoke-all")
    assert r.status_code == 401


# ---------------------------------------------------------------------------
# CSRF double-submit-cookie middleware
# ---------------------------------------------------------------------------


def _enable_csrf(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "csrf_enabled", True)


@pytest.mark.asyncio
async def test_csrf_disabled_by_default_allows_post(
    client: AsyncClient, test_user: dict[str, Any]
) -> None:
    """When csrf_enabled is False the middleware is a no-op even on POST."""
    assert settings.csrf_enabled is False  # baseline
    r = await client.post(
        "/api/auth/login",
        json={"username": "testuser", "password": "rubbish-pass-9f2c"},
    )
    assert r.status_code == 200


@pytest.mark.asyncio
async def test_csrf_blocks_post_without_header(
    client: AsyncClient,
    test_user: dict[str, Any],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _enable_csrf(monkeypatch)
    refresh = test_user["refresh_token"]

    # POST /api/auth/refresh without X-CSRF-Token + matching cookie -> 403.
    r = await client.post("/api/auth/refresh", json={"refresh_token": refresh})
    assert r.status_code == 403, r.text


@pytest.mark.asyncio
async def test_csrf_allows_post_with_matching_header_and_cookie(
    client: AsyncClient,
    test_user: dict[str, Any],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _enable_csrf(monkeypatch)
    refresh = test_user["refresh_token"]

    csrf_value = "test-csrf-token-stable-12345"
    # httpx deprecated per-request cookies; set them on the client instead and
    # clean up so the shared fixture isn't polluted for later tests.
    client.cookies.set("csrf", csrf_value)
    try:
        r = await client.post(
            "/api/auth/refresh",
            json={"refresh_token": refresh},
            headers={"X-CSRF-Token": csrf_value},
        )
    finally:
        client.cookies.delete("csrf")
    assert r.status_code == 200, r.text


@pytest.mark.asyncio
async def test_csrf_blocks_mismatched_header(
    client: AsyncClient,
    test_user: dict[str, Any],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _enable_csrf(monkeypatch)
    refresh = test_user["refresh_token"]

    client.cookies.set("csrf", "value-A")
    try:
        r = await client.post(
            "/api/auth/refresh",
            json={"refresh_token": refresh},
            headers={"X-CSRF-Token": "value-B"},
        )
    finally:
        client.cookies.delete("csrf")
    assert r.status_code == 403


@pytest.mark.asyncio
async def test_csrf_does_not_apply_to_safe_methods(
    client: AsyncClient,
    test_user: dict[str, Any],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """GET /api/auth/me must pass even with csrf_enabled on."""
    _enable_csrf(monkeypatch)
    access = test_user["token"]
    r = await client.get("/api/auth/me", headers={"Authorization": f"Bearer {access}"})
    assert r.status_code == 200


@pytest.mark.asyncio
async def test_safe_response_issues_csrf_cookie_only_once(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A safe GET may bootstrap the cookie, but must not rotate it later."""
    _enable_csrf(monkeypatch)
    client.cookies.delete("csrf")

    first = await client.get("/api/health")
    assert first.status_code == 200
    assert "csrf=" in first.headers.get("set-cookie", "")

    second = await client.get("/api/health")
    assert second.status_code == 200
    assert "csrf=" not in second.headers.get("set-cookie", "")


@pytest.mark.asyncio
async def test_existing_csrf_cookie_is_not_overwritten(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The double-submit token stays stable for the life of the cookie."""
    _enable_csrf(monkeypatch)
    client.cookies.set("csrf", "stable-token-123")
    try:
        r = await client.get("/api/health")
    finally:
        client.cookies.delete("csrf")
    assert r.status_code == 200
    assert "csrf=" not in r.headers.get("set-cookie", "")


def test_csrf_cookie_is_limited_to_html_and_json_responses() -> None:
    """Static assets must not receive Set-Cookie and break shared caching."""
    from starlette.responses import Response

    from app.middleware.csrf import _response_can_carry_csrf

    assert _response_can_carry_csrf(Response(media_type="text/html"))
    assert _response_can_carry_csrf(Response(media_type="application/json"))
    assert not _response_can_carry_csrf(Response(media_type="text/javascript"))
    assert not _response_can_carry_csrf(Response(media_type="image/jpeg"))
    assert not _response_can_carry_csrf(Response(media_type="font/woff2"))


@pytest.mark.asyncio
async def test_login_sets_csrf_cookie_with_session(
    client: AsyncClient, test_user: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    """Login must hand the SPA both cookies at once.

    Previously only the HttpOnly refresh cookie was set; the csrf cookie
    appeared on some later GET, so parallel first API calls could race with
    the first /auth/refresh and produce a 403 mismatch.
    """
    _enable_csrf(monkeypatch)
    client.cookies.clear()
    r = await client.post(
        "/api/auth/login",
        json={"username": "testuser", "password": "rubbish-pass-9f2c"},
    )
    assert r.status_code == 200, r.text
    csrf = r.cookies.get("csrf")
    assert csrf
    # A following safe GET must keep that token stable...
    health = await client.get("/api/health")
    assert health.status_code == 200
    assert "csrf=" not in health.headers.get("set-cookie", "")
    # ...and the refresh call with the login-time pair succeeds without
    # rotating the csrf cookie.
    refresh = await client.post("/api/auth/refresh", headers={"X-CSRF-Token": csrf})
    assert refresh.status_code == 200, refresh.text
    assert "csrf=" not in refresh.headers.get("set-cookie", "")


@pytest.mark.asyncio
async def test_anonymous_refresh_is_not_blocked_by_csrf(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Cold anonymous visitors have no refresh cookie and deserve a quiet 204."""
    _enable_csrf(monkeypatch)
    client.cookies.clear()
    r = await client.post("/api/auth/refresh")
    assert r.status_code == 204
    assert r.content == b""


@pytest.mark.asyncio
async def test_csrf_rejection_reissues_cookie_so_retry_heals(
    client: AsyncClient, test_user: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    """A stale csrf pair gets a fresh cookie on the 403; the retry succeeds."""
    _enable_csrf(monkeypatch)
    client.cookies.delete("csrf")

    rejected = await client.post("/api/auth/refresh")
    assert rejected.status_code == 403
    healed = rejected.cookies.get("csrf")
    assert healed, "403 must re-issue a csrf cookie for the same-origin SPA"

    # A browser applies Set-Cookie from the 403 before the SPA retries.
    client.cookies.set("csrf", healed)
    retry = await client.post(
        "/api/auth/refresh", headers={"X-CSRF-Token": healed}
    )
    assert retry.status_code == 200, retry.text


@pytest.mark.asyncio
async def test_mismatched_csrf_reissues_deterministic_cookie(
    client: AsyncClient, test_user: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    _enable_csrf(monkeypatch)
    client.cookies.set("csrf", "old-token-A")
    try:
        rejected = await client.post(
            "/api/auth/refresh", headers={"X-CSRF-Token": "old-token-B"}
        )
        assert rejected.status_code == 403
        healed_one = rejected.cookies.get("csrf")

        # A second concurrent rejection with the same session must derive the
        # same token, otherwise retries would overwrite each other again.
        rejected_again = await client.post(
            "/api/auth/refresh", headers={"X-CSRF-Token": "old-token-C"}
        )
        assert rejected_again.status_code == 403
        healed_two = rejected_again.cookies.get("csrf")
        assert healed_one and healed_one == healed_two

        # A browser applies Set-Cookie from the 403 before the SPA retries.
        client.cookies.set("csrf", healed_one)
        retry = await client.post(
            "/api/auth/refresh", headers={"X-CSRF-Token": healed_one}
        )
        assert retry.status_code == 200, retry.text
    finally:
        client.cookies.delete("csrf")


@pytest.mark.asyncio
async def test_parallel_cold_gets_issue_same_csrf_for_same_bearer(
    client: AsyncClient, test_user: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    """Two first-page GETs for the same access token must agree on csrf."""
    _enable_csrf(monkeypatch)
    headers = {"Authorization": f"Bearer {test_user['token']}"}

    client.cookies.delete("csrf")
    first = await client.get("/api/auth/me", headers=headers)
    assert first.status_code == 200
    token_one = first.cookies.get("csrf")

    client.cookies.delete("csrf")
    second = await client.get("/api/auth/me", headers=headers)
    assert second.status_code == 200
    token_two = second.cookies.get("csrf")

    assert token_one and token_one == token_two
    client.cookies.delete("csrf")
