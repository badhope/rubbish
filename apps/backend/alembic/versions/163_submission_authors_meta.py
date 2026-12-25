"""Store structured author metadata edited by editors before publication."""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "163_submission_authors_meta"
down_revision = "162_toolbox_android_036"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("submissions", sa.Column("authors_meta", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("submissions", "authors_meta")
