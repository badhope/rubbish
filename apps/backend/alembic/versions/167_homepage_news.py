"""Shared editorial news and the four previously bundled homepage examples."""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op
from app.domain.news.initial_v1 import INITIAL_STORIES

revision = "167_homepage_news"
down_revision = "166_si6_brand_cleanup"
branch_labels = None
depends_on = None


def upgrade() -> None:
    news = op.create_table(
        "news_stories",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("slug", sa.String(64), nullable=False),
        sa.Column("headline", sa.String(48), nullable=False),
        sa.Column("headline_en", sa.String(90), nullable=False),
        sa.Column("dek", sa.String(90), nullable=False),
        sa.Column("dek_en", sa.String(160), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("body_en", sa.Text(), nullable=False),
        sa.Column("cover_ref", sa.String(64), nullable=False),
        sa.Column("cover_alt", sa.String(160), nullable=False),
        sa.Column("cover_bytes", sa.LargeBinary(), nullable=True),
        sa.Column("byline", sa.String(100), nullable=False),
        sa.Column("is_sample", sa.Boolean(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.UniqueConstraint("tenant_id", "slug", name="uq_news_stories_tenant_slug"),
    )
    op.create_index("ix_news_stories_order", "news_stories", ["tenant_id", "position", "id"])
    bind = op.get_bind()
    # Copy only what was shipped with the site. Never import an editor's local drafts.
    tenants = sa.table("tenants", sa.column("id", sa.Uuid()))
    for tenant_id in bind.scalars(sa.select(tenants.c.id)):
        bind.execute(news.insert(), [dict(row, tenant_id=tenant_id) for row in INITIAL_STORIES])
    if bind.dialect.name == "postgresql":
        op.execute("ALTER TABLE news_stories ENABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE news_stories FORCE ROW LEVEL SECURITY")
        op.execute(
            """
            CREATE POLICY tenant_isolation ON news_stories
                USING (tenant_id::text = current_setting('app.current_tenant_id', true))
                WITH CHECK (tenant_id::text = current_setting('app.current_tenant_id', true))
            """
        )


def downgrade() -> None:
    op.drop_table("news_stories")
