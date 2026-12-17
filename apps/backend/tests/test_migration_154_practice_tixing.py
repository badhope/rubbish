"""迁移 154：站内离线题库「题小星」落到每个租户的刷题分类，可重复执行、可回滚。"""

from __future__ import annotations

import importlib.util
from pathlib import Path
from types import ModuleType

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, text
from sqlalchemy.pool import StaticPool

_MIGRATION_PATH = (
    Path(__file__).resolve().parents[1] / "alembic" / "versions" / "154_practice_tixing.py"
)


def _load_migration() -> ModuleType:
    spec = importlib.util.spec_from_file_location("migration_154", _MIGRATION_PATH)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _engine():
    return create_engine(
        "sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False}
    )


def _seed(conn) -> None:
    conn.execute(text("CREATE TABLE tenants (id TEXT PRIMARY KEY)"))
    conn.execute(
        text(
            """
            CREATE TABLE toolbox_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tenant_id TEXT NOT NULL,
                slug TEXT NOT NULL,
                name TEXT NOT NULL,
                url TEXT NOT NULL,
                category TEXT NOT NULL,
                summary TEXT NOT NULL,
                caveat TEXT NOT NULL,
                tags TEXT,
                sort_order INTEGER NOT NULL DEFAULT 0,
                is_active BOOLEAN NOT NULL DEFAULT 1,
                created_at DATETIME NOT NULL,
                UNIQUE (tenant_id, slug)
            )
            """
        )
    )
    conn.execute(text("INSERT INTO tenants (id) VALUES ('t1'), ('t2')"))
    conn.execute(
        text(
            """
            INSERT INTO toolbox_items
                (tenant_id, slug, name, url, category, summary, caveat, tags,
                 sort_order, is_active, created_at)
            VALUES
                ('t1', 'leetcode-cn', '力扣 LeetCode 中国站', 'https://leetcode.cn/', 'practice',
                 '旧摘要', '旧代价', '刷题', 1, 1, CURRENT_TIMESTAMP)
            """
        )
    )


def _run(conn, module: ModuleType, action: str) -> None:
    ctx = MigrationContext.configure(conn)
    with Operations.context(ctx):
        getattr(module, action)()


def test_154_item_matches_schema_and_is_internal_practice_entry() -> None:
    module = _load_migration()
    item = module.ITEM
    assert module.revision == "154_practice_tixing"
    assert module.down_revision == "153_online_books"
    assert item["slug"] == "tixing"
    assert item["url"] == "/practice/"
    assert item["category"] == "practice"
    assert item["sort_order"] == 0
    limits = {
        "slug": 40,
        "name": 80,
        "url": 300,
        "category": 16,
        "summary": 200,
        "caveat": 200,
        "tags": 120,
    }
    for key, limit in limits.items():
        assert 0 < len(str(item[key])) <= limit, key


def test_154_seeds_each_tenant_once_and_rolls_back() -> None:
    module = _load_migration()
    engine = _engine()
    with engine.begin() as conn:
        _seed(conn)
    with engine.begin() as conn:
        _run(conn, module, "upgrade")
        _run(conn, module, "upgrade")

    with engine.connect() as conn:
        rows = conn.execute(
            text(
                "SELECT tenant_id, name, url, category FROM toolbox_items "
                "WHERE slug = 'tixing' ORDER BY tenant_id"
            )
        ).all()
        total = conn.execute(text("SELECT COUNT(*) FROM toolbox_items")).scalar_one()
    assert rows == [
        ("t1", "题小星 · 离线题库", "/practice/", "practice"),
        ("t2", "题小星 · 离线题库", "/practice/", "practice"),
    ]
    assert total == 3

    with engine.begin() as conn:
        _run(conn, module, "downgrade")
    with engine.connect() as conn:
        remaining = (
            conn.execute(text("SELECT slug FROM toolbox_items ORDER BY slug")).scalars().all()
        )
    assert remaining == ["leetcode-cn"]
