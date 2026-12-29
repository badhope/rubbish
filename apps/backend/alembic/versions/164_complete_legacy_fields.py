"""Bring fresh installations up to the 20261107 manual SQL schema.

Keep values from installations that already ran any subset of those scripts.
The affected tables include moderated comments and ownership records. Never
remove them when rolling the application back.
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "164_complete_legacy_fields"
down_revision = "163_submission_authors_meta"
branch_labels = None
depends_on = None

_COLUMNS = {
    "resources": {
        "content_track": "VARCHAR(8)",
        "clc_code": "VARCHAR(20)",
        "clc_label": "VARCHAR(80)",
        "owner_id": "INTEGER REFERENCES users(id) ON DELETE SET NULL",
    },
    "comments": {
        "status": (
            "VARCHAR(16) NOT NULL DEFAULT 'published' CONSTRAINT chk_comments_status "
            "CHECK (status IN ('pending', 'published', 'rejected'))"
        ),
        "moderated_by": "INTEGER REFERENCES users(id) ON DELETE SET NULL",
        "moderated_at": "TIMESTAMP WITH TIME ZONE",
        "moderation_note": "TEXT",
    },
    "author_claims": {
        "author_position": "INTEGER",
        "evidence_type": "VARCHAR(16)",
        "evidence_value": "VARCHAR(255)",
    },
    "review_assignments": {
        "slot": "INTEGER NOT NULL DEFAULT 1",
        "is_adjudicator": "BOOLEAN NOT NULL DEFAULT FALSE",
    },
}


def upgrade() -> None:
    offline = op.get_context().as_sql
    inspector = None if offline else sa.inspect(op.get_bind())
    missing_track = False
    for table, columns in _COLUMNS.items():
        existing = {c["name"] for c in inspector.get_columns(table)} if inspector else set()
        for name, ddl in columns.items():
            if name in existing:
                continue
            # The offline target is PostgreSQL. Online introspection also works
            # for the SQLite regression fixture, which lacks ADD IF NOT EXISTS.
            guard = "IF NOT EXISTS " if offline else ""
            op.execute(f"ALTER TABLE {table} ADD COLUMN {guard}{name} {ddl}")
            if name == "content_track" and not offline:
                missing_track = True
    if missing_track:
        # Only newly added columns need the legacy classification backfill.
        op.execute(
            "UPDATE resources SET content_track = CASE "
            "WHEN content_category IN ('fun', 'rant') THEN 'essay' ELSE 'paper' END "
            "WHERE content_track IS NULL"
        )
    op.execute("CREATE INDEX IF NOT EXISTS ix_resources_clc_code ON resources (clc_code)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_resources_owner_id ON resources (owner_id)")
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_comments_tenant_status_created "
        "ON comments (tenant_id, status, created_at DESC)"
    )


def downgrade() -> None:
    # Some or all of these fields may predate Alembic on a live installation.
    pass
