"""147: 评论作者置顶"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "147_comment_pin"
down_revision = "146_academic_claim_responses"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("comments", sa.Column("pinned_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("comments", "pinned_at")
