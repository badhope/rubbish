"""Publish a complete preview atomically. Cache misses never share a temp file."""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from pathlib import Path

from app.core.keyed_lock import keyed_lock
from app.core.storage import write_complete


async def cached_preview(path: Path, build: Callable[[], bytes]) -> Path:
    """Only one conversion per key in a worker, including concurrent requests."""
    async with keyed_lock("preview", path):
        if not await asyncio.to_thread(path.is_file):
            payload = await asyncio.wait_for(asyncio.to_thread(build), timeout=120)
            await asyncio.to_thread(write_complete, path, payload)
    return path
