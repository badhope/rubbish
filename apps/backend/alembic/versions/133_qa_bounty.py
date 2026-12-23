"""133: 问答悬赏字段

Revision ID: 133_qa_bounty
Revises: 132_toolbox_mcp
Create Date: 2026-12-16
"""

import sqlalchemy as sa

from alembic import op

revision = "133_qa_bounty"
down_revision = "132_toolbox_mcp"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "forum_topics",
        sa.Column("bounty_points", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column(
        "forum_topics",
        sa.Column("bounty_status", sa.String(length=16), nullable=False, server_default="none"),
    )
    op.add_column("forum_topics", sa.Column("bounty_reply_id", sa.Integer(), nullable=True))
    op.add_column(
        "forum_topics", sa.Column("bounty_expires_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column(
        "forum_topics", sa.Column("bounty_awarded_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column(
        "forum_topics",
        sa.Column("bounty_switches", sa.Integer(), nullable=False, server_default="0"),
    )


def downgrade() -> None:
    for col in (
        "bounty_switches",
        "bounty_awarded_at",
        "bounty_expires_at",
        "bounty_reply_id",
        "bounty_status",
        "bounty_points",
    ):
        op.drop_column("forum_topics", col)
