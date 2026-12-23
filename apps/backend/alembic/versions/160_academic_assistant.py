"""Rubbish 学术助手：研究项目、研究记录、学术待办、文献库与工具库站内卡片；清理旧财务助手表。"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "160_academic_assistant"
down_revision = "159_moneyhelper_transactions"
branch_labels = None
depends_on = None

ITEM = {
    "slug": "academic",
    "name": "Rubbish 学术助手",
    "url": "/toolbox/academic",
    "category": "tool",
    "summary": (
        "把研究过程收进一张安静的工作台：记录每天读了多少、写了多少，"
        "照看项目进度与投稿截止日，管理文献条目，并用固定规则生成 GB/T 7714、APA、MLA 引用。"
    ),
    "caveat": (
        "研究资料只保存在你的登录账号里；引用由本地规则按你填写的元数据生成，"
        "投稿、署名与评审判断仍由你亲自把关。"
    ),
    "tags": "学术,科研,文献,研究计划,引用格式",
    "sort_order": 0,
}

OLD_ITEM = {
    "slug": "moneyhelper",
    "name": "Moneyhelper · 财务助手",
    "url": "/toolbox/moneyhelper",
    "category": "office",
    "summary": (
        "个人财务工作台的第一批功能：总览本月收支、分类占比和近半年趋势，"
        "随手记一笔并修改、删除流水，按月翻账。"
    ),
    "caveat": (
        "账目只保存在你的登录账号里，不接银行卡，也不做投资建议；"
        "持仓、行情、预算与报表等其余视图会在后续分批迁入。"
    ),
    "tags": "记账,财务,预算,个人理财",
    "sort_order": 0,
}


def _enable_rls(table: str) -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return
    op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
    op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
    op.execute(
        f"""
        CREATE POLICY tenant_isolation ON {table}
            USING (tenant_id::text = current_setting('app.current_tenant_id', true))
            WITH CHECK (tenant_id::text = current_setting('app.current_tenant_id', true))
        """
    )


def _drop_rls(table: str) -> None:
    if op.get_bind().dialect.name == "postgresql":
        op.execute(f"DROP POLICY IF EXISTS tenant_isolation ON {table}")


def _seed_item(item: dict[str, object]) -> None:
    op.get_bind().execute(
        sa.text(
            """
            INSERT INTO toolbox_items
                (tenant_id, slug, name, url, category, summary, caveat, tags,
                 sort_order, is_active, created_at)
            SELECT id, CAST(:slug AS VARCHAR(40)), :name, :url, :category, :summary,
                   :caveat, :tags, :sort_order, TRUE, CURRENT_TIMESTAMP
            FROM tenants
            WHERE NOT EXISTS (
                SELECT 1 FROM toolbox_items
                WHERE tenant_id = tenants.id AND slug = CAST(:slug AS VARCHAR(40))
            )
            ON CONFLICT DO NOTHING
            """
        ),
        item,
    )


def _create_money_transactions() -> None:
    op.create_table(
        "money_transactions",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("item", sa.String(length=80), nullable=False),
        sa.Column("category", sa.String(length=30), nullable=False, server_default="其他"),
        sa.Column("amount", sa.Numeric(14, 2), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )
    op.create_index("ix_money_transactions_tenant_id", "money_transactions", ["tenant_id"])
    op.create_index("ix_money_transactions_user_id", "money_transactions", ["user_id"])
    op.create_index(
        "ix_money_transactions_tenant_user_date",
        "money_transactions",
        ["tenant_id", "user_id", "date"],
    )
    _enable_rls("money_transactions")


def upgrade() -> None:
    op.create_table(
        "academic_projects",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("title", sa.String(length=120), nullable=False),
        sa.Column("field", sa.String(length=60), nullable=False, server_default="综合研究"),
        sa.Column("kind", sa.String(length=24), nullable=False, server_default="论文"),
        sa.Column("stage", sa.String(length=24), nullable=False, server_default="选题"),
        sa.Column("progress", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("due_date", sa.Date(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )
    op.create_index("ix_academic_projects_tenant_id", "academic_projects", ["tenant_id"])
    op.create_index("ix_academic_projects_user_id", "academic_projects", ["user_id"])
    op.create_index(
        "ix_academic_projects_tenant_user", "academic_projects", ["tenant_id", "user_id"]
    )
    _enable_rls("academic_projects")

    op.create_table(
        "academic_activities",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "project_id",
            sa.Integer(),
            sa.ForeignKey("academic_projects.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("title", sa.String(length=120), nullable=False),
        sa.Column("kind", sa.String(length=20), nullable=False, server_default="写作"),
        sa.Column("minutes", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("words", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("refs", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )
    op.create_index("ix_academic_activities_tenant_id", "academic_activities", ["tenant_id"])
    op.create_index("ix_academic_activities_user_id", "academic_activities", ["user_id"])
    op.create_index("ix_academic_activities_project_id", "academic_activities", ["project_id"])
    op.create_index(
        "ix_academic_activities_tenant_user_date",
        "academic_activities",
        ["tenant_id", "user_id", "date"],
    )
    _enable_rls("academic_activities")

    op.create_table(
        "academic_tasks",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "project_id",
            sa.Integer(),
            sa.ForeignKey("academic_projects.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("title", sa.String(length=160), nullable=False),
        sa.Column("kind", sa.String(length=20), nullable=False, server_default="其他"),
        sa.Column("due_date", sa.Date(), nullable=True),
        sa.Column("priority", sa.String(length=12), nullable=False, server_default="medium"),
        sa.Column("status", sa.String(length=12), nullable=False, server_default="todo"),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )
    op.create_index("ix_academic_tasks_tenant_id", "academic_tasks", ["tenant_id"])
    op.create_index("ix_academic_tasks_user_id", "academic_tasks", ["user_id"])
    op.create_index("ix_academic_tasks_project_id", "academic_tasks", ["project_id"])
    op.create_index(
        "ix_academic_tasks_tenant_user_status", "academic_tasks", ["tenant_id", "user_id", "status"]
    )
    _enable_rls("academic_tasks")

    op.create_table(
        "academic_references",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "project_id",
            sa.Integer(),
            sa.ForeignKey("academic_projects.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("title", sa.String(length=240), nullable=False),
        sa.Column("authors", sa.String(length=240), nullable=False, server_default=""),
        sa.Column("venue", sa.String(length=160), nullable=False, server_default=""),
        sa.Column("year", sa.Integer(), nullable=True),
        sa.Column("doi", sa.String(length=120), nullable=True),
        sa.Column("url", sa.String(length=500), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False, server_default="to_read"),
        sa.Column("rating", sa.Integer(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("tags", sa.String(length=160), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )
    op.create_index("ix_academic_references_tenant_id", "academic_references", ["tenant_id"])
    op.create_index("ix_academic_references_user_id", "academic_references", ["user_id"])
    op.create_index("ix_academic_references_project_id", "academic_references", ["project_id"])
    op.create_index(
        "ix_academic_references_tenant_user_status",
        "academic_references",
        ["tenant_id", "user_id", "status"],
    )
    _enable_rls("academic_references")

    bind = op.get_bind()
    bind.execute(
        sa.text("DELETE FROM toolbox_items WHERE slug = :slug AND url = :url"),
        {"slug": "moneyhelper", "url": "/toolbox/moneyhelper"},
    )
    _seed_item(ITEM)
    op.drop_table("money_transactions")


def downgrade() -> None:
    bind = op.get_bind()
    bind.execute(
        sa.text("DELETE FROM toolbox_items WHERE slug = :slug AND url = :url"),
        {"slug": ITEM["slug"], "url": ITEM["url"]},
    )
    for table in (
        "academic_references",
        "academic_tasks",
        "academic_activities",
        "academic_projects",
    ):
        _drop_rls(table)
    op.drop_table("academic_references")
    op.drop_table("academic_tasks")
    op.drop_table("academic_activities")
    op.drop_table("academic_projects")
    _create_money_transactions()
    _seed_item(OLD_ITEM)
