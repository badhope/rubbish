"""子应用中间件：限流、CORS、鉴权与观测计数。"""

from __future__ import annotations

import time
from typing import Any

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .compat_env import getenv
from .mw_auth import api_auth, spawn_background
from .mw_observ import (
    METRICS,
    metrics_body,
    metrics_counter,
    security_headers,
)

_RATE_LIMIT_ENABLED = not getenv("RUBBISH_ACADEMIC_DISABLE_RATE_LIMIT")
_RATE_LIMIT_MAX = 300
_RATE_LIMIT_WINDOW = 60.0
_rate_buckets: dict[str, list[float]] = {}
_RATE_BUCKETS_CAP = 4096


def _normalize_ip(ip: str) -> str:
    raw = (ip or "").strip().lower()
    if raw in ("::1", "0:0:0:0:0:0:0:1", "localhost"):
        return "127.0.0.1"
    if raw.startswith("::ffff:"):
        return raw[7:]
    return raw


def _rate_limit_check(client_ip: str) -> tuple[bool, int]:
    if not _RATE_LIMIT_ENABLED:
        return True, 0
    now = time.time()
    if len(_rate_buckets) > _RATE_BUCKETS_CAP:
        cutoff = now - _RATE_LIMIT_WINDOW
        for k in [k for k, v in _rate_buckets.items() if not v or v[-1] <= cutoff]:
            _rate_buckets.pop(k, None)
    bucket = _rate_buckets.setdefault(client_ip, [])
    cutoff = now - _RATE_LIMIT_WINDOW
    _rate_buckets[client_ip] = [t for t in bucket if t > cutoff]
    bucket = _rate_buckets[client_ip]
    bucket.append(now)
    if len(bucket) > _RATE_LIMIT_MAX:
        retry_after = int(bucket[0] + _RATE_LIMIT_WINDOW - now) + 1
        return False, max(1, retry_after)
    return True, 0


async def rate_limiter_middleware(request: Request, call_next: Any) -> Any:
    path = request.url.path
    if path.startswith("/api/") and path not in ("/api/health",):
        client = request.client
        ip = client.host if client else "127.0.0.1"
        ok, retry_after = _rate_limit_check(_normalize_ip(ip))
        if not ok:
            return JSONResponse(
                {"error": "请求过于频繁，请稍后再试"},
                status_code=429,
                headers={
                    "Retry-After": str(retry_after),
                    "X-RateLimit-Limit": str(_RATE_LIMIT_MAX),
                },
            )
    return await call_next(request)


def setup(app: FastAPI) -> None:
    """注册子应用中间件（限流 → CORS → 鉴权 → 安全头 → 计数）。"""
    app.middleware("http")(rate_limiter_middleware)
    _dev_origins: set[str] | None = {"http://127.0.0.1:5198", "http://localhost:5198"}
    if getenv("RUBBISH_ACADEMIC_CORS_ALLOW_ALL") == "1":
        _dev_origins = None
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(_dev_origins) if _dev_origins is not None else ["*"],
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.middleware("http")(api_auth)
    app.middleware("http")(security_headers)
    app.middleware("http")(metrics_counter)


__all__ = [
    "METRICS",
    "api_auth",
    "metrics_body",
    "metrics_counter",
    "rate_limiter_middleware",
    "security_headers",
    "setup",
    "spawn_background",
]
