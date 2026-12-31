"""Crawler surface (robots/sitemap/head metadata) + capability probe tests."""

from __future__ import annotations

import json
import re
import xml.etree.ElementTree as ET
from pathlib import Path

from conftest import auth_headers
from httpx import AsyncClient

from app.api.seo import build_index_html
from app.core import email as email_module
from app.core.config import settings

_SAMPLE = {
    "type": "paper",
    "title": "SEO 可见论文 <script>alert(1)</script>",
    "authors": ["张三", "Li Si"],
    "year": 2026,
    "venue": "Rubbish",
    "discipline": "computer-science",
    "tags": ["seo"],
    "abstract": "一篇用于验证 sitemap 与 citation 标签的摘要。",
    "language": "zh",
    "publication_status": "published",
}


async def _create(client: AsyncClient, admin_user: dict, **overrides: object) -> int:
    payload = {**_SAMPLE, **overrides}
    r = await client.post(
        "/api/catalog", json=payload, headers={"Authorization": f"Bearer {admin_user['token']}"}
    )
    assert r.status_code == 201, r.text
    return r.json()["id"]


async def test_robots_advertises_sitemap(client: AsyncClient) -> None:
    r = await client.get("/robots.txt")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/plain")
    assert "Sitemap:" in r.text
    assert "/sitemap.xml" in r.text
    assert "Disallow: /api/" in r.text
    assert "Disallow: /search" in r.text
    assert "/oai" not in r.text


def test_spa_shell_carries_search_verification_and_browser_discovery() -> None:
    """验证码与浏览器发现文件必须在 SPA 壳里，动态 head 注入不能把它们删掉。"""
    frontend = Path(__file__).parents[2] / "frontend"
    shell = (frontend / "index.html").read_text(encoding="utf-8")
    baidu_token = "codeva-EgIa92YhCj"
    assert f'<meta name="baidu-site-verification" content="{baidu_token}" />' in shell
    verification_file = frontend / "public" / f"baidu_verify_{baidu_token}.html"
    assert verification_file.read_text(encoding="utf-8").strip() == baidu_token
    assert (
        '<meta name="google-site-verification" content="c2hOadWo4T8httEHUI7jrs4n64_joDCr1rw751U64ig" />'
        in shell
    )
    assert 'href="/opensearch.xml"' in shell
    assert 'content="/browserconfig.xml"' in shell
    assert (frontend / "public" / "opensearch.xml").is_file()
    assert (frontend / "public" / "browserconfig.xml").is_file()


async def test_sitemap_lists_only_published(client: AsyncClient, admin_user: dict) -> None:
    published = await _create(client, admin_user)
    draft = await _create(client, admin_user, title="草稿不可见", publication_status="draft")

    r = await client.get("/sitemap.xml")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("application/xml")
    root = ET.fromstring(r.text)
    locs = [e.text for e in root.iter() if e.tag.endswith("loc")]
    assert any(str(published) in loc for loc in locs)
    assert not any(str(draft) in loc for loc in locs)


async def test_atom_feed_lists_only_published(client: AsyncClient, admin_user: dict) -> None:
    published = await _create(client, admin_user)
    draft = await _create(client, admin_user, title="草稿不可见", publication_status="draft")

    r = await client.get("/feed.atom")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("application/atom+xml")
    root = ET.fromstring(r.text)
    ids = [e.text for e in root.iter() if e.tag.endswith("id")]
    assert any(str(published) in item_id for item_id in ids)
    assert not any(str(draft) in item_id for item_id in ids)


async def test_head_metadata_carries_community_metadata(
    client: AsyncClient, admin_user: dict, db_session
) -> None:
    rid = await _create(client, admin_user)
    index_html = "<html><head><title>Rubbish — 荒诞科研社区</title></head><body></body></html>"
    request = _FakeRequest()

    body, status = await build_index_html(index_html, f"catalog/{rid}", request, db_session)
    assert status == "200"
    assert '"@type": "Article"' in body
    assert '"@type": "BreadcrumbList"' in body
    assert "citation_" not in body
    assert "<title>SEO 可见论文 &lt;script&gt;alert(1)&lt;/script&gt; — 科情六处</title>" in body
    # Escaped, never raw: a title must not be able to close the tag.
    assert "<script>alert(1)</script>" not in body
    assert body.count('property="og:title"') == 1
    assert body.count('name="description"') == 1


async def test_head_metadata_noindex_for_draft(
    client: AsyncClient, admin_user: dict, db_session
) -> None:
    rid = await _create(client, admin_user, title="草稿标题", publication_status="draft")
    index_html = "<html><head><title>Rubbish — 荒诞科研社区</title></head><body></body></html>"
    body, _ = await build_index_html(index_html, f"catalog/{rid}", _FakeRequest(), db_session)
    assert 'name="robots" content="noindex"' in body
    assert '"@type": "Article"' not in body


async def test_toolbox_item_page_has_own_metadata(
    client: AsyncClient, admin_user: dict, db_session
) -> None:
    headers = {"Authorization": f"Bearer {admin_user['token']}"}
    created = await client.post(
        "/api/toolbox/admin/items",
        json={
            "slug": "seo-tool",
            "name": "检索试验工具",
            "url": "https://example.org/",
            "category": "tool",
            "summary": "一句用途：替读者省下第一步。",
            "caveat": "一句代价：中文界面要自己翻。",
        },
        headers=headers,
    )
    assert created.status_code == 201, created.text
    index_html = "<html><head><title>Rubbish — 荒诞科研社区</title></head><body></body></html>"

    body, status = await build_index_html(
        index_html, "toolbox/seo-tool", _FakeRequest(), db_session
    )
    assert status == "200"
    assert "<title>检索试验工具 · 工具库 — 科情六处</title>" in body
    assert "一句代价：中文界面要自己翻。" in body
    assert 'name="robots" content="noindex"' not in body

    # 下架的条目与错地址一样：404 + noindex，不对外承认它存在过。
    await client.patch(
        f"/api/toolbox/admin/items/{created.json()['id']}",
        json={"is_active": False},
        headers=headers,
    )
    body, status = await build_index_html(
        index_html, "toolbox/seo-tool", _FakeRequest(), db_session
    )
    assert status == "404"
    assert 'name="robots" content="noindex"' in body


async def test_capabilities_reports_console_email(client: AsyncClient, monkeypatch) -> None:
    monkeypatch.setattr(settings, "email_backend", "console")
    email_module.reset_email_sender()
    r = await client.get("/api/capabilities")
    assert r.status_code == 200
    body = r.json()
    assert body["email_delivery"] is False
    assert body["email_backend"] == "console"
    assert body["registration_open"] is True


async def test_capabilities_reports_smtp_email(client: AsyncClient, monkeypatch) -> None:
    monkeypatch.setattr(settings, "email_backend", "smtp")
    monkeypatch.setattr(settings, "email_smtp_host", "smtp.example.com")
    monkeypatch.setattr(settings, "email_from_address", "no-reply@example.com")
    email_module.reset_email_sender()
    monkeypatch.setattr(
        email_module,
        "_sender",
        email_module.SMTPEmailSender(
            host="smtp.example.com",
            port=587,
            username="",
            password="",
            from_addr="no-reply@example.com",
        ),
    )
    body = (await client.get("/api/capabilities")).json()
    assert body["email_delivery"] is True
    email_module.reset_email_sender()


class _FakeRequest:
    """Minimal Request stand-in: only base_url is consulted by the builder."""

    base_url = "https://rubbish.argjiemi.cn/"

    @property
    def url(self):  # type: ignore[no-untyped-def]
        class _Url:
            path = "/"
            query = ""

        return _Url()


async def test_robots_allows_ai_crawlers(client: AsyncClient) -> None:
    r = await client.get("/robots.txt")
    assert r.status_code == 200
    for bot in ("GPTBot", "ClaudeBot", "PerplexityBot", "Google-Extended"):
        assert f"User-agent: {bot}" in r.text
        assert r.text.count(f"User-agent: {bot}") == 1
    assert "/llms.txt" in r.text
    assert "/oai" not in r.text
    # One shared AI group instead of nine copies of the same rule block.
    assert r.text.count("Disallow: /api/") == 2
    assert len(r.text.encode("utf-8")) < 3000


async def test_robots_keeps_private_workbenches_out(client: AsyncClient) -> None:
    r = await client.get("/robots.txt")
    for path in ("/admin", "/editor", "/me", "/submissions", "/workbench"):
        assert f"Disallow: {path}" in r.text


async def test_account_and_field_index_have_own_metadata(db_session) -> None:
    index_html = "<html><head><title>Rubbish</title></head><body></body></html>"
    expected = {
        "login": "登录 — 科情六处",
        "register": "注册 — 科情六处",
        "forgot-password": "找回密码 — 科情六处",
        "reset-password": "重设密码 — 科情六处",
        "verify-email": "验证邮箱 — 科情六处",
    }
    for path, title in expected.items():
        body, _ = await build_index_html(index_html, path, _FakeRequest(), db_session)
        assert f"<title>{title}</title>" in body, path
        assert 'name="description" content="Rubbish 是一张公开的桌面。' not in body, path
    # /fields 索引已并入 /tags，不再单独生成旧索引页的元信息。
    body, _ = await build_index_html(index_html, "fields", _FakeRequest(), db_session)
    assert "<title>方向 · 按学科翻作品 — 科情六处</title>" not in body


async def test_private_pages_are_noindex(client: AsyncClient, db_session) -> None:
    index_html = "<html><head><title>Rubbish</title></head><body></body></html>"
    for path in ("me", "submissions", "submissions/new", "workbench", "admin/today"):
        body, _ = await build_index_html(index_html, path, _FakeRequest(), db_session)
        assert 'name="robots" content="noindex"' in body, path
    # The public review square remains indexable.
    body, _ = await build_index_html(index_html, "review", _FakeRequest(), db_session)
    assert 'name="robots" content="noindex"' not in body


async def test_sitemap_has_lastmod(client: AsyncClient, admin_user: dict) -> None:
    await _create(client, admin_user)
    root = ET.fromstring((await client.get("/sitemap.xml")).text)
    assert any(e.tag.endswith("lastmod") for e in root.iter())


async def test_sitemap_lists_public_index_pages(client: AsyncClient) -> None:
    """Tags/explore/accessibility are public pages; they must not fall out of the map."""
    root = ET.fromstring((await client.get("/sitemap.xml")).text)
    locs = [e.text or "" for e in root.iter() if e.tag.endswith("loc")]
    for path in (
        "/tags",
        "/explore",
        "/accessibility",
        "/clients",
        "/practice/",
    ):
        assert any(loc.endswith(path) for loc in locs), path
    # Search, the retired /fields index and member-only pages stay out of the sitemap.
    assert not any(loc.rstrip("/").endswith("/fields") for loc in locs)
    assert not any(loc.endswith("/search") for loc in locs)
    assert not any(loc.endswith("/submissions") for loc in locs)
    assert not any(loc.rstrip("/").endswith("/mcp") for loc in locs)


async def test_rss_advertises_its_canonical_url(client: AsyncClient) -> None:
    """The RSS self link must point at /rss.xml, not the /feed.xml compatibility alias."""
    r = await client.get("/rss.xml")
    assert r.status_code == 200
    assert '<atom:link href="' in r.text
    assert '/rss.xml" rel="self"' in r.text
    assert '/feed.xml" rel="self"' not in r.text


async def test_public_page_metadata_covers_accessibility_and_status(
    client: AsyncClient, db_session
) -> None:
    index_html = "<html><head><title>Rubbish</title></head><body></body></html>"
    for path, needle in (
        ("accessibility", "可访问性"),
        ("status", "站点状态"),
        ("clients", "下载与接入"),
    ):
        body, status = await build_index_html(index_html, path, _FakeRequest(), db_session)
        assert status == "200"
        assert f"<title>{needle}" in body


async def test_llms_txt_lists_public_entries(client: AsyncClient, admin_user: dict) -> None:
    rid = await _create(client, admin_user)
    r = await client.get("/llms.txt")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/plain")
    assert f"/catalog/{rid}" in r.text
    assert "学术底刊" not in r.text
    assert "/api/ai/" not in r.text
    assert "45 个工具" not in r.text
    assert "10 个公开只读工具" not in r.text
    assert "47 个工具" in r.text
    assert "11 个公开只读工具" in r.text
    assert "/books" in r.text
    assert "/practice/" in r.text
    assert "/roundtables" not in r.text
    assert "/clients" in r.text


async def test_sitemap_does_not_expose_legacy_academic_queries(
    client: AsyncClient, admin_user: dict
) -> None:
    await _create(client, admin_user, volume="1", issue="03")
    root = ET.fromstring((await client.get("/sitemap.xml")).text)
    locs = [e.text or "" for e in root.iter() if e.tag.endswith("loc")]
    assert any("/catalog" == loc.rsplit("/", 1)[-1] or loc.endswith("/catalog") for loc in locs)
    assert not any("/catalog?section=" in loc for loc in locs)
    assert not any("/catalog?volume=" in loc for loc in locs)


async def test_article_schema_has_breadcrumb(
    client: AsyncClient, admin_user: dict, db_session
) -> None:
    rid = await _create(client, admin_user)
    index_html = "<html><head><title>Rubbish — 荒诞科研社区</title></head><body></body></html>"
    body, _ = await build_index_html(index_html, f"catalog/{rid}", _FakeRequest(), db_session)
    assert '"@type": "BreadcrumbList"' in body
    assert '"isAccessibleForFree": true' in body
    assert '"@type": "Periodical"' not in body
    assert "citation_" not in body


async def test_head_metadata_for_public_forum_topic(
    client: AsyncClient, test_user: dict, db_session
) -> None:
    r = await client.post(
        "/api/forum/topics",
        json={"title": "论坛收录测试", "body": "这是一个可以在搜索结果里读到的公开讨论。"},
        headers=auth_headers(test_user),
    )
    assert r.status_code == 201, r.text
    topic = r.json()
    body, status = await build_index_html(
        "<html><head><title>Rubbish</title></head><body></body></html>",
        f"forum/{topic['id']}",
        _FakeRequest(),
        db_session,
    )
    assert status == "200"
    assert "<title>论坛收录测试 — 讨论问答 · 科情六处</title>" in body
    assert '"@type": "DiscussionForumPosting"' in body
    assert f'rel="canonical" href="https://rubbish.argjiemi.cn/forum/{topic["id"]}"' in body
    assert 'content="index,follow,max-image-preview:large"' in body


async def test_head_metadata_for_public_author(
    client: AsyncClient, test_user: dict, db_session
) -> None:
    body, status = await build_index_html(
        "<html><head><title>Rubbish</title></head><body></body></html>",
        f"u/{test_user['username']}",
        _FakeRequest(),
        db_session,
    )
    assert status == "200"
    assert f"<title>{test_user['username']} · 个人主页 — 科情六处</title>" in body
    assert '"@type": "ProfilePage"' in body
    assert f'rel="canonical" href="https://rubbish.argjiemi.cn/u/{test_user["username"]}"' in body


async def test_sitemap_lists_public_forum_topics(client: AsyncClient, test_user: dict) -> None:
    r = await client.post(
        "/api/forum/topics",
        json={"title": "进入地图的公开讨论", "body": "公开主题应被搜索引擎发现。"},
        headers=auth_headers(test_user),
    )
    assert r.status_code == 201, r.text
    topic_id = r.json()["id"]
    root = ET.fromstring((await client.get("/sitemap.xml")).text)
    locs = [e.text or "" for e in root.iter() if e.tag.endswith("loc")]
    assert any(loc.endswith(f"/forum/{topic_id}") for loc in locs)


async def test_search_and_tool_pages_are_noindex(db_session) -> None:
    index_html = "<html><head><title>Rubbish</title></head><body></body></html>"
    for path in ("search", "status", "messages", "moderation"):
        body, _ = await build_index_html(index_html, path, _FakeRequest(), db_session)
        assert 'name="robots" content="noindex"' in body, path


async def test_unknown_catalog_slug_is_soft_404(db_session) -> None:
    body, status = await build_index_html(
        "<html><head><title>Rubbish</title></head><body></body></html>",
        "catalog/not-a-number",
        _FakeRequest(),
        db_session,
    )
    assert status == "404"
    assert 'name="robots" content="noindex"' in body


async def test_structured_data_blocks_are_valid_json(
    client: AsyncClient, admin_user: dict, test_user: dict, db_session
) -> None:
    rid = await _create(client, admin_user)
    topic_response = await client.post(
        "/api/forum/topics",
        json={"title": "结构化数据测试", "body": "每个 JSON-LD 块都必须是合法 JSON。"},
        headers=auth_headers(test_user),
    )
    assert topic_response.status_code == 201, topic_response.text
    topic_id = topic_response.json()["id"]

    for path in ("", f"catalog/{rid}", f"forum/{topic_id}", f"u/{test_user['username']}"):
        body, _ = await build_index_html(
            "<html><head><title>Rubbish</title></head><body></body></html>",
            path,
            _FakeRequest(),
            db_session,
        )
        blocks = re.findall(r'<script type="application/ld\+json">(.*?)</script>', body, re.DOTALL)
        assert blocks, path
        for block in blocks:
            json.loads(block)


async def test_reader_preloads_only_public_papers(
    client: AsyncClient, admin_user: dict, db_session, monkeypatch
) -> None:
    from types import SimpleNamespace

    rid = await _create(client, admin_user, title="Reader & notes")
    draft = await _create(client, admin_user, title="Secret paper", publication_status="draft")
    shell = (
        "<html><head><title>SI6</title>"
        "<!--si6-reader:assets/_resourceId-abc.js,assets/_resourceId-abc.js,"
        "assets/../test.js,other/external.js,assets/read-abc.js--></head><body></body></html>"
    )
    request = _FakeRequest()
    body, status = await build_index_html(shell, f"catalog/{rid}", request, db_session)
    assert status == "200"
    assert body.count('rel="modulepreload"') == 2
    assert 'href="/assets/_resourceId-abc.js"' in body
    assert "Reader &amp; notes" in body.split("<body>", 1)[1]
    for path in ("", f"catalog/{draft}", "catalog/invalid"):
        body, _ = await build_index_html(shell, path, request, db_session)
        assert 'rel="modulepreload"' not in body and "Secret paper" not in body
    monkeypatch.setattr(
        "app.api.seo.get_access_policy", lambda: SimpleNamespace(auth_wall_enabled=True)
    )
    body, _ = await build_index_html(shell, f"catalog/{rid}", request, db_session)
    assert "Reader &" not in body and 'rel="modulepreload"' not in body


async def test_only_the_current_front_preloads_and_only_on_the_open_site(
    db_session, monkeypatch
) -> None:
    from types import SimpleNamespace

    template = (
        '<html lang="zh-CN"><head><title>SI6</title>'
        "<!--si6-home:assets/home-abc.js,assets/home-abc.js,assets/../invalid.js-->"
        "<!--si6-inquiry:assets/inquiry-xyz.js,assets/common-abc.js-->"
        "<!--si6-ailab:assets/ai-abc.js-->"
        "<!--si6-reader:assets/reader-123.js--></head><body></body></html>"
    )
    request = _FakeRequest()
    for slug, expected in (
        ("", ["home-abc"]),
        ("inquiry", ["inquiry-xyz", "common-abc"]),
        ("ai-lab", ["ai-abc"]),
        ("catalog", []),
    ):
        body, _ = await build_index_html(template, slug, request, db_session)
        assert (
            re.findall(r'rel="modulepreload" crossorigin href="/assets/(.+?)\.js"', body)
            == expected
        )
        assert "<!--si6-" not in body
    en = SimpleNamespace(base_url=request.base_url, query_params={"lang": "en"})
    body, _ = await build_index_html(template, "", en, db_session)
    assert '<html lang="en">' in body and 'id="boot-splash"' in body
    body, _ = await build_index_html(template, "inquiry", request, db_session, not_found=True)
    assert 'rel="modulepreload"' not in body and 'id="boot-splash"' not in body
    monkeypatch.setattr(
        "app.api.seo.get_access_policy", lambda: SimpleNamespace(auth_wall_enabled=True)
    )
    for slug in ("", "inquiry", "ai-lab"):
        body, _ = await build_index_html(template, slug, request, db_session)
        assert 'id="boot-splash"' not in body
        assert 'rel="modulepreload"' not in body and "<!--si6-" not in body
