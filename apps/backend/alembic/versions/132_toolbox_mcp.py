"""Add the MCP academic assistant beside the CLI in the toolbox."""

import sqlalchemy as sa

from alembic import op

revision = "132_toolbox_mcp"
down_revision = "131_forum_project_clinic"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.get_bind().execute(
        sa.text(
            """
            INSERT INTO toolbox_items
                (tenant_id, slug, name, url, category, summary, caveat, tags,
                 sort_order, is_active, created_at)
            SELECT id, 'rubbish-mcp', 'Rubbish MCP 学术助手', :url, 'client', :summary, :caveat,
                   'MCP,AI,学术助手,检索,引用,投稿,审稿,CLI', 3, TRUE, CURRENT_TIMESTAMP
            FROM tenants
            WHERE NOT EXISTS (
                SELECT 1 FROM toolbox_items
                WHERE tenant_id = tenants.id AND slug = 'rubbish-mcp'
            )
            ON CONFLICT DO NOTHING
            """
        ),
        {
            "url": "https://rubbish.argjiemi.cn/assets/mcp/rubbish-mcp.py",
            "summary": (
                "把站内论文检索、公开正文、引用导出、投稿修回、审稿与论坛接进 AI 客户端；"
                "和命令行共用一枚个人 Token。"
            ),
            "caveat": (
                "需要支持 MCP 的客户端；远程用 /api/mcp，本地用单文件 rubbish-mcp.py。"
                "写操作仍要确认，已发表修订按次扣积分。"
            ),
        },
    )


def downgrade() -> None:
    # Keep the entry, its usage records and discussions when rolling back the site.
    pass
