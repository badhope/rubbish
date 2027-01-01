"""Perspectives desk, news source links and inquiry retraction reasons.

Adds the editorial data for Future Outlook (每日科研五条 and ordinary articles),
stores an optional external source on homepage news, and keeps retraction
reasons separate from the classification source on scholarly concerns.

Both new tables are tenant-scoped and receive FORCE RLS on PostgreSQL.
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "178_perspective_posts"
down_revision = "177_fk_rls_followup"
branch_labels = None
depends_on = None

_RLS_TABLES = ("perspective_posts", "perspective_post_revisions")


def upgrade() -> None:
    op.add_column(
        "news_stories",
        sa.Column("source_url", sa.String(500), nullable=False, server_default=""),
    )
    op.add_column(
        "news_stories",
        sa.Column("source_label", sa.String(120), nullable=False, server_default=""),
    )
    op.add_column(
        "inquiries",
        sa.Column("retraction_reason", sa.Text(), nullable=False, server_default=""),
    )

    op.create_table(
        "perspective_posts",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("slug", sa.String(160), nullable=False),
        sa.Column("issue_date", sa.Date(), nullable=True),
        sa.Column("title", sa.String(200), nullable=False, server_default=""),
        sa.Column("summary", sa.String(600), nullable=False, server_default=""),
        sa.Column("body", sa.Text(), nullable=False, server_default=""),
        sa.Column("items", sa.JSON(), nullable=False),
        sa.Column("status", sa.String(16), nullable=False, server_default="draft"),
        sa.Column("published_payload", sa.JSON(), nullable=True),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_by", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.UniqueConstraint("tenant_id", "slug", name="uq_perspective_posts_tenant_slug"),
        sa.UniqueConstraint(
            "tenant_id", "kind", "issue_date", name="uq_perspective_posts_issue_date"
        ),
    )
    op.create_index(
        "ix_perspective_posts_public_daily",
        "perspective_posts",
        ["tenant_id", "kind", "status", "issue_date"],
    )
    op.create_index(
        "ix_perspective_posts_public_articles",
        "perspective_posts",
        ["tenant_id", "kind", "status", "published_at"],
    )
    op.create_table(
        "perspective_post_revisions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "post_id",
            sa.Integer(),
            sa.ForeignKey("perspective_posts.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("action", sa.String(24), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("actor_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        "ix_perspective_revisions_post",
        "perspective_post_revisions",
        ["tenant_id", "post_id", "id"],
    )
    if op.get_bind().dialect.name == "postgresql":
        for table in _RLS_TABLES:
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
            op.execute(
                f"""CREATE POLICY tenant_isolation ON {table}
                USING (tenant_id::text = current_setting('app.current_tenant_id', true))
                WITH CHECK (tenant_id::text = current_setting('app.current_tenant_id', true))"""
            )


def downgrade() -> None:
    op.drop_index("ix_perspective_revisions_post", table_name="perspective_post_revisions")
    op.drop_table("perspective_post_revisions")
    op.drop_index("ix_perspective_posts_public_articles", table_name="perspective_posts")
    op.drop_index("ix_perspective_posts_public_daily", table_name="perspective_posts")
    op.drop_table("perspective_posts")
    op.drop_column("inquiries", "retraction_reason")
    op.drop_column("news_stories", "source_label")
    op.drop_column("news_stories", "source_url")
