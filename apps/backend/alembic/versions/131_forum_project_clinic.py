"""Add structured project-clinic fields and accepted-feedback timestamp."""

import sqlalchemy as sa

from alembic import op

revision = "131_forum_project_clinic"
down_revision = "130_resource_author_revised_at"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("forum_topics", sa.Column("project_url", sa.String(length=500), nullable=True))
    op.add_column("forum_topics", sa.Column("project_stack", sa.String(length=120), nullable=True))
    op.add_column("forum_topics", sa.Column("project_focus", sa.String(length=300), nullable=True))
    op.add_column(
        "forum_replies",
        sa.Column("project_accepted_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("forum_replies", "project_accepted_at")
    op.drop_column("forum_topics", "project_focus")
    op.drop_column("forum_topics", "project_stack")
    op.drop_column("forum_topics", "project_url")
