"""146: 学术核查被指方/知情人回应"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "146_academic_claim_responses"
down_revision = "145_forum_reply_pin"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "academic_claim_responses",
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
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("academic_claim_responses")
