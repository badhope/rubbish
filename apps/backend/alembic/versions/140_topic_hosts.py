"""140: 话题主持人

Revision ID: 140_topic_hosts
Revises: 139_moderation_appeals
Create Date: 2026-12-16
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "140_topic_hosts"
down_revision = "139_moderation_appeals"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "topic_hosts",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("tag", sa.String(length=100), nullable=False),
        sa.Column(
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("statement", sa.Text(), nullable=False, server_default=""),
        sa.Column("intro", sa.Text(), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False, server_default="pending"),
        sa.Column(
            "reviewer_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("review_note", sa.String(length=300), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_topic_hosts_tag", "topic_hosts", ["tag"])
    op.create_index("ix_topic_hosts_user_id", "topic_hosts", ["user_id"])
    op.create_index(
        "ix_topic_hosts_tenant_tag_status", "topic_hosts", ["tenant_id", "tag", "status"]
    )


def downgrade() -> None:
    op.drop_index("ix_topic_hosts_tenant_tag_status", table_name="topic_hosts")
    op.drop_index("ix_topic_hosts_user_id", table_name="topic_hosts")
    op.drop_index("ix_topic_hosts_tag", table_name="topic_hosts")
    op.drop_table("topic_hosts")
