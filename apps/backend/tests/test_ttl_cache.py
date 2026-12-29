from __future__ import annotations

import pytest

from app.core.ttl_cache import TTLCache


def test_ttl_cache_returns_value_until_expiry() -> None:
    now = [100.0]
    cache: TTLCache[str] = TTLCache(max_entries=4, ttl_seconds=30, clock=lambda: now[0])
    cache.set("k", "v")
    assert cache.get("k") == "v"
    now[0] += 29.9
    assert cache.get("k") == "v"
    now[0] += 0.2
    assert cache.get("k") is None
    assert len(cache) == 0


def test_ttl_cache_evicts_least_recently_used() -> None:
    now = [0.0]
    cache: TTLCache[int] = TTLCache(max_entries=2, ttl_seconds=60, clock=lambda: now[0])
    cache.set("a", 1)
    cache.set("b", 2)
    # Touch "a" so "b" becomes the eviction candidate.
    assert cache.get("a") == 1
    cache.set("c", 3)
    assert cache.get("b") is None
    assert cache.get("a") == 1
    assert cache.get("c") == 3


def test_ttl_cache_validates_size_and_ttl_and_clear() -> None:
    with pytest.raises(ValueError):
        TTLCache(max_entries=0)
    with pytest.raises(ValueError):
        TTLCache(ttl_seconds=0)
    cache: TTLCache[str] = TTLCache(max_entries=2, ttl_seconds=10)
    cache.set("k", "v")
    cache.clear()
    assert cache.get("k") is None
