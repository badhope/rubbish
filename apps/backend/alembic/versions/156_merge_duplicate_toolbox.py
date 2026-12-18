"""清理工具库里重复收录的两个入口。

122 号迁移补「合法免费资源」时，把 113 号迁移已经收过的两个站又收了一遍：
- open.163.com：open163（课程）与 netease-open（免费）同名同址；
- data.stats.gov.cn：nbs（数据）与 data-stats（免费）同一数据站。

保留原先把它们放在主分类里的条目，删除后来重复的免费分类副本；只删确实
存在对应主条目的租户，避免误删单独数据。两条重复项都没有被使用或讨论，
删除后工具库 215 → 213 条，列表/详情/sitemap 同步收敛。

Revision ID: 156_merge_duplicate_toolbox
Revises: 155_ai_practice_records
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "156_merge_duplicate_toolbox"
down_revision = "155_ai_practice_records"
branch_labels = None
depends_on = None

DUPLICATES = (
    ("netease-open", "open163"),
    ("data-stats", "nbs"),
)


def upgrade() -> None:
    bind = op.get_bind()
    for duplicate, canonical in DUPLICATES:
        bind.execute(
            sa.text(
                "DELETE FROM toolbox_items AS d "
                "WHERE d.slug = :duplicate AND EXISTS ("
                "  SELECT 1 FROM toolbox_items AS k "
                "  WHERE k.slug = :canonical AND k.tenant_id = d.tenant_id"
                ")"
            ),
            {"duplicate": duplicate, "canonical": canonical},
        )


def downgrade() -> None:
    # 原始条目文本保存在 122_toolbox_free 中；数据清理回滚需要重跑对应种子，
    # 不在线上自动重建重复记录。
    pass
