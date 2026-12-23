"""137: 领域认证与圆桌专题

Revision ID: 137_certs_roundtables
Revises: 136_direct_messages
Create Date: 2026-12-16
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "137_certs_roundtables"
down_revision = "136_direct_messages"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "field_certifications",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("discipline", sa.String(length=40), nullable=False),
        sa.Column("statement", sa.Text(), nullable=False),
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
    op.create_index("ix_field_certifications_user_id", "field_certifications", ["user_id"])

    op.create_table(
        "roundtables",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("title", sa.String(length=120), nullable=False),
        sa.Column("intro", sa.Text(), nullable=False),
        sa.Column(
            "host_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("status", sa.String(length=16), nullable=False, server_default="pending"),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_roundtables_host_id", "roundtables", ["host_id"])

    op.create_table(
        "roundtable_questions",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "roundtable_id",
            sa.Integer(),
            sa.ForeignKey("roundtables.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "question_id",
            sa.Integer(),
            sa.ForeignKey("forum_topics.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.UniqueConstraint("roundtable_id", "question_id", name="uq_roundtable_question_once"),
    )
    op.create_index(
        "ix_roundtable_questions_roundtable_id", "roundtable_questions", ["roundtable_id"]
    )
    op.create_index("ix_roundtable_questions_question_id", "roundtable_questions", ["question_id"])


def downgrade() -> None:
    op.drop_table("roundtable_questions")
    op.drop_table("roundtables")
    op.drop_table("field_certifications")
