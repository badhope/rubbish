"""刷题并入 Rubbish 品牌：把工具库里的站内刷题卡片改名为「Rubbish 刷题」。"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "161_practice_brand"
down_revision = "160_academic_assistant"
branch_labels = None
depends_on = None

NAME = "Rubbish 刷题 · 离线题库"


def upgrade() -> None:
    op.get_bind().execute(
        sa.text("UPDATE toolbox_items SET name = :name WHERE slug = 'tixing'"),
        {"name": NAME},
    )


def downgrade() -> None:
    # 这是一次单向的品牌改名：回滚代码版本时不把旧品牌名写回数据库。
    pass
