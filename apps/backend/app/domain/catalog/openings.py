"""Opening lines and reading time for the discovery index.

A reader with ten minutes and no title in mind chooses by how a piece begins
and how long it takes. Both come from the manuscript itself, so both are body
material: the caller decides whether the viewer may see the words (see
``visibility.viewer_can_read_bodies``); this module only extracts them.

The opening is the author's own words, cut at a sentence boundary and never
rewritten or translated. Reading time is an estimate from visible letters:
about 230 Latin words or 400 Han characters a minute, never less than one.
"""

from __future__ import annotations

import math
import re
import time
import uuid
from collections import OrderedDict
from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.contact_text import mask_contacts
from app.domain.forum.passages import (
    collapse,
    fold,
    load_manuscript_markdown,
    visible_text,
)

LATIN_WPM = 230
HAN_CPM = 400

_HAN = re.compile(r"[㐀-鿿]")
_LATIN_WORD = re.compile(r"[A-Za-z0-9][A-Za-z0-9’'\-]*")
_HTML_COMMENT = re.compile(r"<!--.*?-->", re.S)
_HEADING = re.compile(r"^\s{0,3}#{1,6}(\s|$)")
_FENCE = re.compile(r"^\s{0,3}(```|~~~)")
_RULE = re.compile(r"^\s{0,3}([-*_])(\s*\1){2,}\s*$")
_TABLE = re.compile(r"^\s*\|")
_IMAGE_ONLY = re.compile(r"^\s*!\[[^\]]*\]\([^)]*\)\s*$")
_LIST_MARK = re.compile(r"^\s*(?:[-*+]|\d+[.)])\s+")
_QUOTE_MARK = re.compile(r"^\s*>\s?")
_DOUBLE_EMPH = re.compile(r"(\*\*|__|~~|`)")
# ASCII boundaries: Han characters count as \w, and *强调* sits right against them.
_SINGLE_STAR = re.compile(r"(?<![A-Za-z0-9*])\*(?=\S)(.+?)(?<=\S)\*(?![A-Za-z0-9*])")
_SINGLE_UNDER = re.compile(r"(?<![A-Za-z0-9_])_(?=\S)(.+?)(?<=\S)_(?![A-Za-z0-9_])")
_FOOTNOTE = re.compile(r"\[\^[^\]]+\]")
_ESCAPE = re.compile(r"\\([\\`*_{}\[\]()#+\-.!>~|])")
_HAN_GAP = re.compile(r"(?<=[㐀-鿿，。！？；：、“”‘’（）])\s+(?=[㐀-鿿，。！？；：、“”‘’（）])")
_LABEL = re.compile(r"^(摘要|关键词|关键字|abstract|keywords?)\s*[:：]?", re.IGNORECASE)
# Front matter is metadata, not the author's opening: author lines, affiliations,
# received dates, funders and classification codes.
_FRONT_MATTER = re.compile(
    r"^(第?[一二三四五六七八九十\d]*作者|作者|通讯作者|通信作者|corresponding\s+author|authors?|affiliations?|单位|机构|收稿日期|基金项目|doi|中图分类号)\s*[:：]",
    re.IGNORECASE,
)
_CLASSIFICATION = re.compile(r"^(JEL|MSC|中图分类号|文献标识码)\b", re.IGNORECASE)

_ZH_STOP = re.compile(r"(?<=[。！？…])")
_EN_STOP = re.compile(r"(?<=[.!?…])\s+")


@dataclass(frozen=True)
class Opening:
    """What the index shows for one work."""

    text: str | None
    minutes: int
    lang: str | None


def _clean(block: str) -> str:
    lines = [_QUOTE_MARK.sub("", _LIST_MARK.sub("", line)) for line in block.splitlines()]
    text = visible_text(" ".join(lines))
    text = _FOOTNOTE.sub("", text)
    text = _DOUBLE_EMPH.sub("", text)
    text = _SINGLE_STAR.sub(r"\1", text)
    text = _SINGLE_UNDER.sub(r"\1", text)
    text = _ESCAPE.sub(r"\1", text)
    text = " ".join(text.split())
    text = _HAN_GAP.sub("", text)
    # The essay reader hides contact details; an opening line must never show them.
    return mask_contacts(text)


def prose_blocks(markdown: str) -> list[str]:
    """Readable paragraphs in order: no headings, code, tables, rules or bare images."""
    source = _HTML_COMMENT.sub("", markdown or "")
    blocks: list[str] = []
    current: list[str] = []
    in_fence = False

    def flush() -> None:
        if current:
            text = _clean("\n".join(current))
            if text:
                blocks.append(text)
            current.clear()

    for line in source.splitlines():
        if _FENCE.match(line):
            flush()
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        if not line.strip():
            flush()
            continue
        if (
            _HEADING.match(line)
            or _RULE.match(line)
            or _TABLE.match(line)
            or _IMAGE_ONLY.match(line)
        ):
            flush()
            continue
        current.append(line)
    flush()
    return blocks


def _strip_leading_title(block: str, title: str) -> str:
    """Drop a title repeated at the top of the body, keeping the words after it."""
    heading = collapse(title)
    if not heading or not block.startswith(heading):
        return block
    rest = block[len(heading) :].lstrip(" \t:：—-·|")
    return rest if len(fold(rest)) >= 12 else block


def detect_lang(text: str) -> str | None:
    sample = text[:4000]
    han = len(_HAN.findall(sample))
    latin = len(re.findall(r"[A-Za-z]", sample))
    if han + latin < 20:
        return None
    return "zh" if han * 4 >= latin else "en"


def reading_minutes(blocks: list[str]) -> int:
    text = " ".join(blocks)
    han = len(_HAN.findall(text))
    words = len(_LATIN_WORD.findall(_HAN.sub(" ", text)))
    return max(1, math.ceil(han / HAN_CPM + words / LATIN_WPM - 0.25))


def first_sentences(text: str, lang: str | None) -> str:
    """One or two whole sentences from the start, about a line and a half long."""
    if lang == "zh":
        parts, target, limit, joiner = _ZH_STOP.split(text), 36, 84, ""
    else:
        parts, target, limit, joiner = _EN_STOP.split(text), 90, 190, " "
    out = ""
    for part in (p.strip() for p in parts):
        if not part:
            continue
        candidate = f"{out}{joiner}{part}" if out else part
        if out and len(candidate) > limit:
            break
        out = candidate
        if len(out) >= target:
            break
    if len(out) <= limit:
        return out
    # One very long first sentence: cut on a word (or character) and say so.
    head = out[:limit]
    if lang != "zh" and " " in head[int(limit * 0.6) :]:
        head = head[: head.rfind(" ")]
    return head.rstrip(" ,，、;；:：") + "…"


def extract(markdown: str, *, title: str = "", abstract: str = "") -> Opening:
    blocks = prose_blocks(markdown)
    skip = {fold(title), fold(abstract)} - {""}
    lang = detect_lang(" ".join(blocks))
    opening: str | None = None
    for block in blocks:
        block = _strip_leading_title(block, title)
        folded = fold(block)
        if (
            len(folded) < 12
            or folded in skip
            or _LABEL.match(block)
            or _FRONT_MATTER.match(block)
            or _CLASSIFICATION.match(block)
        ):
            continue
        opening = first_sentences(block, detect_lang(block) or lang)
        break
    return Opening(text=opening, minutes=reading_minutes(blocks) if blocks else 0, lang=lang)


# A small in-process cache: the index asks for the same handful of recent works
# on every home-page view, and a manuscript does not change under one path.
_CACHE: OrderedDict[tuple[int, str], tuple[float, Opening]] = OrderedDict()
_CACHE_MAX = 256
_CACHE_TTL = 600.0


async def openings_for(
    db: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    resources: list[tuple[int, str, str]],
) -> dict[int, Opening]:
    """``resources`` is ``(id, title, abstract)``; works without online text are omitted."""
    out: dict[int, Opening] = {}
    now = time.monotonic()
    for resource_id, title, abstract in resources:
        markdown = await load_manuscript_markdown(db, tenant_id=tenant_id, resource_id=resource_id)
        if markdown is None:
            continue
        key = (resource_id, f"{len(markdown)}:{hash(markdown)}")
        hit = _CACHE.get(key)
        if hit and now - hit[0] < _CACHE_TTL:
            _CACHE.move_to_end(key)
            out[resource_id] = hit[1]
            continue
        opening = extract(markdown, title=title, abstract=abstract)
        _CACHE[key] = (now, opening)
        while len(_CACHE) > _CACHE_MAX:
            _CACHE.popitem(last=False)
        out[resource_id] = opening
    return out


__all__ = [
    "Opening",
    "detect_lang",
    "extract",
    "first_sentences",
    "openings_for",
    "prose_blocks",
    "reading_minutes",
]
