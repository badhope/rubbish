"""资源导出的题录元数据与摘要清洗。

从 catalog HTTP 路由迁到 domain 层：预览资产、Word 下载、PDF 排版和
后台回填必须共用同一套题录口径。放在这里可以避免后台任务反向 import
HTTP 路由，也避免两套元数据规则随迭代漂移。
"""

from __future__ import annotations

import re
from typing import Any


def site_id_for(resource: Any) -> str:
    """本站站内编号：R-六位站内编号-YYYYMMDD-四位流水。

    流水取 resources.id（全站自增），因此按站内编号排序与按入库时间排序一致。
    这不是 DOI，官方 DOI 仍由作者另行注册后填入 resources.doi。
    """
    from app.core.config import settings

    created = getattr(resource, "created_at", None)
    rid = getattr(resource, "id", None)
    if not created or rid is None:
        return ""
    code = (settings.publication_code or "000001").strip()
    return f"R-{code}-{created:%Y%m%d}-{int(rid):04d}"


def clean_export_abstract(text: str) -> str:
    """剥离误存进 abstract 的 PDF 首页元数据。

    少数旧稿把「RUBBISH / 篇名 / 作者 / 单位 / Keywords / DOI」整块塞进摘要字段，
    导出后会在「摘要：」后面重复一遍作者与刊头。这里只在摘要以 RUBBISH 开头时
    生效：取最后一条元数据行（DOI/收稿/关键词）之后的正文作为真摘要；没有正文
    就留空，绝不把作者名单当摘要印出去。
    """
    raw = (text or "").strip()
    if not raw.lstrip().startswith("RUBBISH"):
        return strip_export_abstract_prefix(raw)
    lines = raw.splitlines()
    cut = -1
    for idx, line in enumerate(lines):
        if re.match(
            r"^\s*(DOI\s*[:：]|Received\b|Accepted\b|Keywords?\s*[:：]|关键词\s*[:：])",
            line,
            re.I,
        ):
            cut = idx
    if cut < 0:
        return ""
    body = " ".join(" ".join(lines[cut + 1 :]).split())
    return strip_export_abstract_prefix(body)


_CE_RE = re.compile(r"[†*]?\s*Contributed\s+equally[^.]*\.", re.I)


def strip_export_abstract_prefix(text: str) -> str:
    """继续剥掉摘要开头的作者脚注与 Keywords 行。"""
    raw = (text or "").strip()
    m = _CE_RE.search(raw)
    if m and m.start() < 1200:
        raw = raw[m.end() :].strip()
    km = re.search(r"Keywords?\s*[:：]", raw, re.I)
    if km and km.start() < 260:
        tail = raw[km.end() :]
        # 关键词用分号分隔；取第一段 160 字内最后一个分号后的正文
        cut = max(tail.rfind("；", 0, 160), tail.rfind(";", 0, 160))
        if cut > 0:
            raw = tail[cut + 1 :].strip()
    raw = re.sub(r"^[†*\s]+", "", raw)
    return raw


def docx_meta_for_resource(resource: Any, md_text: str) -> Any:
    """统一的下载件元数据：作者单位取 authors_meta，不把刊名当单位；
    关键词只取作者关键词，不拼内部学科标签；合集/页码/DOI 一并带入。"""
    from app.domain.submission.docx_template import Meta as DocxMeta

    affs = []
    for item in getattr(resource, "authors_meta", None) or []:
        if isinstance(item, dict):
            aff = (item.get("affiliation") or "").strip()
            if aff and aff not in affs:
                affs.append(aff)
    if not affs:
        # 作者正文里常见的“姓名（单位）”行：只认行首且括号前的名字确实
        # 是本文作者。此前抓“前 800 字里第一个括号”，会把 PADA 缩写里的
        # “（光周期）”、正文注释“（注：不含金钱交易）”印成作者单位。
        _authors = {(a or "").strip() for a in (getattr(resource, "authors", None) or [])}
        for _line in (md_text or "").splitlines()[:20]:
            _line = _line.strip()
            if not _line or _line.startswith("#"):
                continue
            m = re.match(r"^([^。；\n]{2,40})（([^）]{1,40})）", _line)
            if not m:
                continue
            _name, _aff = m.group(1).strip(" 　*"), m.group(2).strip()
            if not _name or not _aff:
                continue
            if _name not in _authors and not any(_name.endswith(a) for a in _authors if a):
                continue
            if re.search(r"通讯作者|作者简介|收稿日期|基金项目|注：|图\s*\d|表\s*\d", _aff):
                continue
            affs = [_aff]
            break
    # 找不到单位就留空：绝不能把刊名“SI6”印成作者单位。

    kws = [k.strip(" 　*~；;，,。.") for k in (getattr(resource, "keywords", None) or [])]
    kws = [k for k in kws if k]
    if not kws:
        # 元数据关键词为空时，从正文关键词行回填；否则模板不印关键词、
        # 正文里的“## 关键词”又会被当成一级章节编号（4 篇命中）。
        m = re.search(r"^\s*\**\s*关键词[：:]\s*(.+)$", md_text or "", re.M)
        if not m:
            # `## 关键词` 独占一行、内容在下一段的旧稿（301/294/199/80）。
            m2 = re.search(
                r"^#{1,6}\s*关键词\s*$\s*\n+([^#]+?)(?=\n#{1,6}|$)",
                md_text or "",
                re.M | re.S,
            )
            if m2:
                _raw = " ".join(m2.group(1).split())
                kws = [k.strip(" 　*~；;，,。.") for k in re.split(r"[；;]", _raw)]
                kws = [k for k in kws if k]
        elif m:
            kws = [k.strip(" 　*~；;，,。.") for k in re.split(r"[；;]", m.group(1))]
            kws = [k for k in kws if k]
    # 摘要优先从正文的 `## 摘要` 重算：上传器曾把标题/作者/单位/Keywords
    # 整块塞进 resources.abstract，导出后“导读”后面跟着一串作者信息。
    from app.domain.submission.docx_template import parse_meta as _parse_meta

    _parsed = _parse_meta(md_text or "", fallback_title=getattr(resource, "title", "") or "")
    _abs = (_parsed.abstract or "").strip()
    _title = (getattr(resource, "title", "") or "").strip()
    if (
        len(_abs) >= 60
        and not _abs.startswith("RUBBISH")
        and not (_title and _abs.startswith(_title))
    ):
        _abstract = _abs
    else:
        _abstract = getattr(resource, "abstract", "") or ""

    _raw_authors = [
        str(a).strip() for a in (getattr(resource, "authors", None) or []) if str(a).strip()
    ]
    _clean_authors = []
    for _a in _raw_authors:
        _core = _title.split("——")[0].strip() if _title else ""
        _hit = (
            _title
            if (_title and _a.startswith(_title))
            else (_core if (_core and _a.startswith(_core)) else "")
        )
        if _hit:
            _tail = _a[len(_hit) :].strip()
            # 77：“篇名 M uzi”被整段存进作者字段，去掉篇名后还原成 Muzi。
            _tail = _tail.replace(" ", "") if len(_tail) <= 20 else _tail
            _a = _tail or _a
        _a = re.sub(r"[\*†]+$", "", _a).strip()
        if _a:
            _clean_authors.append(_a)
    _abstract = clean_export_abstract(_abstract)
    return DocxMeta(
        title=getattr(resource, "title", "") or "",
        authors=_clean_authors,
        affiliations=affs,
        abstract=_abstract,
        keywords=kws,
        doi=(getattr(resource, "doi", None) or "").strip(),
        site_id=site_id_for(resource),
        volume=str(getattr(resource, "volume", None) or ""),
        issue=str(getattr(resource, "issue", None) or ""),
        pages=(getattr(resource, "pages", None) or "").strip(),
        year=str(getattr(resource, "year", None) or ""),
        track=(getattr(resource, "content_track", None) or ""),
        license=(getattr(resource, "license", None) or "").strip(),
        funding=(getattr(resource, "funding", None) or "").strip(),
        data_availability=(getattr(resource, "data_availability", None) or "").strip(),
        coi_statement=(getattr(resource, "coi_statement", None) or "").strip(),
        author_contributions=(getattr(resource, "author_contributions", None) or "").strip(),
    )
