# mypy: ignore-errors
"""Catalog API routes — CRUD + stats + facets for resource records.

Read endpoints are public (no auth required) so anonymous users can
browse the catalog. Write endpoints require admin. Per-tenant scoping
is enforced at the application layer (explicit ``tenant_id`` filter
on every query) AND by RLS in production.
"""

from __future__ import annotations

import hashlib
import mimetypes
import os
import re
import shutil
import subprocess
import tempfile
from collections import Counter
from datetime import datetime
from pathlib import Path
from typing import Annotated, Any, Literal
from urllib.parse import quote
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from fastapi.responses import Response
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import (
    Integer,
    String,
    Text,
    and_,
    case,
    cast,
    desc,
    func,
    literal_column,
    or_,
    select,
    update,
)
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import (
    PERMISSION_RANK,
    ROLE_EDITOR,
    effective_permission_role,
    get_current_user_optional,
    require_admin,
    require_editor,
    require_tenant_id,
    user_has_editor_access,
    user_has_role,
)
from app.core import search as fulltext
from app.core.db import get_db, paginate, pagination_meta
from app.core.logging import get_logger
from app.core.schemas import PaginationMeta
from app.core.time import utcnow
from app.domain.catalog.author_meta import normalized_author_meta, sync_author_meta
from app.domain.catalog.engagement import compute_engagement, load_raw_engagement
from app.domain.catalog.export_meta import (
    clean_export_abstract as _clean_export_abstract,
)
from app.domain.catalog.export_meta import (
    docx_meta_for_resource as _docx_meta_for_resource,
)
from app.domain.catalog.genre import classify_essay_genre
from app.domain.catalog.journal import sync_resource_issue
from app.domain.catalog.models import (
    AuthorClaim,
    PageView,
    Resource,
    ResourcePublicEvent,
)
from app.domain.catalog.preview_render import (
    redact_essay_sensitive as _redact_essay_sensitive,
)
from app.domain.catalog.visibility import (
    as_aware,
    in_public_issue,
    is_public,
    is_public_resource,
    public_conditions,
    viewer_can_read_bodies,
)
from app.domain.follows.fanout import notify_publication
from app.domain.forum.models import ForumTopic
from app.interfaces.http.catalog.appeals import router as appeals_router
from app.interfaces.http.catalog.ontology_routes import router as ontology_router
from app.interfaces.http.catalog.schemas import (
    FacetBucket,
    IssueSummary,
    PublicReviewItem,
    PublicReviewResponse,
    ResourceCreate,
    ResourceFacets,
    ResourceHistoryResponse,
    ResourceListResponse,
    ResourcePublicEventCreate,
    ResourcePublicEventListItem,
    ResourcePublicEventResponse,
    ResourceResponse,
    ResourceStats,
    ResourceUpdate,
    ResourceVersionItem,
    StructureResponse,
    StructureSection,
    VolumeSummary,
    VolumeSummaryList,
    WorkStructure,
)
from app.models import AuditLog, User

logger = get_logger("rubbish.catalog")

router = APIRouter(prefix="/catalog", tags=["catalog"])

# Attach ontology sub-router so static ``/disciplines`` paths are
# tried before the dynamic ``/{resource_id}`` catch-all below.
router.include_router(ontology_router)

DEFAULT_PAGE_SIZE = 20
MAX_PAGE_SIZE = 100


def _download_name(title: str, suffix: str) -> str:
    """把资源标题变成可读的下载文件名（不含路径分隔符，长度受限）。"""
    cleaned = "".join(ch for ch in (title or "manuscript") if ch not in '\\/:*?"<>|\r\n\t')
    cleaned = " ".join(cleaned.split())[:80] or "manuscript"
    return f"{cleaned}.{suffix}"


async def _can_preview_unpublished(
    db: AsyncSession, viewer: User | None, resource_id: int, tenant_id: UUID
) -> bool:
    """Whether ``viewer`` may see an unpublished (draft/in_review) record.

    刊前预览授权边界：editor 角色（deps 对 admin 直接放行）可预览全部
    未刊稿；与该条目关联作品记录的作者本人可预览自己的稿子。其余访问者
    （含匿名）返回 False，调用方以 404 拒绝——不向公众确认未刊条目的
    存在。
    """
    if viewer is None:
        return False
    if viewer.is_admin:
        return True
    if await user_has_role(db, viewer, ROLE_EDITOR):
        return True
    from app.domain.submission.models import Submission

    # 一篇资源可能关联多条发布（重新发布/合并链接），不能 scalar_one——
    # 否则详情页对这些资源直接 500（MultipleResultsFound，线上实锤事故）。
    # 语义是「作者是任一关联作品记录的提交者即可预览」。
    submitter_ids = set(
        (
            await db.execute(
                select(Submission.submitted_by).where(
                    Submission.resource_id == resource_id,
                    Submission.tenant_id == tenant_id,
                )
            )
        )
        .scalars()
        .all()
    )
    return viewer.id in submitter_ids


def _conflict_detail(exc: IntegrityError) -> str:
    """Name the field that actually collided.

    Both ``slug`` and ``doi`` carry unique constraints; reporting every
    IntegrityError as "slug taken" sent users hunting for a duplicate
    slug when the real problem was a reused DOI.
    """
    message = str(getattr(exc, "orig", exc)).lower()
    if "doi" in message:
        return "DOI already exists in this catalog"
    if "slug" in message:
        return "Slug already taken in this tenant"
    return "Record conflicts with an existing entry"


@router.get("", response_model=ResourceListResponse)
async def list_resources(
    type: str | None = None,
    # 轨道筛选（v1.15.1）：按 content_track 过滤，paper=论文 / essay=娱乐（fun+rant）。
    # 与 content_category 解耦：历史作品的 category 可能未随 track 迁移。
    track: str | None = Query(default=None, pattern=r"^(paper|essay)$"),
    # 论文子类型（v1.17）：serious=学术论文 / absurd=荒诞论文。
    # 只对 track=paper 生效；副刊不使用该字段。
    paper_kind: str | None = Query(default=None, pattern=r"^(serious|absurd)$"),
    # 娱乐轨文体筛选（v1.16）：joke/fiction/review/guide/essay/poetry/rant。
    # 只在 track=essay 时有意义；与 track 同时传时按两者交集过滤。
    genre: str | None = Query(
        default=None, pattern=r"^(joke|fiction|review|guide|essay|poetry|rant)$"
    ),
    discipline: str | None = None,
    year: int | None = None,
    # 高级筛选：年份区间、作者、DOI（大小写不敏感包含）。
    year_from: int | None = Query(default=None, ge=1900, le=2200),
    year_to: int | None = Query(default=None, ge=1900, le=2200),
    author: str | None = Query(default=None, max_length=100),
    # 按账号归属筛选，用于作者主页的「全部作品」入口；与作者署名筛选
    # （author）分开：同一账号可能用多个笔名发表。
    owner: str | None = Query(default=None, max_length=100),
    doi: str | None = Query(default=None, max_length=200),
    volume: str | None = None,
    issue: str | None = None,
    issue_id: int | None = Query(default=None, ge=1),
    section: str | None = None,
    issue_part: str | None = None,
    # 中图分类号前缀筛选（P0）：?clc=TP 命中 TP / TP3 / TP311.13 等。
    clc: str | None = Query(default=None, pattern=r"^[A-Za-z]{1,2}\d{0,3}$"),
    # 标签精确筛选：命中 tags 数组里的同一个词。标签云点进来时用，
    # 不用 q（那会按词模糊匹配，把标题里恰好出现同字的也算上）。
    tag: str | None = Query(default=None, max_length=100),
    q: str | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    count_only: bool = Query(default=False, description="仅返回分页总数，data 为空。"),
    sort: str | None = Query(
        default=None,
        pattern=r"^(year|title|created_at|issue|published_at|random|popular|discussed)$",
    ),
    order: str | None = Query(default=None, pattern=r"^(asc|desc)$"),
    # 随机浏览/随机推荐的稳定种子：同一种子分页不重不漏，换种子即换一批。
    seed: int = Query(default=0, ge=0, le=2147483647),
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_current_user_optional),
) -> ResourceListResponse:
    """List resources with pagination, filtering, and basic search.

    When Meilisearch is configured and a query string is present, the
    search is delegated to it (typo tolerance + relevance ranking) and
    rows are re-fetched from the DB by id. Otherwise — including any
    Meilisearch failure — the original DB ILIKE path runs unchanged.
    """
    tenant_id = require_tenant_id()
    is_admin = bool(viewer and viewer.is_admin)

    # Meilisearch documents carry no publication_status, so the relevance
    # ids are re-fetched through the same publication filter as the DB path
    # below — an indexed draft can never leak just because it ranked high.
    advanced_filters = any(
        value is not None
        for value in (
            year_from,
            year_to,
            author,
            owner,
            doi,
            track,
            paper_kind,
            genre,
            volume,
            issue,
            issue_id,
            section,
            issue_part,
            clc,
        )
    )
    if q is not None and fulltext.search_enabled() and not advanced_filters:
        hit = await fulltext.search_resource_ids(
            tenant_id=str(tenant_id),
            q=q,
            type_=type,
            discipline=discipline,
            year=year,
            page=page,
            page_size=page_size,
        )
        if hit is not None:
            ids, total = hit
            rows_by_id: dict[int, Resource] = {}
            hidden = 0
            if ids:
                fetched = (
                    await db.execute(
                        select(Resource, in_public_issue(tenant_id)).where(
                            Resource.tenant_id == tenant_id, Resource.id.in_(ids)
                        )
                    )
                ).all()
                for resource, issue_is_visible in fetched:
                    # 索引里没有可见性字段：命中结果回表后按公开面过滤，
                    # 否则排期中（publish_at 未来）或草稿会因搜索而泄漏。
                    if is_admin or (is_public(resource) and issue_is_visible):
                        rows_by_id[resource.id] = resource
                    else:
                        hidden += 1
            # Preserve Meilisearch relevance order.
            ranked = [rows_by_id[i] for i in ids if i in rows_by_id]
            # 只扣除「确实存在但当前不可见」的条数；索引里的幽灵 id（已被
            # 删除）维持原有口径，不改 total —— 那是搜索端的一致性问题，
            # 不是可见性问题。
            effective_total = max(len(ranked), total - hidden)
            return ResourceListResponse(
                data=[] if count_only else await _with_engagement(db, ranked),
                meta=PaginationMeta(
                    total=effective_total,
                    page=page,
                    page_size=page_size,
                    total_pages=max(1, (effective_total + page_size - 1) // page_size),
                ),
            )

    stmt = select(Resource).where(Resource.tenant_id == tenant_id)
    if not is_admin:
        # 公开面：只存在「已刊出且已到发布时刻」的记录。排期中的期号
        # （publish_at 在未来）对读者不可见，也不确认存在性。
        for condition in public_conditions():
            stmt = stmt.where(condition)
        # A paper assigned to a draft/scheduled issue is not public yet,
        # even if its own publication_status is published. Unassigned legacy
        # rows stay visible via issue_id IS NULL.
        stmt = stmt.where(in_public_issue(tenant_id))
    if type is not None:
        stmt = stmt.where(Resource.type == type)
    if track:
        stmt = stmt.where(Resource.content_track == track)
    if paper_kind:
        # 论文子类型只作用于 paper 轨；传 paper_kind 时显式收窄，避免
        # 没有 track 参数的调用把副刊也带进来。
        stmt = stmt.where(
            Resource.content_track == "paper",
            Resource.track == paper_kind,
        )
    if genre:
        stmt = stmt.where(Resource.content_genre == genre)
    if discipline is not None:
        stmt = stmt.where(Resource.discipline == discipline)
    if year is not None:
        stmt = stmt.where(Resource.year == year)
    if year_from is not None:
        stmt = stmt.where(Resource.year >= year_from)
    if year_to is not None:
        stmt = stmt.where(Resource.year <= year_to)
    if author:
        # authors 是 JSON 数组；SQLite 用 json_each，PostgreSQL 用
        # jsonb_array_elements_text。与 q 的作者匹配共用同一套展开方式。
        if db.get_bind().dialect.name == "postgresql":
            _authors = (
                func.jsonb_array_elements_text(Resource.authors)
                .table_valued("value")
                .render_derived()
            )
        else:
            _authors = func.json_each(Resource.authors).table_valued("value")
        stmt = stmt.where(
            select(1)
            .select_from(_authors)
            .where(_authors.c.value.ilike(f"%{author.strip()}%"))
            .exists()
        )
    if owner and owner.strip():
        # 作者主页只返回最近 12 篇作为预览；「全部作品」走 ?owner=<username>
        # 在这里按投稿账号精确过滤，不依赖可能变化的笔名。归属判断与作者主页
        # 的 works 统计保持同一口径：Resource.owner_id 记录的是上传/管理归属，
        # 不等于作者账号，直接拿它筛会把老作品漏光。
        from app.domain.submission.models import Submission

        owner_id = (
            await db.execute(
                select(User.id).where(
                    User.tenant_id == tenant_id,
                    User.username == owner.strip(),
                )
            )
        ).scalar_one_or_none()
        stmt = stmt.where(
            select(Submission.id)
            .where(
                Submission.tenant_id == tenant_id,
                Submission.resource_id == Resource.id,
                Submission.submitted_by == (owner_id if owner_id is not None else -1),
                Submission.status.in_(("accepted",)),
            )
            .exists()
        )
    if doi:
        stmt = stmt.where(Resource.doi.ilike(f"%{doi.strip()}%"))
    # 卷/期筛选：目录页与合集归档页共用。空串按 None 处理（前端清空下拉框会传 ""）。
    if volume:
        stmt = stmt.where(Resource.volume == volume)
    if issue:
        stmt = stmt.where(Resource.issue == issue)
    if issue_id is not None:
        stmt = stmt.where(Resource.issue_id == issue_id)
    if section:
        # 顶层分区（this-week）在库里的作品挂在分部（editorial / world-view /
        # research-highlights）上，只按顶层 slug 精确匹配会得到 0 篇；这里
        # 把顶层分区展开成它的全部分部。传入分部 slug 时仍精确匹配。
        from app.domain.catalog.sections import SECTIONS

        _section_parts: list[str] | None = None
        for _section in SECTIONS:
            if _section.get("slug") == section:
                _section_parts = [str(p["slug"]) for p in _section.get("parts", [])]
                break
        if _section_parts:
            stmt = stmt.where(Resource.article_section.in_(_section_parts))
        else:
            stmt = stmt.where(Resource.article_section == section)
    if issue_part:
        stmt = stmt.where(Resource.issue_part == issue_part)
    # 中图分类号前缀筛选：?clc=TP → clc_code 以 TP 开头（大小写不敏感）。
    if clc:
        stmt = stmt.where(Resource.clc_code.ilike(f"{clc.upper()}%"))
    if tag and tag.strip():
        # tags 是 JSON 数组，要按元素等值比较：LIKE 会把 "AI" 命中 "AIoT"，
        # 而把数组拍成文本再匹配，SQLite 下中文还会被存成 \uXXXX 转义。
        tag = tag.strip()
        if db.get_bind().dialect.name == "postgresql":
            _tags = (
                func.jsonb_array_elements_text(Resource.tags).table_valued("value").render_derived()
            )
        else:
            _tags = func.json_each(Resource.tags).table_valued("value")
        stmt = stmt.where(select(1).select_from(_tags).where(_tags.c.value == tag).exists())
    # 排序扩展：合集归档按「卷 → 期 → 期内序号」排（pages 存三位期内序号）。
    # 注意不能先 stmt.order_by(...) 再交给 paginate：paginate 会以传入的
    # order_by 覆盖（空元组等于清空排序）。
    if q is not None:
        # 空格分词：原来把整串当一个 ILIKE 模式，"AI 导师" 必须连续出现，
        # 结果直接 0 条。现在每个词分别命中标题/摘要/作者/关键词，词之间 OR，
        # 至少先让"AI"或"导师"单独命中的稿子回来。
        tokens = [t.strip() for t in q.split() if t.strip()][:6]
        patterns = [f"%{t}%" for t in tokens] or [f"%{q}%"]
        if db.get_bind().dialect.name == "postgresql":
            authors = (
                func.jsonb_array_elements_text(Resource.authors)
                .table_valued("value")
                .render_derived()
            )
        else:
            authors = func.json_each(Resource.authors).table_valued("value")
        author_match = (
            select(1)
            .select_from(authors)
            .where(or_(*[authors.c.value.ilike(p) for p in patterns]))
            .exists()
        )
        conditions = []
        for p in patterns:
            conditions.extend(
                [
                    Resource.title.ilike(p),
                    Resource.abstract.ilike(p),
                    Resource.venue.ilike(p),
                    Resource.discipline.ilike(p),
                ]
            )
        conditions.append(author_match)
        stmt = stmt.where(or_(*conditions))
    if count_only:
        # 计数不需要整行 67 列：只保留主键，PostgreSQL 不必物化宽行，
        # 目录页四个范围计数（全部/实证/荒诞/自由创作）会同时打这个端点。
        count_stmt = stmt.with_only_columns(Resource.id)
        meta = await pagination_meta(db, count_stmt, page=page, page_size=page_size)
        return ResourceListResponse(data=[], meta=meta)
    if sort == "issue":
        rows, meta = await paginate(
            db,
            stmt,
            page=page,
            page_size=page_size,
            order_by=(Resource.volume.asc(), Resource.issue.asc(), Resource.pages.asc()),
        )
        return ResourceListResponse(data=await _with_engagement(db, rows), meta=meta)
    if sort == "random":
        # 可复现的随机顺序：同一 seed 下分页稳定，换 seed 即整批换序。
        # PostgreSQL 用 md5(id||seed) 做确定性散列；SQLite 测试环境用线性同余。
        if db.get_bind().dialect.name == "postgresql":
            random_expr = func.md5(func.concat(cast(Resource.id, String), str(seed)))
        else:
            random_expr = func.abs(Resource.id * 1103515245 + seed)
        rows, meta = await paginate(
            db,
            stmt,
            page=page,
            page_size=page_size,
            order_by=(random_expr, Resource.id.asc()),
        )
        return ResourceListResponse(data=await _with_engagement(db, rows), meta=meta)

    if sort in ("popular", "discussed"):
        # 两种「热度」排序。阅读数不在 resources 表里：详情页每次访问写一行
        # page_views(path=/catalog/{id})；讨论数在 forum_topics.paper_id 上。
        # 都走聚合子查询后 outer join，未命中的作品计 0，仍参与分页。
        if sort == "popular":
            # GROUP BY 1（按第一列位置）而不是重复写一遍 cast 表达式：PostgreSQL
            # 会认为 select 列表与 group by 里的表达式不相等（GroupingError），
            # 位置引用则一定一致。
            counts = (
                select(
                    cast(func.substr(PageView.path, 10), Integer).label("rid"),
                    func.count().label("cnt"),
                )
                .where(PageView.tenant_id == tenant_id)
                .where(PageView.path.like("/catalog/%"))
                .group_by(literal_column("1"))
                .subquery("pv_cnt")
            )
        else:
            # 主题本身算 1 分：只发帖没回复也是有人在说话。
            counts = (
                select(
                    ForumTopic.paper_id.label("rid"),
                    func.sum(ForumTopic.reply_count + 1).label("cnt"),
                )
                .where(ForumTopic.tenant_id == tenant_id)
                .where(ForumTopic.paper_id.isnot(None))
                .where(ForumTopic.deleted_at.is_(None))
                .group_by(ForumTopic.paper_id)
                .subquery("ft_cnt")
            )
        heat = func.coalesce(counts.c.cnt, 0)
        stmt = stmt.outerjoin(counts, counts.c.rid == Resource.id)
        rows, meta = await paginate(
            db,
            stmt,
            page=page,
            page_size=page_size,
            order_by=(heat.desc(), Resource.created_at.desc(), Resource.id.asc()),
        )
        return ResourceListResponse(data=await _with_engagement(db, rows), meta=meta)

    # Sort with deterministic tiebreaker — order_by is applied by paginate.
    # published_at 是前端/外部调用常用的语义别名；库里的真实列是 created_at。
    sort_key = "created_at" if sort == "published_at" else sort
    sort_col = getattr(Resource, sort_key, Resource.created_at) if sort_key else Resource.created_at
    if q and sort in (None, "created_at"):
        # 没启用 Meilisearch 时的兜底排序：标题命中优先于摘要/作者命中，
        # 同档再按新近。至少让搜“导师”的人先看到标题里真有“导师”的稿，
        # 而不是被一篇摘要里顺带提一句的旧稿压在前面。
        order_by = (
            case((or_(*[Resource.title.ilike(p) for p in patterns]), 0), else_=1),
            Resource.created_at.desc(),
            Resource.id.asc(),
        )
    else:
        order_by = (
            sort_col.asc() if order == "asc" else sort_col.desc(),
            Resource.id.asc(),
        )

    rows, meta = await paginate(
        db,
        stmt,
        page=page,
        page_size=page_size,
        order_by=order_by,
    )
    return ResourceListResponse(
        data=await _with_engagement(db, rows),
        meta=meta,
    )


@router.get("/department-index")
async def department_index(
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_current_user_optional),
    latest_limit: Annotated[int | None, Query(ge=1, le=100)] = None,
) -> dict:
    """Lightweight index for the six-archive frontend.

    Returns only the fields needed to classify and render cards (no duplicated
    preview/authors_detail payload), so the six department hubs fetch a single
    compact response instead of four 500 KB catalog pages.
    """
    tenant_id = require_tenant_id()
    is_admin = bool(viewer and viewer.is_admin)
    # Project the card fields in SQL. Full previews, author metadata and editorial
    # JSON otherwise cross the database connection for every work on the site.
    stmt = select(
        Resource.id,
        Resource.title,
        Resource.short_title,
        Resource.year,
        func.substr(Resource.abstract, 1, 220).label("abstract"),
        Resource.authors,
        Resource.discipline,
        Resource.tags,
        Resource.track,
        Resource.content_track,
        Resource.content_genre,
        Resource.type,
        Resource.cover_image,
        Resource.cover_theme,
        Resource.created_at,
        Resource.updated_at,
        Resource.download_count,
    ).where(Resource.tenant_id == tenant_id)
    if not is_admin:
        stmt = stmt.where(*public_conditions(), in_public_issue(tenant_id))
    stmt = stmt.order_by(Resource.created_at.desc(), Resource.id.asc())
    if latest_limit is not None:
        # The homepage displays at most nine headlines. It needs just enough
        # metadata for the same section rules, not abstracts or engagement.
        # One extra row tells a sparse shelf when to consult the full index.
        recent = stmt.with_only_columns(
            Resource.id,
            Resource.title,
            Resource.short_title,
            Resource.discipline,
            Resource.tags,
            Resource.track,
            Resource.content_track,
            Resource.content_genre,
            Resource.cover_image,
            Resource.created_at,
        ).limit(latest_limit + 1)
        headlines = (await db.execute(recent)).mappings().all()
        return {
            "data": [dict(row) for row in headlines[:latest_limit]],
            "has_more": len(headlines) > latest_limit,
        }
    rows = (await db.execute(stmt)).all()
    downloads = {row.id: int(row.download_count or 0) for row in rows}
    engagement = await load_raw_engagement(db, list(downloads), tenant_id, downloads=downloads)

    data = [
        {
            "id": row.id,
            "title": row.title,
            "short_title": row.short_title,
            "year": row.year,
            "abstract": row.abstract or None,
            "authors": row.authors or [],
            "discipline": row.discipline,
            "tags": row.tags or [],
            "track": row.track,
            "content_track": row.content_track,
            "content_genre": row.content_genre,
            "type": row.type,
            "cover_image": row.cover_image,
            "cover_theme": row.cover_theme,
            "reads": engagement.get(row.id, (0, 0, 0))[0],
            "downloads": engagement.get(row.id, (0, 0, 0))[1],
            "saves": engagement.get(row.id, (0, 0, 0))[2],
            "created_at": row.created_at.isoformat() if row.created_at else "",
            "updated_at": row.updated_at.isoformat() if getattr(row, "updated_at", None) else "",
        }
        for row in rows
    ]
    return {"data": data, "total": len(data)}


@router.get("/stats", response_model=ResourceStats)
async def get_stats(
    db: AsyncSession = Depends(get_db),
    track: str | None = None,
    paper_kind: str | None = Query(default=None, pattern=r"^(serious|absurd)$"),
) -> ResourceStats:
    """Aggregate public catalog stats.

    This endpoint is used on public pages and on the admin overview. Both must
    report the same publicly visible set; drafts and scheduled records are
    exposed separately through ``draft_total`` instead of being mixed into
    ``total``.

    ``paper_kind`` narrows the same way as on the list endpoint, so a count
    matches the list opened with the same parameters.
    """
    tenant_id = require_tenant_id()
    scope_filter = Resource.tenant_id == tenant_id
    if track in ("paper", "essay"):
        scope_filter = scope_filter & (Resource.content_track == track)
    if paper_kind:
        scope_filter = (
            scope_filter & (Resource.content_track == "paper") & (Resource.track == paper_kind)
        )
    base_filter = scope_filter & in_public_issue(tenant_id)
    for condition in public_conditions():
        base_filter = base_filter & condition
    # Fold the joint distribution into each histogram in one public-catalog pass.
    dimensions = (
        Resource.type,
        Resource.content_track,
        Resource.discipline,
        Resource.content_genre,
        Resource.track,
    )
    groups = await db.execute(
        select(*dimensions, func.count(Resource.id), func.sum(Resource.download_count))
        .where(base_filter)
        .group_by(*dimensions)
    )
    total = downloads_total = 0
    by_type: Counter[str] = Counter()
    by_track: Counter[str] = Counter()
    by_discipline: Counter[str] = Counter()
    by_genre: Counter[str] = Counter()
    by_paper_kind: Counter[str] = Counter()
    for kind, section, discipline, genre, paper_type, count, downloads in groups:
        total += count
        downloads_total += downloads or 0
        by_type[kind] += count
        by_discipline[discipline] += count
        if section:
            by_track[section] += count
        if section == "essay" and genre:
            by_genre[genre] += count
        if section == "paper" and paper_type in ("serious", "absurd"):
            by_paper_kind[paper_type] += count
    from app.domain.reader.models import ReadingHistory

    reads_total = (
        await db.execute(
            select(func.coalesce(func.sum(ReadingHistory.visit_count), 0)).where(
                ReadingHistory.tenant_id == tenant_id,
                ReadingHistory.resource_id.in_(select(Resource.id).where(base_filter)),
            )
        )
    ).scalar_one()
    draft_total = (
        await db.execute(
            select(func.count(Resource.id)).where(
                scope_filter & (Resource.publication_status == "draft")
            )
        )
    ).scalar_one()
    return ResourceStats(
        total=total,
        draft_total=int(draft_total or 0),
        by_type=by_type,
        by_track=by_track,
        by_discipline=by_discipline,
        by_genre=by_genre,
        by_paper_kind=by_paper_kind,
        downloads_total=int(downloads_total or 0),
        reads_total=int(reads_total or 0),
    )


@router.get("/structure", response_model=StructureResponse)
async def get_structures(
    ids: str = Query(min_length=1, max_length=240, pattern=r"^\d{1,9}(,\d{1,9})*$"),
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_current_user_optional),
) -> StructureResponse:
    """The layers of up to 30 public works, for the site's drawings.

    Section headings are body text. A viewer who may not open a manuscript gets
    an empty answer, and the page draws a closed board instead.
    """
    from app.domain.catalog.structure import structures_for

    if not viewer_can_read_bodies(viewer):
        return StructureResponse(data={})
    wanted = {int(value) for value in ids.split(",")}
    if len(wanted) > 30:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Ask for at most 30 works"
        )
    tenant_id = require_tenant_id()
    rows = await db.execute(
        select(Resource.id, Resource.title, Resource.content_track).where(
            Resource.tenant_id == tenant_id, Resource.id.in_(wanted), *public_conditions()
        )
    )
    found = await structures_for(
        db,
        tenant_id=tenant_id,
        resources=[(row.id, row.title, row.content_track == "essay") for row in rows],
    )
    return StructureResponse(
        data={
            resource_id: WorkStructure(
                minutes=shape.minutes,
                sections=[
                    StructureSection(
                        title=section.title,
                        role=section.role,
                        parts=section.parts,
                        blocks=section.blocks,
                    )
                    for section in shape.sections
                ],
            )
            for resource_id, shape in found.items()
        }
    )


@router.get("/volumes/stats", response_model=VolumeSummaryList)
async def get_volume_stats(
    track: str | None = Query(default=None, pattern="^(paper|essay)$"),
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_current_user_optional),
) -> VolumeSummaryList:
    """Public volume/issue index: full counts, not a paged slice."""
    tenant_id = require_tenant_id()
    base_filter = Resource.tenant_id == tenant_id
    if track in ("paper", "essay"):
        base_filter = base_filter & (Resource.content_track == track)
    if not (viewer and viewer.is_admin):
        for condition in public_conditions():
            base_filter = base_filter & condition
    base_filter = base_filter & Resource.volume.is_not(None) & (Resource.volume != "")

    rows = await db.execute(
        select(
            Resource.volume,
            Resource.issue,
            func.count(Resource.id).label("article_count"),
            func.min(Resource.year).label("first_year"),
            func.max(Resource.year).label("last_year"),
        )
        .where(base_filter)
        .group_by(Resource.volume, Resource.issue)
    )

    volumes: dict[str, VolumeSummary] = {}
    for volume, issue, article_count, first_year, last_year in rows.all():
        key = str(volume)
        summary = volumes.setdefault(
            key, VolumeSummary(volume=key, issue_count=0, article_count=0, issues=[])
        )
        summary.article_count += int(article_count or 0)
        if issue:
            summary.issue_count += 1
            summary.issues.append(
                IssueSummary(
                    issue=str(issue),
                    article_count=int(article_count or 0),
                    first_year=int(first_year) if first_year is not None else None,
                    last_year=int(last_year) if last_year is not None else None,
                )
            )

    data = sorted(volumes.values(), key=lambda v: v.volume, reverse=True)
    for summary in data:
        summary.issues.sort(key=lambda i: i.issue, reverse=True)
    from app.core.config import get_settings

    settings = get_settings()
    return VolumeSummaryList(
        data=data,
        current_volume=settings.current_volume,
        current_issue=settings.current_issue,
    )


@router.get("/facets", response_model=ResourceFacets)
async def get_facets(
    type: str | None = None,
    track: str | None = Query(default=None, pattern=r"^(paper|essay)$"),
    discipline: str | None = None,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_current_user_optional),
) -> ResourceFacets:
    """Year + tag facet buckets for the current filter."""
    tenant_id = require_tenant_id()
    is_admin = bool(viewer and viewer.is_admin)
    stmt = select(Resource).where(Resource.tenant_id == tenant_id)
    if not is_admin:
        # 公开面：已刊出 + 已到发布时刻（见 catalog/visibility.py）
        for condition in public_conditions():
            stmt = stmt.where(condition)
    if type is not None:
        stmt = stmt.where(Resource.type == type)
    if track:
        stmt = stmt.where(Resource.content_track == track)
    if discipline is not None:
        stmt = stmt.where(Resource.discipline == discipline)

    year_rows = await db.execute(
        stmt.with_only_columns(Resource.year, func.count(Resource.id))
        .group_by(Resource.year)
        .order_by(desc(Resource.year))
    )
    years = [FacetBucket(value=str(y), count=c) for y, c in year_rows.all() if y is not None]

    # Tags are JSON; aggregate in Python (small N).
    # F2 服务端优化：限定在过滤范围内拉取（type/discipline 命中后行数已收敛），
    # 并对拉取行数做上限保护（10k 行足够 facet 50 个 top tag），避免匿名浏览
    # 全表 tags 物化的 O(N×M) 开销。若未来 data > 10k 需引入 SQL 端 JSON 展开。
    stmt_tags = stmt.with_only_columns(Resource.tags).limit(10000)
    rows = (await db.execute(stmt_tags)).scalars().all()
    tag_counts: dict[str, int] = {}
    for tags in rows:
        for tag in tags or []:
            tag_counts[tag] = tag_counts.get(tag, 0) + 1
    tags_sorted = sorted(tag_counts.items(), key=lambda kv: kv[1], reverse=True)[:50]
    return ResourceFacets(
        years=years,
        tags=[FacetBucket(value=t, count=c) for t, c in tags_sorted],
    )


async def _with_engagement(db: AsyncSession, rows: Any) -> list[ResourceResponse]:
    """Serialize rows and attach R-index engagement in one extra pass."""
    responses = [ResourceResponse.model_validate(r) for r in rows]
    preview_flags = {
        r.id: bool(getattr(r, "preview_docx_path", None) and getattr(r, "preview_pdf_path", None))
        for r in rows
    }
    engagement = await compute_engagement(db, list(rows))
    for response in responses:
        metrics = engagement.get(response.id)
        if metrics is None:
            continue
        response.reads = metrics.reads
        response.downloads = metrics.downloads
        response.saves = metrics.saves
        response.r_index = metrics.r_index
        response.quartile = metrics.quartile
    if responses:
        # 列表行的 has_file：与详情一致地按"挂了带文件作品的 submission"
        # 判定，一次 IN 查询整页取完（此前恒为 False，UI 无法提示可下载）。
        from app.domain.submission.models import Submission

        tenant_id = require_tenant_id()
        rows = (
            await db.execute(
                select(
                    Submission.resource_id,
                    Submission.file_path,
                    Submission.markdown_path,
                ).where(
                    Submission.tenant_id == tenant_id,
                    Submission.resource_id.in_([r.id for r in responses]),
                )
            )
        ).all()
        with_file: set[int] = set()
        with_md: set[int] = set()
        for resource_id, file_path, markdown_path in rows:
            if file_path or markdown_path:
                with_file.add(resource_id)
            if markdown_path:
                with_md.add(resource_id)
        for response in responses:
            response.has_preview = preview_flags.get(response.id, False)
            response.has_file = response.id in with_file or response.has_preview
            response.has_markdown = response.id in with_md
    return responses


class IssuePlanEntry(BaseModel):
    """One issue in the publication calendar."""

    volume: str
    issue: str
    label: str
    publish_at: datetime | None
    total: int
    published: int
    scheduled: int
    state: str  # live | scheduled | empty


class IssuePlanResponse(BaseModel):
    volume: str
    now: datetime
    entries: list[IssuePlanEntry]


@router.get("/{resource_id}/file")
async def download_resource_file(
    resource_id: int,
    request: Request,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_current_user_optional),
) -> Response:
    """流式返回资源文件：published 公开可读；draft/in_review 仅限刊前
    预览（编辑角色或关联作品记录作者本人）。

    这是替代原 `/uploads` 静态挂载的通道。区别是：
    - 已刊出（published）的资源任何人都可在这里读到文件；
    - 未刊出的作品对无权限者一律 404（不确认存在性），不再能经此端点
      流出；在互评件作者/互评成员仍可走鉴权端点 `GET /api/submissions/{id}/files`。

    换句话说，公开取稿的授权边界是刊出状态本身；未刊稿仅对编辑与作者开放刊前预览。
    """
    import mimetypes

    from fastapi.responses import RedirectResponse, StreamingResponse

    from app.core.storage import get_storage

    tenant_id = require_tenant_id()
    result = await db.execute(
        select(Resource).where(
            Resource.id == resource_id,
            Resource.tenant_id == tenant_id,
        )
    )
    resource = result.scalar_one_or_none()
    # 纵深防御：published 公开取稿；draft/in_review 仅限编辑（含 admin）
    # 与关联作品记录的作者本人（刊前预览），无权限者（含匿名）404，不确认
    # 未刊条目存在。编辑在 "接受" 决定里可把发布对接到任一带 resource_id
    # 的现有条目（submission/routes.py accept 分支），此时预览走同一端点。
    is_published = await is_public_resource(db, resource, tenant_id)
    if resource is None or (
        not is_published and not await _can_preview_unpublished(db, viewer, resource_id, tenant_id)
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found")

    # 延迟导入避免与 submission 模块形成循环依赖（submission 依赖 catalog）。
    from app.domain.submission.models import Submission

    submission = (
        (
            await db.execute(
                select(Submission)
                .where(
                    Submission.resource_id == resource_id,
                    Submission.tenant_id == tenant_id,
                    # 2.0：一篇资源可能关联多条发布（重复提交/合并链接），
                    # 必须取有正文的那条且结果确定——空正文路径与无序 first()
                    # 会让 manuscript/download 命中空发布而 404（线上 34 实锤）。
                    or_(
                        and_(
                            Submission.markdown_path.is_not(None),
                            Submission.markdown_path != "",
                        ),
                        and_(Submission.file_path.is_not(None), Submission.file_path != ""),
                    ),
                )
                .order_by(Submission.id.asc())
            )
        )
        .scalars()
        .first()
    )

    # 下载计数（R 指数的 0.3 权重项）：仅 published 资源计数——刊前预览
    # 不得污染指标；且只在真正返回内容前自增一次。
    if is_published:
        await db.execute(
            update(Resource)
            .where(Resource.id == resource_id)
            .values(download_count=Resource.download_count + 1)
        )
        await db.commit()

    # 2.0 起「原稿 PDF」退役：原 PDF 已按编辑部决议归档清除，下载一律给
    # 「规范化 Word 下载件」——由在线正文 Markdown 经品牌化 docx 模板
    # 实时生成（绿色 logo 页眉、楷体书名号、标题层级），与在线阅读所见
    # 一致。存储里的旧原件不再参与下载。
    if submission is not None and submission.markdown_path:
        from fastapi.responses import Response as FastAPIResponse

        from app.core.storage import get_storage
        from app.domain.catalog.preview_assets import ensure_resource_preview

        # Word 核心件是唯一事实源：有核心件就直接发它，不再每次从 Markdown
        # 重排一份预览 Word（两者可能因题录校准/图片抓取出现细微差异）。
        blob = None
        core_key = getattr(submission, "core_docx_path", None)
        if core_key:
            try:
                candidate = await get_storage().load(core_key)
                if candidate.startswith(b"PK") and len(candidate) > 512:
                    blob = candidate
            except Exception:
                blob = None
        if blob is None:
            # 老数据尚未回填或核心件丢失：走持久预览资产并顺手自愈。
            try:
                preview = await ensure_resource_preview(db, resource)
                await db.commit()
                blob = await get_storage().load(preview.docx_path) if preview.docx_path else None
            except Exception:
                logger.warning(
                    "catalog_preview_ensure_failed", resource_id=resource.id, exc_info=True
                )
                blob = None
        if blob is not None:
            readable = _download_name(resource.title, "docx")
            return FastAPIResponse(
                content=blob,
                media_type=(
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                ),
                headers={
                    "Content-Disposition": (
                        f'attachment; filename="{resource.id}-manuscript.docx"; '
                        f"filename*=UTF-8''{quote(readable)}"
                    )
                },
            )

    if (
        submission is not None
        and submission.markdown_path
        and not str(submission.file_path or "").lower().endswith(".docx")
    ):
        # 手里只有 PDF 原件时，绝不能把它改名成 .docx 交给用户。
        # 明确告知 Word 生成失败，PDF 通道仍可用。
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Word 暂时生成不了；PDF 可以正常下载",
        )

    if submission is None or not submission.file_path:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This resource has no downloadable file",
        )

    from app.domain.submission.security import ensure_file_servable

    ensure_file_servable(submission)
    storage = get_storage()
    url = storage.presigned_url(submission.file_path)
    if url:
        return RedirectResponse(url, status_code=status.HTTP_302_FOUND)

    try:
        data = await storage.load(submission.file_path)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Stored file is missing"
        ) from exc

    filename = submission.file_path.rsplit("/", 1)[-1]
    media_type = mimetypes.guess_type(filename)[0] or "application/octet-stream"
    # 存储键是 uuid，直接返回会让用户下载到 `9cd5d1a3....pdf`。
    # 用资源标题生成可读文件名（RFC 5987 的 filename* 支持中文）。
    suffix = filename.rsplit(".", 1)[-1] if "." in filename else "bin"
    readable = _download_name(resource.title, suffix)
    disposition = f"attachment; filename*=UTF-8''{quote(readable)}"

    range_header = request.headers.get("Range")
    if range_header and range_header.startswith("bytes="):
        spec = range_header[len("bytes=") :]
        try:
            if "-" in spec:
                start_s, end_s = spec.split("-", 1)
                start = int(start_s) if start_s else 0
                end = int(end_s) if end_s else len(data) - 1
            else:
                start = int(spec)
                end = len(data) - 1
            start = max(start, 0)
            end = min(end, len(data) - 1)
            if start > end or start >= len(data):
                raise ValueError("invalid range")
            chunk = data[start : end + 1]
            return Response(
                content=chunk,
                status_code=status.HTTP_206_PARTIAL_CONTENT,
                media_type=media_type,
                headers={
                    "Content-Range": f"bytes {start}-{end}/{len(data)}",
                    "Accept-Ranges": "bytes",
                    "Content-Disposition": disposition,
                },
            )
        except ValueError:
            pass  # Range 非法 → 退回 200 全量

    return StreamingResponse(
        iter([data]),
        media_type=media_type,
        headers={"Accept-Ranges": "bytes", "Content-Disposition": disposition},
    )


@router.get("/{resource_id}/original")
async def download_resource_original(
    resource_id: int,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_current_user_optional),
) -> Response:
    """下载作者上传原件，不做重排。

    规范 Word/PDF 与原件是两条通道：前者保证站内阅读、下载、PDF 同源，
    后者保留作者当时的真实文件。历史稿件的原件可能已被归档；没有时
    明确 404，不能让前端把规范 Word 当成“原件”。
    """
    from app.core.storage import get_storage
    from app.domain.submission.models import Submission
    from app.domain.submission.security import ensure_file_servable

    tenant_id = require_tenant_id()
    resource = (
        await db.execute(
            select(Resource).where(
                Resource.id == resource_id,
                Resource.tenant_id == tenant_id,
            )
        )
    ).scalar_one_or_none()
    is_published = await is_public_resource(db, resource, tenant_id)
    if resource is None or (
        not is_published and not await _can_preview_unpublished(db, viewer, resource_id, tenant_id)
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found")

    submission = (
        (
            await db.execute(
                select(Submission)
                .where(
                    Submission.resource_id == resource_id,
                    Submission.tenant_id == tenant_id,
                    Submission.file_path.is_not(None),
                    Submission.file_path != "",
                )
                .order_by(Submission.id.asc())
            )
        )
        .scalars()
        .first()
    )
    if submission is None or not submission.file_path:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="这篇作品没有可下载的作者原件；规范 Word/PDF 仍可下载",
        )

    ensure_file_servable(submission)
    try:
        data = await get_storage().load(submission.file_path)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="作者原件已不在存储中；规范 Word/PDF 仍可下载",
        ) from exc
    except Exception as exc:
        logger.warning("catalog_original_download_failed", resource_id=resource_id, exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="作者原件暂时取不到，请稍后重试；规范 Word/PDF 仍可下载",
        ) from exc

    if is_published:
        await db.execute(
            update(Resource)
            .where(Resource.id == resource.id)
            .values(download_count=Resource.download_count + 1)
        )
        await db.commit()

    suffix = Path(str(submission.file_path)).suffix.lower() or ".bin"
    media_type = mimetypes.guess_type(f"original{suffix}")[0] or "application/octet-stream"
    readable = _download_name(resource.title, suffix.lstrip("."))
    return Response(
        content=data,
        media_type=media_type,
        headers={
            "Content-Disposition": f"attachment; filename*=UTF-8''{quote(readable)}",
        },
    )


async def _load_resource_preview_pdf(
    db: AsyncSession,
    resource_id: int,
    viewer: User | None,
) -> tuple[Resource, bytes]:
    """按与 /file 相同的可见性边界取持久预览 PDF。"""
    from app.core.storage import get_storage
    from app.domain.catalog.preview_assets import ensure_resource_preview

    tenant_id = require_tenant_id()
    resource = (
        await db.execute(
            select(Resource).where(
                Resource.id == resource_id,
                Resource.tenant_id == tenant_id,
            )
        )
    ).scalar_one_or_none()
    is_published = await is_public_resource(db, resource, tenant_id)
    if resource is None or (
        not is_published and not await _can_preview_unpublished(db, viewer, resource_id, tenant_id)
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found")
    try:
        preview = await ensure_resource_preview(db, resource)
        await db.commit()
        pdf = await get_storage().load(preview.pdf_path) if preview.pdf_path else None
    except Exception:
        logger.warning("catalog_preview_pdf_failed", resource_id=resource_id, exc_info=True)
        preview = None
        pdf = None

    if pdf is None and preview is not None and preview.docx_path:
        # 持久 PDF 缺失但 Word 核心件还在：从同一份 DOCX 现场转一次，
        # 转成功就回填 preview.pdf_path；下次直接读文件。
        import asyncio

        from app.domain.catalog.preview_assets import preview_key
        from app.domain.submission.export_docs import docx_to_pdf

        try:
            docx = await get_storage().load(preview.docx_path)
            pdf = await asyncio.to_thread(docx_to_pdf, docx)
            key = preview_key(resource, "pdf")
            await get_storage().save(key, pdf, content_type="application/pdf")
            resource.preview_pdf_path = key
            resource.preview_error = None
            await db.commit()
        except Exception:
            logger.warning(
                "catalog_preview_pdf_rebuild_failed", resource_id=resource_id, exc_info=True
            )
            pdf = None

    if pdf is None:
        # 最后的兜底：如果作者上传的就是 PDF，宁可给原件，也不要让
        # “下载 PDF”在页面上变成死按钮。规范 Word 仍可从 /file 取。
        from app.domain.submission.models import Submission
        from app.domain.submission.security import ensure_file_servable

        submission = (
            (
                await db.execute(
                    select(Submission)
                    .where(
                        Submission.resource_id == resource_id,
                        Submission.tenant_id == tenant_id,
                        Submission.file_path.is_not(None),
                        Submission.file_path != "",
                    )
                    .order_by(Submission.id.asc())
                )
            )
            .scalars()
            .first()
        )
        if submission is not None and str(submission.file_path).lower().endswith(".pdf"):
            ensure_file_servable(submission)
            try:
                pdf = await get_storage().load(submission.file_path)
            except Exception:
                logger.warning(
                    "catalog_original_pdf_fallback_failed",
                    resource_id=resource_id,
                    exc_info=True,
                )
                pdf = None

    if pdf is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="PDF 暂时生成不了；Word 核心件还在，可以先下载 Word",
        )
    return resource, pdf


@router.get("/{resource_id}/preview.pdf")
async def download_resource_preview_pdf(
    resource_id: int,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_current_user_optional),
) -> Response:
    """下载文章页正在预览的那份 PDF。

    文章页的逐页图由 ``_load_resource_preview_pdf`` 渲染；下载若另走
    ``/export``，就会出现“预览是一个版式、下载是另一个版式”。这里直接
    把同一份持久 PDF 发给浏览器，Word 仍走 ``/file`` 的规范核心件。
    """
    resource, pdf = await _load_resource_preview_pdf(db, resource_id, viewer)
    readable = _download_name(resource.title, "pdf")
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f"attachment; filename*=UTF-8''{quote(readable)}",
            "Cache-Control": "private, max-age=300",
        },
    )


@router.get("/{resource_id}/preview/pages")
async def preview_resource_pages(
    resource_id: int,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_current_user_optional),
) -> dict[str, int]:
    """持久预览 PDF 的页数，供文章页按页取图。"""
    import pymupdf

    _resource, pdf = await _load_resource_preview_pdf(db, resource_id, viewer)
    with pymupdf.open(stream=pdf, filetype="pdf") as document:
        return {"pages": document.page_count}


def _render_preview_png(pdf: bytes, page: int) -> bytes:
    import pymupdf

    with pymupdf.open(stream=pdf, filetype="pdf") as document:
        if page < 1 or page > document.page_count:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Page not found")
        pixmap = document[page - 1].get_pixmap(matrix=pymupdf.Matrix(1.6, 1.6), alpha=False)
        return pixmap.tobytes("png")


@router.get("/{resource_id}/preview/{page}.png")
async def preview_resource_page(
    resource_id: int,
    page: int,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_current_user_optional),
) -> Response:
    """把持久预览 PDF 的指定页渲成 PNG；翻页按需取，不在手机端解析整份 PDF。"""
    import asyncio

    _resource, pdf = await _load_resource_preview_pdf(db, resource_id, viewer)
    try:
        # 渲染是纯 CPU 的同步操作（一页几十到上百毫秒，公网匿名可触发）：
        # 放进线程池，否则连点几页就把事件循环占住，整个进程的请求一起变慢。
        png = await asyncio.to_thread(_render_preview_png, pdf, page)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"预览页渲染失败：{exc}",
        ) from exc
    return Response(
        content=png,
        media_type="image/png",
        headers={"Cache-Control": "private, max-age=600"},
    )


async def _require_source_preview_viewer(
    db: AsyncSession,
    viewer: User | None,
) -> None:
    """原件含姓名/邮箱/单位，只允许内容整理查看。"""
    if viewer is None or not (viewer.is_admin or await user_has_role(db, viewer, ROLE_EDITOR)):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="原件对照预览仅向内容整理组开放",
        )


async def _load_resource_source_pdf(
    resource_id: int,
    db: AsyncSession,
    viewer: User | None,
) -> tuple[bytes, str, str]:
    """作者上传原件：PDF 原样读，DOCX 转 PDF；原件缺失时按当前 Markdown 重排。

    返回 ``(pdf_bytes, token, mode)``；``mode`` 为 ``original`` 或 ``manuscript``，
    前端据此避免把「按当前正文重排的预览」误标成作者旧稿。
    """
    import asyncio

    from app.core.storage import get_storage
    from app.domain.submission.export_docs import docx_to_pdf
    from app.domain.submission.fileformat import detect_format
    from app.domain.submission.models import Submission

    await _require_source_preview_viewer(db, viewer)
    tenant_id = require_tenant_id()
    resource = (
        await db.execute(
            select(Resource).where(
                Resource.id == resource_id,
                Resource.tenant_id == tenant_id,
            )
        )
    ).scalar_one_or_none()
    if resource is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found")

    submission = (
        (
            await db.execute(
                select(Submission)
                .where(
                    Submission.resource_id == resource_id,
                    Submission.tenant_id == tenant_id,
                    Submission.file_path.is_not(None),
                    Submission.file_path != "",
                )
                .order_by(Submission.id.asc())
            )
        )
        .scalars()
        .first()
    )
    if submission is None or not submission.file_path:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This resource has no uploaded source file",
        )

    from app.domain.submission.security import ensure_file_servable

    ensure_file_servable(submission)
    storage = get_storage()
    try:
        data = await storage.load(submission.file_path)
    except FileNotFoundError:
        # 作者原件被清理后，预览不能直接 404：用同一份线上 Markdown
        # 走导出链路生成 PDF，并明确告诉前端这是 manuscript 模式。
        pdf_bytes, token = await _load_source_pdf_from_markdown(
            resource,
            resource_id,
            db,
            tenant_id,
        )
        return pdf_bytes, token, "manuscript"

    token = hashlib.sha1(
        b"source:" + str(resource_id).encode() + b":" + data, usedforsecurity=False
    ).hexdigest()
    cache_dir = _export_cache_root() / "source-preview"
    cache_dir.mkdir(parents=True, exist_ok=True)
    cache_path = cache_dir / f"{token}.pdf"

    # 缓存键是「资源 + 原始上传字节」，所以 DOCX 只转一次；转出来的 PDF
    # 元数据每次可能不同，不能拿它做键，否则每页都要重转。
    if cache_path.exists():
        return cache_path.read_bytes(), token, "original"

    detected = detect_format(data, submission.file_path)
    if detected.actual == "pdf":
        pdf_bytes = data
    elif detected.actual == "docx":
        try:
            pdf_bytes = await asyncio.to_thread(docx_to_pdf, data)
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Word 原件转 PDF 失败：{exc}",
            ) from exc
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="原件预览仅支持 PDF / DOCX；老式 .doc 请先另存为 .docx。",
        )
    temp_path = cache_path.with_suffix(".tmp")
    temp_path.write_bytes(pdf_bytes)
    temp_path.replace(cache_path)
    return pdf_bytes, token, "original"


async def _load_source_pdf_from_markdown(
    resource: Resource,
    resource_id: int,
    db: AsyncSession,
    tenant_id: Any,
) -> tuple[bytes, str]:
    """原件缺失时的兜底：用线上 Markdown 生成同版式 PDF。

    原件删除后仍保留「原稿版式预览」入口，但内容来自当前 Markdown，
    服务端分页 PNG 与 PDF 下载共用这一份缓存。
    """
    import asyncio

    from app.core.storage import get_storage
    from app.domain.submission.export_docs import (
        docx_to_pdf,
        html_to_pdf,
        md_to_docx,
        md_to_html,
        preprocess_md,
    )
    from app.domain.submission.models import Submission

    submission = (
        (
            await db.execute(
                select(Submission)
                .where(
                    Submission.resource_id == resource_id,
                    Submission.tenant_id == tenant_id,
                    or_(
                        and_(
                            Submission.markdown_path.is_not(None),
                            Submission.markdown_path != "",
                        ),
                        and_(Submission.file_path.is_not(None), Submission.file_path != ""),
                    ),
                )
                .order_by(Submission.id.asc())
            )
        )
        .scalars()
        .first()
    )
    if submission is None or not submission.markdown_path:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This resource has no uploaded source file or online manuscript",
        )
    try:
        data = await get_storage().load(submission.markdown_path)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Uploaded source file and online manuscript are both missing",
        ) from exc

    md_text = _redact_essay_sensitive(
        preprocess_md(data.decode("utf-8", errors="replace")), resource
    )
    authors_str = "、".join(resource.authors or [])
    pub_date = (
        as_aware(resource.publish_at) if resource.publish_at else as_aware(resource.created_at)
    )
    date_str = pub_date.strftime("%Y 年 %-m 月 %-d 日") if pub_date else ""
    byline = " · ".join(x for x in (authors_str, date_str) if x) or None

    token = hashlib.sha1(
        b"source-md:" + str(resource_id).encode() + b":" + data, usedforsecurity=False
    ).hexdigest()
    cache_dir = _export_cache_root() / "source-preview"
    cache_dir.mkdir(parents=True, exist_ok=True)
    cache_path = cache_dir / f"{token}.pdf"
    if cache_path.exists():
        return cache_path.read_bytes(), token

    def _convert() -> bytes:
        from app.domain.submission.docx_template import build as build_docx

        meta = _docx_meta_for_resource(resource, md_text)
        try:
            docx_bytes = build_docx(md_text, meta)
        except Exception:
            docx_bytes = md_to_docx(md_text, resource.title, byline)
        try:
            return docx_to_pdf(docx_bytes)
        except Exception:
            return html_to_pdf(md_to_html(md_text), resource.title, byline)

    pdf_bytes = await asyncio.wait_for(asyncio.to_thread(_convert), timeout=120)
    temp_path = cache_path.with_suffix(".tmp")
    temp_path.write_bytes(pdf_bytes)
    temp_path.replace(cache_path)
    return pdf_bytes, token


@router.get("/{resource_id}/source-preview/pages")
async def preview_resource_source_pages(
    resource_id: int,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_current_user_optional),
) -> dict[str, object]:
    """原件分页 PNG 的入口：返回 token 与总页数，前端按页取图。"""
    import pymupdf

    _pdf_bytes, token, mode = await _load_resource_source_pdf(resource_id, db, viewer)
    cache_path = _export_cache_root() / "source-preview" / f"{token}.pdf"
    with pymupdf.open(cache_path) as doc:
        pages = doc.page_count
    return {"token": token, "pages": pages, "mode": mode}


@router.get("/{resource_id}/source-preview/{token}/{page}.png")
async def preview_resource_source_page_png(
    resource_id: int,
    token: str,
    page: int,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_current_user_optional),
) -> Response:
    """按页渲染原件 PNG；token 是原件 PDF 的哈希，不能猜别的资源。"""
    import pymupdf

    await _require_source_preview_viewer(db, viewer)
    if not re.fullmatch(r"[0-9a-f]{40}", token):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invalid token")
    if page < 1 or page > 2000:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invalid page")

    cache_dir = _export_cache_root() / "source-preview"
    cache_path = cache_dir / f"{token}.pdf"
    if not cache_path.exists():
        # 缓存被清后重建一次；同时校验 token 确属当前资源。
        _pdf_bytes, actual, _mode = await _load_resource_source_pdf(resource_id, db, viewer)
        cache_path = _export_cache_root() / "source-preview" / f"{actual}.pdf"
        if actual != token:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invalid token")

    png_path = cache_dir / f"{token}-{page}.png"
    if not png_path.exists():
        import asyncio

        def _render(cache_file: Path = cache_path, out_file: Path = png_path) -> None:
            with pymupdf.open(cache_file) as doc:
                if page > doc.page_count:
                    raise HTTPException(
                        status_code=status.HTTP_404_NOT_FOUND, detail="Page out of range"
                    )
                pix = doc[page - 1].get_pixmap(matrix=pymupdf.Matrix(2, 2), alpha=False)
                temp_path = out_file.with_suffix(".tmp.png")
                pix.save(temp_path)
                temp_path.replace(out_file)

        # 2 倍像素渲染一页是 CPU 密集的同步操作：放线程池，别卡住事件循环。
        await asyncio.to_thread(_render)
    return Response(
        content=png_path.read_bytes(),
        media_type="image/png",
        headers={"Cache-Control": "private, max-age=600"},
    )


@router.get("/{resource_id}/manuscript")
async def get_resource_manuscript(
    resource_id: int,
    if_none_match: str | None = Header(default=None),
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_current_user_optional),
) -> Response:
    """在线阅读用 Markdown 作品（0.6.2）：可见性边界与 /file 完全一致
    （published 公开；未刊稿仅刊前预览者，无权限 404）。

    P0：无 Markdown 时不再假装回退 pdf.js 渲染——若该作品被质量闸门判为
    needs_docx（加密/扫描件/老 .doc/乱码），明确返回 409 + 原因 + 可下载原件，
    由前端引导作者另存为 .docx。
    """
    from fastapi.responses import JSONResponse, Response

    from app.core.storage import get_storage
    from app.domain.submission.manuscript import needs_docx_storage_key

    tenant_id = require_tenant_id()
    result = await db.execute(
        select(Resource).where(
            Resource.id == resource_id,
            Resource.tenant_id == tenant_id,
        )
    )
    resource = result.scalar_one_or_none()
    is_published = await is_public_resource(db, resource, tenant_id)
    if resource is None or (
        not is_published and not await _can_preview_unpublished(db, viewer, resource_id, tenant_id)
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found")

    from app.domain.submission.models import Submission

    # 取一篇带正文的发布：优先有 Markdown 的；没有就退而取带 file_path 的那篇，
    # 用于判定 needs_docx 原因侧car。
    submission = (
        (
            await db.execute(
                select(Submission)
                .where(
                    Submission.resource_id == resource_id,
                    Submission.tenant_id == tenant_id,
                    or_(
                        and_(
                            Submission.markdown_path.is_not(None),
                            Submission.markdown_path != "",
                        ),
                        and_(Submission.file_path.is_not(None), Submission.file_path != ""),
                    ),
                )
                .order_by(Submission.id.asc())
            )
        )
        .scalars()
        .first()
    )
    if submission is None or not submission.markdown_path:
        # 无 Markdown：查 needs_docx 侧car，明确告知"不可在线阅读 + 可下载原件"。
        any_sub = (
            (
                await db.execute(
                    select(Submission)
                    .where(
                        Submission.resource_id == resource_id,
                        Submission.tenant_id == tenant_id,
                        Submission.file_path.is_not(None),
                    )
                    .order_by(Submission.id.asc())
                )
            )
            .scalars()
            .first()
        )
        reason: str | None = None
        if any_sub is not None:
            sidecar = needs_docx_storage_key(any_sub.file_path)
            try:
                raw = await get_storage().load(sidecar)
                reason = raw.decode("utf-8", errors="replace").strip() or None
            except FileNotFoundError:
                reason = None
        if reason is not None:
            return JSONResponse(
                status_code=status.HTTP_409_CONFLICT,
                content={
                    "readable": False,
                    "reason": reason,
                    "downloadable": any_sub is not None,
                    "download_url": f"/api/catalog/{resource_id}/file",
                },
            )
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This resource has no online manuscript",
        )

    try:
        data = await get_storage().load(submission.markdown_path)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Stored manuscript is missing"
        ) from exc
    # 1.14.1：220dpi 抽取把整图 base64 内嵌进 Markdown，单篇可达 1MB+，
    # 首屏正文被图片字节拖到 ~11s。读时把 `![alt](data:...)` 就地改写成
    # `/api/catalog/{id}/img/{n}`（原图不迁移、不改存储），正文体积从 MB 级
    # 降到几十 KB；图片由 /img/{n} 按序号抽字节返回，浏览器端懒加载。
    # 兜底：任何异常都回退原始字节，不得丢图、不得报错。
    from app.domain.submission.manuscript import strip_known_journal_logo

    out_data = data
    try:
        md_text = data.decode("utf-8")
        # 文章页的标题、作者、摘要、关键词由页面 meta 渲染；正文再带一次
        # `# 标题 / ## 摘要 / ## 关键词` 会出现截图里的“标题重复两遍”。
        # 与 Word/PDF 共用同一套前置块剥离，保证三端开头一致。
        try:
            from app.domain.submission.docx_template import Meta as DocxMeta
            from app.domain.submission.docx_template import _essayize, _strip_front_matter

            # 娱乐轨页面刻意不渲染学术摘要卡；此时正文里的“摘要/关键词”
            # 是读者唯一能看到的一份，不能剥。论文/科普轨页面有摘要卡，
            # 才去掉正文重复块。
            _is_essay = (resource.content_track or "").lower() == "essay"
            md_text = _strip_front_matter(
                md_text,
                DocxMeta(
                    title=resource.title or "",
                    authors=list(resource.authors or []),
                    abstract="" if _is_essay else (resource.abstract or "").strip(),
                    keywords=[] if _is_essay else list(resource.keywords or []),
                ),
            )
            # 网页与 Word/PDF 必须同一套结构：娱乐轨章节不编号、首节
            # “引言”不单独成题，避免网页仍是“1 引言”而下载件已是散文。
            if _is_essay:
                md_text = _essayize(md_text)
        except Exception:
            logger.warning(
                "manuscript_front_matter_strip_failed resource_id=%s",
                resource.id,
                exc_info=True,
            )
        # 娱乐轨不展示作者个人邮箱/手机号：在线阅读与下载件都做脱敏，
        # 论文轨保留通信作者邮箱（学术惯例）。
        if (resource.content_track or "").lower() == "essay":
            import re as _re

            md_text = _re.sub(r"[\w.+-]+@[\w-]+\.[\w.]+", "[邮箱已隐藏]", md_text)
            md_text = _re.sub(r"\b1[3-9]\d{9}\b", "[手机号已隐藏]", md_text)
        # 裸 `[图]` / `[图片]` 是原稿图片链接断掉后的占位，不是图，
        # 在线阅读与 Word/PDF 都不应把它当正文印出来（Word 模板侧已同步跳过）。
        md_text = re.sub(
            r"^\s*\[(?:图|图片|image)\]\s*\r?\n?",
            "",
            md_text,
            flags=re.IGNORECASE | re.MULTILINE,
        )
        # 先落盘“占位已清”的版本；logo 剥离失败也不得把整篇退回原稿。
        out_data = md_text.encode("utf-8")
        try:
            rewritten = strip_known_journal_logo(md_text, resource_id)
            if rewritten != md_text:
                out_data = rewritten.encode("utf-8")
        except Exception:
            logger.warning(
                "manuscript_logo_strip_failed resource_id=%s", resource_id, exc_info=True
            )
    except Exception:
        logger.warning("manuscript_rewrite_failed resource_id=%s", resource_id, exc_info=True)
        out_data = data
    # 1.6.0：作品含 220dpi 内嵌图（单篇可达 1-2MB），给协商缓存——
    # 内容 sha256 作 ETag，重复阅读命中 304 不再重拉。
    etag = f'W/"{hashlib.sha256(out_data).hexdigest()[:32]}"'
    if if_none_match and etag in if_none_match:
        return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers={"ETag": etag})
    return Response(
        content=out_data,
        media_type="text/markdown; charset=utf-8",
        headers={
            "X-Content-Type-Options": "nosniff",
            "ETag": etag,
            "Cache-Control": "private, max-age=300",
        },
    )


@router.get("/{resource_id}/img/{n}")
async def get_resource_manuscript_image(
    resource_id: int,
    n: int,
    if_none_match: str | None = Header(default=None),
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_current_user_optional),
) -> Response:
    """内嵌图片只读端点（1.14.1）：按序号从原 Markdown 抽出第 n 个 data URI
    （n 从 1 开始，文档顺序）返回图片字节。

    - 归属/可见性与 /manuscript 完全一致（published 公开；未刊稿仅刊前预览者，
      无权限 404）——按 resource 归属校验，n 越界同样 404，读不到别的文件。
    - 原图不迁移、不改存储；字节内容不变，故长缓存不可变 + ETag/304。
    """
    from app.core.storage import get_storage
    from app.domain.submission.manuscript import extract_embedded_images
    from app.domain.submission.models import Submission

    tenant_id = require_tenant_id()
    result = await db.execute(
        select(Resource).where(
            Resource.id == resource_id,
            Resource.tenant_id == tenant_id,
        )
    )
    resource = result.scalar_one_or_none()
    is_published = await is_public_resource(db, resource, tenant_id)
    if resource is None or (
        not is_published and not await _can_preview_unpublished(db, viewer, resource_id, tenant_id)
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found")

    submissions = (
        (
            await db.execute(
                select(Submission)
                .where(
                    Submission.resource_id == resource_id,
                    Submission.tenant_id == tenant_id,
                    or_(
                        and_(
                            Submission.markdown_path.is_not(None),
                            Submission.markdown_path != "",
                        ),
                        and_(Submission.file_path.is_not(None), Submission.file_path != ""),
                    ),
                )
                .order_by(Submission.id.asc())
            )
        )
        .scalars()
        .all()
    )
    if not submissions:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found")
    # 正文读取仍以最早一版为准；图片缓存则遍历所有版本。历史稿常出现
    # “第一版正文没有 .img 目录，后续修订版才生成图片”的情况，只取
    # first() 会把整个资源的所有图都判 404（302 号就是这样）。
    # 旁路图片缓存：`<markdown_stem>.img/<n>.<ext>`。清理后的正文只保留
    # `/img/{n}` 引用，原图字节落在这里；缓存优先，缺失时再回退到正文内嵌
    # data URI（兼容尚未迁移的旧稿）。
    storage = get_storage()
    if storage.backend == "local":
        from app.core.config import get_settings

        storage_root = Path(get_settings().storage_path)
        for sub in submissions:
            if not sub.markdown_path:
                continue
            cache_root = storage_root / sub.markdown_path
            # 正文每次保存都会换一个新的 markdown 文件名，早期生成的
            # `<旧 stem>.img/` 仍在同一作品目录里；只认当前 stem 会让
            # 所有经过改稿的文章图片 404。这里按目录逐个回退，仍只读
            # 当前 submission 的目录，不跨作品取图。
            cache_dirs = [cache_root.parent / f"{cache_root.stem}.img"]
            cache_dirs.extend(
                p for p in sorted(cache_root.parent.glob("*.img")) if p != cache_dirs[0]
            )
            for cache_dir in cache_dirs:
                if not cache_dir.is_dir():
                    continue
                candidates = sorted(cache_dir.glob(f"{n}.*"))
                if not candidates:
                    continue
                cache_file = candidates[0]
                try:
                    data = cache_file.read_bytes()
                    media_type = (
                        mimetypes.guess_type(cache_file.name)[0] or "application/octet-stream"
                    )
                    etag = f'W/"{hashlib.sha256(data).hexdigest()[:32]}"'
                    if if_none_match and etag in if_none_match:
                        return Response(
                            status_code=status.HTTP_304_NOT_MODIFIED, headers={"ETag": etag}
                        )
                    return Response(
                        content=data,
                        media_type=media_type,
                        headers={
                            "X-Content-Type-Options": "nosniff",
                            "ETag": etag,
                            "Cache-Control": "public, max-age=31536000, immutable",
                        },
                    )
                except OSError:
                    # 缓存文件读失败时继续试下一版，不让单个坏文件拖垮整篇。
                    continue

    if n < 1:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Image not found")
    # 最后一层兜底：逐个版本读原稿里的 data:image。缓存目录全缺时，
    # 只要任一版本内嵌了第 n 张图，就返回它，而不是直接 404。
    for sub in submissions:
        if not sub.markdown_path:
            continue
        try:
            raw_md = await storage.load(sub.markdown_path)
        except FileNotFoundError:
            continue
        images = extract_embedded_images(raw_md.decode("utf-8", errors="replace"))
        if n > len(images):
            continue
        img = images[n - 1]
        etag = f'W/"{hashlib.sha256(img.data).hexdigest()[:32]}"'
        if if_none_match and etag in if_none_match:
            return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers={"ETag": etag})
        return Response(
            content=img.data,
            media_type=img.media_type,
            headers={
                "X-Content-Type-Options": "nosniff",
                "ETag": etag,
                "Cache-Control": "public, max-age=31536000, immutable",
            },
        )
    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Image not found")


# 导出件缓存：PDF 生成线上实测 40s/13MB，同一篇第二次点下载不该再烧 CPU。
# 缓存键 = 内容哈希，正文/标题/署名任一变化都会自然失效。
_EXPORT_CACHE_TTL_SECONDS = 14 * 24 * 3600


def _export_cache_root() -> Path:
    root = Path(
        os.environ.get("RUBBISH_EXPORT_CACHE_DIR")
        or (Path(tempfile.gettempdir()) / "rubbish-export-cache")
    )
    root.mkdir(parents=True, exist_ok=True)
    return root


def _studio_meta_for_resource(resource: Any, md_text: str, meta: Any = None) -> dict[str, object]:
    """Catalog 条目 → Studio 排版元信息（与发布工作台共用一套 PDF 内核）。"""
    meta = meta or _docx_meta_for_resource(resource, md_text)
    return {
        "title": meta.title,
        "authors": list(meta.authors),
        "affiliations": "\n".join(meta.affiliations),
        "abstract": meta.abstract,
        "keywords": list(meta.keywords),
        "doi": meta.doi,
        "clc": getattr(resource, "clc_code", None) or "",
        "funding": getattr(resource, "funding", None) or "",
        "year": meta.year,
        "volume": meta.volume,
        "issue": meta.issue,
        "pages": meta.pages,
        "site_id": meta.site_id,
        "track": meta.track,
        "license": getattr(resource, "license", None) or "",
    }


def _export_cache_path(cache_key: str, ext: str) -> Path:
    return _export_cache_root() / f"{cache_key}.{ext}"


def _pdf_page_png(pdf_path: Path, page: int) -> tuple[Path, int]:
    """把已生成的 PDF 某一页渲染成 PNG，供前端秒开预览。

    优先用 Poppler 的 pdftoppm：线上 PDF 由 LibreOffice 生成，字体是
    CID Type 0C；PyMuPDF 1.28 在部分 CID 字体上会把字形映射成错误码位，
    文字层正常但像素全是乱码。Poppler 对这类 PDF 的渲染已验证正常。
    PyMuPDF 仅作为未安装 poppler-utils 时的兼容兜底。

    pdf.js 直接打开 2.6 MB / 91 页的 PDF 时，移动端要等十几秒，
    还可能撞上 45 秒超时。服务端只回一页图片，首屏稳定在几百 KB
    以内，翻页再取下一页；预览和下载件仍是同一份 PDF。
    """
    import pymupdf

    with pymupdf.open(str(pdf_path)) as document:
        total = document.page_count
        target = max(1, min(page, total))

    # 新后缀刻意不和旧 PyMuPDF 缓存共用，避免线上继续命中坏图。
    image_path = pdf_path.with_suffix(f".p{target}.poppler.png")
    if image_path.is_file():
        return image_path, total

    import tempfile

    pdftoppm = shutil.which("pdftoppm")
    if pdftoppm:
        tmpdir = Path(tempfile.mkdtemp(prefix="rubbish-preview-"))
        prefix = tmpdir / "page"
        try:
            subprocess.run(
                [
                    pdftoppm,
                    "-f",
                    str(target),
                    "-l",
                    str(target),
                    "-r",
                    "108",
                    "-png",
                    str(pdf_path),
                    str(prefix),
                ],
                check=True,
                capture_output=True,
                timeout=45,
            )
            produced = sorted(tmpdir.glob("page-*.png"))
            if produced:
                produced[0].replace(image_path)
                return image_path, total
        except (OSError, subprocess.SubprocessError):
            # 渲染失败时继续走 PyMuPDF 兜底，不能把整页预览打成 500。
            pass
        finally:
            shutil.rmtree(tmpdir, ignore_errors=True)

    # 兜底：poppler 未安装或执行失败时仍返回一页图（可能受字体映射影响）。
    with pymupdf.open(str(pdf_path)) as document:
        pixmap = document.load_page(target - 1).get_pixmap(
            matrix=pymupdf.Matrix(1.5, 1.5), alpha=False
        )
        pixmap.save(str(image_path))
    return image_path, total


def _prune_export_cache(root: Path) -> None:
    import time

    cutoff = time.time() - _EXPORT_CACHE_TTL_SECONDS
    try:
        for f in root.iterdir():
            if f.is_file() and f.stat().st_mtime < cutoff:
                f.unlink(missing_ok=True)
    except OSError:
        pass


@router.get("/{resource_id}/export")
async def export_resource_manuscript(
    resource_id: int,
    request: Request,
    format: str = Query(default="pdf", pattern="^(pdf|docx|png|info)$"),
    page: int = Query(default=1, ge=1, le=500),
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_current_user_optional),
) -> Response:
    """规范化文档导出（1.10.0）：把线上阅读版 Markdown 生成干净排版的
    PDF / Word 供下载。可见性边界与 /manuscript 完全一致（published 公开，
    未刊稿仅刊前预览者）。与「原稿 PDF」（作者作品版式）互补——导出版是
    统一版式的规范化文档，字体、标题层级、表格与图片均已清洗。
    """
    from fastapi.responses import FileResponse, JSONResponse, Response

    if format == "info":
        pdf_response = await export_resource_manuscript(
            resource_id=resource_id,
            request=request,
            format="pdf",
            page=1,
            db=db,
            viewer=viewer,
        )
        pdf_path = Path(getattr(pdf_response, "path", ""))
        if not pdf_path.is_file():  # noqa: ASYNC240
            raise HTTPException(status_code=500, detail="PDF cache is not readable")
        import pymupdf

        with pymupdf.open(str(pdf_path)) as document:
            total_pages = document.page_count
        return JSONResponse({"pages": total_pages})

    if format == "png":
        # 预览页仍复用同一份 PDF 产物：先按 pdf 取缓存，再把指定页
        # 渲染成 PNG。这样不会出现“预览版式与下载件不一致”。
        import asyncio

        pdf_response = await export_resource_manuscript(
            resource_id=resource_id,
            request=request,
            format="pdf",
            page=1,
            db=db,
            viewer=viewer,
        )
        pdf_path = Path(getattr(pdf_response, "path", ""))
        if not pdf_path.is_file():
            raise HTTPException(status_code=500, detail="PDF cache is not readable")
        # 冷页会调 pdftoppm 子进程（超时 45s）。这是公网端点，同步跑等于
        # 让一个匿名请求把事件循环冻结几十秒，必须交给线程池。
        image_path, total_pages = await asyncio.to_thread(_pdf_page_png, pdf_path, page)
        # 分页 PNG 是在 PDF 命中缓存之后才产生的，落不到“cache miss”那条清理路径上；
        # 这里顺手按 TTL 清一次，避免翻阅过的页图无限期占盘（14 天）。
        _prune_export_cache(pdf_path.parent)
        return FileResponse(
            image_path,
            media_type="image/png",
            headers={
                "Cache-Control": "private, max-age=86400",
                "X-PDF-Pages": str(total_pages),
            },
        )

    import asyncio
    import hashlib
    from urllib.parse import quote

    from app.core.storage import get_storage

    tenant_id = require_tenant_id()
    result = await db.execute(
        select(Resource).where(
            Resource.id == resource_id,
            Resource.tenant_id == tenant_id,
        )
    )
    resource = result.scalar_one_or_none()
    is_published = await is_public_resource(db, resource, tenant_id)
    if resource is None or (
        not is_published and not await _can_preview_unpublished(db, viewer, resource_id, tenant_id)
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found")

    from app.domain.submission.models import Submission

    submission = (
        (
            await db.execute(
                select(Submission)
                .where(
                    Submission.resource_id == resource_id,
                    Submission.tenant_id == tenant_id,
                    # 2.0：一篇资源可能关联多条发布（重复提交/合并链接），
                    # 必须取有正文的那条且结果确定——空正文路径与无序 first()
                    # 会让 manuscript/download 命中空发布而 404（线上 34 实锤）。
                    or_(
                        and_(
                            Submission.markdown_path.is_not(None),
                            Submission.markdown_path != "",
                        ),
                        and_(Submission.file_path.is_not(None), Submission.file_path != ""),
                    ),
                )
                .order_by(Submission.id.asc())
            )
        )
        .scalars()
        .first()
    )
    if submission is None or not submission.markdown_path:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This resource has no online manuscript",
        )
    try:
        data = await get_storage().load(submission.markdown_path)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Stored manuscript is missing"
        ) from exc

    from app.domain.submission.export_docs import (
        docx_to_pdf,
        html_to_pdf,
        md_to_docx,
        md_to_html,
        preprocess_md,
    )

    md_text = _redact_essay_sensitive(
        preprocess_md(data.decode("utf-8", errors="replace")), resource
    )
    # 署名行：作者 · 发表日期（来自 Resource 元数据）
    authors_str = "、".join(resource.authors or [])
    pub_date = (
        as_aware(resource.publish_at) if resource.publish_at else as_aware(resource.created_at)
    )
    date_str = pub_date.strftime("%Y 年 %-m 月 %-d 日") if pub_date else ""
    byline = " · ".join(x for x in (authors_str, date_str) if x) or None

    ext = "pdf" if format == "pdf" else "docx"
    media = (
        "application/pdf"
        if format == "pdf"
        else ("application/vnd.openxmlformats-officedocument.wordprocessingml.document")
    )
    try:
        readable = _download_name(resource.title, ext)
    except Exception:
        readable = f"rubbish-{resource.id}"

    # "v2" 是产物版本：导出实现变了（字体子集化）必须让旧缓存失效，
    # 否则用户还会拿到 2 MB 的旧 PDF。改实现时递增这个前缀。
    _meta_key = "\x1f".join(
        [
            resource.title or "",
            (resource.content_track or ""),
            "、".join(resource.authors or []),
            resource.doi or "",
            str(resource.volume or ""),
            str(resource.issue or ""),
            resource.pages or "",
            str(resource.year or ""),
            "、".join(resource.keywords or []),
            _clean_export_abstract(resource.abstract or ""),
        ]
    )
    cache_key = hashlib.sha256(
        f"v47\x00{format}\x00{byline}\x00{_meta_key}\x00".encode() + md_text.encode("utf-8")
    ).hexdigest()[:40]
    etag = f'W/"{cache_key}"'

    headers = {
        "Content-Disposition": (
            f'attachment; filename="{resource.id}-formatted.{ext}"; '
            f"filename*=UTF-8''{quote(readable)}"
        ),
        "ETag": etag,
        "Cache-Control": "private, no-cache",
    }
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers=headers)

    cache_path = _export_cache_path(cache_key, ext)
    if cache_path.is_file():
        headers["X-Export-Cache"] = "hit"
        # 走 FileResponse 而不是把整个文件读进内存：Starlette 会按
        # Range 返回 206，pdf.js 只需拉首屏与文末 xref，91 页的 PDF
        # 也不用先下载完整 2.6 MB，避免移动端 45 秒预览超时。
        return FileResponse(cache_path, media_type=media, headers=headers)
    else:

        def _convert() -> Any:
            # PDF 优先走 Studio 同一套 PyMuPDF 版式（Noto 子集、A4 页眉页脚、
            # 题录顺序与网页预览一致）；失败时回退 docx→LibreOffice。
            if format == "pdf":
                try:
                    from app.domain.submission.docx_template import _strip_front_matter
                    from app.domain.submission.studio_pdf import render_studio_pdf

                    docx_meta = _docx_meta_for_resource(resource, md_text)
                    clean_md = _strip_front_matter(md_text, docx_meta)
                    return render_studio_pdf(
                        _studio_meta_for_resource(resource, md_text, docx_meta),
                        clean_md,
                    )
                except Exception:
                    logger.exception("catalog_studio_pdf_failed", resource_id=resource.id)

            from app.domain.submission.docx_template import build as build_docx

            meta = _docx_meta_for_resource(resource, md_text)
            try:
                docx_bytes = build_docx(md_text, meta)
            except Exception:
                docx_bytes = md_to_docx(md_text, resource.title, byline)
            if format == "docx":
                return docx_bytes
            try:
                from app.domain.submission.export_docs import stamp_pdf_metadata

                return stamp_pdf_metadata(
                    docx_to_pdf(docx_bytes),
                    title=resource.title or "",
                    authors=list(resource.authors or []),
                    keywords=list(resource.keywords or []),
                    subject="Rubbish · " + (resource.content_track or "article"),
                )
            except Exception:
                return html_to_pdf(md_to_html(md_text), resource.title, byline)

        payload = await asyncio.wait_for(asyncio.to_thread(_convert), timeout=120)
        tmp_path = cache_path.with_suffix(cache_path.suffix + f".{os.getpid()}.tmp")
        try:
            tmp_path.write_bytes(payload)
            tmp_path.replace(cache_path)
            _prune_export_cache(cache_path.parent)
        except OSError:
            tmp_path.unlink(missing_ok=True)
        headers["X-Export-Cache"] = "miss"

    if cache_path.is_file():
        return FileResponse(cache_path, media_type=media, headers=headers)
    return Response(content=payload, media_type=media, headers=headers)


@router.get("/updates", response_model=list[ResourcePublicEventListItem])
async def public_resource_updates(
    limit: int = Query(default=30, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    tenant_id: int = Depends(require_tenant_id),
) -> list[ResourcePublicEventListItem]:
    """公开的内容变更记录（更正 / 撤回 / 署名变更 / 版本说明）。

    只返回公开可见文章的记录：草稿、未到刊期或已删除文章不能借事件表
    泄露存在性。按生效时间倒序，补记的历史事件也按真实生效时间排。
    """
    stmt = (
        select(ResourcePublicEvent, Resource.title, Resource.slug)
        .join(Resource, Resource.id == ResourcePublicEvent.resource_id)
        .where(ResourcePublicEvent.tenant_id == tenant_id)
    )
    for condition in public_conditions():
        stmt = stmt.where(condition)
    rows = (
        await db.execute(
            stmt.order_by(
                desc(
                    func.coalesce(ResourcePublicEvent.effective_at, ResourcePublicEvent.created_at)
                )
            ).limit(limit)
        )
    ).all()
    return [
        ResourcePublicEventListItem(
            id=event.id,
            resource_id=event.resource_id,
            event_type=event.event_type,
            title=event.title,
            body=event.body,
            effective_at=event.effective_at,
            created_at=event.created_at,
            resource_title=title,
            resource_slug=slug,
        )
        for event, title, slug in rows
    ]


@router.get("/{resource_id}/history", response_model=ResourceHistoryResponse)
async def get_resource_history(
    resource_id: int,
    db: AsyncSession = Depends(get_db),
    tenant_id: int = Depends(require_tenant_id),
) -> ResourceHistoryResponse:
    """文章公开版本历史 + 内容变更记录，供读者核对“这篇稿子发生了什么”。

    versions 来自 ``submission_versions``：只暴露版本号、作者修改说明与
    时间，不下发完整 payload（里面可能有互评过程与未公开内容）。
    """
    from app.domain.submission.models import Submission, SubmissionVersion

    resource_stmt = select(Resource.id).where(
        Resource.id == resource_id,
        Resource.tenant_id == tenant_id,
    )
    for condition in public_conditions():
        resource_stmt = resource_stmt.where(condition)
    if (await db.execute(resource_stmt)).scalar_one_or_none() is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found")

    event_rows = (
        (
            await db.execute(
                select(ResourcePublicEvent)
                .where(
                    ResourcePublicEvent.tenant_id == tenant_id,
                    ResourcePublicEvent.resource_id == resource_id,
                )
                .order_by(
                    desc(
                        func.coalesce(
                            ResourcePublicEvent.effective_at, ResourcePublicEvent.created_at
                        )
                    ),
                    desc(ResourcePublicEvent.id),
                )
            )
        )
        .scalars()
        .all()
    )

    submission_ids = (
        (
            await db.execute(
                select(Submission.id).where(
                    Submission.tenant_id == tenant_id,
                    Submission.resource_id == resource_id,
                )
            )
        )
        .scalars()
        .all()
    )
    versions: list[ResourceVersionItem] = []
    if submission_ids:
        version_rows = (
            (
                await db.execute(
                    select(SubmissionVersion)
                    .where(
                        SubmissionVersion.tenant_id == tenant_id,
                        SubmissionVersion.submission_id.in_(submission_ids),
                    )
                    .order_by(SubmissionVersion.version.asc())
                )
            )
            .scalars()
            .all()
        )
        versions = [
            ResourceVersionItem(
                version=row.version,
                note=row.note,
                created_at=row.created_at,
            )
            for row in version_rows
        ]

    return ResourceHistoryResponse(
        events=[
            ResourcePublicEventResponse(
                id=row.id,
                resource_id=row.resource_id,
                event_type=row.event_type,
                title=row.title,
                body=row.body,
                effective_at=row.effective_at,
                created_at=row.created_at,
            )
            for row in event_rows
        ],
        versions=versions,
        retracted=any(row.event_type == "retraction" for row in event_rows),
    )


@router.post(
    "/{resource_id}/events",
    response_model=ResourcePublicEventResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_resource_public_event(
    resource_id: int,
    body: ResourcePublicEventCreate,
    db: AsyncSession = Depends(get_db),
    current_admin: User = Depends(require_admin),
    tenant_id: int = Depends(require_tenant_id),
) -> ResourcePublicEventResponse:
    """内容整理登记公开变更；事件只追加，不覆盖历史。"""
    resource = (
        await db.execute(
            select(Resource).where(
                Resource.id == resource_id,
                Resource.tenant_id == tenant_id,
            )
        )
    ).scalar_one_or_none()
    if resource is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found")
    event = ResourcePublicEvent(
        tenant_id=tenant_id,
        resource_id=resource_id,
        event_type=body.event_type,
        title=body.title.strip(),
        body=body.body.strip(),
        effective_at=body.effective_at,
        created_by=current_admin.id,
    )
    db.add(event)
    await db.flush()
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=current_admin.id,
            action=f"catalog.public_event.{body.event_type}",
            target_type="resource",
            target_id=str(resource_id),
            payload={"event_id": event.id, "title": body.title.strip()},
        )
    )
    await notify_publication(
        db,
        tenant_id=tenant_id,
        resources=[resource],
        notify_authors=True,
        event_type=body.event_type,
    )
    await db.commit()
    await db.refresh(event)
    return ResourcePublicEventResponse(
        id=event.id,
        resource_id=event.resource_id,
        event_type=event.event_type,
        title=event.title,
        body=event.body,
        effective_at=event.effective_at,
        created_at=event.created_at,
    )


@router.get("/editorial", response_model=ResourceListResponse)
async def list_editorial(
    limit: int = Query(default=20, ge=1, le=50),
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_current_user_optional),
) -> ResourceListResponse:
    """Return the editor-curated reading pool.

    ``featured_rank`` is deliberately separate from ``created_at``: the
    homepage should surface the pieces an editor thinks are worth reading,
    not whatever was published last. Only rows explicitly placed in the
    pool are returned; an empty pool is a valid state (the frontend then
    falls back to the latest published piece).
    """
    tenant_id = require_tenant_id()
    stmt = select(Resource).where(
        Resource.tenant_id == tenant_id,
        Resource.featured_rank.is_not(None),
    )
    if not (viewer and viewer.is_admin):
        for condition in public_conditions():
            stmt = stmt.where(condition)
    stmt = stmt.order_by(Resource.featured_rank.asc(), Resource.created_at.desc()).limit(limit)
    rows = list((await db.execute(stmt)).scalars().all())
    return ResourceListResponse(
        data=[ResourceResponse.model_validate(row) for row in rows],
        meta=PaginationMeta(
            total=len(rows),
            page=1,
            page_size=len(rows) or 1,
            total_pages=1 if rows else 0,
        ),
    )


class RelatedResourceCard(BaseModel):
    id: int
    title: str
    short_title: str | None = None
    type: str
    discipline: str
    year: int
    cover_image: str | None = None
    author_name: str
    reason: str


class RelatedResourceResponse(BaseModel):
    data: list[RelatedResourceCard]


@router.get("/{resource_id}/related", response_model=RelatedResourceResponse)
async def related_resources(
    resource_id: int,
    limit: int = Query(default=4, ge=1, le=8),
    db: AsyncSession = Depends(get_db),
    _viewer: User | None = Depends(get_current_user_optional),
) -> RelatedResourceResponse:
    """A small, explainable reading trail after the article.

    No collaborative-filtering theatre: candidates share a tag, an author or
    a discipline with the current piece, and every card states which of those
    it matched. A reader can reject the reason, not just the recommendation.
    """
    tenant_id = require_tenant_id()
    target = (
        await db.execute(
            select(Resource).where(
                Resource.id == resource_id,
                Resource.tenant_id == tenant_id,
                *public_conditions(),
            )
        )
    ).scalar_one_or_none()
    if target is None:
        raise HTTPException(status_code=404, detail="作品不存在或尚未公开")

    target_tags = [str(tag) for tag in (target.tags or []) if str(tag).strip()]
    target_keywords = [str(k) for k in (target.keywords or []) if str(k).strip()][:4]
    clauses = [Resource.discipline == target.discipline]
    if target.owner_id is not None:
        clauses.append(Resource.owner_id == target.owner_id)
    if target.authors:
        clauses.append(cast(Resource.authors, Text).ilike(f'%"{target.authors[0]}"%'))
    if target.subdiscipline:
        clauses.append(Resource.subdiscipline == target.subdiscipline)
    for tag in target_tags[:4]:
        clauses.append(cast(Resource.tags, Text).ilike(f'%"{tag}"%'))
    # 作者填的关键词比公开标签多得多：只用标签找邻居，长尾作品几乎没有同类，
    # 推荐就会退化成「同一个作者」。关键词进来以后同主题的候选才够用。
    for kw in target_keywords:
        clauses.append(cast(Resource.keywords, Text).ilike(f'%"{kw}"%'))

    rows = (
        (
            await db.execute(
                select(Resource)
                .where(
                    Resource.tenant_id == tenant_id,
                    Resource.id != target.id,
                    *public_conditions(),
                    or_(*clauses),
                )
                .order_by(Resource.publish_at.desc(), Resource.id.desc())
                .limit(120)
            )
        )
        .scalars()
        .all()
    )
    if not rows:
        return RelatedResourceResponse(data=[])

    owner_ids = {row.owner_id for row in rows if row.owner_id}
    if target.owner_id:
        owner_ids.add(target.owner_id)
    owners = (
        (await db.execute(select(User).where(User.tenant_id == tenant_id, User.id.in_(owner_ids))))
        .scalars()
        .all()
        if owner_ids
        else []
    )
    owner_map = {row.id: row for row in owners}

    ranked: list[tuple[float, Resource, str]] = []
    for row in rows:
        shared = [tag for tag in target_tags if tag in (row.tags or [])]
        shared_kw = [kw for kw in target_keywords if kw in (row.keywords or [])]
        same_owner = target.owner_id is not None and row.owner_id == target.owner_id
        same_author = bool(target.authors and row.authors and target.authors[0] == row.authors[0])
        score = len(shared) * 4.0
        score += len(shared_kw) * 2.5
        if target.subdiscipline and row.subdiscipline == target.subdiscipline:
            score += 2.0
        if row.discipline == target.discipline:
            score += 2.0
        # 同作者曾经给 +4.0，比同标签还高，结果一篇作品下面四条推荐全是
        # 同一个人的其他文章——读者看到的是「作者作品集」，不是「同类阅读」。
        # 作者是弱信号，压到 +1.2：只有内容确实沾不上边时才靠它兜底。
        if same_owner or same_author:
            score += 1.2
        if score <= 0:
            continue
        if shared:
            reason = f"同标签 · {shared[0]}"
        elif shared_kw:
            reason = f"同关键词 · {shared_kw[0]}"
        elif target.subdiscipline and row.subdiscipline == target.subdiscipline:
            reason = f"同子学科 · {row.subdiscipline}"
        elif row.discipline == target.discipline:
            reason = "同一方向"
        else:
            reason = "同一个作者"
        ranked.append((score, row, reason))

    ranked.sort(key=lambda item: (item[0], item[1].publish_at or item[1].created_at), reverse=True)

    # 单个作者最多占两条：二十七篇里有作者写了八篇，不设配额时一个名字就能
    # 占满整块推荐位，跨方向的发现能力就没了。凑不满 limit 时再放开补齐。
    picked: list[tuple[float, Resource, str]] = []
    spill: list[tuple[float, Resource, str]] = []
    owner_count: dict[int, int] = {}
    for item in ranked:
        if len(picked) >= limit:
            break
        key = item[1].owner_id
        if key is not None and owner_count.get(key, 0) >= 2:
            spill.append(item)
            continue
        picked.append(item)
        if key is not None:
            owner_count[key] = owner_count.get(key, 0) + 1
    if len(picked) < limit:
        picked.extend(spill[: limit - len(picked)])

    cards: list[RelatedResourceCard] = []
    for _score, row, reason in picked:
        owner = owner_map.get(row.owner_id) if row.owner_id else None
        author_name = (
            (owner.display_name or owner.username) if owner else ((row.authors or ["佚名"])[0])
        )
        cards.append(
            RelatedResourceCard(
                id=row.id,
                title=row.title,
                short_title=row.short_title,
                type=row.type,
                discipline=row.discipline,
                year=row.year,
                cover_image=row.cover_image,
                author_name=author_name,
                reason=reason,
            )
        )
    return RelatedResourceResponse(data=cards)


@router.get("/{resource_id}", response_model=ResourceResponse)
async def get_resource(
    resource_id: int,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_current_user_optional),
) -> ResourceResponse:
    """Get a single resource by id (published-only for the public; editors
    and the linked submission's author may preview unpublished records)."""
    tenant_id = require_tenant_id()
    stmt = select(Resource).where(
        Resource.id == resource_id,
        Resource.tenant_id == tenant_id,
    )
    can_preview_unpublished = bool(viewer and viewer.is_admin)
    if viewer is None or not viewer.is_admin:
        # 404 rather than 403: an unpublished record should not even
        # confirm its existence to the public. Editors and the linked
        # submission's author may preview drafts (刊前预览).
        can_preview_unpublished = await _can_preview_unpublished(db, viewer, resource_id, tenant_id)
        if not can_preview_unpublished:
            for condition in public_conditions():
                stmt = stmt.where(condition)
    result = await db.execute(stmt)
    resource = result.scalar_one_or_none()
    if resource is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found")
    is_public = await is_public_resource(db, resource, tenant_id)
    if not can_preview_unpublished and not is_public:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found")
    response = ResourceResponse.model_validate(resource)
    # Whether a downloadable manuscript exists: the file endpoint only
    # serves resources backed by a submission, so check that link once
    # here instead of letting the UI probe and collect a 404.
    from app.domain.submission.models import Submission

    # “可下载”不等于“还留着作者原件”：2.0 退役原件后，有 Markdown 就能
    # 生成规范化 Word/PDF；持久预览资产同样算可下载。此前只查 file_path，
    # 导致 5 篇原始件缺失的文章在 UI 上被误判为不可下载。
    has_file = (
        bool(resource.preview_docx_path)
        or (
            await db.execute(
                select(Submission.id)
                .where(
                    Submission.resource_id == resource.id,
                    Submission.tenant_id == tenant_id,
                    or_(
                        Submission.file_path.is_not(None),
                        Submission.markdown_path.is_not(None),
                    ),
                )
                .limit(1)
            )
        ).scalar_one_or_none()
        is not None
    )
    response.has_file = has_file
    # “有原件记录”不等于“原件还在”。2.0 清理历史原件后，部分 submission
    # 仍保留 file_path，前端据此显示“下载作者原件”却只能拿到 404。这里
    # 以存储层实际存在为准，缺件的文章不再暴露死入口；存储暂时不可用时
    # 也按不可用处理，宁可少显示一个按钮，也不让读者点进错误页。
    original_path = (
        await db.execute(
            select(Submission.file_path)
            .where(
                Submission.resource_id == resource.id,
                Submission.tenant_id == tenant_id,
                Submission.file_path.is_not(None),
                Submission.file_path != "",
            )
            .limit(1)
        )
    ).scalar_one_or_none()
    has_original = False
    if original_path:
        try:
            from app.core.storage import get_storage

            has_original = await get_storage().exists(original_path)
        except Exception:
            logger.warning(
                "catalog_original_exists_failed resource_id=%s", resource.id, exc_info=True
            )
            has_original = False
    response.has_original = has_original
    response.has_preview = bool(resource.preview_docx_path and resource.preview_pdf_path)
    has_markdown = (
        await db.execute(
            select(Submission.id)
            .where(
                Submission.resource_id == resource.id,
                Submission.tenant_id == tenant_id,
                Submission.markdown_path.is_not(None),
            )
            .limit(1)
        )
    ).scalar_one_or_none()
    response.has_markdown = has_markdown is not None

    # 作者在自己的文章页上直接看到「修订」入口：投稿编号只对本人下发，
    # 且只在作品此刻真的公开可改时返回（已刊出、非未来排期、未被撤回）。
    if viewer is not None and is_public:
        response.revision_submission_id = (
            await db.execute(
                select(Submission.id)
                .where(
                    Submission.resource_id == resource.id,
                    Submission.tenant_id == tenant_id,
                    Submission.submitted_by == viewer.id,
                    Submission.status == "accepted",
                )
                .order_by(Submission.id.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        # 管理员/编辑部从公开文章页直接介入正文：只要这篇不是他本人写的，
        # 额外下发对应的已通过投稿编号，前端据此展示常驻「编辑文章」入口。
        # 作者本人仍走上面的修订入口（保留扣积分语义）。
        if response.revision_submission_id is None and (
            viewer.is_admin or await user_has_editor_access(db, viewer)
        ):
            response.staff_edit_submission_id = (
                await db.execute(
                    select(Submission.id)
                    .where(
                        Submission.resource_id == resource.id,
                        Submission.tenant_id == tenant_id,
                        Submission.status == "accepted",
                    )
                    .order_by(Submission.id.desc())
                    .limit(1)
                )
            ).scalar_one_or_none()
    from app.domain.gamification.showcase import author_medals

    response.author_medals = await author_medals(
        db,
        tenant_id,
        {
            a.user_id: a.username
            for a in response.authors_detail or []
            if a.claimed and a.user_id and a.username
        },
    )
    engagement = (await compute_engagement(db, [resource])).get(resource.id)
    if engagement is not None:
        response.reads = engagement.reads
        response.downloads = engagement.downloads
        response.saves = engagement.saves
        response.r_index = engagement.r_index
        response.quartile = engagement.quartile
    # 评分细则与分区口径只对互评/编辑端可见：作者与普通读者（含匿名）
    # 不下发 quality_* / quartile。前端再按角色 gate 渲染，避免占位卡片。
    can_see_scores = viewer is not None and (
        PERMISSION_RANK[await effective_permission_role(db, viewer)] >= PERMISSION_RANK["reviewer"]
    )
    if not can_see_scores:
        # 评分总表可公开（用于阅读端展示档位），但评分细则与分区口径只给
        # 互评/编辑端；普通读者不下发 breakdown / quartile。
        response.quality_breakdown = None
    return response


@router.get("/{resource_id}/reviews", response_model=PublicReviewResponse)
async def get_resource_public_reviews(
    resource_id: int,
    db: AsyncSession = Depends(get_db),
) -> PublicReviewResponse:
    """公开评审：已刊出文章的审稿意见与作者回复。

    只下发 ``comments_to_author``、推荐结论和署名状态；``comments_to_editor``
    与评分明细保持内部。审稿人未主动署名时只显示稳定匿名序号，历史报告
    （迁移前默认匿名）不会被动公开身份。退回/重投留下的 cancelled 轮次
    只要报告仍在就一并公开；同资源多投稿只绑定最新一条已通过记录，避免
    把不同作者的意见与回复拼在一起。
    """
    tenant_id = require_tenant_id()
    resource = (
        await db.execute(
            select(Resource).where(
                Resource.id == resource_id,
                Resource.tenant_id == tenant_id,
            )
        )
    ).scalar_one_or_none()
    if not await is_public_resource(db, resource, tenant_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found")

    # 撤回事件是文章页的硬下架语义：正文仍可读用于引用溯源，但评审区
    # 已由前端隐藏。公开 API 必须与页面同口径，不能让直接调用绕过。
    retraction_id = (
        await db.execute(
            select(ResourcePublicEvent.id)
            .where(
                ResourcePublicEvent.tenant_id == tenant_id,
                ResourcePublicEvent.resource_id == resource_id,
                ResourcePublicEvent.event_type == "retraction",
            )
            .limit(1)
        )
    ).scalar_one_or_none()
    if retraction_id is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found")

    from app.domain.review.models import ReviewAssignment, ReviewReport
    from app.domain.submission.models import Submission

    # 一部作品正常只有一条投稿记录；历史迁移/认领可能留下同资源多条。
    # 公开页必须绑定其中一条，不能把不同作者的意见和回复拼在一起。
    submissions = (
        await db.execute(
            select(
                Submission.id,
                Submission.status,
                Submission.author_response,
                Submission.author_response_at,
            ).where(
                Submission.resource_id == resource_id,
                Submission.tenant_id == tenant_id,
            )
        )
    ).all()
    submission_ids = [row[0] for row in submissions]

    rows = (
        await db.execute(
            select(
                ReviewReport,
                ReviewAssignment.round,
                ReviewAssignment.reviewer_id,
                ReviewAssignment.submission_id,
                User.display_name,
                User.username,
            )
            .join(ReviewAssignment, ReviewReport.assignment_id == ReviewAssignment.id)
            .join(User, User.id == ReviewAssignment.reviewer_id)
            .where(
                ReviewAssignment.tenant_id == tenant_id,
                ReviewReport.tenant_id == tenant_id,
                ReviewAssignment.submission_id.in_(submission_ids),
                # 退回/重投会把上一轮 assignment 置 cancelled 但保留报告。
                # 这些是真实发生过的评审轮次，公开页不能只留最后一轮。
                ReviewAssignment.status.in_(("completed", "cancelled")),
            )
            .order_by(ReviewAssignment.round, ReviewReport.submitted_at, ReviewReport.id)
        )
    ).all()

    reports_by_submission: dict[int, list[tuple[Any, ...]]] = {}
    for row in rows:
        reports_by_submission.setdefault(row[3], []).append(row)

    # 取最新一条已通过记录；同资源多投稿时不能把旧作者的意见/回复
    # 混到当前文章上。没有已通过记录才退到最新关联投稿。
    primary = min(
        submissions,
        key=lambda row: (
            0 if row[1] in ("accepted",) else 1,
            -row[0],
        ),
        default=None,
    )
    primary_id = primary[0] if primary else None
    author_response = primary[2] if primary else None
    author_response_at = primary[3] if primary else None

    reports: list[PublicReviewItem] = []
    anonymous_labels: dict[int, str] = {}
    anonymous_reviewer_ids: list[int] = []
    seen_anonymous: set[int] = set()
    for (
        report,
        _round_no,
        reviewer_id,
        _submission_id,
        _display_name,
        _username,
    ) in reports_by_submission.get(primary_id, []):
        if report.is_anonymous and reviewer_id not in seen_anonymous:
            seen_anonymous.add(reviewer_id)
            anonymous_reviewer_ids.append(reviewer_id)
    for reviewer_id in anonymous_reviewer_ids:
        anonymous_labels[reviewer_id] = f"匿名审稿人 {len(anonymous_labels) + 1}"

    for (
        report,
        round_no,
        reviewer_id,
        _submission_id,
        display_name,
        username,
    ) in reports_by_submission.get(primary_id, []):
        if report.is_anonymous:
            # 只给匿名报告编号，避免“署名审稿人”占掉 1 号后读者看到
            # 一个没有 1 号的“匿名审稿人 2”。同一审稿成员跨轮仍保持
            # 同一个匿名序号，不能因为交了两轮就被读者误读成两个人。
            label = anonymous_labels[reviewer_id]
        else:
            label = display_name or username or "署名审稿人"
        reports.append(
            PublicReviewItem(
                id=report.id,
                round=round_no or 1,
                recommendation=report.recommendation,
                comments_to_author=report.comments_to_author,
                reviewer_anonymous=report.is_anonymous,
                reviewer_label=label,
                submitted_at=report.submitted_at,
            )
        )

    return PublicReviewResponse(
        resource_id=resource_id,
        reports=reports,
        author_response=author_response,
        author_response_at=author_response_at,
    )


def _validate_author_meta_alignment(authors: list[str], metas: list[Any] | None) -> None:
    """authors_meta 的前 N 位姓名必须与 authors 逐位一致。

    ``authors`` 是展示与归属的唯一权威。结构化位若带着另一个名字，
    按位落库会把 ORCID/认领挂到错误的人；这里直接 422，要求调用方
    先对齐姓名，而不是让服务端猜。
    """
    if metas is None:
        return
    if len(metas) > len(authors):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="authors_meta 不能比 authors 更长",
        )
    for index, meta in enumerate(metas):
        raw_name = meta.get("name") if isinstance(meta, dict) else getattr(meta, "name", "")
        name = str(raw_name or "").strip()
        expected = str(authors[index] or "").strip()
        if name != expected:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=(
                    f"authors_meta 第 {index + 1} 位姓名「{name}」与 authors 的「{expected}」不一致"
                ),
            )


@router.post("", response_model=ResourceResponse, status_code=status.HTTP_201_CREATED)
async def create_resource(
    payload: ResourceCreate,
    db: AsyncSession = Depends(get_db),
    current_admin: User = Depends(require_admin),
) -> ResourceResponse:
    """Create a new resource (admin only)."""
    tenant_id = require_tenant_id()
    _validate_author_meta_alignment(payload.authors, payload.authors_meta)
    # AnyHttpUrl → str：SQLite 默认 DBAPI 不识别 Pydantic 的 Url 类型，
    # PostgreSQL 那边 asyncpg 倒是接受，但为保持两库行为一致统一转 str。
    # Ontology check: discipline must exist; if subdiscipline is
    # given, it must belong to the chosen discipline. Fails with
    # HTTP 422 on miss so the client gets a clear, actionable
    # error instead of a silent typo landing in the DB.
    from app.domain.catalog.onto import (
        DisciplineNotFound,
        SubdisciplineMismatch,
        assert_discipline_valid,
        assert_subdiscipline_matches,
    )

    try:
        discipline_row = await assert_discipline_valid(
            db,
            tenant_id=tenant_id,
            discipline_name=payload.discipline,
        )
        # If ontology is unconfigured (no disciplines registered),
        # discipline_row is None — skip subdiscipline check too.
        if payload.subdiscipline and discipline_row is not None:
            await assert_subdiscipline_matches(
                db,
                tenant_id=tenant_id,
                discipline=discipline_row,
                subdiscipline_name=payload.subdiscipline,
            )
    except DisciplineNotFound as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)
        ) from exc
    except SubdisciplineMismatch as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)
        ) from exc

    # 单一权威口径：content_track 权威，content_category 由 track 推导。
    # paper 强制 academic；essay 只允许 fun/rant（缺省 fun）。
    from app.core.tracks import canonicalize_track_category

    # 只接受 content_track 作为赛道输入；content_category 仅对 essay 的 fun/rant
    # 细分有意义，不能反过来推导赛道。
    ct_track, ct_category = canonicalize_track_category(
        payload.content_track,
        payload.content_category if payload.content_track == "essay" else None,
    )
    ct_genre = None
    if ct_track == "essay":
        ct_genre = payload.content_genre or classify_essay_genre(
            payload.title, category=ct_category
        )
    resource = Resource(
        tenant_id=tenant_id,
        slug=payload.slug,
        type=payload.type,
        track=payload.track,
        title=payload.title,
        authors=payload.authors,
        year=payload.year,
        venue=payload.venue,
        discipline=payload.discipline,
        subdiscipline=payload.subdiscipline,
        article_section=payload.article_section,
        issue_part=payload.issue_part,
        tags=payload.tags,
        abstract=payload.abstract,
        preview=payload.preview,
        short_title=payload.short_title,
        editor_note=payload.editor_note,
        discussion_prompt=payload.discussion_prompt,
        featured_rank=payload.featured_rank,
        reading_path=payload.reading_path,
        download_url=str(payload.download_url) if payload.download_url else None,
        external_url=str(payload.external_url) if payload.external_url else None,
        doi=payload.doi,
        license=payload.license,
        author_contributions=payload.author_contributions,
        funding=payload.funding,
        coi_statement=payload.coi_statement,
        data_availability=payload.data_availability,
        volume=payload.volume,
        issue=payload.issue,
        pages=payload.pages,
        issn=payload.issn,
        isbn=payload.isbn,
        publisher=payload.publisher,
        short_container_title=payload.short_container_title,
        keywords=payload.keywords,
        language=payload.language,
        publication_status=payload.publication_status,
        publish_at=payload.publish_at,
        quality_score=payload.quality_score,
        quality_grade=payload.quality_grade,
        quality_breakdown=payload.quality_breakdown,
        absurdity_index=payload.absurdity_index,
        cover_image=payload.cover_image,
        cover_theme=payload.cover_theme,
        content_track=ct_track,
        content_category=ct_category,
        content_genre=ct_genre,
        authors_meta=(
            [m.model_dump() for m in payload.authors_meta]
            if payload.authors_meta is not None
            else None
        ),
    )
    # 后台手工建的文章也必须有等长署名位：否则认领状态会按“旧数据”
    # 兜底，后台补的 ORCID/机构在下一次认领时被无意丢掉。
    sync_author_meta(resource)
    db.add(resource)
    try:
        # flush 触发唯一约束（slug/doi 撞车）：必须在 try 内，让 IntegrityError
        # 转成 409 而不是 500；begin_nested 让 flush 失败后事务仍可回滚续用。
        async with db.begin_nested():
            await db.flush()
        await sync_resource_issue(db, resource)
        # Audit: log identifiers only — full payload is the Resource row itself.
        # 与资源写入同一事务（S-3）：第二个 commit 挂掉不会留下「有变更无审计」。
        db.add(
            AuditLog(
                tenant_id=current_admin.tenant_id,
                actor_user_id=current_admin.id,
                action="catalog.resource.create",
                target_type="resource",
                target_id=str(resource.id),
                payload={"slug": resource.slug, "title": resource.title},
            )
        )
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=_conflict_detail(exc),
        ) from exc
    await db.refresh(resource)
    await fulltext.index_resource(resource)  # best-effort, never raises
    return ResourceResponse.model_validate(resource)


@router.patch("/{resource_id}", response_model=ResourceResponse)
async def update_resource(
    resource_id: int,
    payload: ResourceUpdate,
    db: AsyncSession = Depends(get_db),
    current_admin: User = Depends(require_admin),
) -> ResourceResponse:
    """Update an existing resource (admin only)."""
    tenant_id = require_tenant_id()
    result = await db.execute(
        select(Resource).where(
            Resource.id == resource_id,
            Resource.tenant_id == tenant_id,
        )
    )
    resource = result.scalar_one_or_none()
    if resource is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found")

    update_data: dict[str, Any] = payload.model_dump(exclude_unset=True)
    if "authors" in update_data and not update_data["authors"]:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="authors 至少保留 1 位作者",
        )
    if update_data.get("authors_meta") is not None:
        effective_authors = update_data.get("authors") or resource.authors or []
        _validate_author_meta_alignment(effective_authors, update_data["authors_meta"])
        incoming_metas = list(update_data["authors_meta"])
        # 只提交前几位结构化信息时，未提交的尾位按姓名沿用旧数据；
        # 不能因为列表短就把后面作者的 ORCID/认领一起抹掉。
        if len(incoming_metas) < len(effective_authors):
            old_meta = normalized_author_meta(resource)
            old_by_name = {
                str(entry.get("name") or "").strip(): entry
                for entry in old_meta
                if str(entry.get("name") or "").strip()
            }
            merged_metas = []
            for index, author in enumerate(effective_authors):
                if index < len(incoming_metas):
                    merged_metas.append(incoming_metas[index])
                else:
                    merged_metas.append(dict(old_by_name.get(str(author).strip(), {})))
            update_data["authors_meta"] = merged_metas
    previous_meta = normalized_author_meta(resource) if "authors" in update_data else None
    # AnyHttpUrl → str（同 create_resource 的处理）
    for url_field in ("download_url", "external_url"):
        if url_field in update_data and update_data[url_field] is not None:
            update_data[url_field] = str(update_data[url_field])

    # Ontology check on update: if discipline is being changed (or
    # subdiscipline alone is being changed while discipline is
    # carried over from the existing row), validate both against
    # the controlled vocabulary.
    if "discipline" in update_data or "subdiscipline" in update_data:
        from app.domain.catalog.onto import (
            DisciplineNotFound,
            SubdisciplineMismatch,
            assert_discipline_valid,
            assert_subdiscipline_matches,
        )

        effective_discipline = update_data.get("discipline", resource.discipline)
        effective_subdiscipline = update_data.get("subdiscipline", resource.subdiscipline)
        try:
            discipline_row = await assert_discipline_valid(
                db,
                tenant_id=tenant_id,
                discipline_name=effective_discipline,
            )
            # If ontology is unconfigured (no disciplines registered),
            # discipline_row is None — skip subdiscipline check too.
            if effective_subdiscipline and discipline_row is not None:
                await assert_subdiscipline_matches(
                    db,
                    tenant_id=tenant_id,
                    discipline=discipline_row,
                    subdiscipline_name=effective_subdiscipline,
                )
        except DisciplineNotFound as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=str(exc),
            ) from exc
        except SubdisciplineMismatch as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=str(exc),
            ) from exc

    for field, value in update_data.items():
        setattr(resource, field, value)

    # 作者名单或结构化署名位变更后必须同步重建：只改 authors 时按姓名
    # 保留原认领位，避免把 A 的认领错误挪到改了顺序后的 B 身上。
    if "authors" in update_data and "authors_meta" not in update_data:
        sync_author_meta(resource, preserve_meta=previous_meta)
    elif "authors" in update_data or "authors_meta" in update_data:
        sync_author_meta(resource)

    # 单一权威口径：PATCH 动了 track / category 任一者，落库前统一规范化。
    # track 权威胜出；只传 category 时按类别回推赛道（academic→paper，
    # fun/rant→essay）；paper 恒 academic，essay 缺省 fun。
    if "content_track" in update_data or "content_category" in update_data:
        from app.core.tracks import canonicalize_track_category

        resource.content_track, resource.content_category = canonicalize_track_category(
            update_data.get("content_track", resource.content_track),
            update_data.get("content_category", resource.content_category),
        )

    # 文体的生命周期跟着赛道走：论文轨清空；娱乐轨没传就按标题补一个初值。
    if resource.content_track == "paper":
        resource.content_genre = None
    else:
        incoming_genre = update_data.get("content_genre")
        if incoming_genre:
            resource.content_genre = incoming_genre
        elif not resource.content_genre:
            resource.content_genre = classify_essay_genre(
                resource.title, category=resource.content_category, resource_id=resource.id
            )

    await sync_resource_issue(db, resource)

    # Audit: record which fields the admin touched (values may be large,
    # so we log field names only; the Resource row keeps the new state).
    # 与业务变更同一事务：审计失败 = 变更失败，不留无审计的静默修改。
    db.add(
        AuditLog(
            tenant_id=current_admin.tenant_id,
            actor_user_id=current_admin.id,
            action="catalog.resource.update",
            target_type="resource",
            target_id=str(resource.id),
            payload={"fields": list(update_data.keys())},
        )
    )
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=_conflict_detail(exc),
        ) from exc
    await db.refresh(resource)
    # 题录或赛道改了，旧预览就可能与网页不一致。重建立刻做，失败留给
    # 后台巡检；不把管理员的保存请求卡在错误上。
    try:
        from app.domain.catalog.preview_assets import ensure_resource_preview
        from app.domain.submission.models import Submission

        linked_md = (
            await db.execute(
                select(Submission.id)
                .where(
                    Submission.resource_id == resource.id,
                    Submission.tenant_id == resource.tenant_id,
                    Submission.markdown_path.is_not(None),
                    Submission.markdown_path != "",
                )
                .limit(1)
            )
        ).scalar_one_or_none()
        if linked_md is not None:
            await ensure_resource_preview(db, resource, force=True)
            await db.commit()
            await db.refresh(resource)
    except Exception:
        await db.rollback()
        # rollback 会让 resource 全部属性过期；不同步刷回来，后面的
        # fulltext 与响应序列化会在异步上下文里触发懒加载 MissingGreenlet。
        await db.refresh(resource)
        logger.warning("catalog_preview_refresh_failed", resource_id=resource_id, exc_info=True)
    await fulltext.index_resource(resource)  # best-effort, never raises
    return ResourceResponse.model_validate(resource)


@router.delete("/{resource_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_resource(
    resource_id: int,
    db: AsyncSession = Depends(get_db),
    current_admin: User = Depends(require_admin),
) -> None:
    """Delete a resource (admin only)."""
    tenant_id = require_tenant_id()
    result = await db.execute(
        select(Resource).where(
            Resource.id == resource_id,
            Resource.tenant_id == tenant_id,
        )
    )
    resource = result.scalar_one_or_none()
    if resource is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found")
    # Capture identifying info before the row is deleted so the audit
    # entry can still describe what was removed.
    deleted_slug = resource.slug
    deleted_title = resource.title
    preview_keys = [k for k in (resource.preview_docx_path, resource.preview_pdf_path) if k]
    await db.delete(resource)
    db.add(
        AuditLog(
            tenant_id=current_admin.tenant_id,
            actor_user_id=current_admin.id,
            action="catalog.resource.delete",
            target_type="resource",
            target_id=str(resource_id),
            payload={"slug": deleted_slug, "title": deleted_title},
        )
    )
    await db.commit()
    # 先提交再撤索引：提交失败时库里还有这条记录，索引也应当还在；
    # 反过来（先撤索引再提交）一旦 commit 失败，搜索结果就凭空少一篇。
    await fulltext.unindex_resource(resource_id)  # best-effort, never raises
    if preview_keys:
        from app.core.storage import get_storage

        storage = get_storage()
        for key in preview_keys:
            try:
                await storage.delete(key)
            except Exception:
                logger.warning("catalog_preview_delete_failed", extra={"key": key}, exc_info=True)


# ---------------------------------------------------------------------------
# 作者认领（Author Claim）
#
# 早期文章由编辑部批量导入，authors 是字符串数组、与站内账号无关。
# 本组端点让作者能认领这类"无人认领"的文章：登通过户对资源发起认领
# → 编辑部批准后自动创建一条关联作品记录（submitted_by = 认领人），从此
# "我的文章"、通过统计、刊前预览等基于 Submission 链路的功能全部生效。
# ---------------------------------------------------------------------------


class ClaimCreate(BaseModel):
    note: str | None = Field(default=None, max_length=2000)
    # P1：申请人认领的作者位（1-based）与认领证据。
    author_position: int | None = Field(default=None, ge=1)
    evidence_type: Literal["email", "orcid", "manuscript_id"] | None = None
    evidence_value: str | None = Field(default=None, max_length=255)


async def _notify_editors(
    db: AsyncSession,
    tenant_id: UUID,
    *,
    title: str,
    body: str,
    type_: str,
    related_id: str,
    related_type: str = "resource",
) -> None:
    """给本租户全部活跃编辑（含 admin）发一条通知（随调用方事务提交）。"""
    from app.domain.notifications import services as notifications
    from app.domain.submission.editor_recipients import editor_recipients

    editors = await editor_recipients(db, tenant_id)
    for editor in editors:
        await notifications.create(
            db,
            tenant_id=tenant_id,
            user_id=editor.id,
            type_=type_,
            title=title,
            body=body,
            related_type=related_type,
            related_id=related_id,
        )


async def _resource_claim_state(
    db: AsyncSession, resource: Resource, viewer: User | None
) -> dict[str, object]:
    """汇总一篇资源当前的认领/共同署名状态（claim-status 与 claim 共用）。

    口径：
    - 无 owner：未认领的存量稿，走原“作者认领”；
    - 有 owner 且还有未绑定署名位：第 2..N 作者可申领共同署名；
    - 有 owner、署名位都绑完、或查看者就是 owner：只显示已归属，不再开放。
    """
    from app.domain.catalog.author_meta import normalized_author_meta

    meta = normalized_author_meta(resource)
    author_positions = [
        {
            "position": index + 1,
            "name": entry.get("name") or "",
            "claimed": bool(entry.get("claimed")),
        }
        for index, entry in enumerate(meta)
    ]
    # 旧数据没有 authors_meta：单作者稿的主归属人就是第 1 位；
    # 多作者且匹配不到 owner 的实际位置时保留全部未绑定，交给认领审批核对。
    if (
        resource.owner_id is not None
        and len(author_positions) == 1
        and not author_positions[0]["claimed"]
    ):
        author_positions[0]["claimed"] = True
    available = [item for item in author_positions if not item["claimed"]]

    pending = (
        (
            await db.execute(
                select(AuthorClaim)
                .where(
                    AuthorClaim.resource_id == resource.id,
                    AuthorClaim.tenant_id == resource.tenant_id,
                    AuthorClaim.status == "pending",
                )
                .order_by(AuthorClaim.created_at.asc())
            )
        )
        .scalars()
        .all()
    )

    mine = None
    if viewer is not None:
        for row in pending:
            if row.user_id == viewer.id:
                mine = {
                    "id": row.id,
                    "status": row.status,
                    "author_position": row.author_position,
                    "evidence_type": row.evidence_type,
                    "evidence_value": row.evidence_value,
                    "note": row.note,
                    "created_at": row.created_at,
                }
                break

    owner = None
    owner_name = None
    if resource.owner_id is not None:
        owner_name = (
            await db.execute(select(User.username).where(User.id == resource.owner_id))
        ).scalar_one_or_none()
        owner = {"user_id": resource.owner_id, "username": owner_name, "claimed": True}

    if resource.owner_id is None:
        if pending:
            return {
                "claimable": False,
                "state": "pending_review",
                "mode": "owner",
                "mine": mine,
                "owner": None,
                "author_positions": author_positions,
            }
        return {
            "claimable": True,
            "state": "open",
            "mode": "owner",
            "mine": None,
            "owner": None,
            "author_positions": author_positions,
        }

    # 已归属：作者本人不再看到申领入口；其他署名位未绑定时开放共同署名。
    if viewer is not None and viewer.id == resource.owner_id:
        return {
            "claimable": False,
            "state": "claimed",
            "mode": "owner",
            "mine": None,
            "owner": owner,
            "author_positions": author_positions,
        }
    pending_positions = {int(row.author_position or 1) for row in pending}
    for item in author_positions:
        item["pending"] = int(item["position"]) in pending_positions
    open_positions = [item for item in available if int(item["position"]) not in pending_positions]
    if mine is not None:
        return {
            "claimable": False,
            "state": "pending_review",
            "mode": "coauthor",
            "mine": mine,
            "owner": owner,
            "author_positions": author_positions,
        }
    if open_positions:
        return {
            "claimable": True,
            "state": "coauthor_open",
            "mode": "coauthor",
            "mine": None,
            "owner": owner,
            "author_positions": author_positions,
        }
    if pending:
        return {
            "claimable": False,
            "state": "pending_review",
            "mode": "coauthor",
            "mine": mine,
            "owner": owner,
            "author_positions": author_positions,
        }
    return {
        "claimable": False,
        "state": "claimed",
        "mode": "coauthor",
        "mine": None,
        "owner": owner,
        "author_positions": author_positions,
    }


@router.get("/{resource_id}/claim-status")
async def get_claim_status(
    resource_id: int,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_current_user_optional),
) -> dict[str, object]:
    """查询一篇资源可否被认领（登录后文章页据此显示认领入口）。"""
    tenant_id = require_tenant_id()
    resource = (
        await db.execute(
            select(Resource).where(Resource.id == resource_id, Resource.tenant_id == tenant_id)
        )
    ).scalar_one_or_none()
    if resource is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found")
    return await _resource_claim_state(db, resource, viewer)


@router.post("/{resource_id}/claim")
async def claim_resource(
    resource_id: int,
    body: ClaimCreate | None = None,
    db: AsyncSession = Depends(get_db),
    viewer: User = Depends(get_current_user_optional),
) -> dict[str, object]:
    """发起认领：创建 pending 申请并通知编辑部。

    P0：
    - ``owner_id`` 已绑定 → 403（文章已归属，不能再认）；
    - 已有 pending 申请 → 409（审批中）；
    - 批准权仍在编辑部（author_claims 审批流），不再点一下就认领。
    """
    tenant_id = require_tenant_id()
    if viewer is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")
    resource = (
        await db.execute(
            select(Resource).where(Resource.id == resource_id, Resource.tenant_id == tenant_id)
        )
    ).scalar_one_or_none()
    if resource is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found")

    # 已归属的文章不再整体 403：第 2..N 作者可以申领未绑定的共同署名位。
    # owner 本人仍然不能重复申领。
    if resource.owner_id == viewer.id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="你已经是这篇记录的主归属作者，不需要重复申领",
        )

    state = await _resource_claim_state(db, resource, viewer)
    if not state["claimable"]:
        if state.get("state") == "pending_review":
            msg = (
                "你已提交过认领申请，请等待内容整理处理"
                if state.get("mine")
                else "该文章已有认领申请在审批中"
            )
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=msg)
        if resource.owner_id is not None:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="该文章已归属作者，且没有可申领的共同署名位",
            )
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="该文章已被认领")

    from app.domain.catalog.author_meta import normalized_author_meta, position_is_claimed
    from app.domain.submission.models import Submission

    meta = normalized_author_meta(resource)
    author_count = len(meta)
    if author_count == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="该文章没有署名信息")

    author_position = body.author_position if body else None
    if author_position is None:
        # 无 owner 的存量稿默认第 1 位；已归属稿默认第一个未绑定位。
        if resource.owner_id is None:
            author_position = 1
        else:
            available = [index + 1 for index, entry in enumerate(meta) if not entry.get("claimed")]
            author_position = available[0]
    if not 1 <= int(author_position) <= author_count:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"署名位必须在 1–{author_count} 之间",
        )
    if position_is_claimed(resource, int(author_position)):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="该署名位已经绑定账号，不能再被申领",
        )
    claimed_author_name = str(meta[int(author_position) - 1].get("name") or "").strip() or None

    # 同一署名位不允许两个人同时排队，避免审批时抢同一个位置。
    same_position = (
        await db.execute(
            select(AuthorClaim.id).where(
                AuthorClaim.resource_id == resource_id,
                AuthorClaim.tenant_id == tenant_id,
                AuthorClaim.status == "pending",
                AuthorClaim.author_position == int(author_position),
            )
        )
    ).scalar_one_or_none()
    if same_position is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="该署名位已有申请在审批中",
        )

    # 已经通过其他方式挂在这篇文章名下的人，不再重复建申请。
    linked = (
        await db.execute(
            select(Submission.id).where(
                Submission.resource_id == resource_id,
                Submission.submitted_by == viewer.id,
                Submission.tenant_id == tenant_id,
                Submission.status.in_(("accepted",)),
            )
        )
    ).scalar_one_or_none()
    if linked is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="该作品已经挂在你名下，不需要重复申领",
        )

    note = (body.note if body else None) or None
    evidence_type = body.evidence_type if body else None
    evidence_value = body.evidence_value if body else None
    existing_claim = (
        await db.execute(
            select(AuthorClaim)
            .where(
                AuthorClaim.resource_id == resource_id,
                AuthorClaim.tenant_id == tenant_id,
                AuthorClaim.user_id == viewer.id,
            )
            .order_by(AuthorClaim.id.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if existing_claim is not None:
        # 表上有 (resource, user) 唯一约束：被驳回后不能直接 INSERT，
        # 否则会撞约束变成 500，作者也没法补材料重新申请。
        if existing_claim.status == "approved":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="该作品的认领申请已经通过，不需要重复提交",
            )
        if existing_claim.status != "rejected":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="该作品已有认领申请在审批中",
            )
        claim = existing_claim
        claim.note = note
        claim.status = "pending"
        claim.author_position = author_position
        claim.claimed_author_name = claimed_author_name
        claim.evidence_type = evidence_type
        claim.evidence_value = evidence_value
        claim.decision_note = None
        claim.decided_by = None
        claim.decided_at = None
        claim.created_at = utcnow()
    else:
        claim = AuthorClaim(
            tenant_id=tenant_id,
            resource_id=resource_id,
            user_id=viewer.id,
            note=note,
            status="pending",
            author_position=author_position,
            claimed_author_name=claimed_author_name,
            evidence_type=evidence_type,
            evidence_value=evidence_value,
        )
        db.add(claim)
    await db.flush()

    await _notify_editors(
        db,
        tenant_id,
        type_="claim.created",
        title=f"新的认领申请：{resource.title}",
        body=(
            f"{viewer.username}（#{viewer.id}）申请认领本文。"
            + (f"申请说明：{note}" if note else "")
        ),
        related_id=str(claim.id),
        related_type="author_claim",
    )
    await db.commit()
    return {"id": claim.id, "status": claim.status}


@router.get("/admin/overview")
async def admin_overview(
    _: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
    tenant_id: int = Depends(require_tenant_id),
) -> dict[str, object]:
    """管理端实时概览（2.0 主编要求）：在线人数 / 今日与累计阅读 / 下载 /
    作品流水线 / 最热文章。数据全部来自真实阅读记录（ReadingHistory），
    30 秒轮询刷新由前端负责。"""
    from datetime import timedelta

    from sqlalchemy import func

    from app.domain.reader.models import ReadingHistory

    now = utcnow()
    online_rows = (
        await db.execute(
            select(func.count(func.distinct(ReadingHistory.user_id))).where(
                ReadingHistory.tenant_id == tenant_id,
                ReadingHistory.viewed_at >= now - timedelta(minutes=5),
            )
        )
    ).scalar_one()
    today_rows = (
        await db.execute(
            select(func.count(func.distinct(ReadingHistory.user_id))).where(
                ReadingHistory.tenant_id == tenant_id,
                ReadingHistory.viewed_at >= now - timedelta(hours=24),
            )
        )
    ).scalar_one()
    total_reads = (
        await db.execute(
            select(func.coalesce(func.sum(ReadingHistory.visit_count), 0)).where(
                ReadingHistory.tenant_id == tenant_id
            )
        )
    ).scalar_one()
    total_downloads = (
        await db.execute(
            select(func.coalesce(func.sum(Resource.download_count), 0)).where(
                Resource.tenant_id == tenant_id
            )
        )
    ).scalar_one()
    published = (
        await db.execute(
            select(func.count(Resource.id)).where(
                Resource.tenant_id == tenant_id,
                Resource.publication_status == "published",
            )
        )
    ).scalar_one()
    from app.domain.submission.models import Submission

    pending = (
        await db.execute(
            select(func.count(Submission.id)).where(
                Submission.tenant_id == tenant_id,
                Submission.status.in_(("pending", "under_review")),
            )
        )
    ).scalar_one()
    top_rows = (
        await db.execute(
            select(Resource.id, Resource.title, func.sum(ReadingHistory.visit_count))
            .join(ReadingHistory, ReadingHistory.resource_id == Resource.id)
            .where(Resource.tenant_id == tenant_id)
            .group_by(Resource.id, Resource.title)
            .order_by(func.sum(ReadingHistory.visit_count).desc())
            .limit(10)
        )
    ).all()
    return {
        "online_users": int(online_rows or 0),
        "active_24h": int(today_rows or 0),
        "total_reads": int(total_reads or 0),
        "total_downloads": int(total_downloads or 0),
        "published_resources": int(published or 0),
        "pending_submissions": int(pending or 0),
        "top_read": [
            {"id": rid, "title": title, "reads": int(n or 0)} for rid, title, n in top_rows
        ],
    }


class FeedbackIn(BaseModel):
    """全站问题反馈（2.0 主编要求：每个页面都可提 bug，交主编处理）。

    反馈不是只有“bug / 建议”两种：内容纠错、版式、性能、无障碍、
    发布咨询都需要单独归类，才能被对应的人接手。
    """

    kind: str = Field(
        default="bug",
        pattern=r"^(bug|suggestion|content|submission|design|performance|accessibility|other)$",
    )
    title: str = Field(min_length=2, max_length=120)
    body: str = Field(min_length=5, max_length=2000)
    page_url: str = Field(default="", max_length=300)
    images: list[str] = Field(default_factory=list, max_length=5)

    @field_validator("images")
    @classmethod
    def _validate_images(cls, values: list[str]) -> list[str]:
        import re

        allowed = re.compile(r"^(/api/media/images/[0-9a-f]{32}\.(?:png|jpg|jpeg|gif|webp))$")
        cleaned: list[str] = []
        for value in values:
            value = value.strip()
            if not allowed.match(value):
                raise ValueError("反馈图片地址不合法")
            if value not in cleaned:
                cleaned.append(value)
        return cleaned


def _feedback_row(entry: AuditLog) -> dict[str, object]:
    payload = entry.payload or {}
    kind = entry.action.split(".", 1)[1] if "." in entry.action else "bug"
    return {
        "id": entry.id,
        "kind": kind,
        "title": payload.get("title") or "",
        "body": payload.get("body") or "",
        "page_url": payload.get("page_url")
        or (entry.target_id if entry.target_id != "site" else ""),
        "status": payload.get("status") or "open",
        "resolution_note": payload.get("resolution_note"),
        "resolved_at": payload.get("resolved_at"),
        "images": payload.get("images") or [],
        "created_at": entry.created_at.isoformat() if entry.created_at else None,
    }


class PreviewRebuildIn(BaseModel):
    ids: list[int] = Field(default_factory=list)
    force: bool = False


@router.get("/admin/preview-assets")
async def admin_preview_assets(
    check_stale: bool = Query(default=False),
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
    tenant_id: int = Depends(require_tenant_id),
) -> dict[str, object]:
    """后台巡检：每篇文章的持久 Word/PDF 是否齐全、内容是否过期。"""
    from app.domain.catalog.preview_assets import audit_preview_assets

    return await audit_preview_assets(
        db, tenant_id=tenant_id, check_stale=check_stale, limit=10_000
    )


@router.post("/admin/preview-assets/rebuild")
async def admin_rebuild_previews(
    payload: PreviewRebuildIn,
    current_admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
    tenant_id: int = Depends(require_tenant_id),
) -> dict[str, object]:
    """按 id 重建预览资产（后台巡检的“补齐”按钮走这里）。"""
    from app.core.storage import get_storage
    from app.domain.catalog.preview_assets import ensure_resource_preview

    stmt = select(Resource).where(Resource.tenant_id == tenant_id)
    if payload.ids:
        stmt = stmt.where(Resource.id.in_(payload.ids))
    else:
        # 不传 id 时只补“路径为空”的，避免误触发全量重渲染。
        stmt = stmt.where(
            or_(
                Resource.preview_docx_path.is_(None),
                Resource.preview_pdf_path.is_(None),
            )
        ).limit(50)
    resources = (await db.execute(stmt.order_by(Resource.id.asc()))).scalars().all()
    results: list[dict[str, object]] = []
    for resource in resources:
        try:
            preview = await ensure_resource_preview(db, resource, force=payload.force)
            await db.commit()
            results.append(
                {
                    "id": resource.id,
                    "ok": preview.docx_path is not None and preview.pdf_path is not None,
                    "cached": preview.cached,
                    "docx_bytes": preview.docx_bytes,
                    "pdf_bytes": preview.pdf_bytes,
                    "error": preview.pdf_error,
                }
            )
        except Exception as exc:
            await db.rollback()
            results.append(
                {"id": resource.id, "ok": False, "error": f"{type(exc).__name__}: {exc}"[:300]}
            )
    # 删除资源时已清对象；这里再确认一遍，避免失败结果让旧路径冒充新文件。
    for item in results:
        if not item.get("ok"):
            continue
        resource = next((r for r in resources if r.id == item["id"]), None)
        if resource is None:
            continue
        for key in (resource.preview_docx_path, resource.preview_pdf_path):
            if key and not await get_storage().exists(key):
                item["ok"] = False
                item["error"] = "生成后存储对象不存在"
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=current_admin.id,
            action="catalog.preview_assets.rebuild",
            target_type="resource",
            target_id="batch",
            payload={"ids": [r.id for r in resources], "force": payload.force},
        )
    )
    await db.commit()
    return {"requested": len(resources), "results": results}


@router.get("/feedback/board")
async def feedback_board(
    status: str | None = Query(default=None, pattern=r"^(open|resolved)$"),
    kind: str | None = Query(
        default=None,
        pattern=r"^(bug|suggestion|content|submission|design|performance|accessibility|other)$",
    ),
    limit: int = Query(default=50, ge=1, le=200),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """公开反馈墙：只读标题/正文/处理状态，不暴露提交人身份。"""
    stmt = (
        select(AuditLog)
        .where(
            AuditLog.tenant_id == tenant_id,
            AuditLog.action.like("feedback.%"),
            AuditLog.action != "feedback.resolve",
        )
        .order_by(desc(AuditLog.id))
        .limit(limit)
    )
    rows = (await db.execute(stmt)).scalars().all()
    all_items = [_feedback_row(r) for r in rows]
    items = all_items
    if status is not None:
        items = [i for i in items if i["status"] == status]
    if kind is not None:
        items = [i for i in items if i["kind"] == kind]
    # 计数始终是全局口径：切到「已解决」或某个类型，也能看到真实总量。
    kind_counts: dict[str, int] = {}
    for item in all_items:
        key = str(item["kind"])
        kind_counts[key] = kind_counts.get(key, 0) + 1
    return {
        "data": items,
        "open_count": sum(1 for i in all_items if i["status"] == "open"),
        "resolved_count": sum(1 for i in all_items if i["status"] == "resolved"),
        "kind_counts": kind_counts,
    }


class FeedbackResolveIn(BaseModel):
    note: str = Field(default="", max_length=500)


@router.post("/feedback/{feedback_id}/resolve")
async def resolve_feedback(
    feedback_id: int,
    body: FeedbackResolveIn,
    viewer: User = Depends(require_admin),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """站务组标记反馈已解决；公开反馈墙随即显示「已解决」。"""
    entry = (
        await db.execute(
            select(AuditLog).where(
                AuditLog.id == feedback_id,
                AuditLog.tenant_id == tenant_id,
                AuditLog.action.like("feedback.%"),
                AuditLog.action != "feedback.resolve",
            )
        )
    ).scalar_one_or_none()
    if entry is None:
        raise HTTPException(status_code=404, detail="反馈不存在")
    payload = dict(entry.payload or {})
    # 重复点击/重放不应再发一遍“已处理”通知，也不应追加处理审计。
    if payload.get("status") == "resolved":
        return _feedback_row(entry)
    payload["status"] = "resolved"
    payload["resolution_note"] = body.note.strip()
    payload["resolved_at"] = utcnow().isoformat()
    payload["resolved_by"] = viewer.username
    entry.payload = payload
    # 反馈已处理即把站务收到的对应“站点反馈”通知标为已读，避免后台通知中心
    # 长期堆着一排已解决的旧反馈，把真正待处理的两条淹没。
    from app.domain.notifications.models import Notification

    await db.execute(
        update(Notification)
        .where(
            Notification.tenant_id == tenant_id,
            Notification.type == "site.feedback",
            Notification.related_type == "feedback",
            Notification.related_id == str(entry.id),
            Notification.is_read.is_(False),
        )
        .values(is_read=True)
    )
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=viewer.id,
            action="feedback.resolve",
            target_type="feedback",
            target_id=str(entry.id),
            payload={"note": body.note.strip()},
            created_at=utcnow(),
        )
    )
    if entry.actor_user_id:
        from app.domain.notifications import services as notifications

        try:
            await notifications.create(
                db,
                tenant_id=tenant_id,
                user_id=entry.actor_user_id,
                type_="site.feedback",
                title=f"反馈已处理：{payload.get('title') or '站点反馈'}",
                body=(body.note.strip() or "站务组已把这条反馈标记为已解决。"),
                related_type="feedback",
                related_id=str(entry.id),
            )
        except Exception:
            # 通知是附送动作；发不出去不能把已经处理好的反馈回滚成未解决。
            logger.warning("feedback_resolve_notify_failed", feedback_id=entry.id, exc_info=True)
    await db.commit()
    await db.refresh(entry)
    return _feedback_row(entry)


@router.post("/feedback")
async def submit_feedback(
    body: FeedbackIn,
    viewer: User | None = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
    tenant_id: int = Depends(require_tenant_id),
) -> dict[str, object]:
    """任何读者/作者/互评成员都能提问题，落审计并向站务组/内容整理推送通知。"""
    from app.domain.notifications import services as _notify

    entry = AuditLog(
        tenant_id=tenant_id,
        actor_user_id=viewer.id if viewer else None,
        action=f"feedback.{body.kind}",
        target_type="site",
        target_id=body.page_url or "unknown",
        payload={
            "title": body.title,
            "body": body.body,
            "status": "open",
            "page_url": body.page_url,
            "images": body.images,
        },
        created_at=utcnow(),
    )
    db.add(entry)
    await db.flush()
    # 收件人 = AI 管理账号，不再使用用户个人主编账号；反馈本身已落审计，
    # 通知失败不影响入库。
    editors = (
        (await db.execute(select(User.id).where(User.username == "rubbish_ai_admin")))
        .scalars()
        .all()
    )
    for uid in set(editors):
        try:
            await _notify.create(
                db,
                tenant_id=tenant_id,
                user_id=uid,
                type_="site.feedback",
                title=f"站点反馈：{body.title}",
                body=f"{body.body}\n\n页面：{body.page_url or '—'}\n提交人：{viewer.username if viewer else '游客'}",
                related_type="feedback",
                related_id=str(entry.id),
            )
        except Exception:
            logger.warning("feedback_notify_failed", user_id=uid, exc_info=True)
    await db.commit()
    await db.refresh(entry)
    return {"id": entry.id, "status": "received"}


# 作者申诉（Appeal）已拆到 appeals.py；追加在末尾，路由优先级与拆分前一致。
router.include_router(appeals_router)
