"""Enforce missing tenant references and fill uncovered lookup indexes.

Only create the single-column indexes that lack a suitable leading key.
Building concurrently and validating separately keeps ordinary reads and
writes available on populated databases. Never delete or reassign orphan rows.
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "165_tenant_keys"
down_revision = "164_complete_legacy_fields"
branch_labels = None
depends_on = None

_REFERENCES = (
    "author_claims",
    "coin_policy",
    "coin_purchases",
    "coin_rules",
    "coin_shop_items",
    "github_star_claims",
)

_LOOKUPS = (
    ("coin_purchases", "item_id"),
    ("coin_purchases", "user_id"),
    ("collection_applications", "applicant_id"),
    ("collection_applications", "issue_id"),
    ("collection_applications", "resource_id"),
    ("field_certifications", "tenant_id"),
    ("github_star_claims", "user_id"),
    ("moderation_appeals", "user_id"),
    ("point_events", "user_id"),
    ("thought_replies", "tenant_id"),
    ("user_sanctions", "user_id"),
)


def upgrade() -> None:
    ctx = op.get_context()
    if ctx.dialect.name != "postgresql":
        return
    # Each operation can be retried after an interruption. The short ADD
    # CONSTRAINT lock is released before the potentially longer VALIDATE scan.
    with ctx.autocommit_block():
        for table, column in _LOOKUPS:
            name = f"ix_{table}_{column}"
            op.create_index(name, table, [column], if_not_exists=True, postgresql_concurrently=True)
            # IF NOT EXISTS can find an invalid index from an interrupted build.
            if not ctx.as_sql:
                valid = op.get_bind().scalar(
                    sa.text(
                        "SELECT indisvalid FROM pg_index WHERE indexrelid = to_regclass(:idx) "
                        "AND indrelid = to_regclass(:tbl)"
                    ),
                    {"idx": name, "tbl": table},
                )
                if not valid:
                    raise RuntimeError(f"Index {name} is invalid. Repair it before retrying.")
        for table in _REFERENCES:
            name = f"fk_165_{table}_tenant"
            # Preserve a compatible, manually installed foreign key. A
            # different constraint must be reviewed instead of silently replaced.
            if not ctx.as_sql:
                for fk in sa.inspect(op.get_bind()).get_foreign_keys(table):
                    if fk["constrained_columns"] != ["tenant_id"]:
                        continue
                    if (
                        fk["referred_table"] != "tenants"
                        or fk["referred_columns"] != ["id"]
                        or fk.get("options", {}).get("ondelete") != "CASCADE"
                    ):
                        raise RuntimeError(f"Check existing tenant reference on {table}")
                    name = fk["name"]
                    break
                else:
                    _add_reference(table, name)
            else:
                _add_reference(table, name)
            quoted = ctx.dialect.identifier_preparer.quote(name)
            op.execute(f"ALTER TABLE {table} VALIDATE CONSTRAINT {quoted}")


def _add_reference(table: str, name: str) -> None:
    op.create_foreign_key(
        name,
        table,
        "tenants",
        ["tenant_id"],
        ["id"],
        ondelete="CASCADE",
        postgresql_not_valid=True,
    )


def downgrade() -> None:
    if op.get_context().dialect.name != "postgresql":
        return
    for table in _REFERENCES:
        op.execute(f"ALTER TABLE {table} DROP CONSTRAINT IF EXISTS fk_165_{table}_tenant")
    # Lookup indexes are compatible with 164 and may predate this migration.
