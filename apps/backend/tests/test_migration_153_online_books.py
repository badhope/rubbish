"""迁移 153：在线书库建表并给每个租户收入《永乐大典 · 数字重刊》（SQLite 口径）。"""

from __future__ import annotations

import importlib.util
from pathlib import Path
from types import ModuleType

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, text
from sqlalchemy.pool import StaticPool

_MIGRATION_PATH = (
    Path(__file__).resolve().parents[1] / "alembic" / "versions" / "153_online_books.py"
)


def _load_migration() -> ModuleType:
    spec = importlib.util.spec_from_file_location("migration_153", _MIGRATION_PATH)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _engine():
    return create_engine(
        "sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False}
    )


def _run(conn, module: ModuleType, action: str) -> None:
    ctx = MigrationContext.configure(conn)
    with Operations.context(ctx):
        getattr(module, action)()


def test_153_seed_fits_model_columns() -> None:
    module = _load_migration()
    seed = module.SEED
    assert len(seed) == 1
    row = seed[0]
    assert row["slug"] == "yongle-dadian"
    assert row["title"] == "永乐大典"
    assert row["reader_url"] == "/book-reader/yongle-dadian/"
    assert row["accent"] in {"jade", "indigo", "vermilion", "ochre", "ink"}
    limits = {
        "slug": 40,
        "title": 120,
        "subtitle": 120,
        "author": 120,
        "category": 24,
        "summary": 360,
        "meta": 120,
        "accent": 16,
        "reader_url": 300,
        "source_url": 300,
    }
    for key, limit in limits.items():
        assert len(str(row[key])) <= limit, key


def test_153_creates_table_and_seeds_each_tenant() -> None:
    module = _load_migration()
    engine = _engine()
    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE tenants (id TEXT PRIMARY KEY)"))
        conn.execute(text("INSERT INTO tenants (id) VALUES ('t1'), ('t2')"))

    with engine.begin() as conn:
        _run(conn, module, "upgrade")

    with engine.connect() as conn:
        total = conn.execute(text("SELECT COUNT(*) FROM online_books")).scalar_one()
        per_tenant = conn.execute(
            text(
                "SELECT tenant_id, COUNT(*) FROM online_books GROUP BY tenant_id ORDER BY tenant_id"
            )
        ).all()
        title = conn.execute(
            text("SELECT title FROM online_books WHERE tenant_id = 't1' AND slug = 'yongle-dadian'")
        ).scalar_one()
        reader = conn.execute(
            text(
                "SELECT reader_url FROM online_books WHERE tenant_id = 't1' AND slug = 'yongle-dadian'"
            )
        ).scalar_one()
    assert total == 2
    assert per_tenant == [("t1", 1), ("t2", 1)]
    assert title == "永乐大典"
    assert reader == "/book-reader/yongle-dadian/"

    with engine.begin() as conn:
        _run(conn, module, "downgrade")
    with engine.connect() as conn:
        assert (
            conn.execute(
                text("SELECT COUNT(*) FROM sqlite_master WHERE name = 'online_books'")
            ).scalar_one()
            == 0
        )
