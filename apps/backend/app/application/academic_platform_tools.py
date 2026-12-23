"""Rubbish 学术助手：平台公开内容与个人数据的只读检索工具。

把站内公开知识（作品/文章、论坛问答与讨论、书库、想法、圆桌、工具库）和
当前登录用户自己的平台数据（投稿、收藏书单、论坛主题）暴露成只读工具。
所有查询都复用页面的可见性/归属过滤，不接受模型传入 user_id，也不暴露
直接 SQL 或写操作。
"""

from __future__ import annotations

import json
from typing import Any, Literal

from sqlalchemy import desc, func, or_, select

from app.core import db as host_db
from app.core.academic_agent_bridge import RUBBISH_USER_ID_VAR
from app.models import User

# 工具结果在 agent 循环里会被统一裁到 2500 字符，这里留出余量并保证 JSON 完整。
TOOL_OUTPUT_BUDGET = 2400


def _schema(
    name: str,
    description: str,
    properties: dict[str, Any],
    required: list[str] | None = None,
) -> dict[str, Any]:
    return {
        "type": "function",
        "function": {
            "name": name,
            "description": description,
            "parameters": {
                "type": "object",
                "properties": properties,
                "required": required or [],
                "additionalProperties": False,
            },
        },
    }


def _clip(value: Any, limit: int) -> str:
    text = " ".join(str(value or "").split())
    if len(text) <= limit:
        return text
    return text[: max(0, limit - 1)].rstrip() + "…"


def _slice_text(text: str, offset: int, max_chars: int) -> tuple[str, int, int, int | None]:
    raw = str(text or "")
    total = len(raw)
    start = max(0, min(int(offset or 0), total))
    piece = raw[start : start + max_chars]
    end = start + len(piece)
    return piece, start, total, (end if end < total else None)


def _site_url(path: str) -> str:
    from app.core.config import get_settings

    base = (get_settings().frontend_base_url or "https://rubbish.argjiemi.cn").rstrip("/")
    return f"{base}{path}"


def _absolute_url(url: str | None) -> str | None:
    raw = str(url or "").strip()
    if not raw:
        return None
    if raw.startswith(("http://", "https://")):
        return raw
    return _site_url(raw if raw.startswith("/") else f"/{raw}")


def _iso(value: Any) -> str | None:
    if value is None:
        return None
    iso = getattr(value, "isoformat", None)
    if callable(iso):
        return str(iso())
    return str(value)


def _dumps(payload: Any) -> str:
    """序列化并尽量把工具结果压进预算，避免被外层截断成半截 JSON。"""
    data = payload
    text = json.dumps(data, ensure_ascii=False, default=str)
    if len(text) <= TOOL_OUTPUT_BUDGET or not isinstance(data, dict):
        return text

    for key in ("content", "description", "intro", "body"):
        value = data.get(key)
        if not isinstance(value, str) or not value:
            continue
        overflow = len(text) - TOOL_OUTPUT_BUDGET + 24
        new_len = max(160, len(value) - overflow)
        trimmed = value[:new_len].rstrip() + "…"
        data[key] = trimmed
        data["truncated"] = True
        if "offset" in data and isinstance(data.get("total_chars"), int):
            end = int(data.get("offset") or 0) + max(0, new_len - 1)
            data["next_offset"] = end if end < int(data["total_chars"]) else None
        text = json.dumps(data, ensure_ascii=False, default=str)
        if len(text) <= TOOL_OUTPUT_BUDGET:
            return text

    for key in ("replies", "questions", "discussions", "lists"):
        value = data.get(key)
        if isinstance(value, list):
            while value and len(text) > TOOL_OUTPUT_BUDGET:
                value.pop()
                text = json.dumps(data, ensure_ascii=False, default=str)

    results = data.get("results")
    if isinstance(results, list):
        while results and len(text) > TOOL_OUTPUT_BUDGET:
            results.pop()
            text = json.dumps(data, ensure_ascii=False, default=str)

    return text


async def _ctx() -> Any:
    uid = int(RUBBISH_USER_ID_VAR.get() or 0)
    if uid <= 0:
        raise RuntimeError("未登录 Rubbish，无法访问平台数据")
    session = host_db.async_session_factory()
    db = await session.__aenter__()
    try:
        user = (
            await db.execute(select(User).where(User.id == uid, User.is_active.is_(True)))
        ).scalar_one_or_none()
        if user is None:
            raise RuntimeError("当前 Rubbish 用户不存在或已停用")
    except Exception:
        await session.__aexit__(None, None, None)
        raise
    return db, user, session


def _error_text(exc: Exception) -> str:
    detail = getattr(exc, "detail", None)
    message = detail if isinstance(detail, str) else str(detail or exc)
    return _clip(message, 280)


async def _run_tool(fn: Any) -> str:
    db, user, session = await _ctx()
    try:
        payload = await fn(db, user)
        return _dumps(payload)
    except Exception as exc:
        return _dumps({"error": _error_text(exc)})
    finally:
        await session.__aexit__(None, None, None)


def _int_arg(args: dict[str, Any], key: str, default: int, low: int, high: int) -> int:
    raw = args.get(key)
    try:
        value = int(raw) if raw is not None else default
    except (TypeError, ValueError):
        value = default
    return max(low, min(high, value))


PLATFORM_TOOLS: list[dict[str, Any]] = [
    _schema(
        "search_platform",
        (
            "检索 Rubbish 站内公开知识库：作品/文章、论坛问答与讨论、书库、想法、"
            "圆桌、工具库。返回标题、摘要、作者与站内链接；需要正文时再调用 "
            "read_platform_item。只读，只返回公开内容。"
        ),
        {
            "query": {
                "type": "string",
                "description": "搜索关键词（题名、作者、术语或问题），越具体越好。",
            },
            "kind": {
                "type": "string",
                "enum": ["all", "works", "forum", "books", "thoughts", "roundtables", "tools"],
                "description": "搜索范围，默认 all；all 时每个类别最多返回 2 条。",
            },
            "limit": {
                "type": "integer",
                "description": "每类返回条数，默认 5，最大 8。",
            },
        },
        ["query"],
    ),
    _schema(
        "read_platform_item",
        (
            "读取 Rubbish 站内公开条目的详情或正文：work=作品/文章，forum=论坛主题"
            "（含问答），book=书库书目，thought=想法，roundtable=圆桌，tool=工具库条目。"
            "work/forum 正文较长时可用 offset 翻页继续读；只读，只返回公开内容。"
        ),
        {
            "kind": {
                "type": "string",
                "enum": ["work", "forum", "book", "thought", "roundtable", "tool"],
                "description": "条目类型。",
            },
            "id": {
                "type": "string",
                "description": "条目 id（search_platform 返回的 id；book 和 tool 为 slug），统一按字符串传。",
            },
            "max_chars": {
                "type": "integer",
                "description": "正文最多返回多少字符，默认 1400，范围 300–1800。",
            },
            "offset": {
                "type": "integer",
                "description": "正文起始偏移，默认 0；上一页返回的 next_offset 可传到这里。",
            },
        },
        ["kind", "id"],
    ),
    _schema(
        "list_my_submissions",
        "列出当前用户自己的投稿（只读），可按状态筛选；返回标题、状态、类型、更新时间和作品链接。",
        {
            "status": {
                "type": "string",
                "description": "可选投稿状态筛选，例如 pending、accepted、rejected、published。",
            },
            "limit": {"type": "integer", "description": "最多返回几条，默认 10，最大 20。"},
        },
    ),
    _schema(
        "read_my_submission",
        "读取当前用户自己某条投稿的元数据与正文（只读）；只能读取本人投稿，支持用 offset 翻页。",
        {
            "submission_id": {
                "type": "integer",
                "description": "投稿 id（来自 list_my_submissions）。",
            },
            "max_chars": {
                "type": "integer",
                "description": "正文最多返回多少字符，默认 1400，范围 300–1800。",
            },
            "offset": {"type": "integer", "description": "正文起始偏移，默认 0。"},
        },
        ["submission_id"],
    ),
    _schema(
        "list_my_reading_lists",
        "查看当前用户自己的收藏/书单（只读）。不传 list_id 时列出收藏单及前几条预览；传 list_id 时返回该单的条目清单。",
        {
            "list_id": {"type": "integer", "description": "可选，指定收藏单 id 查看其中条目。"},
            "limit": {
                "type": "integer",
                "description": "不传 list_id 时最多返回几个收藏单，默认 10，最大 20。",
            },
        },
    ),
    _schema(
        "list_my_topics",
        "列出当前用户自己在论坛发布的主题/问答（只读），含状态、回复数与站内链接。",
        {
            "limit": {"type": "integer", "description": "最多返回几条，默认 10，最大 20。"},
        },
    ),
]


# ---------------------------------------------------------------------------
# 公开内容检索 / 阅读
# ---------------------------------------------------------------------------


async def _search_platform(db: Any, user: User, args: dict[str, Any]) -> dict[str, Any]:
    raw_query = " ".join(str(args.get("query") or "").split())
    if not raw_query:
        return {"error": "query 不能为空"}
    query = raw_query[:80]
    kind = str(args.get("kind") or "all").strip().lower()
    allowed = {"all", "works", "forum", "books", "thoughts", "roundtables", "tools"}
    if kind not in allowed:
        kind = "all"
    limit = _int_arg(args, "limit", 5, 1, 8)
    per_kind = 2 if kind == "all" else limit
    results: list[dict[str, Any]] = []
    totals: dict[str, int] = {}

    if kind in ("all", "works", "forum"):
        from app.interfaces.http.search.routes import search as platform_search

        search_kind: Literal["all", "resources", "topics"] = (
            "all" if kind == "all" else ("resources" if kind == "works" else "topics")
        )
        resp = await platform_search(
            q=query,
            discipline=None,
            kind=search_kind,
            page=1,
            page_size=per_kind,
            db=db,
            _viewer=user,
        )
        meta_totals = resp.meta.totals
        if kind in ("all", "works"):
            totals["works"] = int(meta_totals.resources)
            for card in resp.resources[:per_kind]:
                results.append(
                    {
                        "type": "work",
                        "id": card.id,
                        "title": card.title,
                        "authors": list(card.authors or [])[:4],
                        "year": card.year,
                        "venue": _clip(card.venue, 40),
                        "snippet": _clip(card.excerpt or card.abstract, 120),
                        "url": _site_url(f"/catalog/{card.id}"),
                    }
                )
        if kind in ("all", "forum"):
            totals["forum"] = int(meta_totals.topics)
            topics = resp.topics[:per_kind]
            topic_kinds: dict[int, str] = {}
            if topics:
                from app.domain.forum.models import ForumTopic

                rows = (
                    await db.execute(
                        select(ForumTopic.id, ForumTopic.kind).where(
                            ForumTopic.tenant_id == user.tenant_id,
                            ForumTopic.id.in_([c.id for c in topics]),
                        )
                    )
                ).all()
                topic_kinds = {int(i): str(k or "discussion") for i, k in rows}
            for topic_card in topics:
                results.append(
                    {
                        "type": "forum",
                        "id": topic_card.id,
                        "post_kind": topic_kinds.get(topic_card.id, "discussion"),
                        "title": topic_card.title,
                        "author": topic_card.author_name,
                        "snippet": _clip(card.excerpt, 120),
                        "url": _site_url(f"/forum/{card.id}"),
                    }
                )

    if kind in ("all", "books"):
        from app.domain.books.models import OnlineBook

        like = f"%{query}%"
        conditions = [
            OnlineBook.tenant_id == user.tenant_id,
            OnlineBook.is_active.is_(True),
            or_(
                OnlineBook.title.ilike(like),
                OnlineBook.subtitle.ilike(like),
                OnlineBook.author.ilike(like),
                OnlineBook.summary.ilike(like),
                OnlineBook.category.ilike(like),
                OnlineBook.description.ilike(like),
            ),
        ]
        totals["books"] = int(
            await db.scalar(select(func.count()).select_from(OnlineBook).where(*conditions)) or 0
        )
        rows = (
            (
                await db.execute(
                    select(OnlineBook)
                    .where(*conditions)
                    .order_by(OnlineBook.is_featured.desc(), OnlineBook.sort_order, OnlineBook.id)
                    .limit(per_kind)
                )
            )
            .scalars()
            .all()
        )
        for book in rows:
            results.append(
                {
                    "type": "book",
                    "id": book.slug,
                    "title": book.title,
                    "author": book.author,
                    "category": book.category,
                    "snippet": _clip(book.summary or book.description, 120),
                    "url": _site_url(f"/books/{book.slug}"),
                }
            )

    if kind in ("all", "thoughts"):
        from app.domain.thoughts.models import Thought

        like = f"%{query}%"
        conditions = [
            Thought.tenant_id == user.tenant_id,
            Thought.deleted_at.is_(None),
            Thought.body.ilike(like),
        ]
        totals["thoughts"] = int(
            await db.scalar(select(func.count()).select_from(Thought).where(*conditions)) or 0
        )
        rows = (
            await db.execute(
                select(Thought, User.username, User.display_name)
                .join(User, Thought.author_id == User.id, isouter=True)
                .where(*conditions)
                .order_by(desc(Thought.created_at), desc(Thought.id))
                .limit(per_kind)
            )
        ).all()
        for thought, username, display_name in rows:
            results.append(
                {
                    "type": "thought",
                    "id": thought.id,
                    "author": display_name or username or "匿名",
                    "snippet": _clip(thought.body, 140),
                    "created_at": _iso(thought.created_at),
                    "url": _site_url("/thoughts"),
                }
            )

    if kind in ("all", "roundtables"):
        from app.domain.roundtables.models import Roundtable

        like = f"%{query}%"
        conditions = [
            Roundtable.tenant_id == user.tenant_id,
            Roundtable.status == "published",
            or_(Roundtable.title.ilike(like), Roundtable.intro.ilike(like)),
        ]
        totals["roundtables"] = int(
            await db.scalar(select(func.count()).select_from(Roundtable).where(*conditions)) or 0
        )
        rows = (
            (
                await db.execute(
                    select(Roundtable)
                    .where(*conditions)
                    .order_by(desc(Roundtable.starts_at), desc(Roundtable.id))
                    .limit(per_kind)
                )
            )
            .scalars()
            .all()
        )
        for rt in rows:
            results.append(
                {
                    "type": "roundtable",
                    "id": rt.id,
                    "title": rt.title,
                    "status": rt.status,
                    "snippet": _clip(rt.intro, 120),
                    "url": _site_url(f"/roundtables/{rt.id}"),
                }
            )

    if kind in ("all", "tools"):
        from app.domain.toolbox.models import ToolboxItem

        like = f"%{query}%"
        conditions = [
            ToolboxItem.tenant_id == user.tenant_id,
            ToolboxItem.is_active.is_(True),
            or_(
                ToolboxItem.name.ilike(like),
                ToolboxItem.summary.ilike(like),
                ToolboxItem.caveat.ilike(like),
                ToolboxItem.tags.ilike(like),
                ToolboxItem.category.ilike(like),
            ),
        ]
        totals["tools"] = int(
            await db.scalar(select(func.count()).select_from(ToolboxItem).where(*conditions)) or 0
        )
        rows = (
            (
                await db.execute(
                    select(ToolboxItem)
                    .where(*conditions)
                    .order_by(ToolboxItem.sort_order, ToolboxItem.id)
                    .limit(per_kind)
                )
            )
            .scalars()
            .all()
        )
        for tool in rows:
            results.append(
                {
                    "type": "tool",
                    "id": tool.slug,
                    "title": tool.name,
                    "category": tool.category,
                    "snippet": _clip(tool.summary, 120),
                    "url": _site_url(f"/toolbox/{tool.slug}"),
                }
            )

    payload: dict[str, Any] = {
        "query": query,
        "kind": kind,
        "count": len(results),
        "totals": totals,
        "results": results,
        "hint": (
            "需要某条的正文/详情时调用 read_platform_item(kind=条目的 type, id=条目的 id)（book 和 tool 的 id 即 slug）；"
            "引用站内内容请附上返回的 url，不要编造未返回的条目。"
        ),
    }
    if not results:
        payload["message"] = "站内没有检索到匹配内容，可以换一个更具体的关键词再试。"
    if kind == "all":
        payload["note"] = (
            "all 每个类别最多返回 2 条；聚焦某一类请传 kind=works/forum/books/thoughts/roundtables/tools。"
        )
    return payload


async def _read_work(
    db: Any, user: User, ident: Any, offset: int, max_chars: int
) -> dict[str, Any]:
    try:
        rid = int(ident)
    except (TypeError, ValueError):
        return {"error": "work 的 id 必须是整数（来自 search_platform 返回的 id）"}
    from fastapi.responses import JSONResponse

    from app.domain.catalog.models import Resource
    from app.domain.catalog.visibility import is_public_resource
    from app.interfaces.http.catalog.routes import get_resource, get_resource_manuscript

    resource = (
        await db.execute(
            select(Resource).where(
                Resource.id == rid,
                Resource.tenant_id == user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    # 详情路由对作者/编辑会放行未刊稿；平台公开工具必须只读公开内容。
    if resource is None or not await is_public_resource(db, resource, user.tenant_id):
        return {"error": "作品未公开或不存在，无法读取"}
    meta = await get_resource(resource_id=rid, db=db, viewer=user)
    data = meta.model_dump(mode="json")
    base: dict[str, Any] = {
        "type": "work",
        "id": rid,
        "title": data.get("title"),
        "authors": list(data.get("authors") or [])[:8],
        "year": data.get("year"),
        "venue": data.get("venue"),
        "discipline": data.get("discipline"),
        "abstract": _clip(data.get("abstract"), 220),
        "url": _site_url(f"/catalog/{rid}"),
    }
    if data.get("doi"):
        base["doi"] = data.get("doi")
    try:
        resp = await get_resource_manuscript(
            resource_id=rid,
            if_none_match=None,
            db=db,
            viewer=user,
        )
    except Exception as exc:
        base.update(
            {
                "readable": False,
                "reason": _error_text(exc)
                or "该作品暂时没有可在线阅读的 Markdown 正文，可打开 url 查看或下载原件。",
            }
        )
        return base
    raw = bytes(resp.body or b"")
    media = str(getattr(resp, "media_type", "") or "")
    if isinstance(resp, JSONResponse) or "json" in media:
        try:
            detail = json.loads(raw.decode("utf-8", errors="replace"))
        except ValueError:
            detail = {}
        message = (
            detail.get("detail")
            or detail.get("reason")
            or "该作品暂时没有可在线阅读的 Markdown 正文。"
        )
        base.update({"readable": False, "reason": _clip(message, 220)})
        return base
    text = raw.decode("utf-8", errors="replace")
    piece, start, total, next_offset = _slice_text(text, offset, max_chars)
    base.update(
        {
            "readable": True,
            "content": piece,
            "offset": start,
            "total_chars": total,
            "next_offset": next_offset,
            "truncated": next_offset is not None,
        }
    )
    return base


async def _read_forum(
    db: Any, user: User, ident: Any, offset: int, max_chars: int
) -> dict[str, Any]:
    try:
        tid = int(ident)
    except (TypeError, ValueError):
        return {"error": "forum 的 id 必须是整数（来自 search_platform 返回的 id）"}
    from starlette.responses import Response

    from app.interfaces.http.forum.routes import get_topic, list_replies

    topic = await get_topic(topic_id=tid, db=db, current_user=user, count_view=False)
    # 主题详情会允许作者查看待审核的自己的帖子；公开工具只返回已公开主题。
    visible_statuses = {"published", "auto_approved", "approved"}
    if (topic.moderation_status or "published") not in visible_statuses:
        return {"error": "主题未公开或不存在，无法读取"}
    author = None
    topic_author = getattr(topic, "author", None)
    if topic_author is not None:
        author = topic_author.display_name or topic_author.username
    elif getattr(topic, "anonymous", False):
        author = "匿名读者"
    base: dict[str, Any] = {
        "type": "forum",
        "id": topic.id,
        "post_kind": topic.kind,
        "title": topic.title,
        "board": topic.board_name or topic.board_slug,
        "author": author,
        "created_at": _iso(topic.created_at),
        "url": _site_url(f"/forum/{tid}"),
    }
    piece, start, total, next_offset = _slice_text(topic.body or "", offset, max_chars)
    base.update(
        {
            "content": piece,
            "offset": start,
            "total_chars": total,
            "next_offset": next_offset,
            "truncated": next_offset is not None,
        }
    )
    try:
        rows = await list_replies(
            topic_id=tid,
            response=Response(),
            before_id=None,
            focus_id=None,
            limit=3,
            db=db,
            current_user=user,
        )
    except Exception:
        rows = []
    replies: list[dict[str, Any]] = []
    for reply in rows[:3]:
        reply_author = None
        reply_author_obj = getattr(reply, "author", None)
        if reply_author_obj is not None:
            reply_author = reply_author_obj.display_name or reply_author_obj.username
        replies.append(
            {
                "id": reply.id,
                "author": reply_author or "匿名读者",
                "accepted": reply.id == topic.accepted_reply_id,
                "body": _clip(reply.body, 140),
            }
        )
    if replies:
        base["replies"] = replies
    return base


async def _read_book(
    db: Any, user: User, ident: Any, offset: int, max_chars: int
) -> dict[str, Any]:
    from app.domain.books.models import OnlineBook

    slug = str(ident or "").strip().lower()
    if not slug:
        return {"error": "book 的 id 不能为空"}
    book = (
        await db.execute(
            select(OnlineBook).where(
                OnlineBook.tenant_id == user.tenant_id,
                OnlineBook.slug == slug,
                OnlineBook.is_active.is_(True),
            )
        )
    ).scalar_one_or_none()
    if book is None:
        return {"error": "这本书不在书库中，或已下架"}
    description = book.description or book.summary or ""
    piece, start, total, next_offset = _slice_text(description, offset, max_chars)
    return {
        "type": "book",
        "id": book.slug,
        "title": book.title,
        "subtitle": book.subtitle,
        "author": book.author,
        "category": book.category,
        "meta": book.meta,
        "summary": _clip(book.summary, 220),
        "highlights": _clip(book.highlights, 240),
        "content": piece,
        "offset": start,
        "total_chars": total,
        "next_offset": next_offset,
        "truncated": next_offset is not None,
        "url": _site_url(f"/books/{book.slug}"),
        "reader_url": _absolute_url(book.reader_url),
        "note": "书库正文在阅读器页面中，本工具返回书目信息与简介；完整内容请打开 reader_url。",
    }


async def _read_thought(
    db: Any, user: User, ident: Any, offset: int, max_chars: int
) -> dict[str, Any]:
    try:
        tid = int(ident)
    except (TypeError, ValueError):
        return {"error": "thought 的 id 必须是整数"}
    from app.domain.thoughts.models import Thought, ThoughtReply

    row = (
        await db.execute(
            select(Thought, User.username, User.display_name)
            .join(User, Thought.author_id == User.id, isouter=True)
            .where(
                Thought.id == tid,
                Thought.tenant_id == user.tenant_id,
                Thought.deleted_at.is_(None),
            )
        )
    ).first()
    if row is None:
        return {"error": "这条想法不存在或已删除"}
    thought, username, display_name = row
    replies_rows = (
        await db.execute(
            select(ThoughtReply, User.username, User.display_name)
            .join(User, ThoughtReply.author_id == User.id, isouter=True)
            .where(
                ThoughtReply.thought_id == thought.id,
                ThoughtReply.tenant_id == user.tenant_id,
                ThoughtReply.deleted_at.is_(None),
            )
            .order_by(ThoughtReply.created_at, ThoughtReply.id)
            .limit(5)
        )
    ).all()
    piece, start, total, next_offset = _slice_text(thought.body or "", offset, max_chars)
    payload: dict[str, Any] = {
        "type": "thought",
        "id": thought.id,
        "author": display_name or username or "匿名",
        "created_at": _iso(thought.created_at),
        "content": piece,
        "offset": start,
        "total_chars": total,
        "next_offset": next_offset,
        "truncated": next_offset is not None,
        "like_count": int(thought.like_count or 0),
        "reply_count": int(thought.reply_count or 0),
        "url": _site_url("/thoughts"),
    }
    replies = [
        {
            "author": r_display or r_username or "匿名",
            "body": _clip(reply.body, 140),
        }
        for reply, r_username, r_display in replies_rows[:5]
    ]
    if replies:
        payload["replies"] = replies
    return payload


async def _read_roundtable(db: Any, ident: Any, offset: int, max_chars: int) -> dict[str, Any]:
    try:
        rid = int(ident)
    except (TypeError, ValueError):
        return {"error": "roundtable 的 id 必须是整数"}
    from app.interfaces.http.roundtables.routes import get_roundtable

    rt = await get_roundtable(roundtable_id=rid, db=db)
    piece, start, total, next_offset = _slice_text(rt.intro or "", offset, max_chars)
    return {
        "type": "roundtable",
        "id": rt.id,
        "title": rt.title,
        "status": rt.status,
        "starts_at": _iso(rt.starts_at),
        "ends_at": _iso(rt.ends_at),
        "host": rt.host_name or rt.host_username,
        "content": piece,
        "offset": start,
        "total_chars": total,
        "next_offset": next_offset,
        "truncated": next_offset is not None,
        "url": _site_url(f"/roundtables/{rt.id}"),
        "questions": [
            {
                "id": q.id,
                "title": q.title,
                "answer_count": q.answer_count,
                "url": _site_url(f"/forum/{q.id}"),
            }
            for q in rt.questions[:10]
        ],
    }


async def _read_tool(
    db: Any, user: User, ident: Any, offset: int, max_chars: int
) -> dict[str, Any]:
    from app.domain.forum.models import ForumTopic
    from app.domain.toolbox.models import ToolboxItem

    raw = str(ident or "").strip()
    if not raw:
        return {"error": "tool 的 id 不能为空"}
    item = (
        await db.execute(
            select(ToolboxItem).where(
                ToolboxItem.tenant_id == user.tenant_id,
                ToolboxItem.slug == raw.lower(),
                ToolboxItem.is_active.is_(True),
            )
        )
    ).scalar_one_or_none()
    if item is None and raw.isdigit():
        item = (
            await db.execute(
                select(ToolboxItem).where(
                    ToolboxItem.tenant_id == user.tenant_id,
                    ToolboxItem.id == int(raw),
                    ToolboxItem.is_active.is_(True),
                )
            )
        ).scalar_one_or_none()
    if item is None:
        return {"error": "工具库条目不存在或已下架"}
    text = "\n".join(
        part
        for part in (
            f"用途：{item.summary}" if item.summary else "",
            f"代价：{item.caveat}" if item.caveat else "",
        )
        if part
    )
    piece, start, total, next_offset = _slice_text(text, offset, max_chars)
    visible_topic = or_(
        ForumTopic.moderation_status.in_(("published", "auto_approved", "approved")),
        ForumTopic.moderation_status.is_(None),
    )
    topic_rows = (
        await db.execute(
            select(ForumTopic.id, ForumTopic.title, ForumTopic.reply_count)
            .where(
                ForumTopic.tenant_id == user.tenant_id,
                ForumTopic.toolbox_item_id == item.id,
                ForumTopic.deleted_at.is_(None),
                visible_topic,
            )
            .order_by(func.coalesce(ForumTopic.last_reply_at, ForumTopic.created_at).desc())
            .limit(3)
        )
    ).all()
    return {
        "type": "tool",
        "id": item.slug,
        "name": item.name,
        "category": item.category,
        "tags": _clip(item.tags, 100),
        "content": piece,
        "offset": start,
        "total_chars": total,
        "next_offset": next_offset,
        "truncated": next_offset is not None,
        "url": _site_url(f"/toolbox/{item.slug}"),
        "external_url": item.url,
        "discussions": [
            {
                "id": int(tid),
                "title": title,
                "reply_count": int(count or 0),
                "url": _site_url(f"/forum/{tid}"),
            }
            for tid, title, count in topic_rows
        ],
    }


async def _read_platform_item(db: Any, user: User, args: dict[str, Any]) -> dict[str, Any]:
    kind = str(args.get("kind") or "").strip().lower()
    ident = args.get("id")
    if ident is None or str(ident).strip() == "":
        return {"error": "id 不能为空"}
    offset = _int_arg(args, "offset", 0, 0, 10_000_000)
    max_chars = _int_arg(args, "max_chars", 1400, 300, 1800)
    if kind == "work":
        return await _read_work(db, user, ident, offset, max_chars)
    if kind == "forum":
        return await _read_forum(db, user, ident, offset, max_chars)
    if kind == "book":
        return await _read_book(db, user, ident, offset, max_chars)
    if kind == "thought":
        return await _read_thought(db, user, ident, offset, max_chars)
    if kind == "roundtable":
        return await _read_roundtable(db, ident, offset, max_chars)
    if kind == "tool":
        return await _read_tool(db, user, ident, offset, max_chars)
    return {"error": "kind 只能是 work、forum、book、thought、roundtable 或 tool"}


# ---------------------------------------------------------------------------
# 当前用户自己的平台数据（只读）
# ---------------------------------------------------------------------------


async def _list_my_submissions(db: Any, user: User, args: dict[str, Any]) -> dict[str, Any]:
    from app.domain.submission.models import Submission, SubmissionVersion

    limit = _int_arg(args, "limit", 10, 1, 20)
    status_filter = str(args.get("status") or "").strip()[:32]
    stmt = select(Submission).where(
        Submission.tenant_id == user.tenant_id,
        Submission.submitted_by == user.id,
    )
    if status_filter:
        stmt = stmt.where(Submission.status == status_filter)
    rows = (
        (
            await db.execute(
                stmt.order_by(desc(Submission.updated_at), desc(Submission.id)).limit(limit)
            )
        )
        .scalars()
        .all()
    )
    ids = [row.id for row in rows]
    versions: dict[int, int] = {}
    if ids:
        version_rows = (
            await db.execute(
                select(SubmissionVersion.submission_id, func.max(SubmissionVersion.version))
                .where(
                    SubmissionVersion.tenant_id == user.tenant_id,
                    SubmissionVersion.submission_id.in_(ids),
                )
                .group_by(SubmissionVersion.submission_id)
            )
        ).all()
        versions = {int(sid): int(ver or 1) for sid, ver in version_rows}
    data = []
    for row in rows:
        item: dict[str, Any] = {
            "id": row.id,
            "title": row.title,
            "status": row.status,
            "type": row.type,
            "version": versions.get(row.id, 1),
            "resource_id": row.resource_id,
            "updated_at": _iso(row.updated_at),
        }
        if row.resource_id is not None:
            item["url"] = _site_url(f"/catalog/{row.resource_id}")
        data.append(item)
    return {
        "count": len(data),
        "submissions": data,
        "hint": "读取某篇投稿正文请调用 read_my_submission(submission_id=...)。",
    }


async def _read_my_submission(db: Any, user: User, args: dict[str, Any]) -> dict[str, Any]:
    from app.domain.catalog.models import Resource
    from app.domain.catalog.visibility import is_public_resource
    from app.domain.submission.models import Submission

    raw_sid = args.get("submission_id")
    if raw_sid is None:
        return {"error": "submission_id 必须是整数"}
    try:
        sid = int(raw_sid)
    except (TypeError, ValueError):
        return {"error": "submission_id 必须是整数"}
    if sid < 1:
        return {"error": "submission_id 必须 >= 1"}
    entry = (
        await db.execute(
            select(Submission).where(
                Submission.id == sid,
                Submission.tenant_id == user.tenant_id,
                Submission.submitted_by == user.id,
            )
        )
    ).scalar_one_or_none()
    if entry is None:
        return {"error": "不是你的投稿，或投稿不存在"}
    payload: dict[str, Any] = {
        "type": "my_submission",
        "id": entry.id,
        "title": entry.title,
        "status": entry.status,
        "submission_type": entry.type,
        "resource_id": entry.resource_id,
        "submitted_at": _iso(entry.submitted_at),
        "updated_at": _iso(entry.updated_at),
    }
    if entry.resource_id is not None:
        resource = (
            await db.execute(
                select(Resource).where(
                    Resource.id == entry.resource_id,
                    Resource.tenant_id == user.tenant_id,
                )
            )
        ).scalar_one_or_none()
        payload["is_public"] = await is_public_resource(db, resource, user.tenant_id)
        payload["url"] = _site_url(f"/catalog/{entry.resource_id}")
    if not entry.markdown_path:
        payload.update({"readable": False, "reason": "这篇投稿没有可读取的正文快照。"})
        return payload
    from app.core.storage import get_storage

    try:
        raw = await get_storage().load(entry.markdown_path)
    except Exception:
        payload.update(
            {"readable": False, "reason": "投稿正文文件暂时读取不到，可稍后在投稿页查看。"}
        )
        return payload
    text = raw.decode("utf-8", errors="replace")
    offset = _int_arg(args, "offset", 0, 0, 10_000_000)
    max_chars = _int_arg(args, "max_chars", 1400, 300, 1800)
    piece, start, total, next_offset = _slice_text(text, offset, max_chars)
    payload.update(
        {
            "readable": True,
            "content": piece,
            "offset": start,
            "total_chars": total,
            "next_offset": next_offset,
            "truncated": next_offset is not None,
        }
    )
    return payload


async def _list_my_reading_lists(db: Any, user: User, args: dict[str, Any]) -> dict[str, Any]:
    from app.domain.library.models import ReadingList

    limit = _int_arg(args, "limit", 10, 1, 20)
    raw_list_id = args.get("list_id")
    stmt = (
        select(ReadingList)
        .where(
            ReadingList.tenant_id == user.tenant_id,
            ReadingList.user_id == user.id,
        )
        .order_by(desc(ReadingList.updated_at), ReadingList.id)
    )
    if raw_list_id is not None and str(raw_list_id).strip() != "":
        try:
            list_id = int(raw_list_id)
        except (TypeError, ValueError):
            return {"error": "list_id 必须是整数"}
        row = (await db.execute(stmt.where(ReadingList.id == list_id))).scalar_one_or_none()
        if row is None:
            return {"error": "没有找到你的这个收藏单，或该收藏单不属于当前账号"}
        items = []
        for item in row.items[:20]:
            res = item.resource
            if res is None:
                continue
            items.append(
                {
                    "id": res.id,
                    "title": res.title,
                    "type": res.type,
                    "year": res.year,
                    "url": _site_url(f"/catalog/{res.id}"),
                }
            )
        return {
            "list": {
                "id": row.id,
                "name": row.name,
                "description": _clip(row.description, 140),
                "visibility": row.visibility,
                "item_count": len(row.items),
                "items": items,
                "url": _site_url(f"/library/{row.id}"),
            },
            "hint": "只读：收藏单的增删改请在站内「我的 → 收藏/书单」操作。",
        }
    rows = (await db.execute(stmt.limit(limit))).scalars().all()
    lists = [
        {
            "id": row.id,
            "name": row.name,
            "visibility": row.visibility,
            "item_count": len(row.items),
            "preview": [item.resource.title for item in row.items[:3] if item.resource is not None],
            "url": _site_url(f"/library/{row.id}"),
        }
        for row in rows
    ]
    payload: dict[str, Any] = {
        "count": len(lists),
        "lists": lists,
        "hint": "查看某个收藏单里的全部条目，请再调用 list_my_reading_lists(list_id=...)。",
    }
    if not lists:
        payload["message"] = "你还没有收藏单。"
    return payload


async def _list_my_topics(db: Any, user: User, args: dict[str, Any]) -> dict[str, Any]:
    from app.domain.forum.models import ForumTopic

    limit = _int_arg(args, "limit", 10, 1, 20)
    rows = (
        (
            await db.execute(
                select(ForumTopic)
                .where(
                    ForumTopic.tenant_id == user.tenant_id,
                    ForumTopic.author_id == user.id,
                    ForumTopic.deleted_at.is_(None),
                )
                .order_by(desc(ForumTopic.created_at), desc(ForumTopic.id))
                .limit(limit)
            )
        )
        .scalars()
        .all()
    )
    data = [
        {
            "id": row.id,
            "title": row.title,
            "kind": row.kind,
            "moderation_status": row.moderation_status,
            "reply_count": int(row.reply_count or 0),
            "answer_count": int(row.answer_count or 0),
            "created_at": _iso(row.created_at),
            "url": _site_url(f"/forum/{row.id}"),
        }
        for row in rows
    ]
    return {"count": len(data), "topics": data}


PLATFORM_IMPL: dict[str, Any] = {
    "search_platform": lambda args: _run_tool(lambda db, user: _search_platform(db, user, args)),
    "read_platform_item": lambda args: _run_tool(
        lambda db, user: _read_platform_item(db, user, args)
    ),
    "list_my_submissions": lambda args: _run_tool(
        lambda db, user: _list_my_submissions(db, user, args)
    ),
    "read_my_submission": lambda args: _run_tool(
        lambda db, user: _read_my_submission(db, user, args)
    ),
    "list_my_reading_lists": lambda args: _run_tool(
        lambda db, user: _list_my_reading_lists(db, user, args)
    ),
    "list_my_topics": lambda args: _run_tool(lambda db, user: _list_my_topics(db, user, args)),
}


PLATFORM_TOOL_SUMMARIES: dict[str, str] = {
    "search_platform": "已检索站内公开内容",
    "read_platform_item": "已读取站内内容详情",
    "list_my_submissions": "已读取我的投稿列表",
    "read_my_submission": "已读取我的投稿正文",
    "list_my_reading_lists": "已读取我的收藏书单",
    "list_my_topics": "已读取我的论坛主题",
}
