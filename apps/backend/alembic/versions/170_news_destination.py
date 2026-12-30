"""An optional internal destination for a news story."""

import sqlalchemy as sa

from alembic import op

revision = "170_news_destination"
down_revision = "169_inquiries"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("news_stories", sa.Column("destination", sa.String(24), nullable=True))


def downgrade() -> None:
    op.drop_column("news_stories", "destination")
