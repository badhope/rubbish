"""Tenant-scoped scholarly concerns. No browser samples are imported."""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "169_inquiries"
down_revision = "168_forum_polls"
branch_labels = None
depends_on = None


def _columns() -> list[sa.Column]:
    return [
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("state", sa.String(16), nullable=False),
        sa.Column("reason", sa.String(500), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
    ]


def upgrade() -> None:
    op.create_table(
        "inquiries",
        *_columns(),
        sa.Column("resource_id", sa.Integer(), sa.ForeignKey("resources.id", ondelete="CASCADE")),
        sa.Column("paper", sa.JSON(), nullable=False),
        sa.Column("search_text", sa.Text(), nullable=False),
        sa.Column("headline", sa.String(300), nullable=False),
        sa.Column("observation", sa.Text(), nullable=False),
        sa.Column("location", sa.String(300), nullable=False),
        sa.Column("evidence", sa.JSON(), nullable=False),
        sa.Column("origin", sa.String(16), nullable=False),
        sa.Column("report_source", sa.String(300), nullable=False),
        sa.Column("standing", sa.String(20), nullable=False),
        sa.Column("standing_source", sa.String(300), nullable=False),
        sa.Column("published_at", sa.DateTime(timezone=True)),
    )
    op.create_index("ix_inquiries_feed", "inquiries", ["tenant_id", "state", "published_at", "id"])
    op.create_index("ix_inquiries_resource", "inquiries", ["tenant_id", "resource_id"])
    op.create_index("ix_inquiries_owner", "inquiries", ["tenant_id", "user_id"])
    op.create_table(
        "inquiry_entries",
        *_columns(),
        sa.Column(
            "inquiry_id",
            sa.Integer(),
            sa.ForeignKey("inquiries.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("signal_user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("note", sa.Text(), nullable=False),
        sa.Column("previous", sa.Text(), nullable=False),
        sa.Column("role", sa.String(16), nullable=False),
        sa.UniqueConstraint("tenant_id", "inquiry_id", "signal_user_id", name="uq_inquiry_signal"),
    )
    op.create_index(
        "ix_inquiry_entries_thread", "inquiry_entries", ["tenant_id", "inquiry_id", "state"]
    )
    op.create_index("ix_inquiry_entries_queue", "inquiry_entries", ["tenant_id", "state", "id"])
    op.create_index("ix_inquiry_entries_owner", "inquiry_entries", ["tenant_id", "user_id"])
    if op.get_bind().dialect.name == "postgresql":
        for table in ("inquiries", "inquiry_entries"):
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
            op.execute(f"""CREATE POLICY tenant_isolation ON {table}
                USING (tenant_id::text = current_setting('app.current_tenant_id', true))
                WITH CHECK (tenant_id::text = current_setting('app.current_tenant_id', true))""")


def downgrade() -> None:
    op.drop_table("inquiry_entries")
    op.drop_table("inquiries")
