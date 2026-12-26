"""Markdown → NISO JATS 1.3 全文转换器（纯函数，无 I/O）。

用途：``GET /api/catalog/resources/{id}/manuscript.jats`` 与书目级
``GET /api/export?format=jats``。JATS 是 PubMed Central / Crossref /
DOI 元数据注册的标准交换格式，产出必须是 well-formed XML。

转换口径（与 Word 下载件一致）：

- ``#``/``##``/``###`` → 嵌套 ``<sec>``（title 一级、H2 二级、H3 三级）；
- 段落 → ``<p>``；``**bold**`` → ``<bold>``、``*italic*`` → ``<italic>``、
  ``~~del~~`` → ``<strike>``、`` `code` `` → ``<monospace>``、
  ``<u>`` → ``<underline>``、``<mark>`` → ``<styled-content style="highlight">``、
  ``<sup>/<sub>`` → 原生 ``<sup>/<sub>``；
- 无序/有序列表 → ``<list>``，引用块 → ``<disp-quote>``，表格 →
  ``<table-wrap>``，图片 → ``<fig>``，围栏代码块 → ``<code>``；
- PDF 转换残留的裸 HTML 标签按 Word 下载件同一规则清理。

书名号《》与中文引号是纯文本，JATS 原样保留（Word 侧的楷体是排版
语义，XML 交换层不需要）。

解析器使用项目已有的 ``markdown-it-py``（与 HTML/Word 导出一致），不再
手写按行/正则切 Markdown 的块解析器；列表类型、嵌套强调、表格转义竖线、
围栏代码等边界因此交给成熟的 CommonMark 实现处理。
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from xml.sax.saxutils import escape as _xml_escape

from markdown_it import MarkdownIt
from markdown_it.token import Token

_JATS_DTD = "https://jats.nlm.nih.gov/publishing/1.3/JATS-journalpublishing1.dtd"
_JATS_XSD = "https://jats.nlm.nih.gov/publishing/1.3/xsd/JATS-journalpublishing1.xsd"

# 与 docx_template 同源的清理规则：PDF/Word 转换会在正文留下裸 HTML。
_HTML_TAG = re.compile(r"</?(?:mark|u|em|i|b|strong|span|div|p|font)[^>]*>", re.I)
_BR = re.compile(r"<br\s*/?>", re.I)
_MATH_DOLLAR = re.compile(r"(?<!\\)\$([^$]{1,200})\$")
_HTML_INLINE_TAG = re.compile(r"^<\s*(/?)\s*([A-Za-z][A-Za-z0-9-]*)\b[^>]*>$")
_BR_TAG = re.compile(r"^<\s*/?\s*br\b[^>]*>$", re.I)

_MD = MarkdownIt("commonmark", {"typographer": False}).enable("table").enable("strikethrough")


@dataclass
class JatsMeta:
    """书目元数据（front matter）。全部字段允许为空，转换器按需输出。"""

    title: str = ""
    authors: list[str] = field(default_factory=list)
    affiliations: list[str] = field(default_factory=list)
    abstract: str = ""
    keywords: list[str] = field(default_factory=list)
    journal: str = "Rubbish"
    volume: str = ""
    issue: str = ""
    pages: str = ""
    doi: str = ""
    year: int = 2026
    language: str = "zh"
    article_id: str = ""
    publisher_name: str = "Rubbish Editorial Office"


def _esc(text: str) -> str:
    return _xml_escape(text or "", {'"': "&quot;"})


def _clean_text(text: str) -> str:
    text = _BR.sub(" ", text)
    text = _HTML_TAG.sub("", text)
    return _MATH_DOLLAR.sub(r"\1", text)


def _inline_nodes(tokens: list[Token] | None) -> str:
    """Render markdown-it inline tokens as JATS mixed content."""
    out: list[str] = []
    links: list[str] = []
    for token in tokens or []:
        kind = token.type
        if kind == "text":
            out.append(_esc(_clean_text(token.content)))
        elif kind == "code_inline":
            out.append(f"<monospace>{_esc(token.content)}</monospace>")
        elif kind == "strong_open":
            out.append("<bold>")
        elif kind == "strong_close":
            out.append("</bold>")
        elif kind == "em_open":
            out.append("<italic>")
        elif kind == "em_close":
            out.append("</italic>")
        elif kind == "s_open":
            out.append("<strike>")
        elif kind == "s_close":
            out.append("</strike>")
        elif kind in ("softbreak", "hardbreak"):
            out.append(" ")
        elif kind == "link_open":
            href = token.attrGet("href")
            links.append(str(href) if href else "")
        elif kind == "link_close":
            href = links.pop() if links else ""
            if href:
                out.append(_esc(f"（{href}）"))
        elif kind == "image":
            out.append(_esc(_clean_text(token.content)))
        elif kind == "html_inline":
            out.append(_html_inline(token.content))
        # Unknown inline token: drop it rather than leaking raw markup.
    return "".join(out)


def _html_inline(raw: str) -> str:
    """Map the small inline HTML subset we support to JATS, drop other tags."""
    text = raw.strip()
    if _BR_TAG.match(text):
        return " "
    match = _HTML_INLINE_TAG.match(text)
    if not match:
        return ""
    closing, tag = match.group(1) == "/", match.group(2).lower()
    if tag == "mark":
        return "</styled-content>" if closing else '<styled-content style="highlight">'
    jats = {"u": "underline", "sup": "sup", "sub": "sub"}.get(tag)
    if not jats:
        return ""
    return f"</{jats}>" if closing else f"<{jats}>"


def _inline_text(text: str) -> str:
    parsed = _MD.parseInline(text or "")
    children = parsed[0].children if parsed and parsed[0].children else []
    return _inline_nodes(children)


def _sole_image(children: list[Token]) -> tuple[str, str] | None:
    meaningful = [
        token
        for token in children
        if not (token.type == "text" and not token.content.strip())
    ]
    if len(meaningful) != 1 or meaningful[0].type != "image":
        return None
    image = meaningful[0]
    src = image.attrGet("src")
    return (image.content or "", str(src) if src else "")


def _figure(alt: str, src: str) -> str:
    return (
        "<fig><caption><p>"
        f"{_esc(_clean_text(alt))}</p></caption>"
        f'<graphic xlink:href="{_esc(src)}"/></fig>'
    )


class _BlockRenderer:
    """Walk markdown-it block tokens and emit JATS body fragments."""

    def __init__(self, tokens: list[Token]) -> None:
        self.tokens = tokens
        self.i = 0

    def nodes(self, stop: str | None = None) -> list[tuple[str, int, str]]:
        result: list[tuple[str, int, str]] = []
        while self.i < len(self.tokens):
            token = self.tokens[self.i]
            if stop and token.type == stop:
                self.i += 1
                break
            if token.type == "heading_open":
                level = int(token.tag[1:]) if token.tag.startswith("h") else 1
                self.i += 1
                inline = self._take_inline()
                self._skip("heading_close")
                result.append(("heading", level, _inline_nodes(inline.children)))
            elif token.type == "paragraph_open":
                self.i += 1
                inline = self._take_inline()
                self._skip("paragraph_close")
                children = inline.children or []
                image = _sole_image(children)
                if image:
                    result.append(("xml", 0, _figure(*image)))
                else:
                    content = _inline_nodes(children)
                    if content.strip():
                        result.append(("xml", 0, f"<p>{content}</p>"))
            elif token.type in ("bullet_list_open", "ordered_list_open"):
                result.append(("xml", 0, self._list(token.type == "ordered_list_open")))
            elif token.type == "blockquote_open":
                self.i += 1
                inner = self._container_xml("blockquote_close")
                result.append(("xml", 0, f"<disp-quote>{inner}</disp-quote>"))
            elif token.type in ("fence", "code_block"):
                language = token.info.strip() if token.type == "fence" else ""
                attr = f' language="{_esc(language)}"' if language else ""
                code = token.content.rstrip("\n")
                result.append(("xml", 0, f"<code{attr}><preformat>{_esc(code)}</preformat></code>"))
                self.i += 1
            elif token.type == "table_open":
                result.append(("xml", 0, self._table()))
            elif token.type == "html_block":
                self.i += 1
                cleaned = _clean_text(re.sub(r"<[^>]+>", "", token.content)).strip()
                if cleaned:
                    result.append(("xml", 0, f"<p>{_esc(cleaned)}</p>"))
            else:
                self.i += 1
        return result

    def _take_inline(self) -> Token:
        token = self.tokens[self.i]
        self.i += 1
        return token

    def _skip(self, expected: str) -> None:
        if self.i < len(self.tokens) and self.tokens[self.i].type == expected:
            self.i += 1

    def _container_xml(self, stop: str) -> str:
        nodes = self.nodes(stop=stop)
        parts: list[str] = []
        for kind, _level, content in nodes:
            if kind == "heading":
                parts.append(f"<p><bold>{content}</bold></p>")
            else:
                parts.append(content)
        return "".join(parts)

    def _list(self, ordered: bool) -> str:
        close = "ordered_list_close" if ordered else "bullet_list_close"
        self.i += 1
        items: list[str] = []
        while self.i < len(self.tokens) and self.tokens[self.i].type != close:
            if self.tokens[self.i].type == "list_item_open":
                self.i += 1
                items.append(f"<list-item>{self._container_xml('list_item_close')}</list-item>")
            else:
                self.i += 1
        self._skip(close)
        list_type = "order" if ordered else "bullet"
        return f'<list list-type="{list_type}">{"".join(items)}</list>'

    def _table(self) -> str:
        self.i += 1  # table_open
        head_rows: list[str] = []
        body_rows: list[str] = []
        in_head = False
        while self.i < len(self.tokens) and self.tokens[self.i].type != "table_close":
            token = self.tokens[self.i]
            if token.type == "thead_open":
                in_head = True
                self.i += 1
            elif token.type == "thead_close":
                in_head = False
                self.i += 1
            elif token.type == "tr_open":
                self.i += 1
                cells: list[str] = []
                while self.i < len(self.tokens) and self.tokens[self.i].type != "tr_close":
                    cell = self.tokens[self.i]
                    if cell.type in ("th_open", "td_open"):
                        tag = "th" if cell.type == "th_open" else "td"
                        self.i += 1
                        inline = self._take_inline()
                        self._skip(f"{tag}_close")
                        cells.append(f"<{tag}>{_inline_nodes(inline.children)}</{tag}>")
                    else:
                        self.i += 1
                self._skip("tr_close")
                row = f"<tr>{''.join(cells)}</tr>"
                (head_rows if in_head else body_rows).append(row)
            else:
                self.i += 1
        self._skip("table_close")
        return (
            "<table-wrap><table><thead>"
            f"{''.join(head_rows)}</thead><tbody>{''.join(body_rows)}</tbody>"
            "</table></table-wrap>"
        )


def _sec_tree(nodes: list[tuple[str, int, str]]) -> str:
    """h1/h2/h3 + 后续内容 → 嵌套 <sec>。无标题的正文直接进 <body>。"""

    class _Sec:
        __slots__ = ("children", "level", "title")

        def __init__(self, title: str, level: int) -> None:
            self.title = title
            self.level = level
            self.children: list[object] = []

    root: list[object] = []
    stack: list[_Sec] = []

    def _target() -> list[object]:
        return stack[-1].children if stack else root

    for kind, level, content in nodes:
        if kind == "heading":
            if level > 3:
                _target().append(f"<p><bold>{content}</bold></p>")
                continue
            while stack and stack[-1].level >= level:
                stack.pop()
            sec = _Sec(content, level)
            _target().append(sec)
            stack.append(sec)
            continue
        _target().append(content)

    out: list[str] = []

    def _render(node: object) -> None:
        if isinstance(node, _Sec):
            out.append(f"<sec><title>{node.title}</title>")
            for child in node.children:
                _render(child)
            out.append("</sec>")
        else:
            out.append(str(node))

    for node in root:
        _render(node)
    return "".join(out)


def _front(meta: JatsMeta) -> str:
    parts: list[str] = [f"<journal-meta><journal-title>{_esc(meta.journal)}</journal-title>"]
    parts.append(
        "<publisher><publisher-name>"
        f"{_esc(meta.publisher_name)}</publisher-name></publisher></journal-meta>"
    )
    article_meta = [f'<article-id pub-id-type="doi">{_esc(meta.doi)}</article-id>'] if meta.doi else []
    if meta.article_id:
        article_meta.append(
            f'<article-id pub-id-type="publisher-id">{_esc(meta.article_id)}</article-id>'
        )
    article_meta.append(
        f"<title-group><article-title>{_inline_text(meta.title)}</article-title></title-group>"
    )
    contribs = []
    for i, name in enumerate(meta.authors):
        contribs.append(
            f'<contrib corresp="no"><name><string-name>{_esc(name)}</string-name></name>'
            f'<xref ref-type="aff" rid="aff{i + 1}">{i + 1}</xref></contrib>'
        )
    affs = [
        f'<aff id="aff{i + 1}"><institution>{_esc(a)}</institution></aff>'
        for i, a in enumerate(meta.affiliations)
    ]
    if contribs or affs:
        article_meta.append("<contrib-group>" + "".join(contribs) + "</contrib-group>")
        article_meta.extend(affs)
    pub_date = f'<pub-date pub-type="epub"><year>{meta.year}</year></pub-date>'
    volume = f"<volume>{_esc(meta.volume)}</volume>" if meta.volume else ""
    issue = f"<issue>{_esc(meta.issue)}</issue>" if meta.issue else ""
    pages = f"<fpage>{_esc(meta.pages)}</fpage>" if meta.pages else ""
    article_meta.append(f"<pub-date-group>{pub_date}</pub-date-group>")
    article_meta.append(volume + issue + pages)
    kws = "".join(f"<kwd>{_esc(k)}</kwd>" for k in meta.keywords)
    if kws:
        article_meta.append(f"<kwd-group>{kws}</kwd-group>")
    if meta.abstract:
        article_meta.append(f"<abstract><p>{_inline_text(meta.abstract)}</p></abstract>")
    parts.append(f"<article-meta>{''.join(article_meta)}</article-meta>")
    return "".join(parts)


def markdown_to_jats(md: str, meta: JatsMeta | None = None) -> str:
    """Markdown 作品 → JATS 1.3 journalpublishing 全文 XML。"""
    meta = meta or JatsMeta()
    tokens = _MD.parse(md or "")
    body = _sec_tree(_BlockRenderer(tokens).nodes())
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        f'<!DOCTYPE article PUBLIC "-//NISO//JATS journalpublishing DTD v1.3 20220210//EN" "{_JATS_DTD}">\n'
        f'<article xmlns:xlink="http://www.w3.org/1999/xlink" article-type="research-article" '
        f'dtd-version="1.3" xml:lang="{_esc(meta.language or "zh")}">\n'
        "<front>" + _front(meta) + "</front>\n"
        f"<body>{body}</body>\n"
        "<back><notes><sec><title>发表说明</title><p>"
        "本文由 Rubbish 发布；正文随线上版本更新。</p></sec></notes></back>\n"
        f"<!-- schema: {_JATS_XSD} -->\n"
        "</article>\n"
    )


__all__ = ["JatsMeta", "markdown_to_jats"]
