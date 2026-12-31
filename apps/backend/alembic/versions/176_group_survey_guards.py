"""Backfill group tenant indexes and enforce tenant scope on survey answers."""

from alembic import op

revision = "176_group_survey_guards"
down_revision = "175_survey_votes"
branch_labels = None
depends_on = None

_INDEX_TARGETS = (
    "reading_groups",
    "reading_group_members",
    "reading_group_posts",
    "reading_group_works",
)


def upgrade() -> None:
    if op.get_bind().dialect.name == "postgresql":
        # Fail before switching slots if another transaction holds a table.
        op.execute("SET LOCAL lock_timeout = '3s'")
    for table in _INDEX_TARGETS:
        op.create_index(f"ix_{table}_tenant_id", table, ["tenant_id"])

    if op.get_bind().dialect.name == "postgresql":
        # 175 may already be live. Cover its existing rows as well as new responses.
        op.execute("ALTER TABLE forum_survey_votes ENABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE forum_survey_votes FORCE ROW LEVEL SECURITY")
        op.execute(
            """
            DO $$
            BEGIN
                IF NOT EXISTS (
                    SELECT FROM pg_policy
                     WHERE polrelid = 'forum_survey_votes'::regclass
                       AND polname = 'tenant_isolation'
                ) THEN
                    CREATE POLICY tenant_isolation ON forum_survey_votes
                        USING (tenant_id::text = current_setting('app.current_tenant_id', true))
                        WITH CHECK (tenant_id::text = current_setting('app.current_tenant_id', true));
                END IF;
            END $$;
            """
        )


def downgrade() -> None:
    # Keep answer isolation on rollback until 175 drops the table itself.
    for table in reversed(_INDEX_TARGETS):
        op.drop_index(f"ix_{table}_tenant_id", table_name=table)
