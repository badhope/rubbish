"""确定性的引用格式工具：不依赖模型，按输入元数据拼出可复制的引用条目。"""

from __future__ import annotations

import re

STYLE_LABELS = {
    "gbt7714": "GB/T 7714-2015",
    "apa": "APA 7",
    "mla": "MLA 9",
}


def split_authors(raw: str) -> list[str]:
    """按中英文常见分隔符拆作者；英文姓名内部的逗号保留给更明确的写法。"""
    text = raw.strip()
    if not text:
        return []
    parts = re.split(r"[;；\n]+|、", text)
    if len(parts) == 1 and "," in text:
        # 仅以逗号分隔的“张三, 李四”也接受；若每段都像独立姓名（无空格或首字母大写）就拆开。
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


def _gb_authors(authors: list[str]) -> str:
    if not authors:
        return ""
    if len(authors) <= 3:
        return ", ".join(authors)
    return f"{', '.join(authors[:3])}, 等"


def _apa_authors(authors: list[str]) -> str:
    if not authors:
        return ""
    if len(authors) == 1:
        return authors[0]
    if len(authors) == 2:
        return f"{authors[0]} & {authors[1]}"
    return f"{', '.join(authors[:-1])}, & {authors[-1]}"


def _mla_authors(authors: list[str]) -> str:
    if not authors:
        return ""
    if len(authors) == 1:
        return authors[0]
    if len(authors) == 2:
        return f"{authors[0]}, and {authors[1]}"
    return f"{authors[0]}, et al."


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
    """按 style 返回规范引用文本；未知 style 抛 ValueError。"""
    if style not in STYLE_LABELS:
        raise ValueError("不支持的引用格式")
    clean_title = title.strip().rstrip("。.")
    if not clean_title:
        raise ValueError("题名不能为空")
    author_list = split_authors(authors)
    clean_venue = venue.strip()
    clean_doi = _clean_doi(doi)
    clean_url = _clean_url(url)
    doi_link = f"https://doi.org/{clean_doi}" if clean_doi else ""
    link = doi_link or clean_url

    if style == "gbt7714":
        author = _gb_authors(author_list)
        marker = "J" if clean_venue else "EB/OL"
        head = f"{author}. {clean_title}[{marker}]" if author else f"{clean_title}[{marker}]"
        tail_parts: list[str] = []
        if clean_venue and year:
            tail_parts.append(f"{clean_venue}, {year}")
        elif clean_venue:
            tail_parts.append(clean_venue)
        elif year:
            tail_parts.append(str(year))
        text = f"{head}. " + ", ".join(tail_parts) + "." if tail_parts else f"{head}."
        if clean_doi:
            text += f" DOI: {clean_doi}."
        elif clean_url:
            text += f" {clean_url}."
        return text.strip()

    if style == "apa":
        author = _apa_authors(author_list)
        year_part = f"({year})" if year else "(n.d.)"
        head = f"{author} {year_part}. {clean_title}." if author else f"{clean_title}. {year_part}."
        parts = [head]
        if clean_venue:
            parts.append(f"{clean_venue}.")
        if link:
            parts.append(link)
        return " ".join(parts)

    # MLA 9
    author = _mla_authors(author_list)
    head = f'{author}. "{clean_title}."' if author else f'"{clean_title}."'
    publication = ", ".join(part for part in (clean_venue, str(year) if year else "") if part)
    text = f"{head} {publication}." if publication else head
    if clean_doi:
        text += f" doi:{clean_doi}."
    elif clean_url:
        text += f" {clean_url}."
    return text.strip()
