"""提交/保存正文后的 Word 核心件后台重建。

Word 核心件要启动 LibreOffice/pandoc 等外部排版进程，慢的时候能把一次
``POST /api/submissions`` 或正文保存拖过客户端超时。写接口只负责把作者
的 Markdown 原文落盘并立即返回；这里在响应发出后由进程内后台任务重建
核心件，再交给下次读取/下载/预览走正常自愈。

任务只在 ``markdown_path`` 仍是排队时那一份原文时写回，避免慢任务覆盖
作者随后保存的新稿。
"""

from __future__ import annotations

import logging
from typing import Any
from uuid import UUID

logger = logging.getLogger(__name__)
_pending_tasks: set[Any] = set()


async def rebuild_submission_word_core(
    tenant_id: UUID,
    submission_id: int,
    source_md: str,
    expected_markdown_path: str,
) -> None:
    if not source_md or not source_md.strip() or not expected_markdown_path:
        return
    from sqlalchemy import select

    from app.core.db import async_session_factory
    from app.core.keyed_lock import keyed_lock
    from app.core.tenant import TENANT_CONTEXT_VAR
    from app.domain.catalog.models import Resource
    from app.domain.submission.models import Submission
    from app.domain.submission.word_core import try_rebuild_word_core

    token = TENANT_CONTEXT_VAR.set(tenant_id)
    try:
        async with keyed_lock("word-core", submission_id):
            async with async_session_factory() as db:
                entry = await db.scalar(
                    select(Submission)
                    .where(Submission.tenant_id == tenant_id, Submission.id == submission_id)
                    .with_for_update(skip_locked=True)
                )
                if entry is None or entry.markdown_path != expected_markdown_path:
                    return
                resource = await db.get(Resource, entry.resource_id) if entry.resource_id else None
                if await try_rebuild_word_core(entry, source_md, resource=resource):
                    await db.commit()
    except Exception:
        logger.warning(
            "word_core_background_rebuild_failed submission_id=%s",
            submission_id,
            exc_info=True,
        )
    finally:
        TENANT_CONTEXT_VAR.reset(token)


def new_background_tasks() -> Any:
    """内部工具直接调用路由函数时使用的 BackgroundTasks 容器。"""
    from starlette.background import BackgroundTasks

    return BackgroundTasks()


def run_background_soon(tasks: Any) -> None:
    """把直接调用路由函数收集到的后台任务交给当前事件循环，不阻塞调用方。"""
    import asyncio

    if getattr(tasks, "tasks", None):
        task = asyncio.create_task(tasks())
        _pending_tasks.add(task)
        task.add_done_callback(_pending_tasks.discard)
