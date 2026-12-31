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
    assert _title(html) == "科情六处"
    # The name appears once, also when the network has not delivered the app yet.
    assert "boot-brand" not in html.split("</style>")[-1]


def test_inner_pages_name_themselves() -> None:
    assert _title(_boot_splash(home=False, path="/catalog")) == "作品目录"
    assert _title(_boot_splash(home=False, path="/catalog/327")) == "一篇作品"
    assert _title(_boot_splash(home=False, path="/forum")) == "讨论问答"
    assert _title(_boot_splash(home=False, path="/forum/33")) == "一个主题帖"


def test_unknown_path_falls_back_to_brand_only() -> None:
    html = _boot_splash(home=False, path="/whatever")
    assert 'class="boot-title' not in html
    assert "科情六处" in html


def test_both_names_are_sent_and_the_saved_language_picks_one() -> None:
    for page in (_boot_splash(home=True), _boot_splash(home=False, path="/catalog")):
        body = page.split("</style>")[-1]
        assert 'lang="zh-CN" data-i18n-skip>科情六处<' in body
        assert 'lang="en" data-i18n-skip>Scientific Intelligence Sec.6<' in body
        assert "html:lang(en) #boot-splash [lang^=zh]" in page


def test_home_has_keyboard_links_before_the_app_arrives() -> None:
    home = _boot_splash(home=True)
    assert 'id="boot-splash" data-home' in home
    assert 'aria-hidden="true"' not in home.split('id="boot-splash"', 1)[1].split(">", 1)[0]
    for slug in ("advances", "perspectives", "open", "rubbish", "inquiry", "ai-lab"):
        assert home.count(f'href="/{slug}"') == 1
    for path in ("/catalog", "/search", "/me", ""):
        assert f'href="{path}"' in home
    assert "<script" not in home and "onclick" not in home
    assert 'href="/inquiry"' not in _boot_splash(home=False, path="/forum")
