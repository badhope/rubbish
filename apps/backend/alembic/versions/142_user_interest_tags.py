"""142: 新用户兴趣话题

Revision ID: 142_user_interest_tags
Revises: 141_collection_applications
Create Date: 2026-12-16
"""

from __future__ import annotations

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "142_user_interest_tags"
down_revision = "141_collection_applications"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column(
            "interest_tags",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="[]",
        ),
    )


def downgrade() -> None:
    op.drop_column("users", "interest_tags")
