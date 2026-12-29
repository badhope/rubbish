"""Coalesce work for one cache entry without serialising unrelated readers."""

from __future__ import annotations

import asyncio
from collections.abc import Hashable
from weakref import WeakValueDictionary

_locks: WeakValueDictionary[tuple[asyncio.AbstractEventLoop, str, Hashable], asyncio.Lock] = (
    WeakValueDictionary()
)


def keyed_lock(namespace: str, key: Hashable) -> asyncio.Lock:
    """Callers keep the lock alive while waiting or working. Recheck the cache inside it."""
    identity = (asyncio.get_running_loop(), namespace, key)
    return _locks.setdefault(identity, asyncio.Lock())
