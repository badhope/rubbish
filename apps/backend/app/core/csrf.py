"""Shared helpers for the double-submit CSRF cookie.

The SPA reads the non-HttpOnly ``csrf`` cookie and echoes it in
``X-CSRF-Token`` on cookie-authenticated writes.  Tokens derived from a
stable per-session seed keep concurrent responses from minting different
cookies for the same browser, which used to make ``/auth/refresh`` fail
with a 403 CSRF mismatch right after login or a cold start.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets

from starlette.responses import Response

from app.core.config import settings

CSRF_COOKIE_NAME = "csrf"
CSRF_HEADER_NAME = "X-CSRF-Token"


def new_csrf_token() -> str:
    """Random token for anonymous visitors who have no session seed yet."""
    return secrets.token_urlsafe(32)


def csrf_token_for(seed: str) -> str:
    """Derive a stable, unguessable double-submit token from a session seed.

    The refresh token (HttpOnly cookie) or the access token (Authorization
    header) is never exposed to JavaScript; the CSRF cookie only carries its
    HMAC so concurrent safe responses for the same session agree on one value.
    """
    key = settings.secret_key.encode()
    message = f"rubbish-csrf:{seed}".encode()
    return hmac.new(key, message, hashlib.sha256).hexdigest()


def set_csrf_cookie(response: Response, value: str | None = None) -> str:
    """Attach a readable CSRF cookie matching the refresh cookie lifetime."""
    token = value or new_csrf_token()
    response.set_cookie(
        key=CSRF_COOKIE_NAME,
        value=token,
        httponly=False,  # JS MUST read this to echo it back
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        max_age=settings.refresh_token_expire_days * 86400,
        path="/",
    )
    return token
