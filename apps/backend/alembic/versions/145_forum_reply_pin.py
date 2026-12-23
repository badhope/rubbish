"""145: 回答/楼层作者置顶"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "145_forum_reply_pin"
down_revision = "144_client_releases"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "forum_replies", sa.Column("pinned_at", sa.DateTime(timezone=True), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("forum_replies", "pinned_at")
