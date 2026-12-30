"""Tag follows: per-user followed content tags."""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "169_tag_follows"
down_revision = "168_forum_polls"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "tag_follows",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("tag", sa.String(length=100), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.UniqueConstraint("tenant_id", "user_id", "tag", name="uq_tag_follows_tenant_user_tag"),
    )
    op.create_index("ix_tag_follows_user_id", "tag_follows", ["user_id"])
    op.create_index("ix_tag_follows_tag", "tag_follows", ["tag"])
    op.create_index("ix_tag_follows_tenant_tag", "tag_follows", ["tenant_id", "tag"])
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TABLE tag_follows ENABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE tag_follows FORCE ROW LEVEL SECURITY")
        op.execute(
            """
            CREATE POLICY tenant_isolation ON tag_follows
                USING (tenant_id::text = current_setting('app.current_tenant_id', true))
                WITH CHECK (tenant_id::text = current_setting('app.current_tenant_id', true))
            """
        )


def downgrade() -> None:
    op.drop_table("tag_follows")
