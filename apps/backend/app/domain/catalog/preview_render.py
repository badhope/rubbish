"""预览文件渲染：把文章 Markdown 规范化为品牌 DOCX / PDF。

所有出口（发布自动生成、/file 下载、/preview 内联预览、后台回填）
共用这一份渲染逻辑。此前下载件在 HTTP 路由里临时拼元数据，后台任务
无法复用；现在题录口径在 ``export_meta``，正文清洗与渲染在这里。
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from app.core.contact_text import mask_contacts
from app.core.logging import get_logger
from app.domain.catalog.export_meta import docx_meta_for_resource
from app.domain.submission.export_docs import preprocess_md

logger = get_logger(__name__)


def redact_essay_sensitive(md_text: str, resource: Any) -> str:
    """娱乐轨正文里的个人邮箱/手机号对读者隐藏。

    论文轨保留通信作者邮箱（学术惯例）；娱乐轨面向大众，联系方式不应
    出现在网页、Word、PDF 任一出口。
    """
    if (getattr(resource, "content_track", "") or "").lower() != "essay":
        return md_text
    return mask_contacts(md_text)


def localize_catalog_images(md_text: str, resource_id: int, submission: Any) -> str:
    """把正文里的 /api/catalog/{id}/img/{n} 换成本地缓存绝对路径。

    下载件由同步的 python-docx 在请求线程里生成；若让它再 HTTP 请求同站
    /img/{n}，单 worker 会被自己阻塞，4 张图就能把下载拖过 30 秒。图片
    缓存本来就在 storage 的 ``<markdown_stem>.img/`` 下，直接读本地文件。
    """
    from app.core.config import get_settings
    from app.core.storage import get_storage

    if not submission or not submission.markdown_path:
        return md_text
    try:
        if get_storage().backend != "local":
            return md_text
        storage_root = Path(get_settings().storage_path)
        md_path = storage_root / submission.markdown_path
        img_dir = md_path.parent / f"{md_path.stem}.img"
        if not img_dir.is_dir():
            return md_text
    except Exception:
        return md_text

    pattern = re.compile(rf"(?:https://rubbish\.argjiemi\.cn)?/api/catalog/{resource_id}/img/(\d+)")

    def _replace(match: re.Match[str]) -> str:
        n = match.group(1)
        candidates = sorted(img_dir.glob(f"{n}.*"))
        return str(candidates[0]) if candidates else match.group(0)

    return pattern.sub(_replace, md_text)


def prepare_markdown(md_text: str, resource: Any, submission: Any) -> str:
    """统一正文预处理，保证网页、Word、PDF 三端同一份内容。"""
    md = preprocess_md(md_text or "")
    md = redact_essay_sensitive(md, resource)
    md = localize_catalog_images(md, int(getattr(resource, "id", 0) or 0), submission)
    return md


def render_docx(md_text: str, resource: Any, submission: Any) -> tuple[bytes, str]:
    """返回 (docx_bytes, 预处理后的 markdown)。"""
    # python-docx + lxml 约 0.5s 导入成本，只有真要出 DOCX 时才拉起来。
    from app.domain.submission.docx_template import build as build_docx

    md = prepare_markdown(md_text, resource, submission)
    meta = docx_meta_for_resource(resource, md)
    return build_docx(md, meta), md


def reader_markdown(data: bytes, resource: Any) -> bytes:
    """Rewrite images before stripping headings, retaining the original image numbers."""
    from app.domain.submission.manuscript import strip_known_journal_logo

    md_text = data.decode("utf-8", errors="replace")
    try:
        md_text = strip_known_journal_logo(md_text, resource.id)
    except Exception:
        logger.warning("manuscript_logo_strip_failed", resource_id=resource.id, exc_info=True)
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
    # Even malformed UTF-8 or a failed optional formatter must go through the
    # same privacy rule as exports. Research papers keep the contact byline.
    md_text = redact_essay_sensitive(md_text, resource)
    md_text = re.sub(
        r"^[ \t]*\[(?:图|图片|image)\][ \t]*\r?\n?", "", md_text, flags=re.IGNORECASE | re.MULTILINE
    )
    return md_text.encode("utf-8")
