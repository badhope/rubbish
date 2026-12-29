"""Small in-process TTL cache for hot public read endpoints.

Slots run a single application process, so bounded response caching is enough
to absorb bursts on the home page, department hub and catalog stats. Expiry,
LRU order and capacity live in ``cachetools.TTLCache``; this module only adds
the production-only gate and a thin thread-safe façade used by the routes.
"""

from __future__ import annotations

import time
from collections.abc import Callable, Hashable
from threading import Lock

from cachetools import TTLCache as _CachetoolsTTLCache

from app.core.config import get_settings


def production_cache_enabled() -> bool:
    """Public response caches are only active in production."""

    return get_settings().environment == "production"


class TTLCache[T]:
    """Thread-safe bounded TTL cache backed by :class:`cachetools.TTLCache`."""

    def __init__(
        self,
        max_entries: int = 128,
        ttl_seconds: float = 60.0,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        if max_entries < 1:
            raise ValueError("max_entries must be >= 1")
        if ttl_seconds <= 0:
            raise ValueError("ttl_seconds must be > 0")
        self._cache: _CachetoolsTTLCache[Hashable, T] = _CachetoolsTTLCache(
            maxsize=max_entries,
            ttl=float(ttl_seconds),
            timer=clock,
        )
        self._lock = Lock()

    def get(self, key: Hashable) -> T | None:
        with self._lock:
            return self._cache.get(key)

    def set(self, key: Hashable, value: T) -> None:
        with self._lock:
            self._cache[key] = value

    def delete(self, key: Hashable) -> None:
        with self._lock:
            self._cache.pop(key, None)

    def clear(self) -> None:
        with self._lock:
            self._cache.clear()

    def __contains__(self, key: Hashable) -> bool:
        with self._lock:
            return key in self._cache

    def __len__(self) -> int:
        with self._lock:
            return len(self._cache)
