"""首屏静态外壳：内页要有「这是哪」的标题，而不是一片深绿加三条占位条。"""

from __future__ import annotations

from app.api.seo import _boot_splash


def _title(html: str) -> str:
    marker = 'class="boot-title'
    start = html.find(marker)
    assert start >= 0, "外壳里没有 boot-title"
    open_tag_end = html.find(">", start)
    close = html.find("</p>", open_tag_end)
    return html[open_tag_end + 1 : close]


def test_home_keeps_its_headline() -> None:
    html = _boot_splash(home=True, path="")
    assert _title(html) == "从一个词找起"
    assert "长文写成作品" in html


def test_inner_pages_name_themselves() -> None:
    assert _title(_boot_splash(home=False, path="/catalog")) == "作品目录"
    assert _title(_boot_splash(home=False, path="/catalog/327")) == "一篇作品"
    assert _title(_boot_splash(home=False, path="/forum")) == "讨论问答"
    assert _title(_boot_splash(home=False, path="/forum/33")) == "一个主题帖"


def test_unknown_path_falls_back_to_brand_only() -> None:
    html = _boot_splash(home=False, path="/whatever")
    assert 'class="boot-title' not in html
    assert "Rubbish" in html
