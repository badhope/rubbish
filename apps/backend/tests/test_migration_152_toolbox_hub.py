"""迁移 152：新增工具分类条目可重复执行，原有文档工具换格且可回滚（SQLite 口径）。"""

from __future__ import annotations

import importlib.util
from pathlib import Path
from types import ModuleType

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, text
from sqlalchemy.pool import StaticPool

_MIGRATION_PATH = (
    Path(__file__).resolve().parents[1] / "alembic" / "versions" / "152_toolbox_hub.py"
)


def _load_migration() -> ModuleType:
    spec = importlib.util.spec_from_file_location("migration_152", _MIGRATION_PATH)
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
                created_at DATETIME NOT NULL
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
                ('t1', 'stirling-pdf', 'Stirling PDF', 'https://example.org/pdf', 'free',
                 '旧摘要', '旧代价', 'PDF', 1, 1, CURRENT_TIMESTAMP),
                ('t1', 'pandoc', 'Pandoc', 'https://example.org/pandoc', 'tool',
                 '旧摘要', '旧代价', '转换', 2, 1, CURRENT_TIMESTAMP),
                ('t1', 'legacy-free', '旧免费条目', 'https://example.org/free', 'free',
                 '旧摘要', '旧代价', '旧标签', 3, 1, CURRENT_TIMESTAMP)
            """
        )
    )


def _run(conn, module: ModuleType, action: str) -> None:
    ctx = MigrationContext.configure(conn)
    with Operations.context(ctx):
        getattr(module, action)()


def test_152_seed_rows_are_complete_and_within_columns() -> None:
    module = _load_migration()
    seed = module.NEW_ITEMS

    assert len(seed) == 16
    assert len({row[0] for row in seed}) == len(seed)
    assert len({row[2] for row in seed}) == len(seed)
    assert {row[3] for row in seed} == {"office", "ai", "nav", "practice"}
    assert all(row[2].startswith(("http://", "https://")) for row in seed)
    assert all(row[4].strip() and row[5].strip() for row in seed)
    # 与 ToolboxItem 的列长度保持一致，别等 Postgres 在迁移时才报错。
    limits = (40, 80, 300, 16, 200, 200, 120)
    assert all(all(len(row[i]) <= limits[i] for i in range(7)) for row in seed)
    assert len({(row[3], row[7]) for row in seed}) == len(seed)
    assert module.RECATEGORIZE == {
        "stirling-pdf": ("free", "office"),
        "pdf24": ("free", "office"),
        "libreoffice": ("free", "office"),
        "pandoc": ("tool", "office"),
    }


def test_152_inserts_new_items_and_recategorizes_document_tools() -> None:
    module = _load_migration()
    engine = _engine()
    with engine.begin() as conn:
        _seed(conn)
    with engine.begin() as conn:
        _run(conn, module, "upgrade")
        _run(conn, module, "upgrade")

    with engine.connect() as conn:
        total = conn.execute(text("SELECT COUNT(*) FROM toolbox_items")).scalar_one()
        per_tenant = conn.execute(
            text(
                "SELECT tenant_id, COUNT(*) FROM toolbox_items GROUP BY tenant_id ORDER BY tenant_id"
            )
        ).all()
        stirling = conn.execute(
            text(
                "SELECT category FROM toolbox_items WHERE tenant_id = 't1' AND slug = 'stirling-pdf'"
            )
        ).scalar_one()
        pandoc = conn.execute(
            text("SELECT category FROM toolbox_items WHERE tenant_id = 't1' AND slug = 'pandoc'")
        ).scalar_one()
        legacy = conn.execute(
            text(
                "SELECT category FROM toolbox_items WHERE tenant_id = 't1' AND slug = 'legacy-free'"
            )
        ).scalar_one()
        new_count = conn.execute(
            text(
                "SELECT COUNT(*) FROM toolbox_items WHERE category IN ('office', 'ai', 'nav', 'practice')"
            )
        ).scalar_one()
        empty = conn.execute(
            text(
                "SELECT COUNT(*) FROM toolbox_items WHERE caveat IS NULL OR caveat = '' OR summary = ''"
            )
        ).scalar_one()

    assert total == 35  # 3 条旧数据 + 16 条 × 2 个租户，重复执行不翻倍
    assert per_tenant == [("t1", 19), ("t2", 16)]
    assert stirling == "office"
    assert pandoc == "office"
    assert legacy == "free"
    # t1 的 2 条换格 + 2 个租户各 16 条新条目
    assert new_count == 34
    assert empty == 0


def test_152_downgrade_removes_only_new_slugs_and_restores_categories() -> None:
    module = _load_migration()
    engine = _engine()
    with engine.begin() as conn:
        _seed(conn)
    with engine.begin() as conn:
        _run(conn, module, "upgrade")
        _run(conn, module, "downgrade")

    with engine.connect() as conn:
        rows = conn.execute(text("SELECT slug, category FROM toolbox_items ORDER BY slug")).all()
    assert rows == [
        ("legacy-free", "free"),
        ("pandoc", "tool"),
        ("stirling-pdf", "free"),
    ]
