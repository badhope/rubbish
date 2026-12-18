"""Word 核心件：Markdown → DOCX（含 OMML/图片）→ 回读 Markdown 的回归测试。"""

from __future__ import annotations

import base64
import io
import zipfile
from types import SimpleNamespace

from app.domain.submission.word_core import build_core_docx, parse_core_docx

_PNG_B64 = (
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
)


def _entry() -> SimpleNamespace:
    return SimpleNamespace(
        id=1,
        tenant_id="t1",
        title="测试标题——副标题",
        authors=["张三"],
        author_affiliations=["某大学"],
        abstract="这是摘要。",
        keywords=["测试"],
        doi="",
        year="2026",
        license="",
        funding="",
        data_availability="",
        coi_statement="",
        author_contributions="",
        content_track="paper",
        type="paper",
        content_category="academic",
    )


def _sample() -> str:
    return f"""# 测试标题——副标题

## 摘要
这是摘要。

关键词：测试；核心

# 1 引言
正文有**加粗**、*斜体*、x<sup>2</sup>、公式 $E=mc^2$ 与引用 [1]。

![图 1 示意](data:image/png;base64,{_PNG_B64})

图 1 示意

| 列A | 列B |
| --- | --- |
| 1 | 2 |

## 参考文献
[1] 张三. 测试文献.
"""


def test_plain_word_core_roundtrip_keeps_structure_and_image() -> None:
    blob = build_core_docx(_entry(), _sample(), resource=None)
    assert blob.startswith(b"PK")
    with zipfile.ZipFile(io.BytesIO(blob)) as zf:
        xml = zf.read("word/document.xml")
    assert b"<m:oMath" in xml
    assert b"RBXMATHPLACEHOLDER" not in xml

    md, images = parse_core_docx(blob, resource_id=42)
    assert len(images) == 1
    assert "# 测试标题——副标题" in md
    assert "## 摘要" in md and "这是摘要。" in md
    assert "# 1 引言" in md
    assert "**加粗**" in md and "*斜体*" in md
    assert "$E = mc^{2}$" in md
    assert "![图 1 示意](/api/catalog/42/img/1)" in md
    assert "| 列A | 列B |" in md
    assert "## 参考文献" in md and "[1] 张三" in md


def test_word_core_does_not_leak_placeholder_or_brand() -> None:
    md, _ = parse_core_docx(build_core_docx(_entry(), _sample(), resource=None), resource_id=7)
    assert "RBXMATHPLACEHOLDER" not in md
    assert "RUBBISH" not in md
    assert "data:image" not in md
