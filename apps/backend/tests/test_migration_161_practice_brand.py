"""迁移 161：工具库站内刷题卡片改名为 Rubbish 刷题，且不重复插入。"""

from __future__ import annotations

import importlib.util
from pathlib import Path

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, text
from sqlalchemy.pool import StaticPool

_PATH = Path(__file__).resolve().parents[1] / "alembic" / "versions" / "161_practice_brand.py"


def test_161_renames_toolbox_card_without_duplicating() -> None:
    spec = importlib.util.spec_from_file_location("migration_161", _PATH)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert module.revision == "161_practice_brand"
    assert module.down_revision == "160_academic_assistant"

    engine = create_engine(
        "sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False}
    )
    with engine.begin() as conn:
        conn.execute(
            text(
                """
                CREATE TABLE toolbox_items (
                    id INTEGER PRIMARY KEY,
                    tenant_id TEXT NOT NULL,
                    slug TEXT NOT NULL,
                    name TEXT NOT NULL
                )
                """
            )
        )
        conn.execute(
            text(
                "INSERT INTO toolbox_items (tenant_id, slug, name) VALUES "
                "('t1', 'tixing', '旧名'), ('t2', 'tixing', '旧名'), ('t1', 'zotero', 'Zotero')"
            )
        )
    with engine.begin() as conn:
        ctx = MigrationContext.configure(conn)
        with Operations.context(ctx):
            module.upgrade()
    with engine.connect() as conn:
        rows = conn.execute(
            text("SELECT tenant_id, slug, name FROM toolbox_items ORDER BY slug, tenant_id")
        ).all()
    assert rows == [
        ("t1", "tixing", "Rubbish 刷题 · 离线题库"),
        ("t2", "tixing", "Rubbish 刷题 · 离线题库"),
        ("t1", "zotero", "Zotero"),
    ]
