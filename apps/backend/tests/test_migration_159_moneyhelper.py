"""迁移 159：Moneyhelper 个人账本表与工具库站内卡片，可执行、可回滚。"""

from __future__ import annotations

import importlib.util
from pathlib import Path
from types import ModuleType

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.pool import StaticPool

_MIGRATION_PATH = (
    Path(__file__).resolve().parents[1] / "alembic" / "versions" / "159_moneyhelper_transactions.py"
)


def _load_migration() -> ModuleType:
    spec = importlib.util.spec_from_file_location("migration_159", _MIGRATION_PATH)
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
                slug VARCHAR(40) NOT NULL,
                name VARCHAR(80) NOT NULL,
                url VARCHAR(300) NOT NULL,
                category VARCHAR(16) NOT NULL,
                summary VARCHAR(200) NOT NULL,
                caveat VARCHAR(200) NOT NULL,
                tags VARCHAR(120),
                sort_order INTEGER NOT NULL DEFAULT 0,
                is_active BOOLEAN NOT NULL DEFAULT 1,
                created_at DATETIME NOT NULL,
                UNIQUE (tenant_id, slug)
            )
            """
        )
    )
    conn.execute(text("INSERT INTO tenants (id) VALUES ('t1'), ('t2')"))


def _run(conn, module: ModuleType, action: str) -> None:
    ctx = MigrationContext.configure(conn)
    with Operations.context(ctx):
        getattr(module, action)()


def test_159_metadata_and_limits() -> None:
    module = _load_migration()
    item = module.ITEM
    assert module.revision == "159_moneyhelper_transactions"
    assert module.down_revision == "158_grant_sequences_app"
    assert item["slug"] == "moneyhelper"
    assert item["url"] == "/toolbox/moneyhelper"
    assert item["category"] == "office"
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
    source = _MIGRATION_PATH.read_text(encoding="utf-8")
    assert "ENABLE ROW LEVEL SECURITY" in source
    assert "FORCE ROW LEVEL SECURITY" in source


def test_159_seeds_each_tenant_once_and_rolls_back() -> None:
    module = _load_migration()
    engine = _engine()
    with engine.begin() as conn:
        _seed(conn)
    with engine.begin() as conn:
        _run(conn, module, "upgrade")

    with engine.connect() as conn:
        rows = conn.execute(
            text(
                "SELECT tenant_id, name, url, category FROM toolbox_items "
                "WHERE slug = 'moneyhelper' ORDER BY tenant_id"
            )
        ).all()
        columns = {column["name"] for column in inspect(conn).get_columns("money_transactions")}
    assert rows == [
        ("t1", "Moneyhelper · 财务助手", "/toolbox/moneyhelper", "office"),
        ("t2", "Moneyhelper · 财务助手", "/toolbox/moneyhelper", "office"),
    ]
    assert {"tenant_id", "user_id", "date", "item", "category", "amount"} <= columns

    with engine.begin() as conn:
        _run(conn, module, "downgrade")
    with engine.connect() as conn:
        remaining = conn.execute(
            text("SELECT COUNT(*) FROM toolbox_items WHERE slug = 'moneyhelper'")
        ).scalar_one()
        table_names = set(inspect(conn).get_table_names())
    assert remaining == 0
    assert "money_transactions" not in table_names
