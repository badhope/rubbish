from __future__ import annotations

from app.core.ttl_cache import TTLCache


def test_ttl_cache_returns_value_until_expiry() -> None:
    now = [100.0]
    cache: TTLCache[str] = TTLCache(max_entries=4, clock=lambda: now[0])
    cache.set("k", "v", 30)
    assert cache.get("k") == "v"
    now[0] += 29.9
    assert cache.get("k") == "v"
    now[0] += 0.2
    assert cache.get("k") is None
    assert len(cache) == 0


def test_ttl_cache_evicts_least_recently_used() -> None:
    now = [0.0]
    cache: TTLCache[int] = TTLCache(max_entries=2, clock=lambda: now[0])
    cache.set("a", 1, 60)
    cache.set("b", 2, 60)
    # Touch "a" so "b" becomes the eviction candidate.
    assert cache.get("a") == 1
    cache.set("c", 3, 60)
    assert cache.get("b") is None
    assert cache.get("a") == 1
    assert cache.get("c") == 3


def test_ttl_cache_replaces_existing_key_and_ignores_non_positive_ttl() -> None:
    now = [0.0]
    cache: TTLCache[str] = TTLCache(max_entries=2, clock=lambda: now[0])
    cache.set("k", "old", 10)
    cache.set("k", "new", 10)
    assert cache.get("k") == "new"
    cache.set("zero", "never", 0)
    assert cache.get("zero") is None
    cache.clear()
    assert cache.get("k") is None
