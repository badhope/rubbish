"""Backfill the four tenant indexes declared by the reading group models."""

from alembic import op

revision = "175_reading_group_indexes"
down_revision = "174_reading_groups"
branch_labels = None
depends_on = None

_TABLES = (
    "reading_groups",
    "reading_group_members",
    "reading_group_posts",
    "reading_group_works",
)


def upgrade() -> None:
    if op.get_bind().dialect.name == "postgresql":
        # Fail before switching slots if another transaction holds a table.
        op.execute("SET LOCAL lock_timeout = '3s'")
    for table in _TABLES:
        op.create_index(f"ix_{table}_tenant_id", table, ["tenant_id"])


def downgrade() -> None:
    for table in reversed(_TABLES):
        op.drop_index(f"ix_{table}_tenant_id", table_name=table)
