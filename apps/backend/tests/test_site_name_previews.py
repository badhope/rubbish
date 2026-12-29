"""两个已确认的站名：分享预览按链接语言给出中文或英文，阅读墙打开时不泄露作品。"""

from __future__ import annotations

import re

import pytest
from httpx import AsyncClient

from app.api import seo
from app.core.site_name import NAME_EN, NAME_ZH

INDEX = '<html><head><title>x</title></head><body><div id="root"></div></body></html>'


def _og(html: str, name: str) -> str:
    found = re.search(rf'<meta property="og:{name}" content="([^"]*)"', html)
    assert found, name
    return found.group(1)


class _Request:
    """Just what build_index_html reads."""

    def __init__(self, lang: str | None = None) -> None:
        self.query_params = {"lang": lang} if lang else {}
        self.headers: dict[str, str] = {}
        self.base_url = "http://site.test/"


@pytest.fixture
def plain_root(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(seo, "_root", lambda request: "http://site.test")


def test_names_are_exact() -> None:
    assert NAME_ZH == "科情六处"
    assert NAME_EN == "Scientific Intelligence Sec.6"


@pytest.mark.parametrize("path", ["", "advances", "rubbish", "about", "guidelines"])
async def test_static_pages_preview_in_both_languages(
    path: str, client: AsyncClient, db_session, plain_root: None
) -> None:
    zh, status = await seo.build_index_html(INDEX, path, _Request(), db_session)
    assert status == "200"
    assert NAME_ZH in _og(zh, "title") and NAME_EN not in _og(zh, "title")
    assert _og(zh, "site_name") == NAME_ZH
    assert _og(zh, "image").endswith("/brand/sec6-og-zh.png")

    en, status = await seo.build_index_html(INDEX, path, _Request("en"), db_session)
    assert status == "200"
    assert NAME_EN in _og(en, "title") and NAME_ZH not in _og(en, "title")
    assert _og(en, "site_name") == NAME_EN
    assert _og(en, "locale") == "en_US"
    assert _og(en, "image").endswith("/brand/sec6-og-en.png")
    assert _og(en, "url").endswith("?lang=en")
    # The page itself keeps one canonical address.
    assert f'rel="canonical" href="http://site.test/{path}"' in en


async def test_unknown_address_is_404_in_english_too(
    client: AsyncClient, db_session, plain_root: None
) -> None:
    html, status = await seo.build_index_html(
        INDEX, "nothing-here", _Request("en"), db_session, not_found=True
    )
    assert status == "404"
    assert _og(html, "title") == f"Page not found — {NAME_EN}"
    assert "noindex" in html


async def test_wall_keeps_the_page_out_of_the_english_preview(
    client: AsyncClient, db_session, plain_root: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    class Policy:
        auth_wall_enabled = True

    monkeypatch.setattr(seo, "get_access_policy", lambda: Policy())
    html, status = await seo.build_index_html(INDEX, "catalog/1", _Request("en"), db_session)
    assert status == "200"
    assert _og(html, "url") == "http://site.test/?lang=en"
    assert NAME_EN in _og(html, "title")
    assert "catalog/1" not in html
