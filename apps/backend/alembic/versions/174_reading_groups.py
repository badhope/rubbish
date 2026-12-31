"""Reading groups, members, bound works/progress and group posts."""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "174_reading_groups"
down_revision = "173_reading_notes"
branch_labels = None
depends_on = None

_READING_GROUP_TABLES = (
    "reading_groups",
    "reading_group_members",
    "reading_group_works",
    "reading_group_posts",
)


def upgrade() -> None:
    op.create_table(
        "reading_groups",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "owner_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("description", sa.String(length=1000), nullable=False, server_default=""),
        sa.Column("visibility", sa.String(length=16), nullable=False, server_default="public"),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
    )
    op.create_index("ix_reading_groups_owner_id", "reading_groups", ["owner_id"])
    op.create_table(
        "reading_group_members",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "group_id",
            sa.Integer(),
            sa.ForeignKey("reading_groups.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("role", sa.String(length=16), nullable=False, server_default="member"),
        sa.Column(
            "joined_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.UniqueConstraint("group_id", "user_id", name="uq_reading_group_members_group_user"),
    )
    op.create_index("ix_reading_group_members_group_id", "reading_group_members", ["group_id"])
    op.create_index("ix_reading_group_members_user_id", "reading_group_members", ["user_id"])
    op.create_table(
        "reading_group_works",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "group_id",
            sa.Integer(),
            sa.ForeignKey("reading_groups.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "resource_id",
            sa.Integer(),
            sa.ForeignKey("resources.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "added_by", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=False
        ),
        sa.Column("progress_percent", sa.Integer(), nullable=False, server_default="0"),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.UniqueConstraint(
            "group_id", "resource_id", name="uq_reading_group_works_group_resource"
        ),
    )
    op.create_index("ix_reading_group_works_group_id", "reading_group_works", ["group_id"])
    op.create_index("ix_reading_group_works_resource_id", "reading_group_works", ["resource_id"])
    op.create_table(
        "reading_group_posts",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "group_id",
            sa.Integer(),
            sa.ForeignKey("reading_groups.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("body", sa.String(length=2000), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
    )
    op.create_index("ix_reading_group_posts_group_id", "reading_group_posts", ["group_id"])
    op.create_index("ix_reading_group_posts_user_id", "reading_group_posts", ["user_id"])
    if op.get_bind().dialect.name == "postgresql":
        for table in _READING_GROUP_TABLES:
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
            op.execute(
                f"""CREATE POLICY tenant_isolation ON {table}
                    USING (tenant_id::text = current_setting('app.current_tenant_id', true))
                    WITH CHECK (tenant_id::text = current_setting('app.current_tenant_id', true))"""
            )


def downgrade() -> None:
    op.drop_table("reading_group_posts")
    op.drop_table("reading_group_works")
    op.drop_table("reading_group_members")
    op.drop_table("reading_groups")
