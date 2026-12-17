"""工具库：把站内自托管的离线题库「题小星」收入刷题那一格。"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "154_practice_tixing"
down_revision = "153_online_books"
branch_labels = None
depends_on = None

ITEM = {
    "slug": "tixing",
    "name": "题小星 · 离线题库",
    "url": "/practice/",
    "category": "practice",
    "summary": (
        "把题库装进口袋：32 个题库、641 道题随站预置，支持导入 Excel、Word、PDF "
        "自建题库，练习、模考与错题复习都在本机完成。"
    ),
    "caveat": (
        "免费、无账号，题目与记录只保存在本机浏览器；换设备或清缓存前先导出备份，"
        "AI 讲题需在本机另跑模型。"
    ),
    "tags": "刷题,离线,题库,自测",
    "sort_order": 0,
}


def upgrade() -> None:
    bind = op.get_bind()
    stmt = sa.text(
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
    bind.execute(stmt, ITEM)


def downgrade() -> None:
    bind = op.get_bind()
    bind.execute(
        sa.text("DELETE FROM toolbox_items WHERE slug = :slug AND name = :name"),
        {"slug": ITEM["slug"], "name": ITEM["name"]},
    )
