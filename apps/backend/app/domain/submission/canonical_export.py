"""一篇稿件一份 Word 核心件，PDF 由它转出。

为什么要有这一层
----------------
投稿下载曾经是「每次请求现排一份 Word，再拿这份临时 Word 转 PDF」。同一篇
稿子点两次下载，得到的是两个 ZIP 时间戳不同、排版偶发不同的文件；服务器
重启或临时目录清理后，连“上次给审稿人的是哪一版”都说不清。更麻烦的是，
PDF 生成失败时只能返回 500，用户看到的是“下载不了”，而不是“Word 还在，
可以先下 Word”。

现在把「规范 Word」当成稿件的核心资产：

* DOCX 只在正文/题录第一次变化时生成一次，随后写进 storage 并复用；
* PDF 必须从这份 DOCX 转出，不再从 Markdown 另走一条排版链路；
* 正文或题录变了，指纹随之变化，旧核心件自然失效，新请求重建；
* 上传原件不参与这套指纹，它另有 ``file_path`` 保存，作为“原件”长期保留。

这不是把作者上传的 Word 当模板。作者原件可能带期刊旧版式、批注、修订痕迹，
直接拿来当站内阅读底稿会把不同年代的排版混在一起。规范 Word 由解析后的
Markdown 重排，在线阅读、Word 下载、PDF 下载因此是同一份文字、同一套标题
层级；作者原件则原样存档，供对照与审计。
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import re
from dataclasses import asdict, dataclass
from typing import Any

from app.core.contact_text import mask_contacts, outside_image_payloads
from app.core.storage import get_storage
from app.domain.submission.export_docs import docx_to_pdf

DOCX_MEDIA = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
PDF_MEDIA = "application/pdf"

# 渲染链路版本：2 起核心件构建前会把站内图片本地化并带上存储根目录，
# 修复“网页有图、下载的 PDF/Word 丢图”。版本号进入指纹，保证旧缓存立即失效。
_EXPORT_RENDER_VERSION = 2


class CanonicalExportError(RuntimeError):
    """Word/PDF 核心件生成失败；调用方应给出可执行提示，而不是 500。"""


@dataclass(slots=True)
class CanonicalExport:
    docx_path: str
    pdf_path: str | None
    docx: bytes
    pdf: bytes | None
    docx_cached: bool
    pdf_cached: bool
    fingerprint: str


def strip_leading_title(md: str, title: str) -> str:
    """删掉与题录重复的 Markdown 一级标题，避免 Word 首页出现两遍题目。"""
    if not title:
        return md
    lines = md.splitlines()
    for i, line in enumerate(lines):
        if not line.strip():
            continue
        match = re.match(r"^#{1,2}\s+(.+)$", line.strip())
        if match and re.sub(r"[*_`]", "", match.group(1)).strip() == title.strip():
            del lines[i]
        break
    return "\n".join(lines)


def anonymized_markdown(md: str) -> str:
    """去掉作者信息块，供双盲互评下载使用。

    两种历史版式都要处理：题目下方的作者/单位行，以及独立的
    ``## 作者信息`` 小节。规范 Word 会自己写题录页，正文里再留一份就会
    把身份带进匿名件。
    """
    lines = md.splitlines()
    drop_section = re.compile(
        r"^#{1,6}\s*(作者信息|作者简介|作者贡献|通信作者|通讯作者|基金项目|致谢)\b",
        re.I,
    )
    cleaned: list[str] = []
    skipping = False
    for line in lines:
        if drop_section.match(line.strip()):
            skipping = True
            continue
        if skipping and re.match(r"^#{1,6}\s+", line.strip()):
            skipping = False
        if not skipping:
            cleaned.append(line)

    first_heading = next(
        (i for i, line in enumerate(cleaned) if re.match(r"^#{1,6}\s+", line.strip())),
        None,
    )
    if first_heading is not None:
        prefix = cleaned[:first_heading]
        kept = [line for line in prefix if line.strip().startswith("![")]
        cleaned = kept + cleaned[first_heading:]

    author_line = re.compile(
        r"(第一作者|合作者|通讯作者|通信作者|作者简介|作者单位|邮箱|ORCID|"
        r"E-?mail|@)[：:]?",
        re.I,
    )
    return "\n".join(
        line for line in cleaned if not author_line.search(line) or line.strip().startswith("![")
    )


def redact_identity_text(
    text: str,
    entry: Any,
    *,
    names: list[Any] | None = None,
    affiliations: list[Any] | None = None,
) -> str:
    """把题录/摘要里的姓名、单位、邮箱、手机号替换掉。

    只用于匿名件与公开下载件；作者本人和编辑拿到的规范 Word 不走这里。
    """
    if not text:
        return text
    names = list(names if names is not None else (getattr(entry, "authors", None) or []))
    affiliations = list(
        affiliations
        if affiliations is not None
        else (getattr(entry, "author_affiliations", None) or [])
    )

    def mask_names(text: str) -> str:
        for name in names:
            name = str(name).strip()
            if not name:
                continue
            if re.fullmatch(r"[A-Za-z .'-]{2,}", name) and len(name) < 3:
                continue
            text = re.sub(re.escape(name), "作者", text, flags=re.I)
        for affiliation in affiliations:
            affiliation = str(affiliation).strip()
            if len(affiliation) >= 4:
                text = re.sub(re.escape(affiliation), "作者单位", text, flags=re.I)
        return text

    return mask_contacts(outside_image_payloads(text, mask_names))


def prepare_download_markdown(entry: Any, md: str, *, anonymized: bool) -> str:
    """把存储的 Markdown 处理成下载件正文：去重题、匿名、联系方式脱敏。"""
    md = strip_leading_title(md, getattr(entry, "title", "") or "")
    if anonymized:
        md = anonymized_markdown(md)
        md = redact_identity_text(md, entry)
    else:
        md = mask_contacts(md)
    return md


def base_meta(entry: Any, md: str) -> Any:
    """从题录与正文生成 Word 模板的元数据。

    调用方（下载路由）可以在发布后用 Resource 的校准题录覆盖标题、作者、
    摘要；这里先给出一份与投稿记录一致的底稿，保证未发布稿件也能生成。
    """
    from app.domain.submission.docx_template import parse_meta

    meta = parse_meta(md, fallback_title=getattr(entry, "title", "") or "")
    meta.title = getattr(entry, "title", "") or meta.title
    meta.authors = list(getattr(entry, "authors", None) or [])
    meta.affiliations = list(getattr(entry, "author_affiliations", None) or [])
    meta.abstract = getattr(entry, "abstract", None) or meta.abstract
    meta.keywords = list(getattr(entry, "keywords", None) or []) or meta.keywords
    meta.doi = getattr(entry, "doi", None) or ""
    meta.year = str(getattr(entry, "year", "") or "")
    meta.license = getattr(entry, "license", None) or ""
    meta.funding = getattr(entry, "funding", None) or ""
    meta.data_availability = getattr(entry, "data_availability", None) or ""
    meta.coi_statement = getattr(entry, "coi_statement", None) or ""
    meta.author_contributions = getattr(entry, "author_contributions", None) or ""
    track = str(getattr(entry, "content_track", None) or "").lower()
    if not track:
        track = "essay" if str(getattr(entry, "type", "")).lower() in {"essay", "fun"} else "paper"
    meta.track = track
    return meta


def _fingerprint(md: str, meta: Any) -> str:
    payload = json.dumps(
        {"md": md, "meta": asdict(meta), "render": _EXPORT_RENDER_VERSION},
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:32]


def _keys(entry: Any, fingerprint: str) -> tuple[str, str]:
    base = f"exports/{entry.tenant_id}/{entry.id}/{fingerprint}"
    return f"{base}.docx", f"{base}.pdf"


def _manifest_key(entry: Any, variant: str) -> str:
    return f"exports/{entry.tenant_id}/{entry.id}/current-{variant}.json"


def _generated_keys(manifest: Any, tenant_id: Any, submission_id: int) -> list[str]:
    """Only clean generated artifacts belonging to this submission, even with a stale manifest."""
    if not isinstance(manifest, dict):
        return []
    prefix = f"exports/{tenant_id}/{submission_id}/"
    result = []
    for fmt in ("docx", "pdf"):
        key = manifest.get(fmt)
        if (
            isinstance(key, str)
            and key.startswith(prefix)
            and re.fullmatch(r"[0-9a-f]{32}\." + fmt, key[len(prefix) :])
        ):
            result.append(key)
    return result


async def _sync_manifest(
    storage: Any, entry: Any, docx_key: str, pdf_key: str, variant: str
) -> None:
    """同一篇、同一变体只留当前指纹的一对核心件，避免改一次题录堆一份 PDF。

    匿名稿与非匿名稿各有一条清单：互评成员和作者交替下载时，不能把对方
    刚生成的那一份删掉。清理失败不阻断下载：旧对象最多多占一点空间。
    """
    manifest_key = _manifest_key(entry, variant)
    try:
        raw = await storage.load(manifest_key)
        previous = json.loads(raw.decode("utf-8"))
    except Exception:
        previous = {}
    current = {"docx": docx_key, "pdf": pdf_key}
    if previous == current:
        return
    payload = json.dumps(
        current,
        ensure_ascii=False,
        separators=(",", ":"),
    ).encode("utf-8")
    # Keep the last good pair when storage cannot commit the new manifest.
    await storage.save(manifest_key, payload, content_type="application/json")
    for old in _generated_keys(previous, entry.tenant_id, entry.id):
        if old not in (docx_key, pdf_key):
            try:
                await storage.delete(old)
            except Exception:
                pass


def _looks_like_docx(data: bytes) -> bool:
    return len(data) > 512 and data.startswith(b"PK")


def _looks_like_pdf(data: bytes) -> bool:
    return len(data) > 512 and data.startswith(b"%PDF")


async def ensure_canonical_export(
    entry: Any,
    md: str,
    meta: Any,
    *,
    want_pdf: bool,
    force: bool = False,
    variant: str = "canonical",
) -> CanonicalExport:
    """确保这篇稿子有一份可复用的规范 Word（以及按需的 PDF）。

    ``md`` 必须是已经过 ``prepare_download_markdown`` 的最终正文；指纹同时
    覆盖正文与题录，任何一项变化都会生成新的核心件，不会拿旧文件冒充。
    ``variant`` 区分匿名稿与非匿名稿：两套核心件各自缓存、各自清理，作者
    与互评成员交替下载时不会互相删缓存。
    """
    if not md.strip():
        raise CanonicalExportError("正文为空，无法生成 Word")

    storage = get_storage()
    fingerprint = _fingerprint(md, meta)
    docx_key, pdf_key = _keys(entry, fingerprint)

    docx: bytes | None = None
    docx_cached = False
    if not force:
        try:
            # load 对不存在的对象抛 FileNotFoundError，无需先发一次 S3 HEAD。
            cached = await storage.load(docx_key)
            if _looks_like_docx(cached):
                docx = cached
                docx_cached = True
        except Exception:
            docx = None

    docx_stored = docx_cached
    if docx is None:
        from app.domain.submission.docx_template import build

        try:
            # 与核心件构建同一条图片链路：站内图片先落到本地 sidecar，再把
            # 存储根目录交给模板；否则模板只能自请求 localhost，且因 Host
            # 校验失败静默丢图，缓存下来后每次下载都缺图。
            from app.domain.submission.word_core import _localize_images_for_build

            rid = int(getattr(entry, "resource_id", 0) or 0) or None
            build_md = _localize_images_for_build(md, rid, entry)
            base_dir = None
            if getattr(storage, "backend", "") == "local":
                from pathlib import Path

                from app.core.config import get_settings

                base_dir = Path(get_settings().storage_path)
            docx = await asyncio.to_thread(build, build_md, meta, base_dir=base_dir)
        except Exception as exc:
            raise CanonicalExportError(f"Word 生成失败：{exc}") from exc
        if not _looks_like_docx(docx):
            raise CanonicalExportError("Word 生成结果不完整，请重试")
        try:
            await storage.save(docx_key, docx, content_type=DOCX_MEDIA)
            docx_stored = True
        except Exception:
            # 落盘失败不影响本次返回；下次请求会重新生成，不能把“缓存没写
            # 进去”升级成“用户下载不了”。
            import logging

            logging.getLogger(__name__).warning(
                "canonical_docx_save_failed submission=%s", getattr(entry, "id", "?"), exc_info=True
            )

    # Word 落盘就登记，避免 PDF 转换失败后删除投稿时找不到这份 Word。
    # 两种格式共用清单，后续只取 Word 也不会误删同一指纹的 PDF。
    if docx_stored:
        try:
            await _sync_manifest(storage, entry, docx_key, pdf_key, variant)
        except Exception:
            import logging

            logging.getLogger(__name__).warning(
                "canonical_manifest_failed submission=%s", getattr(entry, "id", "?"), exc_info=True
            )

    pdf: bytes | None = None
    pdf_cached = False
    if want_pdf:
        if not force:
            try:
                cached = await storage.load(pdf_key)
                if _looks_like_pdf(cached):
                    pdf = cached
                    pdf_cached = True
            except Exception:
                pdf = None
        if pdf is None:
            try:
                pdf = await asyncio.to_thread(docx_to_pdf, docx)
            except Exception as exc:
                raise CanonicalExportError(
                    "PDF 暂时生成不了；Word 核心件是好的，可以先下载 Word"
                ) from exc
            if not _looks_like_pdf(pdf):
                raise CanonicalExportError("PDF 生成结果不完整；Word 核心件是好的，可以先下载 Word")
            try:
                await storage.save(pdf_key, pdf, content_type=PDF_MEDIA)
            except Exception:
                import logging

                logging.getLogger(__name__).warning(
                    "canonical_pdf_save_failed submission=%s",
                    getattr(entry, "id", "?"),
                    exc_info=True,
                )

    return CanonicalExport(
        docx_path=docx_key,
        pdf_path=pdf_key if pdf is not None else None,
        docx=docx,
        pdf=pdf,
        docx_cached=docx_cached,
        pdf_cached=pdf_cached,
        fingerprint=fingerprint,
    )


async def prime_canonical_docx(entry: Any, raw_md: str) -> CanonicalExport | None:
    """上传/保存正文后预生成 Word，让第一次点下载就有现成文件。

    PDF 不在这里预生成：LibreOffice 转一次要几秒，上传请求不该被它拖住。
    第一次下载 PDF 时再从这份 Word 转，之后都读缓存。
    """
    try:
        md = prepare_download_markdown(entry, raw_md, anonymized=False)
        meta = base_meta(entry, md)
        return await ensure_canonical_export(entry, md, meta, want_pdf=False)
    except Exception:
        import logging

        logging.getLogger(__name__).warning(
            "canonical_docx_prime_failed submission=%s",
            getattr(entry, "id", "?"),
            exc_info=True,
        )
        return None


async def delete_canonical_exports(tenant_id: Any, submission_id: int) -> None:
    """删投稿时清掉规范 Word/PDF 与两份清单，避免留下可被猜到的作者稿。

    只删当前清单记录的对象；历史上清理失败的旧指纹可能残留，但不会在
    清单里继续被引用。任何删除失败都吞掉：投稿记录已经删除，存储清理是
    善后动作，不能反过来让用户看到“删除失败”。
    """
    import logging

    storage = get_storage()
    for variant in ("canonical", "anonymized"):
        manifest_key = f"exports/{tenant_id}/{submission_id}/current-{variant}.json"
        try:
            raw = await storage.load(manifest_key)
            manifest = json.loads(raw.decode("utf-8"))
        except Exception:
            manifest = {}
        for key in [*_generated_keys(manifest, tenant_id, submission_id), manifest_key]:
            try:
                await storage.delete(key)
            except Exception:
                logging.getLogger(__name__).warning(
                    "canonical_export_delete_failed key=%s", key, exc_info=True
                )
