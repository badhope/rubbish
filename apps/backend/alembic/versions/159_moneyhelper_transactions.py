"""Moneyhelper 首批：个人账本表与工具库站内卡片。"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "159_moneyhelper_transactions"
down_revision = "158_grant_sequences_app"
branch_labels = None
depends_on = None

ITEM = {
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


def upgrade() -> None:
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

    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("ALTER TABLE money_transactions ENABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE money_transactions FORCE ROW LEVEL SECURITY")
        op.execute(
            """
            CREATE POLICY tenant_isolation ON money_transactions
                USING (tenant_id::text = current_setting('app.current_tenant_id', true))
                WITH CHECK (tenant_id::text = current_setting('app.current_tenant_id', true))
            """
        )

    insert = sa.text(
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
    )
    bind.execute(insert, ITEM)


def downgrade() -> None:
    bind = op.get_bind()
    bind.execute(
        sa.text("DELETE FROM toolbox_items WHERE slug = :slug AND name = :name"),
        {"slug": ITEM["slug"], "name": ITEM["name"]},
    )
    op.drop_index("ix_money_transactions_tenant_user_date", table_name="money_transactions")
    op.drop_index("ix_money_transactions_user_id", table_name="money_transactions")
    op.drop_index("ix_money_transactions_tenant_id", table_name="money_transactions")
    op.drop_table("money_transactions")
