"""引用格式工具：用 CSL 样式引擎生成 GB/T 7714、APA、MLA 条目。

格式规则交给 ``citeproc-py`` 与官方 CSL 样式文件，不再在这里手写作者缩写、
标点与文献类型标识。API、支持的三套样式与异常行为保持不变。
"""

from __future__ import annotations

import re
from typing import Any

from app.core.ttl_cache import TTLCache

STYLE_LABELS = {
    "gbt7714": "GB/T 7714-2015",
    "apa": "APA 7",
    "mla": "MLA 9",
}

# 键名对应 citeproc-py-styles 里的 CSL 样式文件。
_STYLE_FILES = {
    "gbt7714": "china-national-standard-gb-t-7714-2015-author-date",
    "apa": "apa",
    "mla": "modern-language-association",
}

# 同一条引用在工具/助手/页面里常被连续请求；缓存最终文本避免重复解析 CSL XML。
_CACHE: TTLCache[str] = TTLCache(max_entries=256, ttl_seconds=3600.0)

_CJK_RE = re.compile(r"[\u3400-\u9fff\uf900-\ufaff]")


def split_authors(raw: str) -> list[str]:
    """按中英文常见分隔符拆作者；英文姓名内部的逗号保留给更明确的写法。"""
    text = raw.strip()
    if not text:
        return []
    parts = re.split(r"[;；\n]+|、", text)
    if len(parts) == 1 and "," in text:
        # 仅以逗号分隔的“张三, 李四”也接受；若每段都像独立姓名（无空格或最多两段）就拆开。
        pieces = [piece.strip() for piece in text.split(",") if piece.strip()]
        if len(pieces) > 1 and all(len(piece.split()) <= 2 for piece in pieces):
            parts = pieces
    return [part.strip() for part in parts if part.strip()]


def _clean_doi(raw: str | None) -> str:
    value = (raw or "").strip()
    value = re.sub(r"^(?:https?://(?:dx\.)?doi\.org/|doi:\s*)", "", value, flags=re.I)
    return value.rstrip(".")


def _clean_url(raw: str | None) -> str:
    value = (raw or "").strip()
    return value if value.startswith(("http://", "https://")) else ""


def _legacy_format(
    style: str,
    *,
    title: str,
    authors: list[str],
    venue: str,
    year: int | None,
    doi: str,
    url: str,
) -> str:
    """CSL 引擎不接手的无 venue（网页/其他）或引擎异常时的兼容格式。"""
    link = f"https://doi.org/{doi}" if doi else url
    if style == "gbt7714":
        if not authors:
            author = ""
        elif len(authors) <= 3:
            author = ", ".join(authors)
        else:
            author = f"{', '.join(authors[:3])}, 等"
        marker = "J" if venue else "EB/OL"
        head = f"{author}. {title}[{marker}]" if author else f"{title}[{marker}]"
        tail_parts: list[str] = []
        if venue and year:
            tail_parts.append(f"{venue}, {year}")
        elif venue:
            tail_parts.append(venue)
        elif year:
            tail_parts.append(str(year))
        text = f"{head}. " + ", ".join(tail_parts) + "." if tail_parts else f"{head}."
        if doi:
            text += f" DOI: {doi}."
        elif url:
            text += f" {url}."
        return text.strip()

    if style == "apa":
        if not authors:
            author = ""
        elif len(authors) == 1:
            author = authors[0]
        elif len(authors) == 2:
            author = f"{authors[0]} & {authors[1]}"
        else:
            author = f"{', '.join(authors[:-1])}, & {authors[-1]}"
        year_part = f"({year})" if year else "(n.d.)"
        head = f"{author} {year_part}. {title}." if author else f"{title}. {year_part}."
        parts = [head]
        if venue:
            parts.append(f"{venue}.")
        if link:
            parts.append(link)
        return " ".join(parts)

    if not authors:
        author = ""
    elif len(authors) == 1:
        author = authors[0]
    elif len(authors) == 2:
        author = f"{authors[0]}, and {authors[1]}"
    else:
        author = f"{authors[0]}, et al."
    head = f'{author}. "{title}."' if author else f'"{title}."'
    publication = ", ".join(part for part in (venue, str(year) if year else "") if part)
    text = f"{head} {publication}." if publication else head
    if doi:
        text += f" doi:{doi}."
    elif url:
        text += f" {url}."
    return text.strip()


def _csl_authors(names: list[str]) -> list[dict[str, str]]:
    """把页面里的作者串映射成 CSL 姓名对象。

    中文姓名用 ``literal`` 保持完整（CSL 解析器无法可靠判断“张三”的姓/名）；
    西文姓名按 ``First Last`` 或 ``Last, First`` 拆成 family/given。
    """
    authors: list[dict[str, str]] = []
    for name in names:
        clean = name.strip()
        if not clean:
            continue
        if _CJK_RE.search(clean):
            authors.append({"literal": clean})
        elif "," in clean:
            family, given = clean.split(",", 1)
            authors.append({"family": family.strip(), "given": given.strip()})
        elif len(clean.split()) >= 2:
            parts = clean.split()
            authors.append({"family": parts[-1], "given": " ".join(parts[:-1])})
        else:
            authors.append({"literal": clean})
    return authors


def _render_csl(style: str, item: dict[str, Any]) -> str:
    from citeproc import (  # type: ignore[import-untyped]
        Citation,
        CitationItem,
        CitationStylesBibliography,
        CitationStylesStyle,
        formatter,
    )
    from citeproc.source.json import CiteProcJSON  # type: ignore[import-untyped]
    from citeproc_styles import get_style_filepath  # type: ignore[import-untyped]

    style_obj = CitationStylesStyle(get_style_filepath(_STYLE_FILES[style]), validate=False)
    bibliography = CitationStylesBibliography(style_obj, CiteProcJSON([item]), formatter.plain)
    bibliography.register(Citation([CitationItem(str(item["id"]))]))
    rendered = [str(entry) for entry in bibliography.bibliography()]
    return rendered[0] if rendered else ""


def format_citation(
    style: str,
    *,
    title: str,
    authors: str = "",
    venue: str = "",
    year: int | None = None,
    doi: str = "",
    url: str = "",
) -> str:
    """按 style 返回 CSL 规范引用文本；未知 style 抛 ValueError。"""
    if style not in STYLE_LABELS:
        raise ValueError("不支持的引用格式")
    clean_title = title.strip().rstrip("。.")
    if not clean_title:
        raise ValueError("题名不能为空")

    clean_venue = venue.strip()
    clean_doi = _clean_doi(doi)
    clean_url = _clean_url(url)
    cache_key = (
        style,
        clean_title,
        authors.strip(),
        clean_venue,
        year,
        clean_doi,
        clean_url,
    )
    cached = _CACHE.get(cache_key)
    if cached is not None:
        return cached

    author_names = split_authors(authors)
    if not clean_venue:
        # 纯网页资料没有期刊/专著容器：走精简兼容格式，避免 CSL 网页模板在无访问日期时
        # 拼出 “Retrieved” 之类残缺文本。
        text = _legacy_format(
            style,
            title=clean_title,
            authors=author_names,
            venue="",
            year=year,
            doi=clean_doi,
            url=clean_url,
        )
        _CACHE.set(cache_key, text)
        return text

    item: dict[str, Any] = {
        "id": "rubbish-ref",
        "type": "article-journal",
        "title": clean_title,
    }
    csl_authors = _csl_authors(author_names)
    if csl_authors:
        item["author"] = csl_authors
    item["container-title"] = clean_venue
    if year:
        item["issued"] = {"date-parts": [[year]]}
    # 与旧实现一致：有 DOI 时优先 DOI，不再重复附 URL。
    if clean_doi:
        item["DOI"] = clean_doi
    elif clean_url:
        item["URL"] = clean_url

    try:
        text = _render_csl(style, item)
    except Exception:
        text = _legacy_format(
            style,
            title=clean_title,
            authors=author_names,
            venue=clean_venue,
            year=year,
            doi=clean_doi,
            url=clean_url,
        )
    _CACHE.set(cache_key, text)
    return text
