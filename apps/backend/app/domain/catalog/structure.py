"""The shape of a manuscript, measured for the site's layer drawings.

Every published work is illustrated by its own structure: one layer per
section, one mark per sentence, and a component for each table, formula,
image and code block. This module only measures. It returns the author's
section headings and lengths, never the sentences themselves.

Headings come from the body, so the caller decides whether the viewer may have
them (see ``visibility.viewer_can_read_bodies``).

A block is a short list of integers, because a home page asks for many works:

    [0, citations, sentence, ...]   a paragraph or list item
    [1]                             a heading inside the section
    [2, rows, columns]              a table
    [3]                             a displayed formula
    [4]                             an image
    [5, citations, sentence, ...]   a quoted block
    [6, lines]                      a code block

A sentence is measured by the width it takes when set: a Han character counts
one, a Latin letter one half.
"""

from __future__ import annotations

import re
import uuid
from collections import Counter
from dataclasses import dataclass, field

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.ttl_cache import TTLCache
from app.domain.catalog.openings import (
    _CLASSIFICATION,
    _FRONT_MATTER,
    _clean,
    prose_blocks,
    reading_minutes,
)
from app.domain.forum.passages import fold, load_manuscript_markdown

PARAGRAPH, HEADING, TABLE, FORMULA, IMAGE, QUOTE, CODE = range(7)

_COMMENT = re.compile(r"<!--.*?-->", re.S)
_DATA_URI = re.compile(r"\(data:[^)]*\)")
_HEAD = re.compile(r"^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$")
_FENCE = re.compile(r"^\s{0,3}(`{3,}|~{3,})")
_MATH = re.compile(r"^\s*\$\$")
_TABLE_RULE = re.compile(r"^\s*\|?[\s:|\-]+\|?\s*$")
_IMAGE = re.compile(r"^\s*!\[[^\]]*\]\(")
_LIST = re.compile(r"^\s*(?:[-*+]|\d+[.)、])\s+")
_RULE = re.compile(r"^\s{0,3}([-*_])(\s*\1){2,}\s*$")
_CITE = re.compile(r"\[\^[^\]]+\]|\[\d+(?:\s*[,，、\-–]\s*\d+)*\](?!\()")
_STOP = re.compile(r"(?<=[。！？!?；;])|(?<=[.])\s+")
_NUMBERING = re.compile(r"^[\d.．、\s]+")
_KEYWORDS = re.compile(r"^(关键词|关键字|keywords?)$", re.IGNORECASE)
_ABSTRACT = re.compile(r"^(中文摘要|英文摘要|摘\s*要|abstract)$", re.IGNORECASE)
_BACK = re.compile(
    r"^(参考文献|参考资料|references?|bibliography|图片与素材来源|作者贡献|作者声明|贡献声明|利益冲突"
    r"|数据与?(?:代码|材料)?(?:说明|可用性)|数据可用性|伦理|致谢|acknowledge?ments?|附录|appendix"
    r"|author contributions?|competing interests?|conflicts? of interest|data availability|funding|基金)",
    re.IGNORECASE,
)

# The creative reader leaves these out (see the frontend's manuscript-text.ts), so its drawing does too.
_NOT_IN_READER = re.compile(
    r"^(中文摘要|英文摘要|摘\s*要|abstract|参考文献|references?|bibliography|作者贡献|作者声明|作者信息|作者简介"
    r"|贡献声明|声明|利益冲突|基金项目?|资助|数据可用性|伦理声明|AI\s*使用声明?|致谢|acknowledg(?:e)?ments?|doi)$",
    re.IGNORECASE,
)


@dataclass
class Section:
    """One layer. ``parts`` counts the closing sections joined into one layer."""

    title: str
    role: str = "body"
    parts: int = 1
    blocks: list[list[int]] = field(default_factory=list)


@dataclass(frozen=True)
class Structure:
    minutes: int
    sections: list[Section]


def width(text: str) -> int:
    """How much room the text takes when set: Han characters are twice a Latin letter."""
    wide = sum(1 for char in text if ord(char) > 0x2E7F)
    return wide + (len(text) - wide + 1) // 2


def _prose(kind: int, lines: list[str]) -> list[int] | None:
    raw = "\n".join(lines)
    cites = len(_CITE.findall(raw))
    text = _clean(raw)
    sentences = [width(part.strip()) for part in _STOP.split(text) if part.strip()]
    return [kind, cites, *sentences] if sentences else None


def _section_level(source: str) -> int:
    """The heading level that divides the work: the highest one used more than once."""
    levels: Counter[int] = Counter()
    fenced = False
    for line in source.splitlines():
        if _FENCE.match(line):
            fenced = not fenced
        elif not fenced and (found := _HEAD.match(line)):
            levels[len(found.group(1))] += 1
    return next((level for level in sorted(levels) if levels[level] > 1), max(levels, default=2))


def measure(markdown: str, *, title: str = "", essay: bool = False) -> Structure | None:
    """Return the structure of a manuscript as its reader page shows it, or None when there is none."""
    source = _DATA_URI.sub("()", _COMMENT.sub("", markdown or "")).replace("\r", "")
    level = _section_level(source)
    sections: list[Section] = []
    current = Section(title="")
    skipping = False
    lines: list[str] = []
    kind = PARAGRAPH
    fence: str | None = None
    fenced_lines = 0
    math = False
    in_table = False

    def flush() -> None:
        if lines and not skipping:
            first = _clean(lines[0])
            front = not sections and not current.title
            if not (front and (_FRONT_MATTER.match(first) or _CLASSIFICATION.match(first))):
                block = _prose(kind, lines)
                if block:
                    current.blocks.append(block)
        lines.clear()

    def close() -> None:
        if not current.blocks:
            return
        last = sections[-1] if sections else None
        if last and last.role == current.role == "back":
            last.parts += 1
            last.blocks += [[HEADING], *current.blocks]
        else:
            sections.append(current)

    for line in source.splitlines():
        if fence:
            if line.strip().startswith(fence):
                fence = None
                if not skipping:
                    current.blocks.append([CODE, max(1, fenced_lines)])
            else:
                fenced_lines += 1
            continue
        if math:
            math = not line.rstrip().endswith("$$")
            continue
        if opened := _FENCE.match(line):
            flush()
            in_table = False
            fence, fenced_lines = opened.group(1)[:3], 0
            continue
        if heading := _HEAD.match(line):
            flush()
            in_table = False
            depth, name = len(heading.group(1)), _clean(heading.group(2))
            if fold(name) == fold(title):
                continue
            plain = _NUMBERING.sub("", name).rstrip(":： ")
            if depth > level:
                if not skipping:
                    current.blocks.append([HEADING])
                continue
            close()
            # Keywords are metadata the page already shows beside the summary.
            skipping = bool(_KEYWORDS.match(plain) or (essay and _NOT_IN_READER.match(plain)))
            role = "front" if _ABSTRACT.match(plain) else "back" if _BACK.match(plain) else "body"
            current = Section(title=name, role=role)
            continue
        if skipping:
            continue
        if _MATH.match(line):
            flush()
            current.blocks.append([FORMULA])
            math = line.strip() == "$$" or line.count("$$") == 1
            continue
        if line.lstrip().startswith("|"):
            flush()
            if in_table and not _TABLE_RULE.match(line):
                current.blocks[-1][1] += 1
            elif not in_table:
                current.blocks.append([TABLE, 1, line.strip().strip("|").count("|") + 1])
                in_table = True
            continue
        in_table = False
        if _IMAGE.match(line):
            flush()
            current.blocks.append([IMAGE])
            continue
        if not line.strip() or _RULE.match(line):
            flush()
            continue
        quoted = line.lstrip().startswith(">")
        if _LIST.match(line) or (QUOTE if quoted else PARAGRAPH) != kind:
            flush()
        kind = QUOTE if quoted else PARAGRAPH
        lines.append(line)
    flush()
    if fence and not skipping:
        current.blocks.append([CODE, max(1, fenced_lines)])
    close()
    if not sections:
        return None
    return Structure(minutes=reading_minutes(prose_blocks(markdown)), sections=sections)


# The same works are asked for on every home and catalog view, and a manuscript
# does not change under one path. Same policy as the opening lines.
_STRUCTURES_CACHE: TTLCache[Structure] = TTLCache(max_entries=512, ttl_seconds=600.0)


def clear_structures_cache() -> None:
    _STRUCTURES_CACHE.clear()


async def structures_for(
    db: AsyncSession, *, tenant_id: uuid.UUID, resources: list[tuple[int, str, bool]]
) -> dict[int, Structure]:
    """``resources`` is ``(id, title, essay)``; works without online text are omitted."""
    out: dict[int, Structure] = {}
    for resource_id, title, essay in resources:
        markdown = await load_manuscript_markdown(db, tenant_id=tenant_id, resource_id=resource_id)
        if markdown is None:
            continue
        key = (resource_id, f"{essay}:{len(markdown)}:{hash(markdown)}")
        cached = _STRUCTURES_CACHE.get(key)
        if cached is not None:
            out[resource_id] = cached
            continue
        found = measure(markdown, title=title, essay=essay)
        if found is not None:
            _STRUCTURES_CACHE.set(key, found)
            out[resource_id] = found
    return out


__all__ = ["Section", "Structure", "measure", "structures_for", "width"]
