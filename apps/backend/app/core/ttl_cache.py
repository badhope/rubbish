"""Small in-process TTL cache for hot public read endpoints.

The site runs one application process per slot, so a tiny ``OrderedDict`` cache
with bounded size is enough to absorb bursts (home page, department hub,
catalog stats) without adding Redis dependencies. Caching is enabled only in
production; tests and preview slots always compute fresh rows.
"""

from __future__ import annotations

import time
from collections import OrderedDict
from collections.abc import Callable, Hashable
from dataclasses import dataclass
from threading import Lock

from app.core.config import get_settings


def production_cache_enabled() -> bool:
    """Public response caches are only active in production."""

    return get_settings().environment == "production"


@dataclass(slots=True)
class _Entry[T]:
    value: T
    expires_at: float


class TTLCache[T]:
    """Bounded TTL cache with LRU eviction.

    ``clock`` is injectable so tests can advance time deterministically.
    """

    def __init__(
        self,
        max_entries: int = 128,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        if max_entries < 1:
            raise ValueError("max_entries must be >= 1")
        self._max_entries = max_entries
        self._clock = clock
        self._entries: OrderedDict[Hashable, _Entry[T]] = OrderedDict()
        self._lock = Lock()

    def get(self, key: Hashable) -> T | None:
        with self._lock:
            entry = self._entries.get(key)
            if entry is None:
                return None
            if entry.expires_at <= self._clock():
                self._entries.pop(key, None)
                return None
            self._entries.move_to_end(key)
            return entry.value

    def set(self, key: Hashable, value: T, ttl_seconds: float) -> None:
        if ttl_seconds <= 0:
            return
        now = self._clock()
        with self._lock:
            if len(self._entries) >= self._max_entries:
                expired = [k for k, entry in self._entries.items() if entry.expires_at <= now]
                for expired_key in expired:
                    self._entries.pop(expired_key, None)
                while len(self._entries) >= self._max_entries:
                    self._entries.popitem(last=False)
            self._entries[key] = _Entry(value=value, expires_at=now + ttl_seconds)
            self._entries.move_to_end(key)

    def clear(self) -> None:
        with self._lock:
            self._entries.clear()

    def __len__(self) -> int:
        with self._lock:
            return len(self._entries)
