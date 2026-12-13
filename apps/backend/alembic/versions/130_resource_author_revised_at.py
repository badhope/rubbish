"""Track author-initiated revisions of published works separately from edits."""

import sqlalchemy as sa

from alembic import op

revision = "130_resource_author_revised_at"
down_revision = "129_toolbox_android_035"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "resources",
        sa.Column("author_revised_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("resources", "author_revised_at")
