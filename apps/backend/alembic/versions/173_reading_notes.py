"""Private reading notes attached to a passage quote."""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "173_reading_notes"
down_revision = "172_pending_reminder_email"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "reading_notes",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "resource_id",
            sa.Integer(),
            sa.ForeignKey("resources.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("quote", sa.String(length=1200), nullable=False, server_default=""),
        sa.Column("note", sa.String(length=4000), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
    )
    op.create_index("ix_reading_notes_user_id", "reading_notes", ["user_id"])
    op.create_index("ix_reading_notes_resource_id", "reading_notes", ["resource_id"])
    op.create_index(
        "ix_reading_notes_tenant_resource", "reading_notes", ["tenant_id", "resource_id"]
    )
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TABLE reading_notes ENABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE reading_notes FORCE ROW LEVEL SECURITY")
        op.execute(
            """
            CREATE POLICY tenant_isolation ON reading_notes
                USING (tenant_id::text = current_setting('app.current_tenant_id', true))
                WITH CHECK (tenant_id::text = current_setting('app.current_tenant_id', true))
            """
        )


def downgrade() -> None:
    op.drop_table("reading_notes")
