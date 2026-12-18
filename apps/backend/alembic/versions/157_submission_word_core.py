"""157: Word 核心件路径列。

每篇投稿增加 core_docx_path 指向 stable key
``core/{tenant}/{submission}/manuscript.docx``；线上正文由这份 Word
解析成 Markdown 缓存，Word 成为事实源。存量回填由
``app.cli.backfill_word_core`` 完成。

Revision ID: 157_submission_word_core
Revises: 156_merge_duplicate_toolbox
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "157_submission_word_core"
down_revision = "156_merge_duplicate_toolbox"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "submissions",
        sa.Column("core_docx_path", sa.String(length=500), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("submissions", "core_docx_path")
