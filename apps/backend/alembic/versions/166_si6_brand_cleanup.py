"""科情六处 SI6 品牌收尾：把库内仍显示旧品牌的工具库条目、书库作者与系统编辑部名称换成 SI6。

单向品牌迁移；荒诞科学栏目名 Rubbish、版权 Rubbish Pub 与内部 slug/路由/账号标识保持不动。
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "166_si6_brand_cleanup"
down_revision = "165_tenant_keys"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    for column in ("name", "summary", "caveat"):
        bind.execute(
            sa.text(
                f"UPDATE toolbox_items SET {column} = replace({column}, 'Rubbish', 'SI6') "
                f"WHERE {column} LIKE '%Rubbish%'"
            )
        )
    bind.execute(
        sa.text(
            "UPDATE toolbox_items SET url = replace(url, 'Rubbish-CLI', 'SI6-CLI') "
            "WHERE url LIKE '%Rubbish-CLI%'"
        )
    )
    bind.execute(
        sa.text(
            "UPDATE toolbox_items SET url = replace(url, '/assets/mcp/rubbish-mcp.py', '/assets/mcp/si6-mcp.py'), "
            "caveat = replace(caveat, 'rubbish-mcp.py', 'si6-mcp.py') "
            "WHERE url LIKE '%/assets/mcp/rubbish-mcp.py%' OR caveat LIKE '%rubbish-mcp.py%'"
        )
    )
    bind.execute(
        sa.text(
            "UPDATE online_books SET author = replace(author, 'Rubbish', 'SI6') "
            "WHERE author LIKE '%Rubbish%'"
        )
    )
    bind.execute(
        sa.text(
            "UPDATE users SET display_name = replace(display_name, 'Rubbish', 'SI6') "
            "WHERE display_name LIKE '%Rubbish%'"
        )
    )
    bind.execute(
        sa.text(
            "UPDATE announcements SET title = replace(title, 'Rubbish', '科情六处'), "
            "body = replace(body, 'Rubbish', '科情六处') "
            "WHERE title LIKE '%Rubbish%' OR body LIKE '%Rubbish%'"
        )
    )


def downgrade() -> None:
    # 单向品牌改名：回滚代码版本时不把旧品牌写回数据库。
    pass
