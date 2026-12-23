"""144: 客户端与接入发版台账"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "144_client_releases"
down_revision = "143_community_ops"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "client_releases",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("channel", sa.String(16), nullable=False),
        sa.Column("version", sa.String(40), nullable=False),
        sa.Column("min_supported", sa.String(40), nullable=True),
        sa.Column("download_url", sa.String(500), nullable=True),
        sa.Column("checksum", sa.String(128), nullable=True),
        sa.Column("release_notes", sa.Text(), nullable=False, server_default=""),
        sa.Column("force_update", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        "ix_client_releases_tenant_channel",
        "client_releases",
        ["tenant_id", "channel", "published_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_client_releases_tenant_channel", table_name="client_releases")
    op.drop_table("client_releases")
