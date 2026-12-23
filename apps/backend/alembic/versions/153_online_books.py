"""在线书库：新建书目表并收入首册《永乐大典 · 数字重刊》。"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "153_online_books"
down_revision = "152_toolbox_hub"
branch_labels = None
depends_on = None

SEED: tuple[dict[str, object], ...] = (
    {
        "slug": "yongle-dadian",
        "title": "永乐大典",
        "subtitle": "数字重刊",
        "author": "佚名 · Rubbish 书库重刊",
        "category": "古籍与文学",
        "summary": "以《永乐大典》的编次体例重排的一部文学性仿古在线书：九类六百条「西器东源」条目，竖排正文、双行小注、乌丝栏、朱文方印与影印叶，全部由代码排布。",
        "description": (
            "这不是把《永乐大典》影印搬上网，而是借它的编次体例，重新排一部关于「西器东源」的数字书："
            "天象、器用、电光、医方、算学、地舆、兵械、生化、物用九类，共六百条。\n\n"
            "每一条都能展开成一叶影印页，读原文、小注、今按与递藏；另有总目星图、六十年表与流散十二记。"
            "竖排与横排可随时切换，整本书不依赖任何图片素材，手机上也照常翻叶。\n\n"
            "书中条目、按语、递藏与年表均为仿古体例的文学创作，不是史料；引用请以正式出版物为准。"
        ),
        "meta": "600 条 · 九类 · 60 事年表",
        "highlights": "总目星图\n六百条影印叶\n六十年表\n流散十二记",
        "accent": "indigo",
        "reader_url": "/book-reader/yongle-dadian/",
        "source_url": "https://github.com/badhope/yongle-dadian",
        "is_featured": True,
        "sort_order": 1,
    },
)


def upgrade() -> None:
    op.create_table(
        "online_books",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("slug", sa.String(length=40), nullable=False),
        sa.Column("title", sa.String(length=120), nullable=False),
        sa.Column("subtitle", sa.String(length=120), nullable=True),
        sa.Column("author", sa.String(length=120), nullable=False, server_default=""),
        sa.Column("category", sa.String(length=24), nullable=False, server_default="文学"),
        sa.Column("summary", sa.String(length=360), nullable=False),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("meta", sa.String(length=120), nullable=True),
        sa.Column("highlights", sa.Text(), nullable=True),
        sa.Column("accent", sa.String(length=16), nullable=False, server_default="jade"),
        sa.Column("reader_url", sa.String(length=300), nullable=False),
        sa.Column("source_url", sa.String(length=300), nullable=True),
        sa.Column("is_featured", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], ondelete="CASCADE"),
        sa.UniqueConstraint("tenant_id", "slug", name="uq_online_books_tenant_slug"),
    )
    op.create_index("ix_online_books_tenant_id", "online_books", ["tenant_id"])
    op.create_index("ix_online_books_category", "online_books", ["category"])

    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("ALTER TABLE online_books ENABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE online_books FORCE ROW LEVEL SECURITY")
        op.execute(
            """
            CREATE POLICY tenant_isolation ON online_books
                USING (tenant_id::text = current_setting('app.current_tenant_id', true))
                WITH CHECK (tenant_id::text = current_setting('app.current_tenant_id', true))
            """
        )

    tenants = bind.execute(sa.text("SELECT id FROM tenants ORDER BY id")).all()
    insert_stmt = sa.text(
        """
        INSERT INTO online_books
            (tenant_id, slug, title, subtitle, author, category, summary, description,
             meta, highlights, accent, reader_url, source_url, is_featured, sort_order,
             is_active, created_at, updated_at)
        SELECT tenants.id,
               CAST(:slug AS VARCHAR(40)),
               CAST(:title AS VARCHAR(120)),
               CAST(:subtitle AS VARCHAR(120)),
               CAST(:author AS VARCHAR(120)),
               CAST(:category AS VARCHAR(24)),
               CAST(:summary AS VARCHAR(360)),
               CAST(:description AS TEXT),
               CAST(:meta AS VARCHAR(120)),
               CAST(:highlights AS TEXT),
               CAST(:accent AS VARCHAR(16)),
               CAST(:reader_url AS VARCHAR(300)),
               CAST(:source_url AS VARCHAR(300)),
               CAST(:is_featured AS BOOLEAN),
               CAST(:sort_order AS INTEGER),
               TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
        FROM tenants
        WHERE tenants.id = :tenant_id
          AND NOT EXISTS (
              SELECT 1 FROM online_books
              WHERE online_books.tenant_id = tenants.id
                AND online_books.slug = CAST(:slug AS VARCHAR(40))
          )
        """
    )
    for (tenant_id,) in tenants:
        for row in SEED:
            bind.execute(insert_stmt, {**row, "tenant_id": tenant_id})


def downgrade() -> None:
    bind = op.get_bind()
    for row in SEED:
        bind.execute(
            sa.text("DELETE FROM online_books WHERE slug = :slug AND title = :title"),
            {"slug": row["slug"], "title": row["title"]},
        )
    op.drop_index("ix_online_books_category", table_name="online_books")
    op.drop_index("ix_online_books_tenant_id", table_name="online_books")
    op.drop_table("online_books")
