"""135: 论坛版块精简为五个（学习与科研 / 资源与工具 / 招生与组队 / 创作生活 / 站务与反馈）

旧版块不删除，只停用并把主题迁到新归属，旧链接仍可读。

Revision ID: 135_boards_merge
Revises: 134_thoughts
Create Date: 2026-12-16
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "135_boards_merge"
down_revision = "134_thoughts"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    tenants = [row[0] for row in bind.execute(sa.text("SELECT id FROM tenants")).all()]
    targets = [
        (
            "study",
            "学习与科研",
            "学习方法、论文与方法、复盘记录、项目求诊与跨方向的观察。吐槽可以，论据要留。",
            0,
        ),
        (
            "tools",
            "资源与工具",
            "网站、工具、数据集、文献库与课程。说清它替你省了哪一步、哪里会卡住。",
            1,
        ),
        (
            "admissions",
            "招生与组队",
            "导师发布招生名额，学生寻找方向与导师，找合作、找数据、找同伴。",
            2,
        ),
        (
            "life",
            "创作生活",
            "写作以外支撑继续写下去的部分；小说、电影、展览、音乐与写作的评论也放这里。",
            3,
        ),
        ("site", "站务与反馈", "社区公告、规则、建议与申诉。", 4),
    ]
    mapping = {
        "records": "study",
        "research": "study",
        "projects": "study",
        "criticism": "life",
        "collab": "admissions",
        "admissions-recruit": "admissions",
        "admissions-seek": "admissions",
    }
    old_slugs = tuple(mapping.keys())
    for tenant_id in tenants:
        for slug, name, description, sort_order in targets:
            row = bind.execute(
                sa.text("SELECT id FROM forum_boards WHERE tenant_id = :t AND slug = :s"),
                {"t": tenant_id, "s": slug},
            ).first()
            if row is None:
                bind.execute(
                    sa.text(
                        "INSERT INTO forum_boards (tenant_id, parent_id, slug, name, description, sort_order, is_active, created_at) "
                        "VALUES (:t, NULL, :s, :n, :d, :o, TRUE, CURRENT_TIMESTAMP)"
                    ),
                    {"t": tenant_id, "s": slug, "n": name, "d": description, "o": sort_order},
                )
            else:
                bind.execute(
                    sa.text(
                        "UPDATE forum_boards SET name = :n, description = :d, sort_order = :o, "
                        "is_active = TRUE, parent_id = NULL WHERE tenant_id = :t AND slug = :s"
                    ),
                    {"t": tenant_id, "s": slug, "n": name, "d": description, "o": sort_order},
                )
        for old, new in mapping.items():
            bind.execute(
                sa.text(
                    "UPDATE forum_topics SET board_id = "
                    "(SELECT nb.id FROM forum_boards nb WHERE nb.tenant_id = :t AND nb.slug = :new LIMIT 1) "
                    "WHERE tenant_id = :t AND board_id IN "
                    "(SELECT ob.id FROM forum_boards ob WHERE ob.tenant_id = :t AND ob.slug = :old)"
                ),
                {"t": tenant_id, "new": new, "old": old},
            )
        bind.execute(
            sa.text(
                "UPDATE forum_boards SET is_active = FALSE, parent_id = NULL "
                "WHERE tenant_id = :t AND slug IN :olds"
            ).bindparams(sa.bindparam("olds", expanding=True)),
            {"t": tenant_id, "olds": list(old_slugs)},
        )


def downgrade() -> None:
    # 版块合并是内容归并，不自动回滚主题归属；仅恢复旧版块可写。
    op.get_bind().execute(
        sa.text(
            "UPDATE forum_boards SET is_active = TRUE WHERE slug IN "
            "('records','research','projects','criticism','collab','admissions-recruit','admissions-seek')"
        )
    )
