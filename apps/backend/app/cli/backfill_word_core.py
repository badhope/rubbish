"""把存量投稿统一转换为 Word 核心件（idempotent）。

用法（在线上后端 venv，加载 app 的环境变量后）：

    python -m app.cli.backfill_word_core            # 只处理尚未回填的
    python -m app.cli.backfill_word_core --force    # 全部重排
    python -m app.cli.backfill_word_core --limit 5 --dry-run

流程：读现有 Markdown → 品牌模板排成 DOCX（公式 OMML、图片嵌入）→
保存到 core/{tenant}/{submission}/manuscript.docx → 从 Word 回读
derived.md 与 derived.img → 更新 submissions 两个路径列并提交。
原 Markdown 与图片目录不删除，作为回滚备份保留。
"""

from __future__ import annotations

import argparse
import asyncio
from typing import Any

from sqlalchemy import select

import app.models  # noqa: F401  # 注册 User 等基础 ORM 模型
from app.core.db import async_session_factory, dispose_engine
from app.core.storage import get_storage
from app.core.tenant import TENANT_CONTEXT_VAR
from app.domain.catalog.models import Resource
from app.domain.review.models import (
    ReviewAssignment,  # noqa: F401  # Submission.review_assignments 关系依赖
)
from app.domain.submission.models import Submission
from app.domain.submission.word_core import (
    core_docx_key,
    core_markdown_key,
    try_rebuild_word_core,
)


async def _tenant_ids() -> list[Any]:
    from app.models import Tenant

    async with async_session_factory() as session:
        return list((await session.execute(select(Tenant.id))).scalars().all())


async def backfill(force: bool, limit: int | None, dry_run: bool) -> int:
    storage = get_storage()
    tenants = await _tenant_ids()
    total = ok = skipped = failed = 0
    failures: list[str] = []
    for tenant_id in tenants:
        TENANT_CONTEXT_VAR.set(tenant_id)
        async with async_session_factory() as session:
            ids = list(
                (
                    await session.execute(
                        select(Submission.id)
                        .where(
                            Submission.tenant_id == tenant_id,
                            Submission.markdown_path.is_not(None),
                            Submission.markdown_path != "",
                        )
                        .order_by(Submission.id.asc())
                    )
                )
                .scalars()
                .all()
            )
            for sid in ids:
                if limit is not None and total >= limit:
                    break
                entry = await session.get(Submission, sid)
                if entry is None:
                    continue
                total += 1
                if (
                    not force
                    and entry.core_docx_path
                    and entry.markdown_path == core_markdown_key(entry)
                ):
                    try:
                        if await storage.exists(core_docx_key(entry)) and await storage.exists(
                            core_markdown_key(entry)
                        ):
                            skipped += 1
                            continue
                    except Exception:
                        pass
                if entry.markdown_path is None:
                    continue
                try:
                    raw = await storage.load(entry.markdown_path)
                    md_text = raw.decode("utf-8", errors="replace")
                except Exception as exc:
                    failed += 1
                    failures.append(f"{sid}: load_md {type(exc).__name__}")
                    continue
                if dry_run:
                    ok += 1
                    print(f"[dry] {sid} md={len(md_text)} chars", flush=True)
                    continue
                resource = (
                    await session.get(Resource, entry.resource_id) if entry.resource_id else None
                )
                result = await try_rebuild_word_core(entry, md_text, resource=resource)
                if result is None:
                    failed += 1
                    failures.append(f"{sid}: rebuild_failed")
                    print(f"[FAIL] {sid}", flush=True)
                    continue
                try:
                    await session.commit()
                except Exception as exc:
                    await session.rollback()
                    failed += 1
                    failures.append(f"{sid}: commit {type(exc).__name__}")
                    print(f"[FAIL commit] {sid} {exc}", flush=True)
                    continue
                ok += 1
                print(
                    f"[ok {ok}/{len(ids)}] sub={sid} res={entry.resource_id} "
                    f"docx={len(result.docx)}B imgs={len(result.images)} md={len(result.markdown)}",
                    flush=True,
                )
            if limit is not None and total >= limit:
                break
    print(
        f"WORD_CORE_BACKFILL total={total} ok={ok} skipped={skipped} failed={failed}",
        flush=True,
    )
    if failures:
        print("FAILURES:", "; ".join(failures[:30]), flush=True)
    return 0 if failed == 0 else 1


async def _main() -> int:
    parser = argparse.ArgumentParser(description="回填 Word 核心件")
    parser.add_argument("--force", action="store_true", help="已回填的也重排")
    parser.add_argument("--limit", type=int, default=None, help="最多处理多少篇")
    parser.add_argument("--dry-run", action="store_true", help="只检查 Markdown 可读")
    args = parser.parse_args()
    try:
        return await backfill(args.force, args.limit, args.dry_run)
    finally:
        await dispose_engine()


if __name__ == "__main__":
    raise SystemExit(asyncio.run(_main()))
