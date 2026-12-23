"""151: 警告确认时间

Revision ID: 151_sanction_acknowledged
Revises: 150_conjecture_step_validation
Create Date: 2026-12-17
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "151_sanction_acknowledged"
down_revision = "150_conjecture_step_validation"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "user_sanctions", sa.Column("acknowledged_at", sa.DateTime(timezone=True), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("user_sanctions", "acknowledged_at")
