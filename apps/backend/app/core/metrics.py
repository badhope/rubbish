"""Prometheus metrics + collection utilities.

Two kinds of metrics live here:

- **HTTP request metrics** (per-request Counter + Histogram).
  Updated by ``HTTPMetricsMiddleware`` (see ``app.middleware.metrics``).
- **Runtime gauges**: SQLAlchemy connection pool stats + process stats.
  Updated by ``update_runtime_metrics()`` called from a background
  loop driven by ``MetricsRefreshMiddleware`` (cheap + bounded).

Exposed at ``GET /metrics`` via ``app.api.metrics.router`` (text/plain
``CONTENT_TYPE_LATEST``). The endpoint is **not** rate-limited and
sits **inside** the tenant middleware so the request id is correlated
in logs.

Naming follows the official Prometheus best practices:
``<namespace>_<subsystem>_<metric>_<unit>``.
"""

from __future__ import annotations

import os
import time
from dataclasses import dataclass, field
from typing import Any

from prometheus_client import (
    CONTENT_TYPE_LATEST,
    CollectorRegistry,
    Counter,
    Gauge,
    Histogram,
    generate_latest,
)

# ---------------------------------------------------------------------------
# Registry
# ---------------------------------------------------------------------------
#
# Use a dedicated ``REGISTRY`` so unit tests can reset between runs without
# tripping the global ``prometheus_client.REGISTRY`` re-registration error
# ("Duplicated timeseries in CollectorRegistry").
REGISTRY = CollectorRegistry(auto_describe=True)


# ---------------------------------------------------------------------------
# HTTP request metrics
# ---------------------------------------------------------------------------

HTTP_REQUESTS_TOTAL = Counter(
    "rubbish_http_requests_total",
    "Total HTTP requests processed, labelled by method, path, and status class.",
    ["method", "path", "status"],
    registry=REGISTRY,
)

HTTP_REQUEST_DURATION_SECONDS = Histogram(
    "rubbish_http_request_duration_seconds",
    "HTTP request duration in seconds.",
    ["method", "path"],
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0),
    registry=REGISTRY,
)

HTTP_REQUESTS_IN_PROGRESS = Gauge(
    "rubbish_http_requests_in_progress",
    "HTTP requests currently being served.",
    ["method"],
    registry=REGISTRY,
)

# ---------------------------------------------------------------------------
# Runtime metrics
# ---------------------------------------------------------------------------

DB_POOL_SIZE = Gauge(
    "rubbish_db_pool_size",
    "SQLAlchemy engine connection pool size (current connections).",
    registry=REGISTRY,
)

DB_POOL_CHECKED_OUT = Gauge(
    "rubbish_db_pool_checked_out",
    "SQLAlchemy engine connections currently checked out.",
    registry=REGISTRY,
)

DB_POOL_OVERFLOW = Gauge(
    "rubbish_db_pool_overflow",
    "SQLAlchemy engine overflow connections beyond pool_size.",
    registry=REGISTRY,
)

RATE_LIMIT_REJECTIONS_TOTAL = Counter(
    "rubbish_rate_limit_rejections_total",
    "Number of requests rejected by the rate limiter.",
    ["path"],
    registry=REGISTRY,
)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _status_class(status_code: int) -> str:
    """Bucket status into 1xx/2xx/3xx/4xx/5xx so the cardinality stays bounded."""
    if status_code < 100:
        return "0xx"
    if status_code < 200:
        return "1xx"
    if status_code < 300:
        return "2xx"
    if status_code < 400:
        return "3xx"
    if status_code < 500:
        return "4xx"
    return "5xx"


def observe_request(
    method: str,
    path: str,
    status_code: int,
    duration_seconds: float,
) -> None:
    """Record one HTTP request's metrics.

    ``path`` should be the **template** path (e.g. ``/api/users/{id}``),
    not the raw URL, to keep cardinality bounded. The middleware is
    responsible for template substitution.
    """
    HTTP_REQUESTS_TOTAL.labels(method=method, path=path, status=_status_class(status_code)).inc()
    HTTP_REQUEST_DURATION_SECONDS.labels(method=method, path=path).observe(duration_seconds)


def inc_rate_limit_rejection(path: str) -> None:
    """Record one request rejected by the rate limiter, labelled by ``path``."""
    RATE_LIMIT_REJECTIONS_TOTAL.labels(path=path).inc()


def update_db_pool_metrics(engine: Any) -> None:
    """Refresh DB connection-pool gauges. Safe to call from any context.

    ``engine`` is typed as ``Any`` to avoid pulling SQLAlchemy into the
    module-level imports. ``pool`` is a public attribute on every SA
    engine.
    """
    pool = getattr(engine, "pool", None)
    if pool is None:
        return
    size = getattr(pool, "size", lambda: 0)()
    checked = getattr(pool, "checkedout", lambda: 0)()
    overflow = getattr(pool, "overflow", lambda: 0)()
    DB_POOL_SIZE.set(size() if callable(size) else size)
    DB_POOL_CHECKED_OUT.set(checked() if callable(checked) else checked)
    DB_POOL_OVERFLOW.set(overflow() if callable(overflow) else overflow)


def render_metrics() -> tuple[bytes, str]:
    """Return ``(body, content_type)`` for the ``/metrics`` endpoint."""
    return generate_latest(REGISTRY), CONTENT_TYPE_LATEST


# ---------------------------------------------------------------------------
# Admin snapshot helpers
# ---------------------------------------------------------------------------
#
# The admin dashboard needs a small JSON snapshot, not a Prometheus scrape.
# Aggregating the registry here keeps the exposition endpoint private while
# still letting the chief editor see request volume, error rate and p95.

_PROCESS_STARTED = time.monotonic()


def _proc_cpu_times() -> tuple[int, int] | None:
    """Read aggregate CPU jiffies from /proc/stat (Linux only)."""
    try:
        with open("/proc/stat", encoding="utf-8") as fh:
            fields = fh.readline().split()
        values = [int(item) for item in fields[1:]]
        if len(values) < 4:
            return None
        idle = values[3] + (values[4] if len(values) > 4 else 0)
        return sum(values), idle
    except (OSError, ValueError):
        return None


def _proc_memory() -> dict[str, float | None]:
    """Return total/used memory in MiB and used percentage."""
    values: dict[str, int] = {}
    try:
        with open("/proc/meminfo", encoding="utf-8") as fh:
            for line in fh:
                key, _, rest = line.partition(":")
                parts = rest.strip().split()
                if parts and parts[0].isdigit():
                    values[key] = int(parts[0])
    except OSError:
        return {"total_mb": None, "used_mb": None, "used_percent": None}
    total_kb = values.get("MemTotal")
    available_kb = values.get("MemAvailable", values.get("MemFree"))
    if not total_kb or available_kb is None:
        return {"total_mb": None, "used_mb": None, "used_percent": None}
    used_kb = max(total_kb - available_kb, 0)
    return {
        "total_mb": round(total_kb / 1024),
        "used_mb": round(used_kb / 1024),
        "used_percent": round(used_kb / total_kb * 100, 1),
    }


def _proc_status() -> dict[str, int]:
    result: dict[str, int] = {}
    try:
        with open("/proc/self/status", encoding="utf-8") as fh:
            for line in fh:
                key, _, rest = line.partition(":")
                if key in {"VmRSS", "Threads"}:
                    parts = rest.strip().split()
                    if parts and parts[0].isdigit():
                        result[key] = int(parts[0])
    except OSError:
        pass
    return result


def runtime_snapshot() -> dict[str, Any]:
    """Collect lightweight Linux runtime metrics for the admin dashboard.

    The call intentionally sleeps ~120 ms to get a CPU delta rather than a
    meaningless since-boot average. The admin endpoint runs it in a worker
    thread so the event loop is never blocked.
    """
    first = _proc_cpu_times()
    if first is not None:
        time.sleep(0.12)
    second = _proc_cpu_times()
    cpu_percent: float | None = None
    if first is not None and second is not None:
        total_delta = second[0] - first[0]
        idle_delta = second[1] - first[1]
        if total_delta > 0:
            cpu_percent = round(max(0.0, min(100.0, (1 - idle_delta / total_delta) * 100)), 1)

    load_1m: float | None
    load_5m: float | None
    load_15m: float | None
    getloadavg = getattr(os, "getloadavg", None)
    try:
        load_1m, load_5m, load_15m = getloadavg() if getloadavg is not None else (None, None, None)
    except OSError:
        load_1m = load_5m = load_15m = None

    memory = _proc_memory()
    status = _proc_status()
    system_uptime: float | None
    try:
        with open("/proc/uptime", encoding="utf-8") as fh:
            system_uptime = float(fh.read().split()[0])
    except (OSError, ValueError, IndexError):
        system_uptime = None
    try:
        open_fds = len(os.listdir("/proc/self/fd"))
    except OSError:
        open_fds = None

    return {
        "cpu_count": os.cpu_count() or 1,
        "cpu_percent": cpu_percent,
        "load_1m": round(load_1m, 2) if load_1m is not None else None,
        "load_5m": round(load_5m, 2) if load_5m is not None else None,
        "load_15m": round(load_15m, 2) if load_15m is not None else None,
        "memory_total_mb": memory["total_mb"],
        "memory_used_mb": memory["used_mb"],
        "memory_used_percent": memory["used_percent"],
        "process_rss_mb": round(status["VmRSS"] / 1024, 1) if "VmRSS" in status else None,
        "process_threads": status.get("Threads"),
        "process_open_fds": open_fds,
        "system_uptime_seconds": round(system_uptime) if system_uptime is not None else None,
        "process_uptime_seconds": round(time.monotonic() - _PROCESS_STARTED),
    }


def _histogram_p95_ms(buckets: dict[str, float], count: float) -> int | None:
    if count <= 0:
        return None
    target = count * 0.95
    finite: list[tuple[float, float]] = []
    for label, cumulative in buckets.items():
        if label in {"+Inf", "inf"}:
            continue
        try:
            finite.append((float(label), cumulative))
        except ValueError:
            continue
    previous_upper = 0.0
    previous_cumulative = 0.0
    for upper_bound, cumulative in sorted(finite):
        if cumulative >= target:
            # Linear interpolation inside the bucket. Without this, a request
            # at 0.6 s inside the 1 s bucket would be reported as 1000 ms.
            span = cumulative - previous_cumulative
            ratio = (target - previous_cumulative) / span if span > 0 else 1.0
            estimate = previous_upper + (upper_bound - previous_upper) * max(0.0, min(1.0, ratio))
            return round(estimate * 1000)
        previous_upper = upper_bound
        previous_cumulative = cumulative
    return None


def db_pool_snapshot() -> dict[str, int]:
    """Return SQLAlchemy pool gauges as plain integers for the admin JSON."""

    def value(name: str) -> int:
        raw = REGISTRY.get_sample_value(name)
        return int(raw) if raw is not None else 0

    return {
        "size": value("rubbish_db_pool_size"),
        "checked_out": value("rubbish_db_pool_checked_out"),
        "overflow": value("rubbish_db_pool_overflow"),
    }


# These are already recorded route templates. Never add URLs, identifiers,
# query strings, authors or tenants to the admin response or the registry.
_READING_ROUTES = {
    ("GET", "/catalog/department-index"): "departments",
    ("GET", "/catalog"): "catalog",
    ("GET", "/catalog/{resource_id}"): "paper",
    ("GET", "/news"): "news",
    ("GET", "/news/{slug}"): "news",
    ("GET", "/inquiries"): "inquiry",
    ("GET", "/inquiries/{inquiry_id}"): "inquiry",
    ("GET", "/me/profile"): "profile",
    ("POST", "/auth/refresh"): "session",
}


@dataclass
class _ReadingMetric:
    requests: int = 0
    server_errors: int = 0
    observations: int = 0
    buckets: dict[str, float] = field(default_factory=dict)

    def sample(self, name: str, labels: dict[str, str], value: float) -> None:
        if name == "rubbish_http_requests_total":
            self.requests += int(value)
            if labels.get("status") == "5xx":
                self.server_errors += int(value)
        elif name == "rubbish_http_request_duration_seconds_bucket":
            upper = labels["le"]
            self.buckets[upper] = self.buckets.get(upper, 0.0) + value
        elif name == "rubbish_http_request_duration_seconds_count":
            self.observations += int(value)

    def summary(self, key: str) -> dict[str, Any]:
        at_most_one = self.buckets.get("1.0", self.buckets.get("1"))
        return {
            "key": key,
            "requests_total": self.requests,
            "requests_5xx": self.server_errors,
            "over_1s": max(0, self.observations - int(at_most_one))
            if at_most_one is not None
            else None,
            "latency_p95_ms": _histogram_p95_ms(self.buckets, self.observations),
            "observations": self.observations,
        }


def http_metrics_snapshot() -> dict[str, Any]:
    """Aggregate HTTP counters into one JSON-friendly snapshot.

    Request counters are process-lifetime; they reset on deploy. The UI labels
    the window explicitly so nobody mistakes them for a 24h report.
    """
    requests_total = 0.0
    static_requests_total = 0.0
    status_counts: dict[str, int] = {f"{n}xx": 0 for n in range(1, 6)}
    duration_sum = 0.0
    duration_count = 0.0
    in_progress = 0.0
    rate_limit_rejections = 0.0
    buckets: dict[str, float] = {}
    reading = {key: _ReadingMetric() for key in dict.fromkeys(_READING_ROUTES.values())}
    for family in REGISTRY.collect():
        for sample in family.samples:
            name = sample.name
            value = float(sample.value)
            path = str(sample.labels.get("path", ""))
            # APIRouter can expose the route relative to its /api mount.
            route = path[4:] if path.startswith("/api/") else path
            group = _READING_ROUTES.get((sample.labels.get("method", ""), route))
            if group:
                reading[group].sample(name, sample.labels, value)
            # Static assets otherwise dominate both request count and P95.
            # The dashboard is about application traffic, not CSS/JS delivery
            # (Caddy/Nginx serves those with a different cache profile).
            is_static = name != "rubbish_http_requests_in_progress" and path.startswith(
                ("/assets/", "/static/", "/fonts/", "/images/", "/favicon")
            )
            if name == "rubbish_http_requests_total":
                if is_static:
                    static_requests_total += value
                    continue
                requests_total += value
                label = str(sample.labels.get("status", ""))
                if label in status_counts:
                    status_counts[label] += int(value)
            elif name == "rubbish_http_request_duration_seconds_bucket":
                if is_static:
                    continue
                label = str(sample.labels.get("le", ""))
                buckets[label] = buckets.get(label, 0.0) + value
            elif name == "rubbish_http_request_duration_seconds_sum":
                if not is_static:
                    duration_sum += value
            elif name == "rubbish_http_request_duration_seconds_count":
                if not is_static:
                    duration_count += value
            elif name == "rubbish_http_requests_in_progress":
                in_progress += value
            elif name == "rubbish_rate_limit_rejections_total":
                rate_limit_rejections += value
    total = int(requests_total)
    five_xx = status_counts.get("5xx", 0)
    four_xx = status_counts.get("4xx", 0)
    return {
        "requests_total": total,
        "static_requests_total": int(static_requests_total),
        "reading_routes": [row.summary(key) for key, row in reading.items() if row.requests],
        "status": status_counts,
        "requests_4xx": four_xx,
        "requests_5xx": five_xx,
        "error_rate_percent": round(five_xx / total * 100, 2) if total else 0.0,
        "client_error_rate_percent": round(four_xx / total * 100, 2) if total else 0.0,
        "latency_avg_ms": round(duration_sum / duration_count * 1000, 1)
        if duration_count
        else None,
        "latency_p95_ms": _histogram_p95_ms(buckets, duration_count),
        "in_progress": int(in_progress),
        "rate_limit_rejections": int(rate_limit_rejections),
    }


__all__ = [
    "DB_POOL_CHECKED_OUT",
    "DB_POOL_OVERFLOW",
    "DB_POOL_SIZE",
    "HTTP_REQUESTS_IN_PROGRESS",
    "HTTP_REQUESTS_TOTAL",
    "HTTP_REQUEST_DURATION_SECONDS",
    "RATE_LIMIT_REJECTIONS_TOTAL",
    "REGISTRY",
    "inc_rate_limit_rejection",
    "observe_request",
    "render_metrics",
    "update_db_pool_metrics",
]
