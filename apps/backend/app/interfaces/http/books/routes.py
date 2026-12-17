"""在线书库接口：公开只读，主编级可维护书目。

书库和「作品」是两套东西：作品是用户写下的单篇长文，有投稿、互评与版本；
书库放的是站方已经编排成书、可以从头读到尾的整本在线书。阅读正文由上
线在 ``/book-reader/<slug>/`` 的静态书页或外部地址承载，这里只管书目信息。
"""

from __future__ import annotations

import re

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict
from sqlalchemy import ColumnElement, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_chief_editor, require_tenant_id
from app.core.db import get_db
from app.domain.books.models import OnlineBook
from app.models import AuditLog, User

router = APIRouter(prefix="/books", tags=["books"])

ACCENT_KEYS: tuple[str, ...] = ("jade", "indigo", "vermilion", "ochre", "ink")
_SLUG_RE = re.compile(r"^[a-z0-9-]{2,40}$")


class BookOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    slug: str
    title: str
    subtitle: str | None = None
    author: str
    category: str
    summary: str
    description: str
    meta: str | None = None
    highlights: str | None = None
    accent: str
    reader_url: str
    source_url: str | None = None
    is_featured: bool
    sort_order: int


class BookCategoryOut(BaseModel):
    key: str
    label: str
    count: int


class BookListResponse(BaseModel):
    items: list[BookOut]
    categories: list[BookCategoryOut]
    total: int


class BookSiblingOut(BaseModel):
    slug: str
    title: str
    subtitle: str | None = None
    summary: str
    accent: str
    category: str


class BookDetailOut(BaseModel):
    item: BookOut
    related: list[BookSiblingOut] = []


class BookCreate(BaseModel):
    slug: str
    title: str
    subtitle: str | None = None
    author: str = "Rubbish 书库"
    category: str = "文学"
    summary: str
    description: str = ""
    meta: str | None = None
    highlights: str | None = None
    accent: str = "jade"
    reader_url: str
    source_url: str | None = None
    is_featured: bool = False
    sort_order: int = 0
    is_active: bool = True


class BookUpdate(BaseModel):
    slug: str | None = None
    title: str | None = None
    subtitle: str | None = None
    author: str | None = None
    category: str | None = None
    summary: str | None = None
    description: str | None = None
    meta: str | None = None
    highlights: str | None = None
    accent: str | None = None
    reader_url: str | None = None
    source_url: str | None = None
    is_featured: bool | None = None
    sort_order: int | None = None
    is_active: bool | None = None


def _visible_clause(tenant_id: object) -> ColumnElement[bool]:
    return OnlineBook.tenant_id == tenant_id  # type: ignore[return-value]


def _order_clause() -> tuple[object, ...]:
    return (
        OnlineBook.is_featured.desc(),
        OnlineBook.sort_order,
        OnlineBook.id,
    )


def _book_dict(item: OnlineBook) -> dict[str, object]:
    return {
        "id": item.id,
        "slug": item.slug,
        "title": item.title,
        "subtitle": item.subtitle,
        "author": item.author,
        "category": item.category,
        "summary": item.summary,
        "description": item.description,
        "meta": item.meta,
        "highlights": item.highlights,
        "accent": item.accent,
        "reader_url": item.reader_url,
        "source_url": item.source_url,
        "is_featured": item.is_featured,
        "sort_order": item.sort_order,
        "is_active": item.is_active,
    }


def _validate(payload: BookCreate | BookUpdate) -> None:
    if payload.slug is not None and not _SLUG_RE.match(payload.slug.strip().lower()):
        raise HTTPException(
            status_code=422, detail="slug 只能是小写字母、数字、连字符（2-40 位）"
        )
    if payload.title is not None and not payload.title.strip():
        raise HTTPException(status_code=422, detail="书名不能为空")
    if payload.summary is not None and not payload.summary.strip():
        raise HTTPException(status_code=422, detail="简介不能为空")
    if payload.reader_url is not None:
        url = payload.reader_url.strip()
        if not (url.startswith("/book-reader/") or url.startswith(("http://", "https://"))):
            raise HTTPException(
                status_code=422,
                detail="阅读地址须以 /book-reader/ 开头，或是 http(s):// 外部链接",
            )
    if payload.source_url is not None and payload.source_url.strip():
        if not payload.source_url.strip().startswith(("http://", "https://")):
            raise HTTPException(status_code=422, detail="来源地址须以 http(s):// 开头")
    if payload.accent is not None and payload.accent not in ACCENT_KEYS:
        raise HTTPException(status_code=422, detail="书封配色只能是 " + " / ".join(ACCENT_KEYS))


@router.get("", response_model=BookListResponse)
async def list_books(
    category: str | None = Query(default=None, max_length=24),
    q: str | None = Query(default=None, max_length=60),
    db: AsyncSession = Depends(get_db),
) -> BookListResponse:
    tenant_id = require_tenant_id()
    stmt = (
        select(OnlineBook)
        .where(_visible_clause(tenant_id), OnlineBook.is_active.is_(True))
        .order_by(*_order_clause())
    )
    if category:
        stmt = stmt.where(OnlineBook.category == category)
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                OnlineBook.title.ilike(pattern),
                OnlineBook.subtitle.ilike(pattern),
                OnlineBook.author.ilike(pattern),
                OnlineBook.summary.ilike(pattern),
                OnlineBook.category.ilike(pattern),
            )
        )
    rows = (await db.execute(stmt)).scalars().all()
    categories = (
        await db.execute(
            select(OnlineBook.category, func.count(OnlineBook.id))
            .where(_visible_clause(tenant_id), OnlineBook.is_active.is_(True))
            .group_by(OnlineBook.category)
            .order_by(func.count(OnlineBook.id).desc(), OnlineBook.category)
        )
    ).all()
    return BookListResponse(
        items=[BookOut.model_validate(row) for row in rows],
        categories=[
            BookCategoryOut(key=str(key), label=str(key), count=int(count))
            for key, count in categories
        ],
        total=len(rows),
    )


@router.get("/{slug}", response_model=BookDetailOut)
async def get_book(slug: str, db: AsyncSession = Depends(get_db)) -> BookDetailOut:
    tenant_id = require_tenant_id()
    item = (
        await db.execute(
            select(OnlineBook).where(
                _visible_clause(tenant_id),
                OnlineBook.slug == slug.strip().lower(),
                OnlineBook.is_active.is_(True),
            )
        )
    ).scalar_one_or_none()
    if item is None:
        raise HTTPException(status_code=404, detail="这本书不在书库里")
    related_rows = (
        await db.execute(
            select(OnlineBook)
            .where(
                _visible_clause(tenant_id),
                OnlineBook.is_active.is_(True),
                OnlineBook.id != item.id,
            )
            .order_by(*_order_clause())
            .limit(4)
        )
    ).scalars().all()
    return BookDetailOut(
        item=BookOut.model_validate(item),
        related=[
            BookSiblingOut(
                slug=row.slug,
                title=row.title,
                subtitle=row.subtitle,
                summary=row.summary,
                accent=row.accent,
                category=row.category,
            )
            for row in related_rows
        ],
    )


@router.get("/admin/items")
async def admin_list_books(
    db: AsyncSession = Depends(get_db),
    _admin: User = Depends(require_chief_editor),
) -> dict[str, object]:
    tenant_id = require_tenant_id()
    rows = (
        await db.execute(
            select(OnlineBook)
            .where(_visible_clause(tenant_id))
            .order_by(*_order_clause())
        )
    ).scalars().all()
    return {"data": [_book_dict(row) for row in rows]}


@router.post("/admin/items", status_code=201)
async def create_book(
    payload: BookCreate,
    current_user: User = Depends(require_chief_editor),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    tenant_id = require_tenant_id()
    _validate(payload)
    slug = payload.slug.strip().lower()
    exists = (
        await db.execute(
            select(OnlineBook.id).where(
                _visible_clause(tenant_id), OnlineBook.slug == slug
            )
        )
    ).scalar_one_or_none()
    if exists is not None:
        raise HTTPException(status_code=409, detail="slug 已存在")
    item = OnlineBook(
        tenant_id=tenant_id,
        slug=slug,
        title=payload.title.strip(),
        subtitle=(payload.subtitle or "").strip() or None,
        author=payload.author.strip() or "Rubbish 书库",
        category=payload.category.strip() or "文学",
        summary=payload.summary.strip(),
        description=(payload.description or "").strip(),
        meta=(payload.meta or "").strip() or None,
        highlights=(payload.highlights or "").strip() or None,
        accent=payload.accent,
        reader_url=payload.reader_url.strip(),
        source_url=(payload.source_url or "").strip() or None,
        is_featured=payload.is_featured,
        sort_order=payload.sort_order,
        is_active=payload.is_active,
    )
    db.add(item)
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=current_user.id,
            action="book.create",
            target_type="online_book",
            target_id=slug,
            payload={"title": item.title, "category": item.category},
        )
    )
    await db.commit()
    await db.refresh(item)
    return _book_dict(item)


@router.patch("/admin/items/{item_id}")
async def update_book(
    item_id: int,
    payload: BookUpdate,
    current_user: User = Depends(require_chief_editor),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    tenant_id = require_tenant_id()
    item = (
        await db.execute(
            select(OnlineBook).where(
                OnlineBook.id == item_id, _visible_clause(tenant_id)
            )
        )
    ).scalar_one_or_none()
    if item is None:
        raise HTTPException(status_code=404, detail="书目不存在")
    _validate(payload)
    data = payload.model_dump(exclude_unset=True)
    if data.get("slug") is not None:
        slug = str(data["slug"]).strip().lower()
        if slug != item.slug:
            taken = (
                await db.execute(
                    select(OnlineBook.id).where(
                        _visible_clause(tenant_id), OnlineBook.slug == slug
                    )
                )
            ).scalar_one_or_none()
            if taken is not None:
                raise HTTPException(status_code=409, detail="slug 已存在")
        data["slug"] = slug
    for key in ("title", "author", "category", "summary", "description", "reader_url"):
        if data.get(key) is not None:
            data[key] = str(data[key]).strip()
    for key in ("subtitle", "meta", "highlights", "source_url"):
        if key in data:
            data[key] = (str(data[key]).strip() if data[key] is not None else "") or None
    for key, value in data.items():
        setattr(item, key, value)
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=current_user.id,
            action="book.update",
            target_type="online_book",
            target_id=item.slug,
            payload={k: v for k, v in data.items() if k != "description"},
        )
    )
    await db.commit()
    await db.refresh(item)
    return _book_dict(item)


@router.delete("/admin/items/{item_id}", status_code=204)
async def delete_book(
    item_id: int,
    current_user: User = Depends(require_chief_editor),
    db: AsyncSession = Depends(get_db),
) -> None:
    tenant_id = require_tenant_id()
    item = (
        await db.execute(
            select(OnlineBook).where(
                OnlineBook.id == item_id, _visible_clause(tenant_id)
            )
        )
    ).scalar_one_or_none()
    if item is None:
        raise HTTPException(status_code=404, detail="书目不存在")
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=current_user.id,
            action="book.delete",
            target_type="online_book",
            target_id=item.slug,
            payload={"title": item.title},
        )
    )
    await db.delete(item)
    await db.commit()