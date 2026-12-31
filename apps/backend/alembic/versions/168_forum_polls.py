"""Forum topic polls: definition on topic + per-user votes."""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "168_forum_polls"
down_revision = "167_homepage_news"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("forum_topics", sa.Column("poll", sa.JSON(), nullable=True))
    op.create_table(
        "forum_poll_votes",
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
        sa.Column(
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("option_index", sa.Integer(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.UniqueConstraint(
            "tenant_id",
            "topic_id",
            "user_id",
            "option_index",
            name="uq_forum_poll_votes_tenant_topic_user_option",
        ),
    )
    op.create_index("ix_forum_poll_votes_topic_id", "forum_poll_votes", ["topic_id"])
    op.create_index("ix_forum_poll_votes_user_id", "forum_poll_votes", ["user_id"])
    op.create_index(
        "ix_forum_poll_votes_tenant_topic", "forum_poll_votes", ["tenant_id", "topic_id"]
    )
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TABLE forum_poll_votes ENABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE forum_poll_votes FORCE ROW LEVEL SECURITY")
        op.execute(
            """
            CREATE POLICY tenant_isolation ON forum_poll_votes
                USING (tenant_id::text = current_setting('app.current_tenant_id', true))
                WITH CHECK (tenant_id::text = current_setting('app.current_tenant_id', true))
            """
        )


def downgrade() -> None:
    op.drop_table("forum_poll_votes")
    op.drop_column("forum_topics", "poll")
