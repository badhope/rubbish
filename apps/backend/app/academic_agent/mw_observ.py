"""观测：安全响应头、请求计数与 Prometheus 文本指标。"""

from __future__ import annotations

import time
from typing import Any

from fastapi import Request
from fastapi.responses import Response

_START_TS = time.monotonic()
METRICS: dict[str, int] = {"requests": 0, "errors": 0, "auth_401": 0, "messages": 0}


async def security_headers(request: Request, call_next: Any) -> Any:
    resp = await call_next(request)
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("X-Frame-Options", "DENY")
    resp.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    resp.headers.setdefault(
        "Permissions-Policy",
        "camera=(), geolocation=(), payment=(), usb=(), microphone=(self)",
    )
    resp.headers.setdefault("Cross-Origin-Opener-Policy", "same-origin")
    return resp


async def metrics_counter(request: Request, call_next: Any) -> Any:
    METRICS["requests"] += 1
    resp = await call_next(request)
    if resp.status_code >= 500:
        METRICS["errors"] += 1
    elif resp.status_code == 401:
        METRICS["auth_401"] += 1
    return resp


def metrics_body() -> Response:
    """渲染 Prometheus 文本格式（/api/metrics 用）。"""
    lines = [
        "# TYPE rubbish_academic_requests_total counter",
        f"rubbish_academic_requests_total {METRICS['requests']}",
        "# TYPE rubbish_academic_errors_total counter",
        f"rubbish_academic_errors_total {METRICS['errors']}",
        "# TYPE rubbish_academic_auth_401_total counter",
        f"rubbish_academic_auth_401_total {METRICS['auth_401']}",
        "# TYPE rubbish_academic_messages_total counter",
        f"rubbish_academic_messages_total {METRICS['messages']}",
        "# TYPE rubbish_academic_uptime_seconds gauge",
        f"rubbish_academic_uptime_seconds {time.monotonic() - _START_TS:.1f}",
    ]
    return Response(
        content="\n".join(lines) + "\n",
        media_type="text/plain; version=0.0.4; charset=utf-8",
    )
