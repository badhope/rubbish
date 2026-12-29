"""JATS full-text export uses markdown-it and must stay well-formed XML."""

from __future__ import annotations

from xml.etree import ElementTree as ET

from app.domain.export.jats import JatsMeta, markdown_to_jats


def _parse(md: str, meta: JatsMeta | None = None) -> tuple[ET.Element, str]:
    xml = markdown_to_jats(md, meta)
    return ET.fromstring(xml), xml


def test_jats_is_well_formed_and_keeps_front_metadata() -> None:
    meta = JatsMeta(
        title="题名 **重点**",
        authors=["张三", "李四"],
        affiliations=["韩山师范学院"],
        abstract="摘要 $x+1$",
        keywords=["测试"],
        doi="10.1000/xyz",
        article_id="42",
    )
    root, raw = _parse("# 正文\n\n一段内容。", meta)
    assert root.tag == "article"
    assert "题名" in raw and "<bold>重点</bold>" in raw
    assert "摘要 x+1" in raw
    assert "张三" in raw and "韩山师范学院" in raw
    assert '<article-id pub-id-type="doi">10.1000/xyz</article-id>' in raw


def test_ordered_and_bullet_lists_have_distinct_types() -> None:
    _root, raw = _parse("- 无序\n\n1. 有序一\n2. 有序二")
    assert '<list list-type="bullet">' in raw
    assert '<list list-type="order">' in raw
    assert raw.count("<list-item>") == 3


def test_markdown_inline_table_pipes_and_links() -> None:
    md = (
        "段落 **粗体** *斜体* ~~删除~~ `code` [链接](https://example.test) "
        "<u>下划线</u><mark>高亮</mark><sup>1</sup><sub>2</sub>\n\n"
        "| A \\| B | C |\n| --- | --- |\n| 1 | **2** |\n"
    )
    _root, raw = _parse(md)
    for fragment in (
        "<bold>粗体</bold>",
        "<italic>斜体</italic>",
        "<strike>删除</strike>",
        "<monospace>code</monospace>",
        "链接（https://example.test）",
        "<underline>下划线</underline>",
        '<styled-content style="highlight">高亮</styled-content>',
        "<sup>1</sup>",
        "<sub>2</sub>",
        "<th>A | B</th>",
        "<td><bold>2</bold></td>",
    ):
        assert fragment in raw


def test_headings_nest_sections_and_figures_fences_render() -> None:
    md = (
        "# 一级\n\n## 二级\n\n#### 四级\n\n"
        "![图注](https://example.test/a.png)\n\n"
        "```python\nprint(1)\n```\n"
    )
    _root, raw = _parse(md)
    assert "<sec><title>一级</title><sec><title>二级</title>" in raw
    assert "<p><bold>四级</bold></p>" in raw
    assert (
        '<fig><caption><p>图注</p></caption><graphic xlink:href="https://example.test/a.png"/></fig>'
        in raw
    )
    assert '<code language="python"><preformat>print(1)</preformat></code>' in raw


def test_raw_html_is_cleaned_and_bare_math_delimiters_removed() -> None:
    _root, raw = _parse('正文 <span class="x">保留</span><br>换行 $a^2$\n\n<div>块内文字</div>')
    assert "<span" not in raw and "<div" not in raw and "<br" not in raw
    assert "保留" in raw and "换行" in raw and "a^2" in raw and "$" not in raw
    assert "<p>块内文字</p>" in raw
