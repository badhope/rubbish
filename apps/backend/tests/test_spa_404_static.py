"""未知路径的 404 页：不启动 SPA，避免被路由守卫送成登录页。"""

from __future__ import annotations

import pytest

from app.api.seo import build_index_html

_INDEX = (
    "<html><head><title>Rubbish — 荒诞科研社区</title></head><body>"
    '<div id="root"></div>'
    '<div id="initial-opening" class="page-opening"></div>'
    '<script type="module" crossorigin src="/assets/index-abc.js"></script>'
    "</body></html>"
)


class _FakeRequest:
    base_url = "https://rubbish.argjiemi.cn/"

    @property
    def url(self):  # type: ignore[no-untyped-def]
        class _Url:
            path = "/"
            query = ""

        return _Url()


@pytest.mark.asyncio
async def test_unknown_path_serves_static_404_without_spa(db_session) -> None:
    body, status = await build_index_html(
        _INDEX, "settings", _FakeRequest(), db_session, not_found=True
    )
    assert status == "404"
    assert "未找到这个页面" in body
    # 脚本一跑，路由守卫会把访客送回登录页；404 页不能带入口脚本。
    assert 'type="module"' not in body
    assert "#initial-opening{display:none}" in body


@pytest.mark.asyncio
async def test_known_path_keeps_spa_script(db_session) -> None:
    body, status = await build_index_html(
        _INDEX, "catalog", _FakeRequest(), db_session, not_found=False
    )
    assert status == "200"
    assert 'type="module"' in body
    assert "未找到这个页面" not in body


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("path", "expected"),
    [("", "home"), ("rubbish", "rubbish"), ("ai-lab", "ailab"), ("catalog", None)],
)
async def test_ring_image_preload_only_on_its_front(db_session, path, expected) -> None:
    body, status = await build_index_html(_INDEX, path, _FakeRequest(), db_session, not_found=False)
    assert status == "200"
    head = body.split("</head>", 1)[0]
    if expected is None:
        assert "/sec6/ring-" not in head
    else:
        assert head.count("/sec6/ring-") == 1
        assert f'as="image" href="/sec6/ring-{expected}.webp"' in head
