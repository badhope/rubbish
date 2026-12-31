"""Fix contradictory FK delete actions and FORCE RLS on github_star_claims.

- ``forum_topics.board_id`` / ``reading_group_works.added_by`` were declared
  ``ON DELETE SET NULL`` while the column was ``NOT NULL``: deleting the
  referenced board/user raised a not-null violation instead of doing the
  documented action.  ``board_id`` becomes ``RESTRICT`` (a topic must always
  belong to a board); ``added_by`` becomes nullable so user deletion works.
- ``github_star_claims`` had RLS enabled without FORCE; align with the
  project-wide tenant isolation invariant (survey votes are covered by 176).
"""

from __future__ import annotations

from alembic import op

revision = "177_fk_rls_followup"
down_revision = "176_group_survey_guards"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return
    op.execute("SET LOCAL lock_timeout = '3s'")
    op.execute("ALTER TABLE reading_group_works ALTER COLUMN added_by DROP NOT NULL")
    op.execute("ALTER TABLE forum_topics DROP CONSTRAINT IF EXISTS fk_forum_topics_board_id")
    op.execute(
        """
        ALTER TABLE forum_topics
            ADD CONSTRAINT fk_forum_topics_board_id
            FOREIGN KEY (board_id) REFERENCES forum_boards (id) ON DELETE RESTRICT
        """
    )
    op.execute("ALTER TABLE github_star_claims FORCE ROW LEVEL SECURITY")


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return
    op.execute("ALTER TABLE github_star_claims NO FORCE ROW LEVEL SECURITY")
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
