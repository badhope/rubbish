"""149: 学术核查修订留痕

Revision ID: 149_academic_claim_revisions
Revises: 148_rls_recent_tables
Create Date: 2026-12-16
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "149_academic_claim_revisions"
down_revision = "148_rls_recent_tables"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "academic_claim_revisions",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "claim_id",
            sa.Integer(),
            sa.ForeignKey("academic_claims.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "actor_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True
        ),
        sa.Column("old_status", sa.String(24), nullable=False),
        sa.Column("new_status", sa.String(24), nullable=False),
        sa.Column("note", sa.String(500), nullable=False, server_default=""),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        "ix_academic_claim_revisions_claim", "academic_claim_revisions", ["claim_id", "created_at"]
    )
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return
    op.execute("ALTER TABLE academic_claim_revisions ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE academic_claim_revisions FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY tenant_isolation ON academic_claim_revisions USING (tenant_id::text = current_setting('app.current_tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.current_tenant_id', true))"
    )


def downgrade() -> None:
    op.drop_index("ix_academic_claim_revisions_claim", table_name="academic_claim_revisions")
    op.drop_table("academic_claim_revisions")
