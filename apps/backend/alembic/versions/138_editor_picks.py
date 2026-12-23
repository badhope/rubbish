"""138: 编辑精选

Revision ID: 138_editor_picks
Revises: 137_certs_roundtables
Create Date: 2026-12-16
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "138_editor_picks"
down_revision = "137_certs_roundtables"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "editor_picks",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("content_type", sa.String(length=16), nullable=False),
        sa.Column("content_id", sa.Integer(), nullable=False),
        sa.Column(
            "author_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True
        ),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("excerpt", sa.Text(), nullable=False, server_default=""),
        sa.Column("url", sa.String(length=300), nullable=False, server_default=""),
        sa.Column("note", sa.String(length=300), nullable=True),
        sa.Column(
            "picked_by", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "revoked_by",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_index(
        "ix_editor_picks_tenant_type_content",
        "editor_picks",
        ["tenant_id", "content_type", "content_id"],
    )
    op.create_index("ix_editor_picks_tenant_created", "editor_picks", ["tenant_id", "created_at"])


def downgrade() -> None:
    op.drop_index("ix_editor_picks_tenant_created", table_name="editor_picks")
    op.drop_index("ix_editor_picks_tenant_type_content", table_name="editor_picks")
    op.drop_table("editor_picks")
