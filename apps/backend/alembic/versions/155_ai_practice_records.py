"""题小星 AI 出题练习记录表：读者主动上传时保存，可按用户/client_id 幂等更新。"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "155_ai_practice_records"
down_revision = "154_practice_tixing"
branch_labels = None
depends_on = None

TOOLBOX_SUMMARY = (
    "把题库装进口袋：32 个题库、641 道题随站预置，支持导入 Excel、Word、PDF "
    "自建题库，练习、模考与错题复习都在本机完成；还可以接上你自己的模型，现场出题、现场批改。"
)
TOOLBOX_CAVEAT = (
    "免费、无账号，题目与记录只保存在本机浏览器；AI 出题需配置你自己的模型（密钥只存本机），"
    "练习记录要不要上传到站内由你决定；换设备或清缓存前先导出备份。"
)


def upgrade() -> None:
    op.create_table(
        "ai_practice_records",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("client_id", sa.String(length=64), nullable=False),
        sa.Column("topic", sa.String(length=160), nullable=False),
        sa.Column("title", sa.String(length=160), nullable=False, server_default=""),
        sa.Column("provider", sa.String(length=40), nullable=False, server_default=""),
        sa.Column("model", sa.String(length=120), nullable=False, server_default=""),
        sa.Column("question_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("answered_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("correct_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("score", sa.Float(), nullable=False, server_default="0"),
        sa.Column("accuracy", sa.Float(), nullable=False, server_default="0"),
        sa.Column("duration_sec", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("finished_at_ms", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("payload", sa.JSON(), nullable=False, server_default=sa.text("'{}'")),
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
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.UniqueConstraint(
            "tenant_id", "user_id", "client_id", name="uq_ai_practice_records_user_client"
        ),
    )
    op.create_index("ix_ai_practice_records_tenant_id", "ai_practice_records", ["tenant_id"])
    op.create_index("ix_ai_practice_records_user_id", "ai_practice_records", ["user_id"])
    op.create_index(
        "ix_ai_practice_records_tenant_user", "ai_practice_records", ["tenant_id", "user_id"]
    )

    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("ALTER TABLE ai_practice_records ENABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE ai_practice_records FORCE ROW LEVEL SECURITY")
        op.execute(
            """
            CREATE POLICY tenant_isolation ON ai_practice_records
                USING (tenant_id::text = current_setting('app.current_tenant_id', true))
                WITH CHECK (tenant_id::text = current_setting('app.current_tenant_id', true))
            """
        )
        # 老站点的题小星条目仍写着「AI 讲题需在本机另跑模型」；顺手改成同时支持自配模型与 AI 出题。
        op.execute(
            sa.text(
                "UPDATE toolbox_items SET summary = :summary, caveat = :caveat "
                "WHERE slug = 'tixing'"
            ).bindparams(summary=TOOLBOX_SUMMARY, caveat=TOOLBOX_CAVEAT)
        )


def downgrade() -> None:
    op.drop_index("ix_ai_practice_records_tenant_user", table_name="ai_practice_records")
    op.drop_index("ix_ai_practice_records_user_id", table_name="ai_practice_records")
    op.drop_index("ix_ai_practice_records_tenant_id", table_name="ai_practice_records")
    op.drop_table("ai_practice_records")
