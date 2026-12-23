"""148: 补齐近期社区/治理模块的 RLS 策略（PostgreSQL 多租户部署生效）

Revision ID: 148_rls_recent_tables
Revises: 147_comment_pin
Create Date: 2026-12-16
"""

from __future__ import annotations

from alembic import op

revision = "148_rls_recent_tables"
down_revision = "147_comment_pin"
branch_labels = None
depends_on = None

RLS_TABLES = (
    "user_sanctions",
    "academic_claims",
    "academic_claim_responses",
    "conjectures",
    "conjecture_steps",
    "client_releases",
    "collection_applications",
    "thoughts",
    "thought_likes",
    "thought_replies",
    "direct_messages",
    "roundtables",
    "roundtable_questions",
    "field_certifications",
    "editor_picks",
    "moderation_appeals",
    "topic_hosts",
)


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return
    for table in RLS_TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            "USING (tenant_id::text = current_setting('app.current_tenant_id', true)) "
            "WITH CHECK (tenant_id::text = current_setting('app.current_tenant_id', true))"
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return
    for table in RLS_TABLES:
        op.execute(f"DROP POLICY IF EXISTS tenant_isolation ON {table}")
        op.execute(f"ALTER TABLE {table} DISABLE ROW LEVEL SECURITY")
