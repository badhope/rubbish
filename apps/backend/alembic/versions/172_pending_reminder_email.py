"""Allow an individual unanswered invitation to omit email reminders."""

import sqlalchemy as sa

from alembic import op

revision = "172_pending_reminder_email"
down_revision = "171_news_destination"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Existing and future tasks keep all reminders unless explicitly selected.
    op.add_column(
        "review_assignments",
        sa.Column(
            "pending_reminder_email_paused",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )


def downgrade() -> None:
    op.drop_column("review_assignments", "pending_reminder_email_paused")
