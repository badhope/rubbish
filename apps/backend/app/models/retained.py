"""Schema of retained data with no active ORM owner.

These eight tables were created by migrations 047, 137, 143, 146, 149 and 150.
Describe them to Alembic so it can detect drift without suggesting their deletion.
No runtime mapper or route is installed. Retire each declaration if a module
takes ownership again.
"""

from __future__ import annotations

from datetime import datetime

import sqlalchemy as sa
from sqlalchemy.schema import SchemaItem


def register_retained_tables(metadata: sa.MetaData) -> None:
    def table(name: str, *items: SchemaItem) -> None:
        if name in metadata.tables:
            return
        sa.Table(
            name,
            metadata,
            sa.Column("id", sa.Integer, primary_key=True),
            sa.Column(
                "tenant_id",
                sa.Uuid,
                sa.ForeignKey("tenants.id", ondelete="CASCADE"),
                nullable=False,
            ),
            *items,
        )

    def ref(name: str, parent: str = "users", *, optional: bool = False) -> sa.Column[int]:
        action = "SET NULL" if optional else "CASCADE"
        return sa.Column(
            name, sa.Integer, sa.ForeignKey(f"{parent}.id", ondelete=action), nullable=optional
        )

    def text(name: str, length: int = 0, default: str | None = None) -> sa.Column[str]:
        return sa.Column(
            name, sa.String(length) if length else sa.Text(), nullable=False, server_default=default
        )

    def timestamp(name: str = "created_at", *, optional: bool = False) -> sa.Column[datetime]:
        return sa.Column(name, sa.DateTime(timezone=True), nullable=optional)

    table(
        "desk_subscribers",
        text("email", 320),
        text("token_hash", 64),
        timestamp("token_expires_at", optional=True),
        text("status", 20, "pending"),
        text("source", 40, "desk"),
        timestamp("last_email_at", optional=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        timestamp("confirmed_at", optional=True),
        timestamp("unsubscribed_at", optional=True),
        sa.UniqueConstraint("tenant_id", "email", name="uq_desk_subscriber_email"),
        sa.UniqueConstraint("token_hash", name="uq_desk_subscriber_token_hash"),
        sa.Index("ix_desk_subscribers_tenant_id", "tenant_id"),
        sa.Index("ix_desk_subscribers_tenant_status", "tenant_id", "status", "created_at"),
    )
    table(
        "roundtables",
        text("title", 120),
        text("intro"),
        ref("host_id"),
        text("status", 16, "pending"),
        timestamp("starts_at"),
        timestamp("ends_at"),
        timestamp(),
        sa.Index("ix_roundtables_host_id", "host_id"),
    )
    table(
        "roundtable_questions",
        ref("roundtable_id", "roundtables"),
        ref("question_id", "forum_topics"),
        sa.Column("sort_order", sa.Integer, nullable=False, server_default="0"),
        sa.UniqueConstraint("roundtable_id", "question_id", name="uq_roundtable_question_once"),
        sa.Index("ix_roundtable_questions_roundtable_id", "roundtable_id"),
        sa.Index("ix_roundtable_questions_question_id", "question_id"),
    )
    table(
        "academic_claims",
        ref("author_id"),
        text("title", 200),
        text("pen_name", 80),
        text("body"),
        text("facts"),
        text("evidence"),
        text("inference"),
        text("questions"),
        text("status", 24, "published"),
        timestamp(),
        timestamp("updated_at"),
    )
    table(
        "academic_claim_responses",
        ref("claim_id", "academic_claims"),
        ref("user_id"),
        text("body"),
        timestamp(),
    )
    table(
        "academic_claim_revisions",
        ref("claim_id", "academic_claims"),
        ref("actor_id", optional=True),
        text("old_status", 24),
        text("new_status", 24),
        text("note", 500, ""),
        timestamp(),
        sa.Index("ix_academic_claim_revisions_claim", "claim_id", "created_at"),
    )
    table(
        "conjectures",
        ref("proposer_id"),
        text("title", 200),
        text("field", 80, "跨领域"),
        text("statement"),
        text("status", 16, "open"),
        sa.Column("pinned", sa.Boolean, nullable=False, server_default=sa.false()),
        timestamp(),
    )
    table(
        "conjecture_steps",
        ref("conjecture_id", "conjectures"),
        ref("author_id"),
        sa.Column("parent_step_id", sa.Integer, nullable=True),
        text("kind", 24, "idea"),
        text("body"),
        text("status", 16, "pending"),
        timestamp(),
        ref("reviewed_by_id", optional=True),
        timestamp("reviewed_at", optional=True),
    )
