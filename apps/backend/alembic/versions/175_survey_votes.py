"""Multi-question survey answers (forum_survey_votes)."""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "175_survey_votes"
down_revision = "174_reading_groups"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("forum_topics", sa.Column("survey", sa.JSON(), nullable=True))
    op.create_table(
        "forum_survey_votes",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "topic_id",
            sa.Integer(),
            sa.ForeignKey("forum_topics.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("voter_key", sa.String(length=64), nullable=False),
        sa.Column("question_id", sa.String(length=32), nullable=False),
        sa.Column("option_index", sa.Integer(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.UniqueConstraint(
            "tenant_id",
            "topic_id",
            "voter_key",
            "question_id",
            "option_index",
            name="uq_forum_survey_votes_tenant_topic_voter_q_o",
        ),
    )
    op.create_index("ix_forum_survey_votes_topic_id", "forum_survey_votes", ["topic_id"])
    op.create_index("ix_forum_survey_votes_voter_key", "forum_survey_votes", ["voter_key"])
    op.create_index(
        "ix_forum_survey_votes_tenant_topic", "forum_survey_votes", ["tenant_id", "topic_id"]
    )


def downgrade() -> None:
    op.drop_index("ix_forum_survey_votes_tenant_topic", table_name="forum_survey_votes")
    op.drop_index("ix_forum_survey_votes_voter_key", table_name="forum_survey_votes")
    op.drop_index("ix_forum_survey_votes_topic_id", table_name="forum_survey_votes")
    op.drop_table("forum_survey_votes")
    op.drop_column("forum_topics", "survey")
