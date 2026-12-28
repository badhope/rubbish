"""Crawler-facing endpoints for the community.

The SPA serves one ``index.html`` for every route, so crawlers need explicit
titles, descriptions, Open Graph tags and a sitemap. This module owns:

- ``robots.txt`` / ``sitemap.xml`` / ``llms.txt`` / RSS
- per-path ``<head>`` metadata for the SPA shell
- structured data for public archive records

Only published records are exposed. All interpolated values are HTML-escaped.
There is no academic citation metadata and no machine submission endpoint.
"""

from __future__ import annotations

import html
import json
import re
import time
from typing import Any
from urllib.parse import quote, unquote

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.seo_en import PAGE_META_EN
from app.core.config import settings
from app.core.db import get_db
from app.core.site_name import NAME_EN, NAME_ZH
from app.core.site_settings import get_access_policy
from app.domain.books.models import OnlineBook
from app.domain.catalog.models import Discipline, Resource
from app.domain.catalog.visibility import public_conditions
from app.domain.forum.models import ForumReply, ForumTopic
from app.domain.toolbox.models import ToolboxItem
from app.models import Tenant, User

router = APIRouter(tags=["seo"])

# sitemap.xml 是爬虫轮询端点，每请求重算全量 URL 没有意义：内容没有变化时
# 输出完全一致，变化时 5 分钟内被重新生成也足够。缓存只按站点根与租户 slug
# 分键，不缓存 404（登录墙分支在缓存之前就返回）。
_SITEMAP_TTL_SECONDS = 300.0
_sitemap_cache: dict[str, tuple[float, str]] = {}


def clear_sitemap_cache() -> None:
    """Drop the rendered sitemap cache (tests / manual invalidation)."""
    _sitemap_cache.clear()


SITE_NAME = NAME_ZH
SITE_TITLE = f"{NAME_ZH} — 开放科学传播与探索平台"
DEFAULT_DESCRIPTION = (
    f"{NAME_ZH}是一个面向人工智能时代的开放科学传播与探索平台："
    "科学前沿、未来展望、开放平台、荒诞科学、质疑交锋和 AI 实验室。"
)

PAGE_META: dict[str, tuple[str, str]] = {
    "": (SITE_TITLE, DEFAULT_DESCRIPTION),
    # The section fronts and the two editorial pages. The same words as the frontend's route-meta.ts.
    "advances": (f"科学前沿 — {NAME_ZH}", "研究前沿、论文解读，和谁都能读懂的科学报道。"),
    "perspectives": (f"未来展望 — {NAME_ZH}", "关于科学往哪里去的长文与分析。"),
    "open": (f"开放平台 — {NAME_ZH}", "提问、回答、交换经验、找人一起做。"),
    "rubbish": (f"荒诞科学 Rubbish — {NAME_ZH}", "于荒诞处，见同路人。荒诞研究的档案与新作。"),
    "inquiry": (f"质疑交锋 — {NAME_ZH}", "论文、针对它的质疑，以及可以自己核对的证据。"),
    "ai-lab": (f"AI 实验室 — {NAME_ZH}", "奶龙的助手：论文、日志、待办与文献。"),
    "guidelines": (
        f"平台指南 — {NAME_ZH}",
        "保持好奇，保持质疑，保持责任。七条规则和六个栏目的发布要求。",
    ),
    "catalog": (
        "作品 · 长文、怪问题与随手写",
        "长文、怪问题、小说与随笔。按合集慢慢读，或随手翻开一篇。",
    ),
    "forum": (
        "讨论问答 · 写法、复盘与组队",
        "讨论、问答、复盘与组队，用标签区分。登录即可发帖或提问，不必攒经验。",
    ),
    "thoughts": (
        "想法 · 一句话、一小段",
        "一句话、一小段，或者三张图。短也可以认真，这里不要求你写完整。",
    ),
    "practice": (
        "Rubbish 刷题 · 助手专项",
        "Rubbish 刷题是奶龙的助手的一项专项：32 个题库、641 道题随站预置，支持导入题库、在线练习、错题复习与自带模型 AI 出题批改。",
    ),
    "toolbox": (
        "工具库 · 文献、AI、办公与刷题",
        "站点自己认账的一份清单：查文献、论文与科研、AI 工具、Word 转 PDF 等办公文档、导航页、刷题、数据、课程与合法免费资源，每条都写了代价。",
    ),
    "books": (
        "书库 · 在线书籍",
        "整本放进来，坐下来读完。不是摘要，不是书单，是能在站内翻开的在线书：首册《永乐大典 · 数字重刊》已入藏。",
    ),
    "issues": (
        "合集 · 一组一组地读",
        "合集只把内容放在一起，便于顺着读。编号用于定位，不是等级，也不是公开先后。",
    ),
    "submissions": (
        "我的稿件 · 发布与进度",
        "看已发布的作品、互评进度与版本；新作品也从这里开始。",
    ),
    "submissions/new": (
        "写新作品 · 从标题到正文",
        "填题名、开头与正文，草稿自动保存；发布后进入基础检查与互评。",
    ),
    "about": (
        f"关于我们 — {NAME_ZH}",
        f"当科学研究的方式发生改变，科学传播是否也应该拥有新的可能？{NAME_ZH}由此而生。",
    ),
    "review": (
        "互评广场 · 作品还没揭开时",
        "作品还在互评里，作者和正文先不公开。你能看到标题、简介和主题；想参与，就向站务组申请。",
    ),
    "guide": (
        "指南 · 第一次来，先走一遍",
        "三步上手、怎么写与边界。第一次来，照着走一遍，不必着急。",
    ),
    "tags": (
        "标签、方向与归档 · 按词、学科与年份翻作品",
        "从具体的词或学科方向进去，看同一件事被不同人怎么写。标签按使用次数排序，方向星丛与年份归档可以交叉浏览。",
    ),
    "explore": (
        "动态 · 热读、热榜、讨论与活跃作者",
        "阅读、下载与收藏累加出热读；热榜按回帖、赞同与浏览加权；顺序跟着阅读和回应走，不由算法替这里拿主意。",
    ),
    "search": (
        "检索 · 从一句话开始",
        "输入主题或作者，作品、讨论、标签一起找；不必先选图书馆还是论坛。",
    ),
    "accessibility": (
        "可访问性 · 键盘、对比与阅读",
        "键盘操作、读屏语义、颜色对比、字号与窄屏排版的公开说明；发现障碍可以直接反馈。",
    ),
    "status": (
        "站点状态 · 当前可用性",
        "数据库、限流与核心接口的实时探测结果；维护时会在这里标出受影响的部分。",
    ),
    "clients": (
        f"下载与接入 — {NAME_ZH}",
        "站点的统一接入入口：Web、Windows 桌面版、Android 客户端、CLI、MCP，安装步骤、下载地址与能力边界都在这一页。",
    ),
    "privacy": (
        "隐私政策",
        "只取社区运转所需之物，不做广告追踪，也不出售数据。",
    ),
    "login": (
        f"登录 — {NAME_ZH}",
        "回到你的桌面：继续写、回帖，或看看别人最近留下什么。阅读不需要账号。",
    ),
    "register": (
        f"注册 — {NAME_ZH}",
        "注册一个账号，开始写作品、发主题帖和留下回应。阅读不需要账号。",
    ),
    "forgot-password": (
        f"找回密码 — {NAME_ZH}",
        "填注册邮箱，收一封重置密码的信；邮件里不会告诉你这个地址是否注册过。",
    ),
    "reset-password": (
        f"重设密码 — {NAME_ZH}",
        "设置新密码。重置链接只用一次，过期后需要重新申请。",
    ),
    "verify-email": (
        f"验证邮箱 — {NAME_ZH}",
        "验证邮箱地址，完成账号的最后一步；也可以在这里重新发送验证信。",
    ),
}

# These routes render a shell for signed-in work or credential flows. They stay
# crawlable only to the extent needed for login redirects, but must never be
# indexed as public pages.
NOINDEX_PATHS = frozenset(
    {
        "403",
        "admin",
        "editor",
        "forgot-password",
        "login",
        "me",
        "messages",
        "moderation",
        "register",
        "reset-password",
        "restore-account",
        "search",
        "status",
        "submissions",
        "submissions/new",
        "submissions/pending",
        "verify-email",
        "workbench",
    }
)
NOINDEX_PREFIXES = ("admin/", "editor/", "me/", "submissions/", "workbench/")

VISIBLE_FORUM_STATUSES = ("published", "auto_approved", "approved")


def _public_forum_clause() -> Any:
    """与论坛公开列表同口径；历史空值按 published 处理。"""
    return or_(
        ForumTopic.moderation_status.in_(VISIBLE_FORUM_STATUSES),
        ForumTopic.moderation_status.is_(None),
    )


def _excerpt(value: str | None, limit: int = 160) -> str:
    """Strip lightweight Markdown/HTML so descriptions read as plain sentences."""
    if not value:
        return ""
    text = re.sub(r"!\[[^\]]*\]\([^)]+\)", " ", value)
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"[#>*_`~]+", " ", text)
    text = " ".join(text.split())
    return text[:limit].rstrip()


def _root(request: Request) -> str:
    if settings.public_base_url:
        return settings.public_base_url.rstrip("/")
    return str(request.base_url).rstrip("/")


async def _published_resources(db: AsyncSession, limit: int = 5000) -> list[Resource]:
    tenant = (
        await db.execute(select(Tenant).where(Tenant.slug == settings.bootstrap_tenant_slug))
    ).scalar_one_or_none()
    if tenant is None:
        return []
    rows = (
        (
            await db.execute(
                select(Resource)
                .where(
                    Resource.tenant_id == tenant.id,
                    *public_conditions(),
                )
                .order_by(Resource.created_at.desc())
                .limit(limit)
            )
        )
        .scalars()
        .all()
    )
    return list(rows)


CRAWLER_RULES = [
    "Allow: /",
    "Allow: /api/catalog/*/export",
    "Allow: /api/catalog/*/img/",
    "Disallow: /api/",
    "Disallow: /admin",
    "Disallow: /dashboard",
    "Disallow: /editor",
    "Disallow: /me",
    "Disallow: /messages",
    "Disallow: /moderation",
    "Disallow: /notifications",
    "Disallow: /search",
    "Disallow: /status",
    "Disallow: /submissions",
    "Disallow: /workbench",
    # 下面这些页面要么需要登录，要么 URL 带一次性 token；返回的是同一份
    # index.html，被索引只会变成首页的重复内容，甚至把 token 带进搜索缓存。
    "Disallow: /review",
    "Disallow: /login",
    "Disallow: /register",
    "Disallow: /forgot-password",
    "Disallow: /reset-password",
    "Disallow: /verify-email",
    "Disallow: /restore-account",
]

# 明确允许主流检索与 AI 爬虫抓公开内容；管理端仍统一禁止。
AI_CRAWLERS = [
    "GPTBot",
    "ChatGPT-User",
    "ClaudeBot",
    "Claude-Web",
    "PerplexityBot",
    "Google-Extended",
    "Applebot-Extended",
    "CCBot",
    "Bytespider",
]


@router.get("/robots.txt", response_class=Response, include_in_schema=False)
async def robots(request: Request) -> Response:
    if get_access_policy().auth_wall_enabled:
        return Response(
            content=b"User-agent: *\nDisallow: /\n",
            media_type="text/plain; charset=utf-8",
        )
    lines = ["User-agent: *", *CRAWLER_RULES, ""]
    # 同一组规则服务多个明确列出的 AI 爬虫，比每个 bot 重复一遍整套规则短得多；
    # 具体 bot 命中自己的分组，不会回退到 * 组。
    lines.extend([*(f"User-agent: {bot}" for bot in AI_CRAWLERS), *CRAWLER_RULES, ""])
    lines.append(f"Sitemap: {_root(request)}/sitemap.xml")
    lines.append(f"# LLM guide: {_root(request)}/llms.txt")
    body = "\n".join(lines) + "\n"
    return Response(
        content=body.encode("utf-8"),
        media_type="text/plain; charset=utf-8",
        headers={"Content-Type": "text/plain; charset=utf-8"},
    )


@router.get("/ai.txt", response_class=Response, include_in_schema=False)
async def ai_txt(request: Request) -> Response:
    """给 AI Agent 的机器可读边界说明。"""
    if get_access_policy().auth_wall_enabled:
        return Response(
            status_code=404, content="Not Found", media_type="text/plain; charset=utf-8"
        )
    root = _root(request)
    body = f"""# {NAME_ZH} ({NAME_EN}) AI Agent Policy

## 可以做什么
- 读取公开页面、作品、主题帖与 RSS，遵守 /robots.txt。
- 引用时保留标题、作者、出处与原文链接。

## 不可以做什么
- 不要尝试登录、抓取 /admin、/me、/notifications 或他人数据。
- 本站没有机器发布 API；发帖与回复需要用户在网页登录后手动操作。
- 不要批量注册账号、刷积分、伪造出处或绕过限流与审核。

## 公开入口
- 首页：{root}/
- 讨论问答：{root}/forum
- 合集与读者书单：{root}/issues
- 作品：{root}/catalog
- 指南：{root}/guide
- 关于：{root}/about
- 机器可读站点说明：{root}/llms.txt

## 联系方式
- 站点政策：{root}/guide
- 隐私政策：{root}/privacy
"""
    return Response(
        content=body.encode("utf-8"),
        media_type="text/plain; charset=utf-8",
        headers={"Content-Type": "text/plain; charset=utf-8"},
    )


async def _published_sitemap_rows(db: AsyncSession) -> list[Any]:
    """Rows the sitemap needs: id + timestamps only, no full ORM records."""
    # 只取 id 与时间戳，避免为全量条目加载整条 ORM 记录（含摘要与标签）。
    tenant_id = (
        await db.execute(select(Tenant.id).where(Tenant.slug == settings.bootstrap_tenant_slug))
    ).scalar_one_or_none()
    rows: list[Any] = []
    if tenant_id is not None:
        rows = list(
            (
                await db.execute(
                    select(
                        Resource.id,
                        Resource.publish_at,
                        Resource.updated_at,
                        Resource.created_at,
                    )
                    .where(*public_conditions(), Resource.tenant_id == tenant_id)
                    .order_by(Resource.created_at.desc())
                    .limit(5000)
                )
            ).all()
        )
    return rows


async def _sitemap_field_rows(db: AsyncSession) -> list[tuple[str, str | None]]:
    """学科聚合页的 ``(slug, lastmod)``，只给真正有公开作品的学科。

    27 个学科里有一批是零作品的空页；把空页塞进 sitemap 只会给爬虫送薄页，
    所以这里以作品数为门槛，而不是以学科表为准。
    """
    tenant_id = (
        await db.execute(select(Tenant.id).where(Tenant.slug == settings.bootstrap_tenant_slug))
    ).scalar_one_or_none()
    if tenant_id is None:
        return []
    slugs = (
        await db.execute(
            select(Discipline.slug, Discipline.name).where(Discipline.tenant_id == tenant_id)
        )
    ).all()
    per_field = (
        await db.execute(
            select(Resource.discipline, func.max(Resource.publish_at), func.count())
            .where(*public_conditions())
            .group_by(Resource.discipline)
        )
    ).all()
    known: dict[str, tuple[Any, int]] = {
        name: (latest, count) for name, latest, count in per_field if name
    }
    rows: list[tuple[str, str | None]] = []
    for slug, name in slugs:
        hit = known.get(name)
        if not hit or hit[1] <= 0:
            continue
        latest = hit[0]
        rows.append((slug, latest.date().isoformat() if latest else None))
    return rows


async def _public_collection_count(db: AsyncSession, volume: str, issue: str) -> int:
    """公开作品的卷期计数；合集本身没有独立表，卷期是作品上的两个字段。"""
    tenant = (
        await db.execute(select(Tenant).where(Tenant.slug == settings.bootstrap_tenant_slug))
    ).scalar_one_or_none()
    if tenant is None:
        return 0
    count = (
        await db.execute(
            select(func.count())
            .select_from(Resource)
            .where(
                Resource.tenant_id == tenant.id,
                Resource.volume == volume,
                Resource.issue == issue,
                *public_conditions(),
            )
        )
    ).scalar()
    return int(count or 0)


async def _public_tag_count(db: AsyncSession, tag: str) -> int:
    """某个标签下的公开作品数；标签不是实体，只能按 JSON 数组整词匹配。"""
    tenant = (
        await db.execute(select(Tenant).where(Tenant.slug == settings.bootstrap_tenant_slug))
    ).scalar_one_or_none()
    if tenant is None or not tag:
        return 0
    # 按数组元素等值比较（同 catalog 的 tag 过滤）：LIKE 会误命中 "AIoT"，
    # 且 SQLite 把中文存成 \uXXXX，中文标签在文本匹配下永远查不到。
    if db.get_bind().dialect.name == "postgresql":
        _tags = func.jsonb_array_elements_text(Resource.tags).table_valued("value").render_derived()
    else:
        _tags = func.json_each(Resource.tags).table_valued("value")
    count = (
        await db.execute(
            select(func.count())
            .select_from(Resource)
            .where(
                Resource.tenant_id == tenant.id,
                select(1).select_from(_tags).where(_tags.c.value == tag).exists(),
                *public_conditions(),
            )
        )
    ).scalar()
    return int(count or 0)


async def _sitemap_tag_rows(db: AsyncSession, limit: int = 40) -> list[tuple[str, str | None]]:
    """标签页的 sitemap 行：按出现次数取前 limit 个。

    标签没有独立表，长尾标签一个作品就一个，收进 sitemap 只会摊薄抓取预算。
    """
    tenant = (
        await db.execute(select(Tenant).where(Tenant.slug == settings.bootstrap_tenant_slug))
    ).scalar_one_or_none()
    if tenant is None:
        return []
    # 不能在这里对 tags 做 GROUP BY：tags 是数组，Postgres 会要求按数组聚合，
    # 而我们要的是按元素计数。拉回 tags 与时间戳，在 Python 里累计；
    # 公开作品量在几千量级，这一步比 SQL 展开数组更简单也更好读。
    rows = await db.execute(
        select(
            Resource.tags,
            func.coalesce(Resource.updated_at, Resource.created_at),
        )
        .where(Resource.tenant_id == tenant.id, *public_conditions())
        .limit(5000)
    )
    counts: dict[str, int] = {}
    lastmods: dict[str, Any] = {}
    for tags, lastmod in rows.all():
        for tag in tags or []:
            tag = str(tag).strip()
            if not tag:
                continue
            counts[tag] = counts.get(tag, 0) + 1
            if lastmod is not None and (tag not in lastmods or lastmod > lastmods[tag]):
                lastmods[tag] = lastmod
    picked = sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))[:limit]
    return [
        (tag, lastmods[tag].date().isoformat() if tag in lastmods else None)
        for tag, _count in picked
    ]


async def _sitemap_collection_rows(db: AsyncSession) -> list[tuple[str, str, str | None]]:
    tenant = (
        await db.execute(select(Tenant).where(Tenant.slug == settings.bootstrap_tenant_slug))
    ).scalar_one_or_none()
    if tenant is None:
        return []
    rows = await db.execute(
        select(
            Resource.volume,
            Resource.issue,
            func.max(func.coalesce(Resource.updated_at, Resource.created_at)),
        )
        .where(
            Resource.tenant_id == tenant.id,
            Resource.volume.is_not(None),
            Resource.issue.is_not(None),
            Resource.volume != "",
            Resource.issue != "",
            *public_conditions(),
        )
        .group_by(Resource.volume, Resource.issue)
    )
    out: list[tuple[str, str, str | None]] = []
    for volume, issue, lastmod in rows.all():
        out.append(
            (
                str(volume),
                str(issue),
                lastmod.date().isoformat() if lastmod is not None else None,
            )
        )
    return out


async def _sitemap_book_rows(db: AsyncSession) -> list[tuple[str, str | None]]:
    """在线书库书目详情页。"""
    tenant_id = (
        await db.execute(select(Tenant.id).where(Tenant.slug == settings.bootstrap_tenant_slug))
    ).scalar_one_or_none()
    if tenant_id is None:
        return []
    rows = (
        await db.execute(
            select(OnlineBook.slug, OnlineBook.updated_at)
            .where(
                OnlineBook.tenant_id == tenant_id,
                OnlineBook.is_active.is_(True),
            )
            .order_by(OnlineBook.sort_order, OnlineBook.id)
        )
    ).all()
    return [
        (str(slug), updated_at.date().isoformat() if updated_at else None)
        for slug, updated_at in rows
    ]


async def _sitemap_toolbox_rows(db: AsyncSession) -> list[tuple[str, str | None]]:
    """工具库条目页：一条一个用途，都是站内自己写的，值得让搜索引擎知道。"""
    tenant_id = (
        await db.execute(select(Tenant.id).where(Tenant.slug == settings.bootstrap_tenant_slug))
    ).scalar_one_or_none()
    if tenant_id is None:
        return []
    rows = (
        await db.execute(
            select(ToolboxItem.slug, ToolboxItem.created_at)
            .where(
                ToolboxItem.tenant_id == tenant_id,
                ToolboxItem.is_active.is_(True),
            )
            .order_by(ToolboxItem.sort_order, ToolboxItem.id)
        )
    ).all()
    return [
        (str(slug), created_at.date().isoformat() if created_at else None)
        for slug, created_at in rows
    ]


async def _published_forum_sitemap_rows(db: AsyncSession, limit: int = 5000) -> list[Any]:
    """公开主题帖只取 id 与时间戳，避免为 sitemap 加载正文。"""
    tenant_id = (
        await db.execute(select(Tenant.id).where(Tenant.slug == settings.bootstrap_tenant_slug))
    ).scalar_one_or_none()
    if tenant_id is None:
        return []
    return list(
        (
            await db.execute(
                select(
                    ForumTopic.id,
                    ForumTopic.published_at,
                    ForumTopic.last_reply_at,
                    ForumTopic.created_at,
                )
                .where(
                    ForumTopic.tenant_id == tenant_id,
                    ForumTopic.deleted_at.is_(None),
                    _public_forum_clause(),
                )
                .order_by(ForumTopic.created_at.desc())
                .limit(limit)
            )
        ).all()
    )


@router.get("/sitemap.xml", response_class=Response, include_in_schema=False)
async def sitemap(request: Request, db: AsyncSession = Depends(get_db)) -> Response:
    if get_access_policy().auth_wall_enabled:
        return Response(
            status_code=404, content="Not Found", media_type="text/plain; charset=utf-8"
        )
    root = _root(request)
    cache_key = f"{root}|{settings.bootstrap_tenant_slug}"
    now = time.monotonic()
    cached = _sitemap_cache.get(cache_key)
    if cached is not None and now - cached[0] < _SITEMAP_TTL_SECONDS:
        return Response(content=cached[1], media_type="application/xml")
    urls: list[tuple[str, str, str, str | None]] = [
        (f"{root}/", "weekly", "1.0", None),
        (f"{root}/catalog", "daily", "0.9", None),
        (f"{root}/tags", "daily", "0.7", None),
        (f"{root}/issues", "weekly", "0.7", None),
        (f"{root}/forum", "daily", "0.8", None),
        (f"{root}/thoughts", "daily", "0.6", None),
        (f"{root}/toolbox", "weekly", "0.7", None),
        (f"{root}/books", "weekly", "0.7", None),
        (f"{root}/practice/", "weekly", "0.6", None),
        (f"{root}/clients", "monthly", "0.6", None),
        (f"{root}/explore", "daily", "0.6", None),
        (f"{root}/guide", "monthly", "0.6", None),
        (f"{root}/about", "monthly", "0.6", None),
        (f"{root}/accessibility", "yearly", "0.3", None),
        (f"{root}/privacy", "yearly", "0.3", None),
    ]
    for volume, issue, lastmod in await _sitemap_collection_rows(db):
        urls.append((f"{root}/collections/{volume}/{issue}", "weekly", "0.5", lastmod))
    for tag, lastmod in await _sitemap_tag_rows(db):
        urls.append((f"{root}/tags/{quote(tag, safe='')}", "weekly", "0.5", lastmod))
    for slug, lastmod in await _sitemap_toolbox_rows(db):
        urls.append((f"{root}/toolbox/{quote(slug, safe='')}", "monthly", "0.5", lastmod))
    for slug, lastmod in await _sitemap_book_rows(db):
        urls.append((f"{root}/books/{quote(slug, safe='')}", "monthly", "0.6", lastmod))
    rows = await _published_sitemap_rows(db)
    for rid, publish_at, updated_at, created_at in rows:
        lastmod = publish_at or updated_at or created_at
        urls.append(
            (
                f"{root}/catalog/{rid}",
                "monthly",
                "0.7",
                lastmod.date().isoformat() if lastmod else None,
            )
        )
    for tid, published_at, last_reply_at, created_at in await _published_forum_sitemap_rows(db):
        lastmod = last_reply_at or published_at or created_at
        urls.append(
            (
                f"{root}/forum/{tid}",
                "daily",
                "0.6",
                lastmod.date().isoformat() if lastmod else None,
            )
        )

    for slug, lastmod in await _sitemap_field_rows(db):
        urls.append((f"{root}/fields/{slug}", "weekly", "0.6", lastmod))

    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ]
    for loc, changefreq, priority, last_modified in urls:
        lines.append(
            "  <url>"
            f"<loc>{html.escape(loc)}</loc>"
            + (f"<lastmod>{html.escape(str(last_modified))}</lastmod>" if last_modified else "")
            + f"<changefreq>{changefreq}</changefreq>"
            f"<priority>{priority}</priority>"
            "</url>"
        )
    lines.append("</urlset>")
    body = "\n".join(lines)
    _sitemap_cache[cache_key] = (now, body)
    return Response(content=body, media_type="application/xml")


@router.get("/llms.txt", response_class=Response, include_in_schema=False)
async def llms_txt(request: Request, db: AsyncSession = Depends(get_db)) -> Response:
    """Machine-readable guide for LLM crawlers and answer engines."""
    if get_access_policy().auth_wall_enabled:
        return Response(
            status_code=404, content="Not Found", media_type="text/plain; charset=utf-8"
        )
    root = _root(request)
    rows = await _published_resources(db, limit=200)
    lines = [
        f"# {NAME_ZH} · {NAME_EN}",
        "",
        f"> {DEFAULT_DESCRIPTION}",
        "> 公开内容可读；管理端与个人数据需要授权。这里不做学术评价。",
        "",
        "## 核心入口",
        f"- [首页]({root}/)",
        f"- [讨论问答]({root}/forum)",
        f"- [只看问答]({root}/forum?kind=question)",
        f"- [合集与读者书单]({root}/issues)",
        f"- [作品]({root}/catalog)",
        f"- [书库]({root}/books)：整本放进来，坐下来读完；首册《永乐大典 · 数字重刊》已入藏",
        f"- [工具库]({root}/toolbox)：查文献、论文与科研、AI、办公文档、刷题、数据与免费资源，每条写明代价",
        f"- [Rubbish 刷题 · 助手专项]({root}/practice/)：32 个题库、641 道题随站预置；可导入题库，也可自带模型现场出题与批改",
        f"- [下载与接入]({root}/clients)：网页、Windows、Android、CLI 与 MCP 五个入口",
        f"- [指南]({root}/guide)",
        f"- [MCP 工具目录]({root}/clients?tab=mcp)：47 个工具，每个都带可复制的 JSON-RPC 请求与返回示例；11 个公开只读工具可直接在页面用 Token 试跑",
        f"- [关于]({root}/about)",
        f"- [隐私政策]({root}/privacy)",
        f"- [RSS]({root}/rss.xml)",
        f"- [Sitemap]({root}/sitemap.xml)",
        "",
        "## 最新公开内容",
    ]
    for r in rows[:50]:
        abstract = " ".join((r.abstract or "").split())[:180]
        line = f"- [{r.title}]({root}/catalog/{r.id})"
        if r.authors:
            line += f" — {', '.join(str(a) for a in r.authors)}"
        if abstract:
            line += f"：{abstract}"
        lines.append(line)
    lines.extend(
        [
            "",
            "## 抓取边界",
            "- 只抓公开页面；/admin、/me、/notifications 禁止。",
            f"- 写作与论坛可在用户授权后通过 MCP 调用；能力与作用域见 {root}/clients?tab=mcp，写操作必须由用户确认。",
            f"- Sitemap: {root}/sitemap.xml",
            "",
        ]
    )
    return Response(
        content="\n".join(lines).encode("utf-8"),
        media_type="text/plain; charset=utf-8",
        headers={"Content-Type": "text/plain; charset=utf-8"},
    )


@router.get("/feed.xml", response_class=Response, include_in_schema=False)
@router.get("/rss.xml", response_class=Response, include_in_schema=False)
async def rss_feed(request: Request, db: AsyncSession = Depends(get_db)) -> Response:
    """RSS 2.0 feed of the latest published archive records."""
    if get_access_policy().auth_wall_enabled:
        return Response(
            status_code=404, content="Not Found", media_type="text/plain; charset=utf-8"
        )
    from email.utils import format_datetime

    root = _root(request)
    site = html.escape(settings.site_name)
    rows = await _published_resources(db, limit=50)
    items: list[str] = []
    for r in rows:
        link = f"{root}/catalog/{r.id}"
        summary = html.escape((r.abstract or "")[:500])
        pub_line = f"<pubDate>{format_datetime(r.created_at)}</pubDate>" if r.created_at else ""
        items.append(
            "<item>"
            f"<title>{html.escape(r.title)}</title>"
            f"<link>{html.escape(link)}</link>"
            f'<guid isPermaLink="true">{html.escape(link)}</guid>'
            f"<description>{summary}</description>"
            f"<author>{html.escape(', '.join(r.authors or []))}</author>"
            f"<category>{html.escape(r.discipline or '')}</category>"
            f"{pub_line}"
            "</item>"
        )
    latest = rows[0].created_at if rows else None
    body = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>'
        f"<title>{site}</title>"
        f"<link>{html.escape(root)}</link>"
        f"<description>{site} · 学术与知识社区 · 最新公开内容</description>"
        "<language>zh-cn</language>"
        f'<atom:link href="{html.escape(root)}/rss.xml" rel="self" type="application/rss+xml"/>'
        + (f"<lastBuildDate>{format_datetime(latest)}</lastBuildDate>" if latest else "")
        + "".join(items)
        + "</channel></rss>"
    )
    return Response(
        content=body.encode("utf-8"),
        media_type="application/rss+xml; charset=utf-8",
        headers={"Content-Type": "application/rss+xml; charset=utf-8"},
    )


@router.get("/feed.atom", response_class=Response, include_in_schema=False)
@router.get("/atom.xml", response_class=Response, include_in_schema=False)
async def atom_feed(request: Request, db: AsyncSession = Depends(get_db)) -> Response:
    """Atom 1.0 feed of the latest published records; mirrors the RSS source."""
    if get_access_policy().auth_wall_enabled:
        return Response(
            status_code=404, content="Not Found", media_type="text/plain; charset=utf-8"
        )
    root = _root(request)
    site = html.escape(settings.site_name)
    rows = await _published_resources(db, limit=50)
    entries: list[str] = []
    for r in rows:
        link = f"{root}/catalog/{r.id}"
        updated = f"<updated>{r.created_at.isoformat()}</updated>" if r.created_at else ""
        entries.append(
            "<entry>"
            f"<title>{html.escape(r.title)}</title>"
            f"<id>{html.escape(link)}</id>"
            f'<link rel="alternate" href="{html.escape(link)}"/>'
            f"<summary>{html.escape((r.abstract or '')[:500])}</summary>"
            f"<author><name>{html.escape(', '.join(r.authors or []))}</name></author>"
            f'<category term="{html.escape(r.discipline or "")}"/>'
            f"{updated}"
            "</entry>"
        )
    latest = rows[0].created_at.isoformat() if rows else ""
    body = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<feed xmlns="http://www.w3.org/2005/Atom">'
        f"<title>{site}</title>"
        f"<id>{html.escape(root)}/feed.atom</id>"
        f'<link rel="self" href="{html.escape(root)}/feed.atom"/>'
        f'<link rel="alternate" href="{html.escape(root)}/"/>'
        f"<updated>{latest}</updated>" + "".join(entries) + "</feed>"
    )
    return Response(
        content=body.encode("utf-8"),
        media_type="application/atom+xml; charset=utf-8",
        headers={"Content-Type": "application/atom+xml; charset=utf-8"},
    )


def _meta_tags(
    title: str,
    description: str,
    canonical: str,
    extra: str = "",
    *,
    root: str,
    og_type: str = "website",
    english: bool = False,
) -> str:
    t = html.escape(title, quote=True)
    d = html.escape(description, quote=True)
    c = html.escape(canonical, quote=True)
    image = html.escape(
        f"{root.rstrip('/')}/brand/{'sec6-og-en.png' if english else 'sec6-og-zh.png'}", quote=True
    )
    return (
        f'<meta name="description" content="{d}" />\n'
        f'<link rel="canonical" href="{c}" />\n'
        f'<link rel="alternate" type="application/rss+xml" title="{SITE_NAME} RSS" href="{root.rstrip("/")}/rss.xml" />\n'
        f'<link rel="alternate" type="application/atom+xml" title="{SITE_NAME} Atom" href="{root.rstrip("/")}/feed.atom" />\n'
        f'<meta property="og:type" content="{og_type}" />\n'
        f'<meta property="og:locale" content="{"en_US" if english else "zh_CN"}" />\n'
        f'<meta property="og:locale:alternate" content="{"zh_CN" if english else "en_US"}" />\n'
        f'<meta property="og:site_name" content="{NAME_EN if english else NAME_ZH}" />\n'
        f'<meta property="og:title" content="{t}" />\n'
        f'<meta property="og:description" content="{d}" />\n'
        # Some sites read a shared page again at og:url, so the English preview names its own address there.
        f'<meta property="og:url" content="{c}{"?lang=en" if english else ""}" />\n'
        f'<meta property="og:image" content="{image}" />\n'
        '<meta property="og:image:width" content="1200" />\n'
        '<meta property="og:image:height" content="630" />\n'
        '<meta name="twitter:card" content="summary_large_image" />\n'
        f'<meta name="twitter:title" content="{t}" />\n'
        f'<meta name="twitter:description" content="{d}" />\n'
        f'<meta name="twitter:image" content="{image}" />\n'
        f"{extra}"
    )


_SHELL_SEO_META = re.compile(
    r'\s*<meta\s+(?:name|property)="(?:description|og:[^"]+|twitter:[^"]+)"[^>]*?/?>',
    re.IGNORECASE | re.DOTALL,
)


def _strip_shell_seo_meta(value: str) -> str:
    """Drop fallback homepage SEO tags before injecting the per-route block."""
    return _SHELL_SEO_META.sub("", value)


def _record_date(r: Resource) -> str:
    """Use the real publish date when present; fall back to the year."""
    if r.publish_at is not None:
        return r.publish_at.date().isoformat()
    return str(int(r.year))


async def _head_topic(db: AsyncSession, topic_id: int) -> ForumTopic | None:
    tenant = (
        await db.execute(select(Tenant).where(Tenant.slug == settings.bootstrap_tenant_slug))
    ).scalar_one_or_none()
    if tenant is None:
        return None
    return (
        await db.execute(
            select(ForumTopic).where(
                ForumTopic.id == topic_id,
                ForumTopic.tenant_id == tenant.id,
                ForumTopic.deleted_at.is_(None),
                _public_forum_clause(),
            )
        )
    ).scalar_one_or_none()


async def _head_user(db: AsyncSession, username: str) -> User | None:
    tenant = (
        await db.execute(select(Tenant).where(Tenant.slug == settings.bootstrap_tenant_slug))
    ).scalar_one_or_none()
    if tenant is None:
        return None
    return (
        await db.execute(
            select(User).where(
                User.tenant_id == tenant.id,
                User.username == username,
                User.deleted_at.is_(None),
                User.is_active.is_(True),
                User.profile_visibility == "public",
            )
        )
    ).scalar_one_or_none()


_BOOT_SPLASH_CSS = (
    "<style>"
    "#boot-splash{position:fixed;inset:0;width:100vw;height:100vh;z-index:88;background:#0b0b0c;color:#f5f5f5;"
    "display:flex;align-items:center;padding:0 24px;transition:opacity .22s ease}"
    "#boot-splash.boot-out{opacity:0}"
    "#boot-splash .boot-in{width:100%;max-width:30rem;margin:0 auto}"
    "#boot-splash .boot-brand{font:600 12px/1 system-ui,-apple-system,sans-serif;"
    "letter-spacing:.06em;color:rgba(245,245,245,.58);margin:0 0 16px}"
    "#boot-splash .boot-title{font:680 28px/1.2 Georgia,'Songti SC','Noto Serif SC',serif;"
    "margin:0 0 10px;letter-spacing:-.01em}"
    "#boot-splash .boot-title.boot-sm{font-size:22px;margin:0 0 14px}"
    "html:lang(en) #boot-splash [lang^=zh],html:not(:lang(en)) #boot-splash [lang=en]{display:none}"
    "#boot-splash .boot-deck{font:14px/1.6 system-ui,-apple-system,sans-serif;"
    "color:rgba(245,245,245,.72);margin:0 0 20px;max-width:26rem}"
    "#boot-splash .boot-bars{display:grid;gap:9px;max-width:19rem;margin-top:18px}"
    "#boot-splash .boot-bars i{display:block;height:9px;border-radius:3px;"
    "background:rgba(245,245,245,.15);animation:boot-ph 1.5s ease-in-out infinite}"
    "#boot-splash .boot-bars i:nth-child(2){width:82%;animation-delay:.12s}"
    "#boot-splash .boot-bars i:nth-child(3){width:64%;animation-delay:.24s}"
    "@keyframes boot-ph{0%,100%{opacity:.45}50%{opacity:.9}}"
    "@media (prefers-reduced-motion:reduce){#boot-splash .boot-bars i{animation:none}}"
    "</style>"
)


_SPLASH_LABELS: dict[str, tuple[str, str]] = {
    "catalog": ("作品目录", "一篇作品"),
    "forum": ("讨论问答", "一个主题帖"),
    "thoughts": ("想法", "一条想法"),
    "search": ("在站里找", "在站里找"),
    "explore": ("发现", "发现"),
    "collections": ("合集", "合集"),
    "fields": ("学科", "一个学科"),
    "series": ("系列", "一个系列"),
    "u": ("作者主页", "作者主页"),
    "me": ("我的", "我的"),
    "messages": ("消息", "通知与私信"),
    "login": ("登录", "登录"),
    "toolbox": ("工具库", "工具库"),
    "books": ("书库", "一本书"),
}


def _splash_label(path: str) -> str:
    """给内页首屏外壳一句"这是哪"。

    等待期只有站名和三条占位条，用户不知道自己点进了哪里。详情页
    （``/catalog/327``）用单数说法，列表页用复数说法。
    """
    parts = [part for part in path.strip("/").split("/") if part]
    if not parts or parts[0] not in _SPLASH_LABELS:
        return ""
    listing, detail = _SPLASH_LABELS[parts[0]]
    return detail if len(parts) > 1 else listing


def _boot_splash(*, home: bool, path: str = "") -> str:
    """静态首屏外壳，直接写进 SSR 的 HTML。

    SPA 在 JS 下载并执行前，body 里只有一个空的 ``#root``：实测 0.5–1.6 秒的
    白屏窗口，且这段时间浏览器连品牌都没有。这里把首页主视觉做成纯 HTML/CSS
    （不依赖任何 js/css 文件），前端挂载完成后淡出移除（见 main.tsx）。
    """
    # The visitor's saved language is only known in the browser, so both names are sent. theme-bootstrap.js sets
    # <html lang> before the first paint, and the style above shows the one that matches.
    kind = "boot-title" if home else "boot-brand"
    names = (
        f'<p class="{kind}" lang="zh-CN" data-i18n-skip>{html.escape(NAME_ZH)}</p>'
        f'<p class="{kind}" lang="en" data-i18n-skip>{html.escape(NAME_EN)}</p>'
    )
    label = "" if home else _splash_label(path)
    title = (
        f'<p class="boot-title boot-sm" lang="zh-CN" data-i18n-skip>{label}</p>' if label else ""
    )
    return (
        _BOOT_SPLASH_CSS + '<div id="boot-splash" aria-hidden="true">'
        '<div class="boot-in">'
        + names
        + title
        + '<div class="boot-bars"><i></i><i></i><i></i></div>'
        "</div></div>"
    )


_SUFFIX_EN = (
    (f" — 问题 · {NAME_ZH}", f" — Question · {NAME_EN}"),
    (f" — 讨论问答 · {NAME_ZH}", f" — Discussion · {NAME_EN}"),
    (f" · 工具库 — {NAME_ZH}", f" · Toolbox — {NAME_EN}"),
    (f" · 书库 — {NAME_ZH}", f" · Books — {NAME_EN}"),
    (f" · 个人主页 — {NAME_ZH}", f" · Profile — {NAME_EN}"),
    (f" — {NAME_ZH}", f" — {NAME_EN}"),
)


def _english_shell(index_html: str, root: str) -> str:
    """The site's own preview in English, for a shared link while the reading wall is on. It names no page."""
    title, description = PAGE_META_EN[""]
    out = re.sub(
        r"<title>.*?</title>",
        lambda _: f"<title>{html.escape(title)}</title>",
        _strip_shell_seo_meta(index_html),
        count=1,
        flags=re.DOTALL,
    )
    block = _meta_tags(title, description, f"{root}/", root=root, english=True)
    return out.replace("</head>", f"    {block}\n  </head>", 1)


async def build_index_html(
    index_html: str,
    full_path: str,
    request: Request,
    db: AsyncSession,
    *,
    not_found: bool = False,
) -> tuple[str, str]:
    """Return ``(html, status)`` for a SPA route.

    ``not_found`` is for a path that is not a route at all (a typo, an old link):
    the shell is still served so the browser shows the site's own 404 page, but
    the metadata must say so instead of advertising the generic homepage copy.
    """
    # A link copied in the English interface carries ?lang=en, which the frontend already reads. Its preview then
    # uses the English name, words and picture. The page's own canonical address stays the same.
    english = getattr(request, "query_params", {}).get("lang") == "en"
    if get_access_policy().auth_wall_enabled:
        # The SPA shell itself is public, but per-route title/description/JSON-LD
        # would leak article metadata to anonymous crawlers. Let the frontend
        # redirect visitors to the cover; serve only the generic shell here.
        return (_english_shell(index_html, _root(request)) if english else index_html), "200"
    root = _root(request)
    path = full_path.strip("/")
    title, description = PAGE_META.get(path, (SITE_TITLE, DEFAULT_DESCRIPTION))
    extra = ""
    status = "200"
    og_type = "website"

    if path.startswith("catalog/") and not path.split("/", 1)[1].isdigit():
        title = f"未找到这条记录 — {SITE_NAME}"
        description = DEFAULT_DESCRIPTION
        extra = '<meta name="robots" content="noindex" />\n'
        status = "404"

    if path.startswith("catalog/") and path.split("/", 1)[1].isdigit():
        tenant = (
            await db.execute(select(Tenant).where(Tenant.slug == settings.bootstrap_tenant_slug))
        ).scalar_one_or_none()
        resource: Resource | None = None
        if tenant is not None:
            resource = (
                await db.execute(
                    select(Resource).where(
                        Resource.id == int(path.split("/", 1)[1]),
                        Resource.tenant_id == tenant.id,
                        *public_conditions(),
                    )
                )
            ).scalar_one_or_none()
        if resource is None:
            # Unpublished or absent: do not leak existence.
            title = f"未找到这条记录 — {SITE_NAME}"
            description = DEFAULT_DESCRIPTION
            extra = '<meta name="robots" content="noindex" />\n'
            status = "404"
        else:
            title = f"{resource.title} — {SITE_NAME}"
            description = _excerpt(resource.abstract or DEFAULT_DESCRIPTION, 200)
            og_type = "article"
            updated_at = resource.updated_at or resource.created_at or resource.publish_at
            published = _record_date(resource)
            payload: dict[str, Any] = {
                "@context": "https://schema.org",
                "@type": "Article",
                "headline": resource.title,
                "description": _excerpt(resource.abstract or "", 300),
                "author": [{"@type": "Person", "name": str(a)} for a in resource.authors or []],
                "datePublished": published,
                "dateModified": (updated_at.date().isoformat() if updated_at else published),
                "abstract": (resource.abstract or "")[:2000],
                "articleSection": resource.discipline or "内容",
                "url": f"{root}/catalog/{resource.id}",
                "mainEntityOfPage": {"@type": "WebPage", "@id": f"{root}/catalog/{resource.id}"},
                "isPartOf": {"@id": f"{root}/#website"},
                "publisher": {"@id": f"{root}/#organization"},
                "isAccessibleForFree": True,
                "inLanguage": resource.language or "zh",
                "image": f"{root}/brand/sec6-og-zh.png",
            }
            if resource.keywords:
                payload["keywords"] = ", ".join(str(k) for k in resource.keywords)
            extra = (
                f'<meta property="article:published_time" content="{html.escape(published, quote=True)}" />'
                f'<meta property="article:modified_time" content="{html.escape(payload["dateModified"], quote=True)}" />'
                f'<meta property="article:section" content="{html.escape(resource.discipline or "内容", quote=True)}" />\n'
            )
            breadcrumb = {
                "@context": "https://schema.org",
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "首页", "item": f"{root}/"},
                    {
                        "@type": "ListItem",
                        "position": 2,
                        "name": "内容",
                        "item": f"{root}/catalog",
                    },
                    {
                        "@type": "ListItem",
                        "position": 3,
                        "name": resource.title,
                        "item": f"{root}/catalog/{resource.id}",
                    },
                ],
            }
            json_ld = json.dumps(payload, ensure_ascii=False).replace("</", "<\\/")
            crumb_ld = json.dumps(breadcrumb, ensure_ascii=False).replace("</", "<\\/")
            extra += (
                f'\n<script type="application/ld+json">{json_ld}</script>'
                f'\n<script type="application/ld+json">{crumb_ld}</script>'
            )

    if path.startswith("collections/"):
        parts = path.split("/")
        if len(parts) != 3 or not parts[1] or not parts[2]:
            title = f"未找到这一期 — {SITE_NAME}"
            description = DEFAULT_DESCRIPTION
            extra = '<meta name="robots" content="noindex" />\n'
            status = "404"
        else:
            count = await _public_collection_count(db, parts[1], parts[2])
            if count == 0:
                # 空卷期与错地址一律 404：不告诉外面这里"本来可能有内容"。
                title = f"未找到这一期 — {SITE_NAME}"
                description = DEFAULT_DESCRIPTION
                extra = '<meta name="robots" content="noindex" />\n'
                status = "404"
            else:
                title = f"卷 {parts[1]} · 第 {parts[2]} 期 — {SITE_NAME}"
                description = (
                    f"卷 {parts[1]} 第 {parts[2]} 期：{count} 篇公开作品放在一起，顺着读即可。"
                )
                extra = (
                    '<meta property="article:section" content="合集" />\n'
                    '<meta name="robots" content="index,follow,max-image-preview:large" />\n'
                )

    if path.startswith("tags/"):
        raw = unquote(path.split("/", 1)[1])
        tag = raw.strip().strip("/")
        if not tag or "/" in tag:
            title = f"未找到这个标签 — {SITE_NAME}"
            description = DEFAULT_DESCRIPTION
            extra = '<meta name="robots" content="noindex" />\n'
            status = "404"
        else:
            count = await _public_tag_count(db, tag)
            if count == 0:
                # 零作品的标签页不收录：它和错地址没有区别。
                title = f"未找到这个标签 — {SITE_NAME}"
                description = DEFAULT_DESCRIPTION
                extra = '<meta name="robots" content="noindex" />\n'
                status = "404"
            else:
                title = f"标签：{tag} — {SITE_NAME}"
                description = (
                    f"{tag}：{count} 篇公开作品，从具体的词进去，看同一件事被不同人怎么写。"
                )
                extra = (
                    f'<meta property="article:tag" content="{html.escape(tag)}" />\n'
                    '<meta name="robots" content="index,follow,max-image-preview:large" />\n'
                )

    # The assistant is a page of its own, not a row in the tool list, so its address is not a missing tool.
    if path.startswith("toolbox/") and path != "toolbox/academic":
        slug = unquote(path.split("/", 1)[1]).strip("/")
        item = None
        tenant = (
            await db.execute(select(Tenant).where(Tenant.slug == settings.bootstrap_tenant_slug))
        ).scalar_one_or_none()
        if slug and "/" not in slug and tenant is not None:
            item = (
                await db.execute(
                    select(ToolboxItem.name, ToolboxItem.summary, ToolboxItem.caveat).where(
                        ToolboxItem.tenant_id == tenant.id,
                        ToolboxItem.slug == slug,
                        ToolboxItem.is_active.is_(True),
                    )
                )
            ).first()
        if item is None:
            # 下架的工具不再对外承认：和错地址一样处理。
            title = f"未找到这个工具 — {SITE_NAME}"
            description = DEFAULT_DESCRIPTION
            extra = '<meta name="robots" content="noindex" />\n'
            status = "404"
        else:
            title = f"{item.name} · 工具库 — {SITE_NAME}"
            description = f"{item.summary} 代价：{item.caveat}"
            extra = '<meta name="robots" content="index,follow,max-image-preview:large" />\n'

    if path.startswith("books/"):
        slug = unquote(path.split("/", 1)[1]).strip("/")
        book = None
        tenant = (
            await db.execute(select(Tenant).where(Tenant.slug == settings.bootstrap_tenant_slug))
        ).scalar_one_or_none()
        if slug and "/" not in slug and tenant is not None:
            book = (
                await db.execute(
                    select(OnlineBook.title, OnlineBook.subtitle, OnlineBook.summary).where(
                        OnlineBook.tenant_id == tenant.id,
                        OnlineBook.slug == slug,
                        OnlineBook.is_active.is_(True),
                    )
                )
            ).first()
        if book is None:
            title = f"未找到这本书 — {SITE_NAME}"
            description = DEFAULT_DESCRIPTION
            extra = '<meta name="robots" content="noindex" />\n'
            status = "404"
        else:
            display = f"{book.title} · {book.subtitle}" if book.subtitle else book.title
            title = f"{display} · 书库 — {SITE_NAME}"
            description = _excerpt(book.summary or DEFAULT_DESCRIPTION, 200)
            extra = '<meta property="article:section" content="书库" />\n<meta name="robots" content="index,follow,max-image-preview:large" />\n'

    if path.startswith("issues/"):
        # 合集详情走 /collections/<volume>/<issue>；/issues/<x> 不是路由，
        # 之前落到通用标题 + index，等于把拼错地址当列表页收录。
        title = f"未找到这个合集 — {SITE_NAME}"
        description = DEFAULT_DESCRIPTION
        extra = '<meta name="robots" content="noindex" />\n'
        status = "404"

    if path.startswith("fields/"):
        # 学科页是内容的天然聚合入口，但之前 27 个页面共用首页的 title 与
        # description，在搜索结果里几乎无法区分。这里按 slug 取学科名，并统计
        # 公开作品数：零作品的学科页保留可读的空态，但不让爬虫把它当内容页收录。
        slug = path.split("/", 1)[1]
        discipline = None
        tenant = (
            await db.execute(select(Tenant).where(Tenant.slug == settings.bootstrap_tenant_slug))
        ).scalar_one_or_none()
        if slug and "/" not in slug and tenant is not None:
            discipline = (
                await db.execute(
                    select(Discipline).where(
                        Discipline.slug == slug,
                        Discipline.tenant_id == tenant.id,
                    )
                )
            ).scalar_one_or_none()
        if discipline is None:
            title = f"未找到这个方向 — {SITE_NAME}"
            description = DEFAULT_DESCRIPTION
            extra = '<meta name="robots" content="noindex" />\n'
            status = "404"
        else:
            assert tenant is not None
            count = (
                await db.execute(
                    select(func.count())
                    .select_from(Resource)
                    .where(
                        Resource.discipline == discipline.name,
                        Resource.tenant_id == tenant.id,
                        *public_conditions(),
                    )
                )
            ).scalar() or 0
            title = f"{discipline.name} · 这个方向 — {SITE_NAME}"
            description = _excerpt(discipline.description or "", 160) or (
                f"{discipline.name} 方向下的公开长文与讨论，共 {count} 篇。"
            )
            if count == 0:
                extra = '<meta name="robots" content="noindex, follow" />\n'

    if path.startswith("forum/"):
        topic_part = path.split("/", 1)[1]
        if not topic_part.isdigit() or "/" in topic_part:
            title = f"未找到这个主题 — {SITE_NAME}"
            description = DEFAULT_DESCRIPTION
            extra = '<meta name="robots" content="noindex" />\n'
            status = "404"
        else:
            topic = await _head_topic(db, int(topic_part))
            if topic is None:
                title = f"未找到这个主题 — {SITE_NAME}"
                description = DEFAULT_DESCRIPTION
                extra = '<meta name="robots" content="noindex" />\n'
                status = "404"
            else:
                author = (
                    await db.execute(select(User).where(User.id == topic.author_id))
                ).scalar_one_or_none()
                author_name = (
                    (author.display_name or author.username)
                    if author is not None
                    else ("匿名读者" if topic.author_id is None else f"{NAME_ZH}用户")
                )
                published_dt = topic.published_at or topic.created_at
                modified_dt = topic.last_reply_at or topic.published_at or topic.created_at
                published = published_dt.date().isoformat()
                modified = modified_dt.date().isoformat()
                is_question = getattr(topic, "kind", "discussion") == "question"
                title = (
                    f"{topic.title} — 问题 · {SITE_NAME}"
                    if is_question
                    else f"{topic.title} — 讨论问答 · {SITE_NAME}"
                )
                description = _excerpt(topic.body, 200) or (
                    f"{author_name} 在{NAME_ZH}提出的问题，等待社区回答。"
                    if is_question
                    else f"{author_name} 在{NAME_ZH}讨论问答发起的一则讨论。"
                )
                og_type = "article"
                if is_question:
                    # QAPage is the rich-result shape for a question with answers.
                    # Keep DiscussionForumPosting for legacy discussion topics.
                    answer = (
                        await db.execute(
                            select(ForumReply)
                            .where(
                                ForumReply.id == topic.accepted_reply_id,
                                ForumReply.topic_id == topic.id,
                                ForumReply.deleted_at.is_(None),
                            )
                            .limit(1)
                        )
                    ).scalar_one_or_none()
                    if answer is None:
                        answer = (
                            await db.execute(
                                select(ForumReply)
                                .where(
                                    ForumReply.topic_id == topic.id,
                                    ForumReply.parent_id.is_(None),
                                    ForumReply.deleted_at.is_(None),
                                )
                                .order_by(ForumReply.created_at.asc())
                                .limit(1)
                            )
                        ).scalar_one_or_none()
                    question_entity = {
                        "@type": "Question",
                        "name": topic.title,
                        "text": _excerpt(topic.body, 2000),
                        "answerCount": topic.answer_count,
                        "dateCreated": published,
                        "author": {"@type": "Person", "name": author_name},
                        "url": f"{root}/forum/{topic.id}",
                    }
                    if answer is not None:
                        answer_entity = {
                            "@type": "Answer",
                            "text": _excerpt(answer.body, 2000),
                            "dateCreated": (answer.created_at or published_dt).date().isoformat(),
                            "url": f"{root}/forum/{topic.id}#reply-{answer.id}",
                        }
                        if topic.accepted_reply_id == answer.id:
                            question_entity["acceptedAnswer"] = answer_entity
                        else:
                            question_entity["suggestedAnswer"] = [answer_entity]
                    payload = {
                        "@context": "https://schema.org",
                        "@type": "QAPage",
                        "mainEntity": question_entity,
                        "url": f"{root}/forum/{topic.id}",
                        "isPartOf": {"@id": f"{root}/#website"},
                        "publisher": {"@id": f"{root}/#organization"},
                        "inLanguage": "zh-CN",
                        "image": f"{root}/brand/sec6-og-zh.png",
                    }
                else:
                    payload = {
                        "@context": "https://schema.org",
                        "@type": "DiscussionForumPosting",
                        "headline": topic.title,
                        "text": _excerpt(topic.body, 2000),
                        "datePublished": published,
                        "dateModified": modified,
                        "author": {"@type": "Person", "name": author_name},
                        "commentCount": topic.reply_count,
                        "url": f"{root}/forum/{topic.id}",
                        "mainEntityOfPage": {
                            "@type": "WebPage",
                            "@id": f"{root}/forum/{topic.id}",
                        },
                        "isPartOf": {"@id": f"{root}/#website"},
                        "publisher": {"@id": f"{root}/#organization"},
                        "isAccessibleForFree": True,
                        "inLanguage": "zh-CN",
                        "image": f"{root}/brand/sec6-og-zh.png",
                    }
                if topic.view_count:
                    payload["interactionStatistic"] = {
                        "@type": "InteractionCounter",
                        "interactionType": "https://schema.org/ViewAction",
                        "userInteractionCount": topic.view_count,
                    }
                breadcrumb = {
                    "@context": "https://schema.org",
                    "@type": "BreadcrumbList",
                    "itemListElement": [
                        {"@type": "ListItem", "position": 1, "name": "首页", "item": f"{root}/"},
                        {
                            "@type": "ListItem",
                            "position": 2,
                            "name": "讨论问答",
                            "item": f"{root}/forum",
                        },
                        {
                            "@type": "ListItem",
                            "position": 3,
                            "name": topic.title,
                            "item": f"{root}/forum/{topic.id}",
                        },
                    ],
                }
                json_ld = json.dumps(payload, ensure_ascii=False).replace("</", "<\\/")
                crumb_ld = json.dumps(breadcrumb, ensure_ascii=False).replace("</", "<\\/")
                extra = (
                    f'<meta property="article:published_time" content="{html.escape(published, quote=True)}" />'
                    f'<meta property="article:modified_time" content="{html.escape(modified, quote=True)}" />'
                    '<meta property="article:section" content="讨论问答" />\n'
                    f'\n<script type="application/ld+json">{json_ld}</script>'
                    f'\n<script type="application/ld+json">{crumb_ld}</script>'
                )

    if path.startswith("u/"):
        username = path.split("/", 1)[1]
        if not username or "/" in username:
            user = None
        else:
            user = await _head_user(db, username)
        if user is None:
            title = f"未找到这位作者 — {SITE_NAME}"
            description = DEFAULT_DESCRIPTION
            extra = '<meta name="robots" content="noindex" />\n'
            status = "404"
        else:
            public_name = user.display_name or user.username
            title = f"{public_name} · 个人主页 — {SITE_NAME}"
            description = (
                _excerpt(
                    user.bio,
                    160,
                )
                or f"{public_name} 在{NAME_ZH}的公开主页：作品、主题讨论与近况。"
            )
            og_type = "profile"
            person: dict[str, Any] = {
                "@type": "Person",
                "name": public_name,
                "alternateName": user.username,
                "url": f"{root}/u/{user.username}",
            }
            if user.bio:
                person["description"] = _excerpt(user.bio, 300)
            same_as = [
                link
                for link in (user.website, user.google_scholar)
                if link and link.startswith(("https://", "http://"))
            ]
            if same_as:
                person["sameAs"] = same_as
            payload = {
                "@context": "https://schema.org",
                "@type": "ProfilePage",
                "url": f"{root}/u/{user.username}",
                "mainEntity": person,
                "isPartOf": {"@id": f"{root}/#website"},
                "inLanguage": "zh-CN",
            }
            breadcrumb = {
                "@context": "https://schema.org",
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "首页", "item": f"{root}/"},
                    {
                        "@type": "ListItem",
                        "position": 2,
                        "name": public_name,
                        "item": f"{root}/u/{user.username}",
                    },
                ],
            }
            json_ld = json.dumps(payload, ensure_ascii=False).replace("</", "<\\/")
            crumb_ld = json.dumps(breadcrumb, ensure_ascii=False).replace("</", "<\\/")
            extra = (
                f'<meta property="profile:username" content="{html.escape(user.username, quote=True)}" />\n'
                f'\n<script type="application/ld+json">{json_ld}</script>'
                f'\n<script type="application/ld+json">{crumb_ld}</script>'
            )

    if english:
        if path in PAGE_META_EN:
            title, description = PAGE_META_EN[path]
        else:
            # The title a reader wrote stays as written; only the site's words around it change.
            for words, english_words in _SUFFIX_EN:
                if title.endswith(words):
                    title = title[: -len(words)] + english_words
                    break
            if description == DEFAULT_DESCRIPTION:
                description = PAGE_META_EN[""][1]

    if not_found:
        title = f"Page not found — {NAME_EN}" if english else f"未找到这个页面 — {SITE_NAME}"
        description = (
            "This page does not exist. It may have moved, or the link may be out of date."
            if english
            else "这个地址没有对应的页面：也许是拼写错了，也许链接过期了。"
        )
        extra = '<meta name="robots" content="noindex" />\n'
        status = "404"

    if path in NOINDEX_PATHS or any(path.startswith(prefix) for prefix in NOINDEX_PREFIXES):
        extra += '<meta name="robots" content="noindex" />\n'

    if 'name="robots"' not in extra:
        extra += '<meta name="robots" content="index,follow,max-image-preview:large" />\n'

    if not path:
        website = {
            "@context": "https://schema.org",
            "@type": "WebSite",
            "@id": f"{root}/#website",
            "name": SITE_NAME,
            "alternateName": NAME_EN,
            "url": f"{root}/",
            "description": DEFAULT_DESCRIPTION,
            "inLanguage": "zh-CN",
            "potentialAction": {
                "@type": "SearchAction",
                "target": f"{root}/catalog?q={{search_term_string}}",
                "query-input": "required name=search_term_string",
            },
            "publisher": {"@id": f"{root}/#organization"},
        }
        extra += (
            '<script type="application/ld+json">'
            + json.dumps(website, ensure_ascii=False).replace("</", "<\\/")
            + "</script>\n"
        )

    block = _meta_tags(
        title,
        description,
        f"{root}/{path}" if path else f"{root}/",
        extra,
        root=root,
        og_type=og_type,
        english=english,
    )
    out = _strip_shell_seo_meta(index_html)
    start = out.find("<title>")
    end = out.find("</title>", start) if start >= 0 else -1
    if start >= 0 and end >= 0:
        out = out[:start] + f"<title>{html.escape(title)}</title>" + out[end + len("</title>") :]
    if "</head>" in out:
        out = out.replace("</head>", f"    {block}\n  </head>", 1)
    # 首屏外壳放在 <body> 之后、#root 之前：它只占视觉，不占文档流（fixed 覆盖），
    # 前端挂载后淡出移除，因此不会与 React 的 DOM 相互干扰。
    if "<body" in out and not not_found:
        body_open = out.find(">", out.find("<body"))
        if body_open > 0:
            splash = _boot_splash(home=(path == ""), path=path)
            out = out[: body_open + 1] + splash + out[body_open + 1 :]
    if not_found:
        # 旧地址与拼错的路径不启动 SPA：脚本一跑，路由守卫会把访客送回登录页，
        # 结果是「HTTP 404 配一张登录页」。这里直接把外壳换成静态的 404 内容。
        out = re.sub(r'<script[^>]*type="module"[^>]*></script>', "", out)
        out = re.sub(r'<link[^>]*rel="modulepreload"[^>]*>(?:\s*)', "", out)
        out = out.replace('<div id="root"></div>', f'<div id="root">{STATIC_NOT_FOUND}</div>', 1)
        out = out.replace(
            "</head>", "    <style>#initial-opening{display:none}</style>\n  </head>", 1
        )
    return out, status


STATIC_NOT_FOUND = """
<header style="background:#000;color:#fff"><a href="/" style="display:flex;align-items:center;max-width:1240px;min-height:64px;margin:0 auto;padding:0 24px;font-size:20px;font-weight:800;color:#fff;text-decoration:none">科情六处</a></header>
<section style="max-width:1240px;margin:12vh auto;padding:0 24px;color:inherit">
  <p style="margin:0;font-size:15px;font-variant-numeric:tabular-nums">404</p>
  <h1 style="margin:8px 0 0;font-family:'Noto Serif SC','Songti SC',serif;font-size:clamp(34px,5vw,60px);line-height:1.2;font-weight:900">未找到这个页面</h1>
  <p style="max-width:36em;margin:18px 0 0;font-size:17px;line-height:1.7">这个地址没有对应的页面：也许拼写错了，也许链接过期了。<br>
  <span lang="en" style="font-size:15px">This page does not exist. It may have moved, or the link may be out of date.</span></p>
  <p style="display:flex;flex-wrap:wrap;gap:4px 26px;margin:26px 0 0;font-size:16px;font-weight:600"><a href="/" style="padding:10px 0;color:inherit;text-decoration:underline;text-underline-offset:5px">回首页</a>
  <a href="/catalog" style="padding:10px 0;color:inherit;text-decoration:underline;text-underline-offset:5px">去作品库</a>
  <a href="/search" style="padding:10px 0;color:inherit;text-decoration:underline;text-underline-offset:5px">搜索</a></p>
</section>
"""


__all__: list[Any] = ["build_index_html", "router"]
