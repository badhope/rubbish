"""150: 猜想步骤验证人留痕

Revision ID: 150_conjecture_step_validation
Revises: 149_academic_claim_revisions
Create Date: 2026-12-17
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "150_conjecture_step_validation"
down_revision = "149_academic_claim_revisions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "conjecture_steps",
        sa.Column(
            "reviewed_by_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column(
        "conjecture_steps", sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("conjecture_steps", "reviewed_at")
    op.drop_column("conjecture_steps", "reviewed_by_id")
