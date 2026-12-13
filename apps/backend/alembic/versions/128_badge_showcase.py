"""Optional medal display preferences. Existing public profiles keep their wall."""

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

from alembic import op

revision = "128_badge_showcase"
down_revision = "127_toolbox_android_034"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("badge_showcase", JSONB().with_variant(sa.JSON(), "sqlite"), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("users", "badge_showcase")
