"""Word 核心件：每篇稿件先落一份 Word，网页正文由这份 Word 解析出来。

数据流（2.0 之后的事实源）：

    Markdown 编辑稿 / 上传转换稿
        ↓ build (品牌模板，公式写 OMML，图片嵌入)
    core/{tenant}/{submission}/manuscript.docx   ← 核心件，只此一份
        ↓ parse (python-docx / pandoc)
    core/{tenant}/{submission}/derived.md        ← 阅读/导出缓存
    core/{tenant}/{submission}/derived.img/*     ← 从 Word 拆出的图片

``submissions.markdown_path`` 指向 derived.md；``core_docx_path`` 指向 Word。
所有读写都先经过 Word，不再把 Markdown 当事实源。旧稿迁移脚本也会先把现有
Markdown 排成 Word，再回读覆盖 derived.md，因此线上一律同一条链路。
"""

from __future__ import annotations

import asyncio
import base64
import copy
import io
import logging
import mimetypes
import re
import tempfile
import zipfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from docx import Document
from docx.oxml.ns import qn
from lxml import etree

from app.core.config import get_settings
from app.core.storage import get_storage

logger = logging.getLogger(__name__)

DOCX_MEDIA = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

_W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
_M = "http://schemas.openxmlformats.org/officeDocument/2006/math"
_A = "http://schemas.openxmlformats.org/drawingml/2006/main"
_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
NS = {"w": _W, "m": _M, "a": _A, "r": _R}

_CORE_DIR = "core"
_DOCX_NAME = "manuscript.docx"
_DERIVED_NAME = "derived.md"


@dataclass(slots=True)
class WordCoreResult:
    docx_key: str
    docx: bytes
    markdown_key: str
    markdown: str
    images: list[tuple[str, bytes]] = field(default_factory=list)


def core_dir_key(entry: Any) -> str:
    return f"{_CORE_DIR}/{entry.tenant_id}/{entry.id}"


def core_docx_key(entry: Any) -> str:
    return f"{core_dir_key(entry)}/{_DOCX_NAME}"


def core_markdown_key(entry: Any) -> str:
    return f"{core_dir_key(entry)}/{_DERIVED_NAME}"


def _looks_like_docx(data: bytes) -> bool:
    return len(data) > 512 and data.startswith(b"PK")


# ---------------------------------------------------------------------------
# Markdown -> Word core（带 OMML 公式与本地图片嵌入）
# ---------------------------------------------------------------------------

_MATH_RE = re.compile(r"(\$\$[\s\S]{1,4000}?\$\$|(?<!\\)\$[^$\n]{1,600}?(?<!\\)\$)")
_MATH_TOKEN_RE = re.compile(r"RBXMATHPLACEHOLDER(\d{4})X")


def _clean_math_body(body: str) -> tuple[str, str]:
    """清理公式正文并拆出 equation tag（pandoc 不认 \\tag）。"""
    body = body.strip()
    tag = ""
    m_tag = re.search(r"\\tag\{([^}]*)\}", body)
    if m_tag:
        tag = m_tag.group(1).strip()
        body = body[: m_tag.start()] + body[m_tag.end() :]
    while body.startswith("$") or body.endswith("$"):
        body = body.strip("$").strip()
    # 少数旧稿在 $$ 块里又包了 $...$；直接去掉内层 $，避免把公式切断。
    body = body.replace("$", " ")
    # pandoc 对 \text{\,} 这类纯空白命令兼容不好，换成对应的空白宏。
    body = re.sub(r"\\text\{\s*\\[,;:! ]\s*\}", lambda m: "\\" + m.group(0)[-2], body)
    body = re.sub(r"\\text\{\s*\}", r"\\,", body)
    body = body.replace("\\text{\u2009}", "\\,")
    body = " ".join(body.split())
    return body, tag


def _protect_math(md: str) -> tuple[str, list[tuple[str, bool, str]]]:
    """把 LaTeX 公式换成占位符，等 Word 排完版再换成 OMML。

    ``docx_template._clean_inline`` 会剥掉 ``$``，若直接排版，公式就永久
    变成普通文字；Word 当核心件后这会反过来污染网页。占位符只含字母数字，
    不会被模板清洗掉。
    """
    formulas: list[tuple[str, bool, str]] = []

    def repl(m: re.Match[str]) -> str:
        raw = m.group(0)
        display = raw.startswith("$$")
        body = raw[2:-2] if display else raw[1:-1]
        body, tag = _clean_math_body(body)
        if not body:
            return raw
        token = f"RBXMATHPLACEHOLDER{len(formulas):04d}X"
        formulas.append((body, display, tag))
        return f" {token} " if not display else f"\n\n{token}\n\n"

    return _MATH_RE.sub(repl, md), formulas


def _omml_fragments(formulas: list[tuple[str, bool, str]]) -> list[etree._Element] | None:
    """一次 pandoc 调用把所有公式转成 OMML，并按顺序取回。"""
    if not formulas:
        return []
    try:
        import pypandoc

        parts = []
        for body, display, _tag in formulas:
            parts.append(f"$${body}$$" if display else f"${body}$")
        source = "\n\n".join(parts)
        with tempfile.TemporaryDirectory(prefix="rbx-omml-") as tmp:
            target = Path(tmp, "math.docx")
            pypandoc.convert_text(source, "docx", format="markdown", outputfile=target.as_posix())
            xml = zipfile.ZipFile(target).read("word/document.xml")
        root = etree.fromstring(xml)
        omaths = root.findall(".//m:oMath", NS)
        if len(omaths) != len(formulas):
            logger.warning(
                "word_core_omml_count_mismatch expected=%s got=%s",
                len(formulas),
                len(omaths),
            )
            return None
        return list(omaths)
    except Exception:
        logger.warning("word_core_omml_failed", exc_info=True)
        return None


def _replace_math_placeholders(docx: bytes, formulas: list[tuple[str, bool, str]]) -> bytes:
    fragments = _omml_fragments(formulas)
    if fragments is None:
        return docx
    by_index = {i: el for i, el in enumerate(fragments)}
    try:
        zin = zipfile.ZipFile(io.BytesIO(docx))
        xml = zin.read("word/document.xml")
        root = etree.fromstring(xml)

        def make_run(text: str, rpr: Any = None) -> etree._Element | None:
            if not text:
                return None
            r = etree.Element(f"{{{_W}}}r")
            if rpr is not None:
                r.append(copy.deepcopy(rpr))
            tt = etree.SubElement(r, f"{{{_W}}}t")
            tt.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
            tt.text = text
            return r

        # 循环直到没有占位符：同一 run 里可能有多个占位符，替换一次后会拆出新 run。
        for _ in range(len(formulas) + 5):
            found = False
            for t in list(root.findall(".//w:t", NS)):
                text = t.text or ""
                m_token = _MATH_TOKEN_RE.search(text)
                if not m_token:
                    continue
                found = True
                token = m_token.group(0)
                idx = int(m_token.group(1))
                run = t
                while run is not None and run.tag != f"{{{_W}}}r":
                    run = run.getparent()
                if run is None or run.getparent() is None:
                    t.text = text.replace(token, " ")
                    continue
                full = "".join(x.text or "" for x in run.findall("w:t", NS))
                pos = full.find(token)
                before, after = full[:pos], full[pos + len(token) :]
                parent = run.getparent()
                ridx = list(parent).index(run)
                rpr = run.find("w:rPr", NS)
                new_nodes: list[etree._Element] = []
                r0 = make_run(before, rpr)
                if r0 is not None:
                    new_nodes.append(r0)
                omath = by_index.get(idx)
                if omath is not None:
                    node = copy.deepcopy(omath)
                    etree.cleanup_namespaces(node)
                    new_nodes.append(node)
                    tag = formulas[idx][2] if idx < len(formulas) else ""
                    if tag:
                        rt = make_run(f" ({tag})", rpr)
                        if rt is not None:
                            new_nodes.append(rt)
                else:
                    rt = make_run(token, rpr)
                    if rt is not None:
                        new_nodes.append(rt)
                r1 = make_run(after, rpr)
                if r1 is not None:
                    new_nodes.append(r1)
                parent.remove(run)
                for offset, node in enumerate(new_nodes):
                    parent.insert(ridx + offset, node)
                break
            if not found:
                break
        # 若仍有占位符（公式转换失败），把占位符换成可读的 LaTeX 纯文字，避免泄漏 token。
        for t in root.findall(".//w:t", NS):
            if t.text and "RBXMATHPLACEHOLDER" in t.text:
                t.text = _MATH_TOKEN_RE.sub("", t.text)
        new_xml = etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zout:
            for info in zin.infolist():
                data = new_xml if info.filename == "word/document.xml" else zin.read(info.filename)
                zout.writestr(info, data)
        return out.getvalue()
    except Exception:
        logger.warning("word_core_omml_inject_failed", exc_info=True)
        return docx


def _localize_images_for_build(md: str, resource_id: int | None, entry: Any) -> str:
    """把 /api/catalog/{rid}/img/{n} 换成本地 sidecar 路径，避免排 Word 时自请求。"""
    if not resource_id:
        return md
    storage = get_storage()
    if getattr(storage, "backend", "") != "local":
        return md
    root = Path(get_settings().storage_path)
    sub_dir = root / str(entry.tenant_id) / str(entry.id)
    core_img_dir = root / core_dir_key(entry) / "derived.img"
    candidates: list[Path] = []
    for d in (core_img_dir,):
        if d.is_dir():
            candidates.append(d)
    if sub_dir.is_dir():
        candidates.extend(sorted(p for p in sub_dir.glob("*.img") if p.is_dir()))
    if not candidates:
        return md
    pattern = re.compile(rf"(?:https://rubbish\.argjiemi\.cn)?/api/catalog/{resource_id}/img/(\d+)")

    def repl(m: re.Match[str]) -> str:
        n = m.group(1)
        for d in candidates:
            files = sorted(d.glob(f"{n}.*"))
            if files:
                return str(files[0])
        return m.group(0)

    return pattern.sub(repl, md)


def _meta_for_core(entry: Any, md: str, resource: Any | None) -> Any:
    if resource is not None:
        from app.domain.catalog.export_meta import docx_meta_for_resource

        return docx_meta_for_resource(resource, md)
    from app.domain.submission.canonical_export import base_meta

    return base_meta(entry, md)


def build_core_docx(
    entry: Any,
    source_md: str,
    *,
    resource: Any | None = None,
) -> bytes:
    """把当前稿排成一份规范的 Word 核心件（同步 CPU 活，调用方丢线程池）。"""
    from app.domain.submission.canonical_export import strip_leading_title
    from app.domain.submission.docx_template import build as build_docx

    rid = int(getattr(resource, "id", 0) or 0) or None
    md = _localize_images_for_build(source_md or "", rid, entry)
    meta = _meta_for_core(entry, md, resource)
    md = strip_leading_title(md, meta.title)
    protected, formulas = _protect_math(md)
    base_dir = None
    if get_storage().backend == "local":
        base_dir = Path(get_settings().storage_path)
    blob = build_docx(protected, meta, base_dir=base_dir)
    if formulas:
        blob = _replace_math_placeholders(blob, formulas)
    if not _looks_like_docx(blob):
        raise RuntimeError("生成的核心 Word 不完整")
    return blob


# ---------------------------------------------------------------------------
# Word core -> Markdown（解析核心件）
# ---------------------------------------------------------------------------

_HEADING_STYLE = re.compile(r"heading\s*([1-6])", re.I)


def _body_children(doc: Any) -> list[Any]:
    return list(doc.element.body.iterchildren())


def _run_markdown(run: Any) -> str:
    text = run.text or ""
    if not text:
        return ""
    if not text.strip():
        return text
    rpr = run._element.rPr
    is_mono = False
    if rpr is not None and rpr.rFonts is not None:
        is_mono = "mono" in (rpr.rFonts.get(qn("w:ascii")) or "").lower()
    if is_mono and text.strip():
        text = f"`{text.strip()}`"
    elif run.bold and run.italic:
        text = f"***{text.strip()}***"
    elif run.bold:
        text = f"**{text.strip()}**"
    elif run.italic:
        text = f"*{text.strip()}*"
    if run.font.superscript:
        text = f"<sup>{text}</sup>"
    elif run.font.subscript:
        text = f"<sub>{text}</sub>"
    if run.font.strike:
        text = f"~~{text}~~"
    return text


def _para_markdown(p_el: Any, doc: Any) -> str:
    from docx.text.paragraph import Paragraph

    p = Paragraph(p_el, doc._body)
    text = p.text or ""
    style = (p.style.name if p.style is not None else "") or ""
    m = _HEADING_STYLE.match(style)
    if m:
        level = min(int(m.group(1)), 4)
        clean = re.sub(r"\s+", " ", text).strip()
        return f"{'#' * level} {clean}" if clean else ""
    # 行内格式：标题外保留粗体/斜体/上下标/行内码
    pieces: list[str] = []
    for child in p_el.iterchildren():
        if child.tag == f"{{{_W}}}r":
            # 跳过已由绘图/公式处理的内容
            if child.findall("w:drawing", NS) or child.findall("m:oMath", NS):
                continue
            from docx.text.run import Run

            pieces.append(_run_markdown(Run(child, p)))
        elif child.tag == f"{{{_W}}}hyperlink":
            # 超链接里的文字
            for r in child.findall("w:r", NS):
                from docx.text.run import Run

                pieces.append(_run_markdown(Run(r, p)))
        elif child.tag == f"{{{_W}}}br":
            pieces.append("\n")
    line = "".join(pieces).strip()
    if not line:
        return ""
    if line.startswith("· "):
        return f"- {line[2:].strip()}"
    return line


def _table_markdown(tbl_el: Any, doc: Any) -> str:
    from docx.table import Table

    table = Table(tbl_el, doc._body)
    rows: list[list[str]] = []
    for row in table.rows:
        cells = []
        for cell in row.cells:
            txt = " ".join((cell.text or "").split())
            txt = txt.replace("|", "\\|")
            cells.append(txt)
        rows.append(cells)
    if not rows:
        return ""
    width = max(len(r) for r in rows)
    rows = [r + [""] * (width - len(r)) for r in rows]
    out = ["| " + " | ".join(rows[0]) + " |", "| " + " | ".join(["---"] * width) + " |"]
    for r in rows[1:]:
        out.append("| " + " | ".join(r) + " |")
    return "\n".join(out)


def _drawing_http_rels(p_el: Any, doc: Any) -> list[str]:
    """按文档顺序返回段落里每张图片的 relationship id。"""
    ids: list[str] = []
    for blip in p_el.iter(f"{{{_A}}}blip"):
        rid = blip.get(f"{{{_R}}}embed")
        if rid:
            ids.append(rid)
    return ids


def _has_drawing(p_el: Any) -> bool:
    return bool(list(p_el.iter(f"{{{_A}}}blip")))


def _has_math(docx: bytes) -> bool:
    try:
        with zipfile.ZipFile(io.BytesIO(docx)) as zf:
            return b"<m:oMath" in zf.read("word/document.xml")
    except Exception:
        return False


def _extract_body_images(docx: bytes, doc: Any, skip_first: bool = True) -> list[tuple[str, bytes]]:
    images: list[tuple[str, bytes]] = []
    seen_skip = False
    for p_el in doc.element.body.iter(f"{{{_W}}}p"):
        for rid in _drawing_http_rels(p_el, doc):
            try:
                part = doc.part.related_parts[rid]
                blob = part.blob
                ctype = getattr(part, "content_type", "") or ""
                ext = mimetypes.guess_extension(ctype.split(";")[0]) or ".png"
                if ext == ".jpe":
                    ext = ".jpg"
                if skip_first and not seen_skip:
                    # 首个正文图是刊头 R 标，不进入文章图片序列。
                    seen_skip = True
                    continue
                images.append((ext.lstrip("."), blob))
            except Exception:
                continue
    return images


def _extract_front_and_body(doc: Any) -> tuple[dict[str, str], list[Any]]:
    """识别品牌模板的刊头块，返回 (meta, 正文字段元素)。

    品牌模板里：篇名/作者/单位/编号居中，摘要以“开头/导读”开头，关键词以
    “话题”开头，正文段落两端对齐或标题左对齐。不能用“段落长不长”判断
    正文开始，否则诗、短句开篇的随笔会被误吞。
    """
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.text.paragraph import Paragraph

    front: dict[str, str] = {}
    body: list[Any] = []
    started = False
    for el in _body_children(doc):
        tag = etree.QName(el).localname
        if tag == "tbl":
            started = True
            body.append(el)
            continue
        if tag != "p":
            continue
        p = Paragraph(el, doc._body)
        text = (p.text or "").strip().replace("\u3000", " ").strip()
        if not started:
            if _has_drawing(el) and (not text or text.upper() == "RUBBISH"):
                continue
            if text.upper() == "RUBBISH":
                continue
            if text.startswith("开头：") or text.startswith("导读："):
                front["abstract"] = text.split("：", 1)[1].strip()
                continue
            if text.startswith("话题："):
                front["keywords"] = text.split("：", 1)[1].strip()
                continue
            if re.match(r"^\d{4}\s*·", text) or "站内编号:" in text:
                continue
            if not text:
                continue
            if p.alignment == WD_ALIGN_PARAGRAPH.CENTER:
                front.setdefault("title_line", text)
                continue
            started = True
            body.append(el)
            continue
        body.append(el)
    return front, body


def _serialize_elements(
    doc: Any, elements: list[Any], image_urls: list[str], images: list[tuple[str, bytes]]
) -> str:
    blocks: list[str] = []
    img_idx = 0
    # 先找图题，给无 alt 的图片补一个说明性 alt，避免网页出现空 alt。
    texts: list[str] = []
    for el in elements:
        tag = etree.QName(el).localname
        if tag == "p":
            from docx.text.paragraph import Paragraph

            texts.append((Paragraph(el, doc._body).text or "").strip())
        else:
            texts.append("")
    for pos, el in enumerate(elements):
        tag = etree.QName(el).localname
        if tag == "tbl":
            md = _table_markdown(el, doc)
            if md:
                blocks.append(md)
            continue
        if tag != "p":
            continue
        if _has_drawing(el):
            rids = _drawing_http_rels(el, doc)
            for _rid in rids:
                # 第一张已在这里按顺序编为 1；真正跳过已在提取阶段完成。
                idx = img_idx
                img_idx += 1
                if idx < len(image_urls):
                    # 找后续第一条短图题
                    alt = ""
                    for nxt in texts[pos + 1 : pos + 4]:
                        if not nxt:
                            continue
                        if re.match(r"^(图|附图|表|附表)\s*\d", nxt) and len(nxt) <= 140:
                            alt = nxt
                        break
                    alt = alt.replace("[", "(").replace("]", ")")
                    blocks.append(f"![{alt}]({image_urls[idx]})")
            # 若图片和文字同段，仍把文字保留
            text_left = _para_markdown(el, doc)
            if text_left:
                blocks.append(text_left)
            continue
        md = _para_markdown(el, doc)
        if md:
            blocks.append(md)
    return "\n\n".join(b for b in blocks if b.strip())


def _docx_to_gfm(docx: bytes) -> str:
    """pandoc 把 OMML 转回 LaTeX，同时用 GFM 保留管道表格。"""
    import pypandoc

    with tempfile.TemporaryDirectory(prefix="rbx-parse-") as tmp:
        src = Path(tmp, "core.docx")
        src.write_bytes(docx)
        media = Path(tmp, "media")
        md = pypandoc.convert_file(
            src.as_posix(),
            "gfm",
            format="docx",
            extra_args=["--wrap=none", f"--extract-media={media.as_posix()}"],
        )
    # GFM 把公式写成 $`...`$，还原成 remark-math 能识别的 $...$
    md = re.sub(r"\$`([^`\n]+)`\$", r"$\1$", md)
    md = re.sub(r"\$`([^`\n]+)`\$", r"$\1$", md)
    return md


def _first_body_text(doc: Any, elements: list[Any]) -> str:
    for el in elements:
        tag = etree.QName(el).localname
        if tag == "p":
            from docx.text.paragraph import Paragraph

            p = Paragraph(el, doc._body)
            txt = re.sub(r"\s+", " ", p.text or "").strip()
            if txt:
                return txt[:40]
        elif tag == "tbl":
            return ""
    return ""


def _slice_pandoc_body(full_md: str, marker: str) -> str:
    """按正文首个段落/标题的文字，在 pandoc 输出里切掉刊头。"""
    lines = full_md.splitlines()
    if not marker:
        return ""

    def norm(text: str) -> str:
        return re.sub(r"[*_`\\]", "", text).strip()

    target = norm(marker)
    if not target:
        return ""
    # 先定位刊头末尾（话题/编号行），再找正文第一段，避免命中标题或摘要。
    cut = 0
    for idx, line in enumerate(lines):
        c = norm(line)
        if re.match(r"^\d{4}(\s*·.*)?$", c) or "站内编号:" in c or "站内编号：" in c:
            cut = idx + 1
    for idx in range(cut, len(lines)):
        c = norm(lines[idx])
        if c.startswith(target[:24]) or (target.startswith(c[:24]) and len(c) > 6):
            return "\n".join(lines[idx:]).strip()
    # 兜底：从刊头后第一段非空内容开始
    return "\n".join(lines[cut:]).strip()


def parse_core_docx(
    docx: bytes,
    *,
    resource_id: int | None = None,
    image_urls: list[str] | None = None,
) -> tuple[str, list[tuple[str, bytes]]]:
    """把 Word 核心件解析成网页 Markdown；图片按文档顺序抽出。

    ``image_urls`` 供未刊稿重建时沿用编辑稿里的媒体库短地址；没有传时仍走
    data URI 兜底（调用方 ``rebuild_word_core`` 会再统一外置，测试/工具直接
    调用本函数时保持原行为）。
    """
    from app.domain.submission.fileformat import docx_archive_within_limits

    if not docx_archive_within_limits(docx):
        raise ValueError("docx archive exceeds safe expansion limits")
    doc = Document(io.BytesIO(docx))
    images = _extract_body_images(docx, doc, skip_first=True)
    # 正文图片在段落里的顺序与提取顺序一致；url 前缀在调用方决定。
    if resource_id:
        resolved_urls = [f"/api/catalog/{resource_id}/img/{i}" for i in range(1, len(images) + 1)]
    elif image_urls is not None and len(image_urls) == len(images):
        resolved_urls = list(image_urls)
    else:
        # 未刊稿没有公开图片端点，直接内嵌 data URI（只用于编辑预览）。
        resolved_urls = []
        for ext, blob in images:
            mime = mimetypes.guess_type(f"x.{ext}")[0] or "image/png"
            resolved_urls.append(f"data:{mime};base64,{base64.b64encode(blob).decode('ascii')}")
    image_urls = resolved_urls

    front, elements = _extract_front_and_body(doc)
    has_math = _has_math(docx)
    body_md = ""
    if has_math:
        # pandoc 能保留 OMML → LaTeX；正文顺序、表格、图片也更可靠。
        try:
            full_md = _docx_to_gfm(docx)
            # 去掉 pandoc 导出的临时图片路径：图片按原始顺序重写成站内 URL。
            first_image_skipped = False
            img_counter = {"idx": 0}

            def repl_img(m: re.Match[str]) -> str:
                nonlocal first_image_skipped
                if not first_image_skipped:
                    first_image_skipped = True
                    return ""
                idx = img_counter["idx"]
                img_counter["idx"] = idx + 1
                alt = re.sub(r"[\[\]]", " ", m.group(1) or "").strip()
                if idx < len(image_urls):
                    return f"![{alt}]({image_urls[idx]})"
                return ""

            full_md = re.sub(
                r"!\[([^\]]*)\]\(([^)]+)\)|<img\b[^>]*?src=\"[^\"]+\"[^>]*?/?>",
                repl_img,
                full_md,
            )
            marker = _first_body_text(doc, elements)
            body_md = _slice_pandoc_body(full_md, marker)
            # GFM 的转义与粗体标题归一：不改变公式内部
            body_md = re.sub(r"(?m)^(#{1,6})\s+\*\*(.+?)\*\*\s*$", r"\1 \2", body_md)
            body_md = body_md.replace("\\[", "[").replace("\\]", "]")
            # 书签式旧链接 [[3]](#OLE_LINK14) / [1](#Source_1) 还原成普通引用 [3] / [1]
            body_md = re.sub(r"\[\[?([^\]]+)\]\(#[^)]+\)", r"[\1]", body_md)
            # 图片 alt 缺失时用紧随其后的图题补齐
            blines = body_md.splitlines()
            for bi, bl in enumerate(blines):
                if "![](" not in bl:
                    continue
                alt = ""
                for nxt in blines[bi + 1 : bi + 4]:
                    nt = nxt.strip()
                    if not nt:
                        continue
                    if re.match(r"^(图|附图|表|附表)\s*\d", nt) and len(nt) <= 140:
                        alt = nt.replace("[", "(").replace("]", ")")
                    break
                if alt:
                    blines[bi] = bl.replace("![](", f"![{alt}](", 1)
            body_md = "\n".join(blines)
        except Exception:
            logger.warning("word_core_pandoc_parse_failed", exc_info=True)
            body_md = ""

    if not body_md:
        body_md = _serialize_elements(doc, elements, image_urls, images)

    title = (doc.core_properties.title or "").strip() or front.get("title_line", "").strip()
    abstract = front.get("abstract", "").strip()
    keywords_raw = front.get("keywords", "").strip()
    if not abstract:
        m = re.search(r"^\**\s*开头[：:]\s*(.+)$", body_md, re.M)
        if m:
            abstract = m.group(1).strip()
    parts: list[str] = []
    if title:
        parts.append(f"# {title}")
    if abstract:
        parts.append(f"## 摘要\n\n{abstract}")
    if keywords_raw:
        parts.append(f"## 关键词\n\n{keywords_raw}")
    if body_md:
        parts.append(body_md.strip())
    md = "\n\n".join(parts).strip() + "\n"
    # 清理孤立的占位符
    md = re.sub(r"(?m)^\s*RBXMATHPLACEHOLDER\d{4}X\s*$", "", md)
    return md, images


# ---------------------------------------------------------------------------
# 落盘
# ---------------------------------------------------------------------------


def _safe_filename(key: str) -> Path:
    root = Path(get_settings().storage_path)
    path = (root / key).resolve()
    if not path.is_relative_to(root.resolve()):
        raise ValueError("storage key escapes root")
    return path


def _store_sidecar_images(key_prefix_dir: str, images: list[tuple[str, bytes]]) -> None:
    """本地存储把图片写到 derived.img/{n}.{ext}；S3 留给 data URI 兜底。"""
    if get_storage().backend != "local":
        return
    img_dir = _safe_filename(f"{key_prefix_dir}/derived.img")
    if img_dir.exists():
        for old in img_dir.iterdir():
            if old.is_file():
                try:
                    old.unlink()
                except OSError:
                    pass
    else:
        img_dir.mkdir(parents=True, exist_ok=True)
    for n, (ext, blob) in enumerate(images, start=1):
        (img_dir / f"{n}.{ext}").write_bytes(blob)


async def rebuild_word_core(
    entry: Any,
    source_md: str,
    *,
    resource: Any | None = None,
) -> WordCoreResult:
    """从编辑稿生成 Word 核心件，再从 Word 回读派生 Markdown 与图片。"""
    from app.domain.submission.import_images import externalize_embedded_images, media_image_urls

    if source_md and "data:image/" in source_md:
        source_md = await externalize_embedded_images(source_md)
    rid = int(getattr(resource, "id", 0) or 0) or None
    blob = await asyncio.to_thread(build_core_docx, entry, source_md, resource=resource)
    keep_urls = None if rid else media_image_urls(source_md or "")
    derived_md, images = await asyncio.to_thread(
        parse_core_docx, blob, resource_id=rid, image_urls=keep_urls
    )
    if not rid and "data:image/" in derived_md:
        derived_md = await externalize_embedded_images(derived_md)
    storage = get_storage()
    docx_key = core_docx_key(entry)
    md_key = core_markdown_key(entry)
    await storage.save(docx_key, blob, content_type=DOCX_MEDIA)
    await storage.save(
        md_key, derived_md.encode("utf-8"), content_type="text/markdown; charset=utf-8"
    )
    dir_key = core_dir_key(entry)
    if storage.backend == "local":
        await asyncio.to_thread(_store_sidecar_images, dir_key, images)
    return WordCoreResult(
        docx_key=docx_key,
        docx=blob,
        markdown_key=md_key,
        markdown=derived_md,
        images=images,
    )


async def load_word_core(entry: Any) -> bytes | None:
    key = getattr(entry, "core_docx_path", None) or core_docx_key(entry)
    try:
        data = await get_storage().load(key)
    except Exception:
        return None
    return data if _looks_like_docx(data) else None


async def delete_word_core(entry: Any) -> None:
    storage = get_storage()
    base = core_dir_key(entry)
    keys = [core_docx_key(entry), core_markdown_key(entry)]
    for key in keys:
        try:
            await storage.delete(key)
        except Exception:
            pass
    if storage.backend == "local":
        try:
            img_dir = _safe_filename(f"{base}/derived.img")
            if img_dir.is_dir():
                for f in img_dir.iterdir():
                    f.unlink(missing_ok=True)
                img_dir.rmdir()
        except Exception:
            pass


async def try_rebuild_word_core(
    entry: Any,
    source_md: str,
    *,
    resource: Any | None = None,
) -> WordCoreResult | None:
    """重建核心件并更新 ORM 字段（不 commit）；失败只记日志、保留旧稿。

    写入路径统一调用它：先把编辑稿排成 Word，再回读派生 Markdown，最后把
    ``core_docx_path`` / ``markdown_path`` 指向核心目录。调用方负责 commit。
    """
    if not source_md or not source_md.strip():
        return None
    try:
        result = await rebuild_word_core(entry, source_md, resource=resource)
    except Exception:
        logger.warning(
            "word_core_rebuild_failed submission=%s", getattr(entry, "id", "?"), exc_info=True
        )
        return None
    entry.core_docx_path = result.docx_key
    entry.markdown_path = result.markdown_key
    return result
