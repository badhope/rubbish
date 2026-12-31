"""Manuscript → Markdown conversion for online reading.

设计取舍（0.6.2）：

- 在线阅读渲染 Markdown（富排版、图片、公式、移动端友好），PDF 原件
  只作为下载通道；浏览器端 PDF 渲染（pdf.js）降级为无 md 作品的兜底。
- 转换是**尽力而为**：任何失败返回 None（保留 PDF 即可），绝不让上传
  失败。日志记录原因，不向作者报错。
- PDF 用 pymupdf4llm（版面感知的文本流 + 图片抽取，图片以 data URI
  内嵌，Markdown 自包含）再经 ``markdown_clean`` 做结构清洗（双栏拼接
  产生的「标题+正文同行」、字体切换伪粗体、刊头与重跑页眉都在这一步处理）；
  docx 用 mammoth（语义 HTML）+ markdownify。
  老式 .doc / PS / ZIP 不转换（None），阅读器回退 PDF。
- 转换结果纯 Markdown 文本，不含原始 HTML —— 前端 react-markdown
  默认转义 HTML，XSS 面为零。

PDF 解析/渲染在不可控输入上崩溃的隔离：整段转换包在 try/except 里，
pymupdf 自身对损坏文件抛异常而不是 segfault（mupdf 以外挂沙盒态运行
解析器），历史版本的安全公告走依赖审计管道（pip-audit）。
"""

from __future__ import annotations

import base64
import hashlib
import logging
import math
import os
import re
import tempfile
import zipfile
from collections import Counter
from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
from typing import TYPE_CHECKING

# pymupdf 是本站最重的导入（实测 1.8s、一次性拉起 mupdf 与版面模块）。
# 应用启动时并不需要它——只有真的要把 PDF 转成 Markdown 时才用，因此改为
# 函数内延迟导入；类型注解靠 TYPE_CHECKING 保住，运行时行为完全不变。
if TYPE_CHECKING:
    import pymupdf

from app.domain.submission.fileformat import (
    FMT_DOC,
    FMT_DOCX,
    FMT_MARKDOWN,
    FMT_PDF,
    FMT_RTF,
    FMT_TEXT,
    FMT_UNKNOWN,
    detect_format,
    docx_archive_within_limits,
)

logger = logging.getLogger(__name__)

_MD_SUFFIX = ".md"

# PDF 质量闸门阈值（P0）。任一不达标即标 needs_docx，绝不产出半截 Markdown。
_PDF_MIN_TEXT_CHARS = 300
_PDF_MIN_CJK_RATIO = 0.30  # 中文稿 CJK 占比下限
_PDF_MAX_BAD_CHAR_RATIO = 0.02  # 替换符/控制符占比上限
_PDF_MAX_REPEATED_LINE_RATIO = 0.30  # 连续重复页眉行占比上限
_PDF_MIN_AVG_PARAGRAPH_LEN = 10  # 段落平均长度下限（过碎=版面抽取异常）


@dataclass(frozen=True)
class ManuscriptResult:
    """作品转换的结构化结果（P0）。

    - ``markdown`` 非空 = 可在线阅读；
    - ``needs_docx`` 为真 = 不可在线阅读，``reason`` 给出具体原因，
      前端应引导作者另存为 .docx，**不得**回退 pdf.js 渲染；
    - ``actual_format`` 为文件头判定的真实格式；
    - ``extension_mismatch`` 为真时上传结果需提示"扩展名与实际格式不一致"。
    """

    markdown: str | None
    actual_format: str
    extension_mismatch: bool
    needs_docx: bool = False
    reason: str | None = None


def _original_simple_pdf_image(doc: pymupdf.Document) -> bytes | None:

    import pymupdf

    try:
        if len(doc) != 1:
            return None
        page = doc[0]
        if page.rotation or list(page.annots() or ()) or list(page.widgets() or ()):
            return None
        images = page.get_image_info(xrefs=True)
        if len(images) != 1 or page.get_bboxlog()[0][0] != "fill-image":
            return None
        if len(page.get_bboxlog()) != 1 or images[0]["has-mask"]:
            return None
        image = images[0]
        a, b, c, d, _, _ = image["transform"]
        if a <= 0 or d <= 0 or b != 0 or c != 0:
            return None
        if not math.isclose(a * image["height"], d * image["width"], rel_tol=1e-5):
            return None
        if doc.xref_get_key(image["xref"], "Decode")[0] != "null":
            return None
        if not page.rect.contains(pymupdf.Rect(image["bbox"])):
            return None
        streams = page.get_contents()
        if len(streams) != 1:
            return None
        number = rb"[+-]?(?:\d+(?:\.\d*)?|\.\d+)"
        matrix = rb"\s+".join([number] * 6)
        pattern = rb"\s*q\s+" + matrix + rb"\s+cm\s+/[^\s/]+\s+Do\s+Q\s*"
        if not re.fullmatch(pattern, doc.xref_stream(streams[0])):
            return None
        xref = image["xref"]
        if doc.xref_get_key(xref, "Mask")[0] != "null":
            return None
        node = page.xref
        seen = set()
        while node:
            if node in seen:
                return None
            seen.add(node)
            if doc.xref_get_key(node, "Resources/ColorSpace")[0] != "null":
                return None
            parent_type, parent = doc.xref_get_key(node, "Parent")
            if parent_type == "null":
                break
            if parent_type != "xref":
                return None
            node = int(parent.split()[0])
        color_space = doc.xref_get_key(xref, "ColorSpace")
        if color_space not in (("name", "/DeviceRGB"), ("name", "/DeviceGray")):
            return None
        if doc.xref_get_key(xref, "Filter") != ("name", "/DCTDecode"):
            return None
        if doc.xref_get_key(xref, "DecodeParms")[0] != "null":
            return None
        original = doc.xref_stream_raw(xref)
        pixmap = pymupdf.Pixmap(original)
        expected = 3 if color_space[1] == "/DeviceRGB" else 1
        if pixmap.alpha or pixmap.colorspace is None or pixmap.colorspace.n != expected:
            return None
        extracted = doc.extract_image(xref)
        if not extracted or extracted["ext"] != "jpeg" or extracted["smask"]:
            return None
        if extracted["image"] != original:
            return None
        return bytes(original)

    except Exception:
        return None


def _pdf_to_markdown(contents: bytes) -> str | None:
    """PDF → Markdown（pymupdf4llm）；图片落临时目录后拼成 data URI，由调用方统一外置成媒体库短地址。"""
    import pymupdf
    import pymupdf4llm

    doc = pymupdf.open(stream=contents, filetype="pdf")
    try:
        if doc.is_encrypted:
            logger.info("manuscript_convert_skipped reason=encrypted_pdf")
            return None
        with tempfile.TemporaryDirectory(prefix="rubbish-md-") as tmp:
            try:
                # 1.6.0：dpi 110 → 220（像素量 4×，论文插图不再模糊）；
                # 图片输出 PNG → JPEG（照片类体积砍 5-10×，q 默认值即可，
                # 截图类线条在 220dpi 下依然锐利）。jpeg 不被接受时回退 png。
                md = pymupdf4llm.to_markdown(
                    doc,
                    write_images=True,
                    image_path=tmp,
                    image_format="jpeg",
                    image_size_limit=0.0,
                    dpi=220,
                )
            except Exception:
                logger.info("manuscript_jpeg_fallback_to_png")
                md = pymupdf4llm.to_markdown(
                    doc,
                    write_images=True,
                    image_path=tmp,
                    image_format="png",
                    image_size_limit=0.0,
                    dpi=220,
                )
            names = sorted(os.listdir(tmp))
            original = _original_simple_pdf_image(doc) if len(names) == 1 else None
            if original and len(re.findall(r"!\[[^\]]*\]\([^)]+\)", md)) != 1:
                original = None
            for name in names:
                path = Path(tmp, name)
                if not path.is_file():
                    continue
                mime = "image/jpeg" if name.lower().endswith((".jpg", ".jpeg")) else "image/png"
                # 这里先保持 data URI 供质量闸门与下游统一处理；接口写入前会
                # externalize_embedded_images 成 /api/media/images/... 短地址。
                b64 = base64.b64encode(original or path.read_bytes()).decode("ascii")
                mime = "image/jpeg" if original else mime
                data_uri = f"data:{mime};base64,{b64}"
                paths = (name, path.as_posix(), str(path))
                for image_ref in set(paths):
                    pattern = r"!\[([^\]]*)\]\(" + re.escape(image_ref) + r"\)"
                    md = re.sub(pattern, f"![\\g<1>]({data_uri})", md)
        md = md.strip()
        return md or None
    finally:
        doc.close()


def _pdf_raw_text(contents: bytes) -> str:
    """抽取 PDF 纯文本（用于质量闸门）。不做版面重排，逐页拼接即可。"""
    import pymupdf

    doc = pymupdf.open(stream=contents, filetype="pdf")
    try:
        if doc.is_encrypted:
            return ""
        parts = [page.get_text("text") for page in doc]  # type: ignore[attr-defined]
        return "\n".join(parts)
    finally:
        doc.close()


def _pdf_quality_gate(text: str) -> tuple[bool, str | None]:
    """PDF 质量闸门：任一不达标返回 (False, 具体原因)。

    - 抽取文本 < 300 字符        → 无文本层（扫描件/图片 PDF）
    - 中文稿 CJK 占比 < 30%      → 乱码/外文稿
    - 替换符/控制符 ≥ 2%         → 乱码超标
    - 重复页眉行 ≥ 30%           → 页眉噪声污染
    - 段落平均长度 < 10         → 版面抽取过碎
    """
    stripped = (text or "").strip()
    if len(stripped) < _PDF_MIN_TEXT_CHARS:
        return False, "无文本层或文本过少（疑似扫描件/图片 PDF），请另存为 .docx 后重新上传"

    cjk = sum(1 for ch in stripped if "\u4e00" <= ch <= "\u9fff")
    if cjk > 0:
        ratio = cjk / max(len(stripped), 1)
        if ratio < _PDF_MIN_CJK_RATIO:
            return False, f"中文占比过低（{ratio:.0%}），疑似乱码，请另存为 .docx 后重新上传"

    bad = sum(1 for ch in stripped if ch == "\ufffd" or (ord(ch) < 32 and ch not in "\n\r\t"))
    if bad / max(len(stripped), 1) >= _PDF_MAX_BAD_CHAR_RATIO:
        return False, "乱码/控制符占比过高，请另存为 .docx 后重新上传"

    lines = [ln.strip() for ln in stripped.splitlines() if ln.strip()]
    if lines:
        repeated = sum(c for c in Counter(lines).values() if c > 1)
        if repeated / len(lines) > _PDF_MAX_REPEATED_LINE_RATIO:
            return False, "重复页眉行占比过高，请另存为 .docx 后重新上传"

    paras = [p for p in re.split(r"\n\s*\n", stripped) if p.strip()]
    if paras:
        avg = sum(len(p) for p in paras) / len(paras)
        if avg < _PDF_MIN_AVG_PARAGRAPH_LEN:
            return False, "段落过碎，疑似版面抽取异常，请另存为 .docx 后重新上传"

    return True, None


_DOCX_IMAGE_MIME = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
}


def _docx_has_math(contents: bytes) -> bool:
    """Word 公式在 OOXML 里是 ``m:oMath``；mammoth 会把整段公式静默丢弃。"""
    try:
        with zipfile.ZipFile(BytesIO(contents)) as archive:
            document = archive.read("word/document.xml").decode("utf-8", "ignore")
    except Exception:
        return False
    return "<m:oMath" in document


def _inline_docx_images(md: str, media_dir: Path) -> str:
    """把 pandoc 抽出的图片换回 data URI，并去掉 pandoc 的尺寸属性。

    阅读端只接受 Markdown 图片语法；pandoc 会在路径后追加
    ``{width=... height=...}``，react-markdown 会把它当正文显示。临时目录
    在函数返回后删除，所以路径必须在 ``with`` 结束前内联。
    """
    pattern = re.compile(r"!\[([^\]]*)\]\(([^)\s]+)(?:\{[^}]*\})?\)")

    def replace(match: re.Match[str]) -> str:
        alt, raw_path = match.group(1), match.group(2)
        path = Path(raw_path)
        if not path.is_absolute():
            path = media_dir / raw_path
        if not path.is_file():
            return match.group(0)
        mime = _DOCX_IMAGE_MIME.get(path.suffix.lower())
        if not mime:
            logger.warning("docx_image_format_unsupported suffix=%s", path.suffix)
            return f"*[图片未转换：{alt or path.name}]*"
        b64 = base64.b64encode(path.read_bytes()).decode("ascii")
        return f"![{alt}](data:{mime};base64,{b64})"

    return pattern.sub(replace, md)


_PANDOC_DISPLAY_MATH = re.compile(r"^\$([\s\S]*?)\$(?:[ \t]*(\([A-Za-z0-9.\-]+\)))?$")

_PANDOC_CITATION_LINK = re.compile(r"\[\\\[([0-9][0-9, ]*)\\\]\]\(#_Ref[^)]*\)")
_PANDOC_CITATION_MARK = re.compile(r"\\\[([0-9][0-9, ]*)\\\]")
_PANDOC_REF_ANCHOR = re.compile(r"\[\]\{#_Ref[^}]*\}")


def _clean_pandoc_reference_artifacts(md: str) -> str:
    """pandoc 把 Word 交叉引用转成 ``#_Ref`` 锚点，阅读端不认这套扩展。

    Word 的编号引用会变成 ``[\\[1\\]](#_Ref...)``，参考文献条目则带
    ``[]{#_Ref... .anchor}``；两者在 GFM 里都不是合法写法。这里只清理
    pandoc 生成的引用锚点，不动正文里的普通方括号。
    """
    md = _PANDOC_REF_ANCHOR.sub("", md)
    md = _PANDOC_CITATION_LINK.sub(r"[\1]", md)
    md = _PANDOC_CITATION_MARK.sub(r"[\1]", md)
    return md


def _promote_pandoc_display_math(md: str) -> str:
    """pandoc 把独立成段的 DisplayMath 输出成单 ``$`` 包裹的块。

    remark-math 只把 ``$$`` 识别为块级公式；单 ``$`` 跨行会被当成行内
    公式，公式里的换行和 ``aligned`` 环境会直接坏掉。独立段落一律还原为
    ``$$``，Word 的 ``(3.5)`` 编号收进 ``\tag``，渲染时右对齐。
    """
    blocks: list[str] = []
    for block in md.split("\n\n"):
        stripped = block.strip()
        match = _PANDOC_DISPLAY_MATH.fullmatch(stripped)
        if not match:
            blocks.append(block)
            continue
        body, number = match.group(1).strip(), match.group(2)
        if number:
            body = f"{body}\n\\tag{{{number[1:-1]}}}"
        blocks.append(f"$$\n{body}\n$$")
    return "\n\n".join(blocks)


def _docx_to_markdown_pandoc(contents: bytes) -> str | None:
    """pandoc 把 OMML 公式转成 LaTeX，交给前端 KaTeX 渲染。"""
    import pypandoc

    with tempfile.TemporaryDirectory(prefix="rubbish-docx-") as tmp:
        root = Path(tmp)
        source = root / "source.docx"
        source.write_bytes(contents)
        media = root / "media"
        media.mkdir()
        md = pypandoc.convert_file(
            source.as_posix(),
            "markdown",
            format="docx",
            extra_args=[
                "--wrap=none",
                "--markdown-headings=atx",
                f"--extract-media={media.as_posix()}",
            ],
        )
        md = _inline_docx_images(md, media)
        md = _clean_pandoc_reference_artifacts(md)
        return _promote_pandoc_display_math(md).strip() or None


def _docx_to_markdown_mammoth(contents: bytes) -> str | None:
    """旧路径：mammoth 语义 HTML + markdownify（不含公式）。"""
    import mammoth
    from markdownify import markdownify

    from app.domain.submission.markdown_clean import reflow_paragraphs

    result = mammoth.convert_to_html(BytesIO(contents))
    html = result.value
    md = markdownify(html, heading_style="ATX").strip()
    # docx 的段落通常带空行，但混排文档仍会产生碎行——统一重组一次。
    return reflow_paragraphs(md) or None


def _docx_to_markdown(contents: bytes) -> str | None:
    """docx → Markdown：有公式走 pandoc，无公式保持 mammoth 旧路径。

    为什么按文档分流：pandoc 能保留 OMML 公式，但对复杂图版/字体样式的
    还原与旧路径不同；无公式的旧稿继续走已验证的 mammoth，避免全量重转
    带来新的版式回归。pandoc 失败时也退回 mammoth，上传不能因此失败。
    """
    if _docx_has_math(contents):
        try:
            md = _docx_to_markdown_pandoc(contents)
            if md:
                return md
            logger.warning("docx_pandoc_empty_fallback_mammoth")
        except Exception:
            logger.warning("docx_pandoc_failed_fallback_mammoth", exc_info=True)
    return _docx_to_markdown_mammoth(contents)


def _normalize_markdown(md: str) -> str:
    """排印统一：标题编号补空格、图表题注独立、中英混排间距、断行表格补管、
    连续空行折叠；剔除孤立代理对。规则幂等，重复上传不会二次漂移。"""
    from app.domain.submission.normalize import normalize_markdown

    result = normalize_markdown(md)
    return re.sub(r"[\ud800-\udfff]", "", result)


def convert_manuscript(contents: bytes, filename: str) -> ManuscriptResult:
    """结构化转换（P0）：按文件头分流，失败给具体原因而不是 None。

    返回 ``ManuscriptResult``：``markdown`` 可在线阅读；``needs_docx`` 为真
    时 ``reason`` 说明为什么不能在线阅读（加密/扫描件/老 .doc/乱码…）。
    """
    try:
        result = _convert_manuscript_inner(contents, filename)
    except Exception:
        logger.warning("manuscript_convert_failed filename=%s", filename, exc_info=True)
        return ManuscriptResult(
            markdown=None,
            actual_format="unknown",
            extension_mismatch=False,
            needs_docx=True,
            reason="文件损坏或无法解析，请另存为 .docx 后重新上传",
        )
    if result.markdown:
        try:
            md = _normalize_markdown(result.markdown)
        except Exception:
            logger.warning("manuscript_normalize_failed", exc_info=True)
            return result
        return ManuscriptResult(
            markdown=md,
            actual_format=result.actual_format,
            extension_mismatch=result.extension_mismatch,
            needs_docx=False,
            reason=None,
        )
    return result


def convert_to_markdown(contents: bytes, filename: str) -> str | None:
    """尽力把上传作品转成 Markdown；不支持或失败一律返回 None。

    保留此签名以兼容历史调用方与既有测试；新代码请用
    :func:`convert_manuscript` 拿到 needs_docx 原因。
    """
    return convert_manuscript(contents, filename).markdown


# 转换的硬超时（秒）。超过即放弃 Markdown、回退 PDF 视图。
# 取值依据：正常作品（<10MB）在 4 核上转换耗时 2–15 秒；60 秒足以覆盖
# 大稿，又能把"恶意构造的慢输入"压到用户可感知的等待上限内。
CONVERT_TIMEOUT_SECONDS = 60.0


async def convert_to_markdown_async(
    contents: bytes,
    filename: str,
    *,
    timeout: float = CONVERT_TIMEOUT_SECONDS,  # noqa: ASYNC109
) -> str | None:
    """``convert_to_markdown`` 的异步安全版本（线程池 + 硬超时）。

    **为什么必须有这个包装**：``convert_to_markdown`` 是同步 CPU 密集函数
    （pymupdf4llm / mammoth 全量解析）。在 ``async def`` 路由里直接调用它，
    会把整个事件循环占住——期间所有租户的所有请求（包括 ``/api/health``）
    都无法被处理，一个用户上传一份特制 PDF 就能让整个进程假死。

    两层保护：
    1. ``anyio.to_thread.run_sync`` 把它挪到工作线程，事件循环继续服务；
    2. ``asyncio.wait_for`` 硬超时，防止线程被单份作品长期占用（线程池
       满了一样会拖垮后续请求）。

    超时/异常一律返回 None：调用方已经把 None 当作"回退 PDF 视图"。
    """
    import asyncio

    import anyio

    def _run() -> str | None:
        return convert_to_markdown(contents, filename)

    try:
        return await asyncio.wait_for(anyio.to_thread.run_sync(_run), timeout=timeout)
    except TimeoutError:
        logger.warning(
            "manuscript_convert_timeout ext=%s bytes=%s timeout=%ss",
            os.path.splitext(filename or "")[1].lower(),
            len(contents),
            timeout,
        )
        return None
    except Exception:
        logger.warning("manuscript_convert_async_failed", exc_info=True)
        return None


def _needs_docx(actual: str, mismatch: bool, reason: str) -> ManuscriptResult:
    return ManuscriptResult(
        markdown=None,
        actual_format=actual,
        extension_mismatch=mismatch,
        needs_docx=True,
        reason=reason,
    )


def _convert_manuscript_inner(contents: bytes, filename: str) -> ManuscriptResult:
    """按文件头分流的核心转换（P0）。"""
    if contents.startswith(b"PK\x03\x04"):
        if not docx_archive_within_limits(contents):
            return _needs_docx(
                FMT_UNKNOWN,
                False,
                "文件解压后体积过大或结构异常，请重新导出 .docx 后上传",
            )
    detected = detect_format(contents, filename)
    actual = detected.actual
    mismatch = detected.extension_mismatch

    if actual == FMT_PDF:
        # 1) 先跑质量闸门：加密/扫描件/乱码一律 needs_docx，不进版面重排。
        import pymupdf

        try:
            probe = pymupdf.open(stream=contents, filetype="pdf")
        except Exception:
            return _needs_docx(
                actual, mismatch, "文件损坏或不是有效 PDF，请另存为 .docx 后重新上传"
            )
        try:
            if probe.is_encrypted:
                return _needs_docx(
                    actual, mismatch, "加密 PDF，无法抽取文本，请另存为 .docx 后重新上传"
                )
            raw_text = "\n".join(page.get_text("text") for page in probe)  # type: ignore[attr-defined]
        finally:
            probe.close()
        ok, reason = _pdf_quality_gate(raw_text)
        if not ok:
            return _needs_docx(actual, mismatch, reason or "")
        # 2) 闸门通过才做版面重排（pymupdf4llm）。
        md = _pdf_to_markdown(contents)
        if not md:
            return _needs_docx(actual, mismatch, "PDF 版面抽取失败，请另存为 .docx 后重新上传")
        from app.domain.submission.markdown_clean import clean

        md = clean(md)
        if not md:
            return _needs_docx(actual, mismatch, "PDF 抽取结果为空，请另存为 .docx 后重新上传")
        return ManuscriptResult(markdown=md, actual_format=actual, extension_mismatch=mismatch)

    if actual == FMT_DOCX:
        md = _docx_to_markdown(contents)
        if not md:
            return _needs_docx(
                actual, mismatch, "Word 文档解析失败，文件可能损坏，请另存为 .docx 后重新上传"
            )
        return ManuscriptResult(markdown=md, actual_format=actual, extension_mismatch=mismatch)

    if actual == FMT_DOC:
        # 老式 OLE2 二进制 Word：明确拒绝，不静默回退。
        return _needs_docx(
            actual, mismatch, "检测到老式 .doc 二进制格式，请在 Word 中另存为 .docx 后重新上传"
        )

    if actual == FMT_RTF:
        return _needs_docx(actual, mismatch, "检测到 RTF 格式，请另存为 .docx 后重新上传")

    if actual in (FMT_MARKDOWN, FMT_TEXT):
        text = contents.decode("utf-8", errors="replace").strip()
        if not text:
            return _needs_docx(actual, mismatch, "文件为空，请上传含正文的作品")
        from app.domain.submission.markdown_clean import reflow_paragraphs

        md = reflow_paragraphs(text)
        if not md:
            return _needs_docx(actual, mismatch, "未能从文本中解析出正文")
        return ManuscriptResult(markdown=md, actual_format=actual, extension_mismatch=mismatch)

    return _needs_docx(actual, mismatch, "无法识别文件格式，请另存为 .docx 后重新上传")


async def convert_manuscript_async(
    contents: bytes,
    filename: str,
    *,
    timeout: float = CONVERT_TIMEOUT_SECONDS,  # noqa: ASYNC109
) -> ManuscriptResult:
    """``convert_manuscript`` 的异步安全版本（线程池 + 硬超时）。

    超时/异常返回 needs_docx 结果，而不是让调用方拿到 None 后悄悄回退。
    """
    import asyncio

    import anyio

    def _run() -> ManuscriptResult:
        return convert_manuscript(contents, filename)

    try:
        return await asyncio.wait_for(anyio.to_thread.run_sync(_run), timeout=timeout)
    except TimeoutError:
        logger.warning(
            "manuscript_convert_timeout filename=%s bytes=%s timeout=%ss",
            filename,
            len(contents),
            timeout,
        )
        return ManuscriptResult(
            markdown=None,
            actual_format="pdf",
            extension_mismatch=False,
            needs_docx=True,
            reason="转换超时，请另存为 .docx 后重新上传",
        )
    except Exception:
        logger.warning("manuscript_convert_async_failed", exc_info=True)
        return ManuscriptResult(
            markdown=None,
            actual_format="unknown",
            extension_mismatch=False,
            needs_docx=True,
            reason="转换失败，请另存为 .docx 后重新上传",
        )


def markdown_storage_key(file_path: str) -> str:
    path = Path(file_path)
    if path.suffix.lower() == _MD_SUFFIX:
        return f"{file_path}.derived.md".replace("\\", "/")
    return str(path.with_suffix(_MD_SUFFIX)).replace("\\", "/")


# --- 内嵌 data-URI 图片拆分（1.14.1） ---------------------------------------
# 220dpi 抽取会把整图 base64 内嵌进 Markdown，单篇可达 1MB+，首屏正文
# 被图片字节拖慢到 ~11s。读时把 `![alt](data:image/...;base64,...)` 就地
# 改写成 `![alt](/api/catalog/{id}/img/{n})`，原图不迁移、不改存储；
# /img/{n} 端点按序号从原 Markdown 里抽出第 n 个 data URI 返回字节。
# 解析失败一律原样返回 Markdown，不得丢图、不得报错。
_DATA_URI_IMG_RE = re.compile(r"!\[([^\]]*)\]\(data:image/([a-zA-Z0-9.+-]+);base64,([^)]*)\)")
_DATA_URI_IMG_BYTES = re.compile(_DATA_URI_IMG_RE.pattern.encode("ascii"))

# 内容库刊头 logo 的 sha256。历史稿里它被当作“图表”插进正文（297/299/302），
# 阅读端按字节指纹识别并剔除；不碰原稿、不影响图片序号。
JOURNAL_LOGO_SHA256 = "4e9299a816964e4844d5876fa391a79f64928f896ddf801ca9f62f641a204e8c"


@dataclass(frozen=True)
class EmbeddedImage:
    """Markdown 内嵌的一张图片（文档顺序，1-based 序号即列表下标+1）。"""

    media_type: str
    data: bytes


def _decode_image(match: re.Match[str] | re.Match[bytes]) -> EmbeddedImage | None:
    subtype = match.group(2).lower()
    if isinstance(subtype, bytes):
        subtype = subtype.decode("ascii")
    try:
        data = base64.b64decode(match.group(3), validate=False)
    except ValueError:
        logger.warning("embedded_image_decode_failed subtype=%s", subtype)
        return None
    return EmbeddedImage(media_type=f"image/{subtype}", data=data) if data else None


def extract_embedded_images(md: str) -> list[EmbeddedImage]:
    """Return all decodable images in order (for callers that need the whole list)."""
    return [img for m in _DATA_URI_IMG_RE.finditer(md) if (img := _decode_image(m))]


def embedded_image_at(raw: bytes, n: int) -> EmbeddedImage | None:
    """Decode only the requested image. Broken data still occupies a numbered slot."""
    if n < 1:
        return None
    # All separators are ASCII, so reading an early figure need not decode
    # or allocate a Unicode copy of the rest of a multi-megabyte manuscript.
    for number, match in enumerate(_DATA_URI_IMG_BYTES.finditer(raw), 1):
        if number == n:
            return _decode_image(match)
    return None


def cached_manuscript_image(
    key: str, n: int, *, previous_versions: tuple[str, int] | None = None
) -> EmbeddedImage | None:
    """Try the current sidecar first. Only scan siblings in a dedicated submission folder."""
    import mimetypes

    from app.core.config import get_settings
    from app.core.storage import StorageError, local_object_path

    if n < 1:
        return None
    root = Path(get_settings().storage_path)
    try:
        markdown = local_object_path(root, key)
        own = markdown.with_suffix(".img")
        dirs = [own]
        if previous_versions is not None:
            tenant, submission = previous_versions
            scope = Path(tenant) / str(submission)
            if Path(key).parent in (scope, Path("core") / scope):
                dirs.extend(
                    folder for folder in sorted(markdown.parent.glob("*.img")) if folder != own
                )
        for directory in dirs:
            if not directory.is_dir() or directory.resolve().parent != markdown.parent.resolve():
                continue
            for obj in sorted(directory.glob(f"{n}.*")):
                if not obj.is_file() or obj.resolve().parent != directory.resolve():
                    continue
                try:
                    data = obj.read_bytes()
                except OSError:
                    continue
                if data:
                    mime = mimetypes.guess_type(obj.name)[0] or "application/octet-stream"
                    return EmbeddedImage(media_type=mime, data=data)
    except (OSError, StorageError, RuntimeError):
        return None
    return None


def rewrite_embedded_images_with_prefix(md: str, url_prefix: str) -> str:
    """把内嵌 data-URI 图片改写为 ``{url_prefix}/{n}``（n 按文档顺序从 1 起）。

    审稿端没有 public catalog resource id，也复用这套拆分：只要把前缀换成
    审稿鉴权图片端点，正文就能从 MB 级 base64 缩回几十 KB。其它调用方仍
    走 ``rewrite_embedded_images``，行为不变。

    - 无任何匹配时原样返回；
    - 任何异常都吞掉并返回原文（兜底：不得丢图、不得报错）。
    """
    try:
        counter = {"n": 0}
        prefix = url_prefix.rstrip("/")

        def _sub(m: re.Match[str]) -> str:
            counter["n"] += 1
            return f"![{m.group(1)}]({prefix}/{counter['n']})"

        return _DATA_URI_IMG_RE.sub(_sub, md)
    except Exception:
        logger.warning("embedded_image_rewrite_failed url_prefix=%s", url_prefix, exc_info=True)
        return md


def rewrite_embedded_images(md: str, resource_id: int) -> str:
    """把内嵌 data-URI 图片就地改写为 `/api/catalog/{id}/img/{n}`。"""
    return rewrite_embedded_images_with_prefix(md, f"/api/catalog/{resource_id}/img")


def strip_known_journal_logo(md: str, resource_id: int) -> str:
    """剔除正文里被误当配图的内容库刊头 logo。

    只在阅读端生效：先按原始图片序号改写 URL（保证其余图片 n 不漂移），
    再删掉 logo 对应的 Markdown 图片。297 的 ``图1`` 假题注与被删图共用
    一段，顺手剥掉题注前缀，避免留下“图 1 不存在”的悬空说明。
    """
    number = 0
    found_logo = False

    def rewrite(match: re.Match[str]) -> str:
        nonlocal number, found_logo
        number += 1
        image = _decode_image(match)
        if image and hashlib.sha256(image.data).hexdigest() == JOURNAL_LOGO_SHA256:
            found_logo = True
            return ""
        return f"![{match.group(1)}](/api/catalog/{resource_id}/img/{number})"

    rewritten = _DATA_URI_IMG_RE.sub(rewrite, md)
    if not found_logo:
        return rewritten
    # 297：图注在原始抽取里落在 logo 之后、真图之前。删掉错位题注，
    # 再把同一句题注移到真正的“春风报告”截图（原图序号 2）上方。
    if resource_id == 297:
        caption = "图1 春风 TRYFUN 发布的报告部分内容"
        rewritten = re.sub(r"\*{0,2}" + caption + r"\*{0,2}", "", rewritten)
        rewritten = rewritten.replace(
            "![](/api/catalog/297/img/2)",
            f"{caption}\n\n![](/api/catalog/297/img/2)",
            1,
        )
    rewritten = re.sub(r"\n{3,}", "\n\n", rewritten)
    return rewritten


def needs_docx_storage_key(file_path: str) -> str:
    """needs_docx 原因侧car key：``{file_path}.needs_docx``。"""
    return f"{file_path}.needs_docx".replace("\\", "/")


__all__ = [
    "EmbeddedImage",
    "ManuscriptResult",
    "cached_manuscript_image",
    "convert_manuscript",
    "convert_manuscript_async",
    "convert_to_markdown",
    "embedded_image_at",
    "extract_embedded_images",
    "markdown_storage_key",
    "needs_docx_storage_key",
    "rewrite_embedded_images",
    "rewrite_embedded_images_with_prefix",
    "strip_known_journal_logo",
]
