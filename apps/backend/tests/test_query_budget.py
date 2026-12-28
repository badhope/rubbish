"""查询预算诊断：把「一次请求打了多少条 SQL」量出来，防止悄悄长成 N+1。

这些数字不是硬性契约，而是回归护栏：超过预算说明新列表里逐条查库（或在
缓存外面又加了一层循环），先在测试里红一次，再决定是加批量查询还是调预算。
"""

from __future__ import annotations

from typing import Any

import pytest
from conftest import auth_headers
from httpx import AsyncClient
from sqlalchemy import event
from sqlalchemy.engine import Engine

from app.domain.catalog.engagement import clear_engagement_cache

# 类级监听 + 可开关列表：避免测试里反复 listen/remove 造成状态错配。
_STATEMENTS: list[str] | None = None


@event.listens_for(Engine, "before_cursor_execute", propagate=True)
def _record(
    _conn: Any,
    _cursor: Any,
    statement: str,
    _params: Any,
    _context: Any,
    _executemany: Any,
) -> None:
    if _STATEMENTS is None:
        return
    text = statement.strip()
    if text and not text.startswith("PRAGMA"):
        _STATEMENTS.append(text)


class _Collector:
    def __enter__(self) -> list[str]:
        global _STATEMENTS
        _STATEMENTS = []
        assert _STATEMENTS is not None
        return _STATEMENTS

    def __exit__(self, *_a: Any) -> None:
        global _STATEMENTS
        _STATEMENTS = None


async def _seed(client: AsyncClient, admin_user: dict, n: int) -> None:
    for i in range(n):
        resp = await client.post(
            "/api/catalog",
            json={
                "title": f"Query Budget Sample {i}",
                "type": "paper",
                "authors": ["A"],
                "year": 2024,
                "discipline": "computer science",
                "tags": ["budget"],
                "abstract": "abstract",
            },
            headers=auth_headers(admin_user),
        )
        assert resp.status_code == 201, resp.text


@pytest.mark.parametrize(
    ("path", "budget"),
    [
        ("/api/catalog?page_size=8", 12),
        ("/api/catalog/stats", 5),
        ("/api/catalog/department-index", 5),
        ("/api/catalog/facets", 6),
        ("/api/forum/topics?page_size=8", 10),
        ("/api/search?q=budget", 12),
    ],
)
async def test_endpoint_query_budget(
    client: AsyncClient, admin_user: dict, path: str, budget: int
) -> None:
    clear_engagement_cache()
    # 种 24 篇（远超一页）：条数必须与 6 篇时相同，这才能证明没有 N+1。
    await _seed(client, admin_user, 24)
    with _Collector() as statements:
        resp = await client.get(path)
    assert resp.status_code == 200, resp.text
    n = len(statements)
    print(f"{path}: {n} statements (budget {budget})")
    assert n <= budget, f"{path} 打了 {n} 条 SQL，超出预算 {budget}：" + "\n".join(
        f"  - {s[:90]}" for s in statements
    )


async def test_search_tag_scan_is_cached(client: AsyncClient, admin_user: dict) -> None:
    """连打两次同一关键词，第二次不应再重扫公开语料的 tag 列。"""
    clear_engagement_cache()
    await _seed(client, admin_user, 6)
    with _Collector() as first:
        assert (await client.get("/api/search?q=budget")).status_code == 200
    with _Collector() as second:
        assert (await client.get("/api/search?q=budget")).status_code == 200
    print(f"search cold: {len(first)} statements, warm: {len(second)}")
    assert len(second) < len(first)
