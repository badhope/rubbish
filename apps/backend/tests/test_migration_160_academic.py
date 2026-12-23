"""迁移 160：学术助手建表、工具库种子替换与旧财务表清理，可重复执行、可回滚。"""

from __future__ import annotations

import importlib.util
from pathlib import Path
from types import ModuleType

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.pool import StaticPool

_MIGRATION_PATH = (
    Path(__file__).resolve().parents[1] / "alembic" / "versions" / "160_academic_assistant.py"
)


def _load_migration() -> ModuleType:
    spec = importlib.util.spec_from_file_location("migration_160", _MIGRATION_PATH)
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
    conn.execute(text("CREATE TABLE users (id INTEGER PRIMARY KEY)"))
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
    conn.execute(
        text(
            """
            CREATE TABLE money_transactions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tenant_id TEXT NOT NULL,
                user_id INTEGER NOT NULL,
                date DATE NOT NULL,
                item VARCHAR(80) NOT NULL,
                category VARCHAR(30) NOT NULL DEFAULT '其他',
                amount NUMERIC(14, 2) NOT NULL,
                created_at DATETIME NOT NULL,
                updated_at DATETIME NOT NULL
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
                ('t1', 'moneyhelper', 'Moneyhelper · 财务助手', '/toolbox/moneyhelper', 'office',
                 '旧摘要', '旧代价', '记账', 0, 1, CURRENT_TIMESTAMP),
                ('t1', 'academic-notes', '旧卡片', 'https://example.org', 'tool',
                 '摘要', '代价', '学术', 1, 1, CURRENT_TIMESTAMP)
            """
        )
    )


def _run(conn, module: ModuleType, action: str) -> None:
    ctx = MigrationContext.configure(conn)
    with Operations.context(ctx):
        getattr(module, action)()


def test_160_item_matches_schema_and_is_internal_academic_entry() -> None:
    module = _load_migration()
    item = module.ITEM
    assert module.revision == "160_academic_assistant"
    assert module.down_revision == "159_moneyhelper_transactions"
    assert item["slug"] == "academic"
    assert item["name"] == "Rubbish 学术助手"
    assert item["url"] == "/toolbox/academic"
    assert item["category"] == "tool"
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
    assert "Moneyhelper" not in str(item["name"]) + str(item["summary"])


def test_160_upgrade_seeds_each_tenant_and_cleans_old_table_and_downgrades() -> None:
    module = _load_migration()
    engine = _engine()
    with engine.begin() as conn:
        _seed(conn)
    with engine.begin() as conn:
        _run(conn, module, "upgrade")

    with engine.connect() as conn:
        tables = set(inspect(conn).get_table_names())
        cards = conn.execute(
            text(
                "SELECT tenant_id, name, url, category FROM toolbox_items "
                "WHERE slug = 'academic' ORDER BY tenant_id"
            )
        ).all()
        old_cards = conn.execute(
            text("SELECT COUNT(*) FROM toolbox_items WHERE slug = 'moneyhelper'")
        ).scalar_one()
    assert {
        "academic_projects",
        "academic_activities",
        "academic_tasks",
        "academic_references",
    } <= tables
    assert "money_transactions" not in tables
    assert cards == [
        ("t1", "Rubbish 学术助手", "/toolbox/academic", "tool"),
        ("t2", "Rubbish 学术助手", "/toolbox/academic", "tool"),
    ]
    assert old_cards == 0

    with engine.begin() as conn:
        _run(conn, module, "downgrade")
    with engine.connect() as conn:
        tables = set(inspect(conn).get_table_names())
        remaining = (
            conn.execute(text("SELECT slug FROM toolbox_items ORDER BY slug")).scalars().all()
        )
    assert "money_transactions" in tables
    assert "academic_projects" not in tables
    assert "academic" not in remaining
    assert "moneyhelper" in remaining
