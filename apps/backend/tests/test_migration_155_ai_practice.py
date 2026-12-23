"""迁移 155：AI 出题练习记录表可建、可回滚。"""

from __future__ import annotations

import importlib.util
from pathlib import Path
from types import ModuleType

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, text
from sqlalchemy.pool import StaticPool

_MIGRATION_PATH = (
    Path(__file__).resolve().parents[1] / "alembic" / "versions" / "155_ai_practice_records.py"
)


def _load_migration() -> ModuleType:
    spec = importlib.util.spec_from_file_location("migration_155", _MIGRATION_PATH)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_155_creates_records_table_and_downgrades() -> None:
    module = _load_migration()
    assert module.revision == "155_ai_practice_records"
    assert module.down_revision == "154_practice_tixing"

    engine = create_engine(
        "sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False}
    )
    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE tenants (id TEXT PRIMARY KEY)"))
        conn.execute(text("CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT)"))
        ctx = MigrationContext.configure(conn)
        with Operations.context(ctx):
            module.upgrade()

    with engine.connect() as conn:
        columns = {row[1] for row in conn.execute(text("PRAGMA table_info(ai_practice_records)"))}
    assert {
        "client_id",
        "user_id",
        "topic",
        "model",
        "score",
        "finished_at_ms",
        "payload",
    } <= columns

    with engine.begin() as conn:
        ctx = MigrationContext.configure(conn)
        with Operations.context(ctx):
            module.downgrade()
    with engine.connect() as conn:
        assert (
            conn.execute(
                text("SELECT COUNT(*) FROM sqlite_master WHERE name = 'ai_practice_records'")
            ).scalar_one()
            == 0
        )
