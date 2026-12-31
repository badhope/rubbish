"""P4 文献元数据自动补全：DOI / 标题查询 Crossref，失败时降级 OpenAlex。"""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import quote

import httpx
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

router = APIRouter()

_DOI_PREFIX = re.compile(r"^(?:https?://(?:dx\.)?doi\.org/|doi:\s*)", re.I)


class ReferenceSuggestion(BaseModel):
    title: str
    authors: str = ""
    venue: str = ""
    year: int | None = None
    doi: str | None = None
    url: str | None = None


class ReferenceLookupResponse(BaseModel):
    found: bool
    source: str | None = None
    reference: ReferenceSuggestion | None = None
    reason: str | None = None


def clean_doi(value: str) -> str:
    return _DOI_PREFIX.sub("", (value or "").strip()).strip()


def parse_crossref_item(item: dict[str, Any]) -> ReferenceSuggestion | None:
    title_list = item.get("title") or []
    title = str(title_list[0]).strip() if title_list else ""
    if not title:
        return None
    authors = []
    for author in item.get("author") or []:
        if not isinstance(author, dict):
            continue
        name = " ".join(
            x
            for x in (
                str(author.get("given") or "").strip(),
                str(author.get("family") or "").strip(),
            )
            if x
        ).strip()
        if name:
            authors.append(name)
    issued = (item.get("issued") or {}).get("date-parts") or []
    year = None
    try:
        if issued and issued[0] and issued[0][0]:
            year = int(issued[0][0])
    except (TypeError, ValueError, IndexError):
        year = None
    venue_list = item.get("container-title") or []
    venue = str(venue_list[0]).strip() if venue_list else ""
    doi = clean_doi(str(item.get("DOI") or "")) or None
    url = str(item.get("URL") or "").strip() or (f"https://doi.org/{doi}" if doi else None)
    return ReferenceSuggestion(
        title=title[:500],
        authors=", ".join(authors)[:500],
        venue=venue[:300],
        year=year,
        doi=doi,
        url=url,
    )


def parse_openalex_item(item: dict[str, Any]) -> ReferenceSuggestion | None:
    title = str(item.get("display_name") or item.get("title") or "").strip()
    if not title:
        return None
    authors = []
    for authorship in item.get("authorships") or []:
        author = (authorship or {}).get("author") or {}
        name = str(author.get("display_name") or "").strip()
        if name:
            authors.append(name)
    year = item.get("publication_year")
    try:
        year = int(year) if year is not None else None
    except (TypeError, ValueError):
        year = None
    doi = clean_doi(str(item.get("doi") or "")) or None
    primary = item.get("primary_location") or {}
    source = primary.get("source") or {}
    venue = str(source.get("display_name") or "").strip()
    return ReferenceSuggestion(
        title=title[:500],
        authors=", ".join(authors)[:500],
        venue=venue[:300],
        year=year,
        doi=doi,
        url=str(item.get("id") or "")[:500] or None,
    )


async def lookup_from_crossref(
    client: httpx.AsyncClient, doi: str, title: str
) -> ReferenceSuggestion | None:
    if doi:
        res = await client.get(f"https://api.crossref.org/works/{quote(doi, safe='')}")
        if res.status_code == 200:
            return parse_crossref_item((res.json() or {}).get("message") or {})
        return None
    res = await client.get(
        "https://api.crossref.org/works", params={"query.bibliographic": title, "rows": 1}
    )
    if res.status_code != 200:
        return None
    items = ((res.json() or {}).get("message") or {}).get("items") or []
    return parse_crossref_item(items[0]) if items else None


async def lookup_from_openalex(
    client: httpx.AsyncClient, doi: str, title: str
) -> ReferenceSuggestion | None:
    if doi:
        res = await client.get(
            f"https://api.openalex.org/works/https://doi.org/{quote(doi, safe='/')}"
        )
        if res.status_code == 200:
            return parse_openalex_item(res.json() or {})
        return None
    res = await client.get(
        "https://api.openalex.org/works", params={"search": title, "per-page": 1}
    )
    if res.status_code != 200:
        return None
    results = (res.json() or {}).get("results") or []
    return parse_openalex_item(results[0]) if results else None


@router.get("/api/references/lookup", response_model=ReferenceLookupResponse)
async def lookup_reference(
    doi: str = Query(default="", max_length=200),
    title: str = Query(default="", max_length=300),
) -> ReferenceLookupResponse:
    doi_clean = clean_doi(doi)
    title_clean = title.strip()
    if not doi_clean and len(title_clean) < 3:
        raise HTTPException(status_code=422, detail="请填写 DOI 或至少 3 个字符的标题")
    try:
        async with httpx.AsyncClient(
            timeout=8.0, headers={"User-Agent": "SI6-Literature/1.0"}
        ) as client:
            try:
                suggestion = await lookup_from_crossref(client, doi_clean, title_clean)
                if suggestion is not None:
                    return ReferenceLookupResponse(
                        found=True, source="crossref", reference=suggestion
                    )
            except Exception:
                pass
            try:
                suggestion = await lookup_from_openalex(client, doi_clean, title_clean)
                if suggestion is not None:
                    return ReferenceLookupResponse(
                        found=True, source="openalex", reference=suggestion
                    )
            except Exception:
                pass
    except Exception:
        pass
    return ReferenceLookupResponse(
        found=False, reason="没有查到对应文献，或外部元数据服务暂时不可用；可以手动填写"
    )
