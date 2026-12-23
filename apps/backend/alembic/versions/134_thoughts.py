"""134: 短动态（想法）表

Revision ID: 134_thoughts
Revises: 133_qa_bounty
Create Date: 2026-12-16
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "134_thoughts"
down_revision = "133_qa_bounty"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "thoughts",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "author_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("images", sa.JSON(), nullable=True),
        sa.Column("like_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("reply_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_thoughts_tenant_created", "thoughts", ["tenant_id", "created_at"])
    op.create_index("ix_thoughts_tenant_author", "thoughts", ["tenant_id", "author_id"])
    op.create_index("ix_thoughts_author_id", "thoughts", ["author_id"])

    op.create_table(
        "thought_likes",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "thought_id",
            sa.Integer(),
            sa.ForeignKey("thoughts.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("tenant_id", "thought_id", "user_id", name="uq_thought_like_once"),
    )
    op.create_index("ix_thought_likes_thought_id", "thought_likes", ["thought_id"])
    op.create_index("ix_thought_likes_user_id", "thought_likes", ["user_id"])

    op.create_table(
        "thought_replies",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "thought_id",
            sa.Integer(),
            sa.ForeignKey("thoughts.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "author_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("body", sa.String(length=500), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index(
        "ix_thought_replies_thought_created", "thought_replies", ["thought_id", "created_at"]
    )
    op.create_index("ix_thought_replies_author_id", "thought_replies", ["author_id"])


def downgrade() -> None:
    op.drop_table("thought_replies")
    op.drop_table("thought_likes")
    op.drop_table("thoughts")
