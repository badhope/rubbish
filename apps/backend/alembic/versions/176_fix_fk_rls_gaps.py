"""Fix contradictory FK actions and missing tenant RLS on survey votes.

- ``forum_topics.board_id`` / ``reading_group_works.added_by`` were declared
  ``ON DELETE SET NULL`` while the column was ``NOT NULL``: deleting the
  referenced board/user raised a not-null violation instead of doing the
  documented action.  ``board_id`` becomes ``RESTRICT`` (a topic must always
  belong to a board); ``added_by`` becomes nullable so user deletion works.
- ``forum_survey_votes`` was created without RLS/tenant policy and
  ``github_star_claims`` had RLS enabled without FORCE; align both with the
  project-wide tenant isolation invariant.
"""

from __future__ import annotations

from alembic import op

revision = "176_fix_fk_rls_gaps"
down_revision = "175_survey_votes"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return
    op.execute("ALTER TABLE reading_group_works ALTER COLUMN added_by DROP NOT NULL")
    op.execute("ALTER TABLE forum_topics DROP CONSTRAINT IF EXISTS fk_forum_topics_board_id")
    op.execute(
        """
        ALTER TABLE forum_topics
            ADD CONSTRAINT fk_forum_topics_board_id
            FOREIGN KEY (board_id) REFERENCES forum_boards (id) ON DELETE RESTRICT
        """
    )
    op.execute("ALTER TABLE forum_survey_votes ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE forum_survey_votes FORCE ROW LEVEL SECURITY")
    op.execute("DROP POLICY IF EXISTS tenant_isolation ON forum_survey_votes")
    op.execute(
        """
        CREATE POLICY tenant_isolation ON forum_survey_votes
            USING (tenant_id::text = current_setting('app.current_tenant_id', true))
            WITH CHECK (tenant_id::text = current_setting('app.current_tenant_id', true))
        """
    )
    op.execute("ALTER TABLE github_star_claims FORCE ROW LEVEL SECURITY")


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return
    op.execute("ALTER TABLE github_star_claims NO FORCE ROW LEVEL SECURITY")
    op.execute("DROP POLICY IF EXISTS tenant_isolation ON forum_survey_votes")
    op.execute("ALTER TABLE forum_survey_votes NO FORCE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE forum_survey_votes DISABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE forum_topics DROP CONSTRAINT IF EXISTS fk_forum_topics_board_id")
    op.execute(
        """
        ALTER TABLE forum_topics
            ADD CONSTRAINT fk_forum_topics_board_id
            FOREIGN KEY (board_id) REFERENCES forum_boards (id) ON DELETE SET NULL
        """
    )
    # Orphaned rows have no valid owner to restore; remove them before NOT NULL.
    op.execute("DELETE FROM reading_group_works WHERE added_by IS NULL")
    op.execute("ALTER TABLE reading_group_works ALTER COLUMN added_by SET NOT NULL")
