"""158: 补齐应用角色对 public 序列的权限并设置后续默认授权。

生产迁移使用 ``rubbish_dba`` 账号建表，默认权限此前只覆盖 TABLE（r），
漏了 SEQUENCE（S）；结果 136 及之后新建的一批表（如 ``direct_messages``）
虽然表本身授权给了 ``rubbish_app``，自增主键序列却无 USAGE/SELECT，
应用写入时报 ``permission denied for sequence`` 导致接口 500。

Revision ID: 158_grant_sequences_app
Revises: 157_submission_word_core
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "158_grant_sequences_app"
down_revision = "157_submission_word_core"
branch_labels = None
depends_on = None

APP_ROLE = "rubbish_app"


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return
    exists = bind.execute(
        sa.text("SELECT 1 FROM pg_roles WHERE rolname = :role"), {"role": APP_ROLE}
    ).scalar_one_or_none()
    if exists is None:
        return
    op.execute(f"GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO {APP_ROLE}")
    # 当前迁移角色（生产为 rubbish_dba）之后新建的序列自动授权给应用角色。
    op.execute(
        f"ALTER DEFAULT PRIVILEGES IN SCHEMA public "
        f"GRANT USAGE, SELECT ON SEQUENCES TO {APP_ROLE}"
    )


def downgrade() -> None:
    # 权限修复不可安全倒退：收回权限会让已有表再次无法写入。
    pass
