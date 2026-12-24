"""The SPA deep-link whitelist must cover every real top-level frontend route."""

from pathlib import Path

import pytest
from httpx import AsyncClient

from app.main import _SPA_ROUTE_PREFIXES

FRONTEND_ROUTES = Path(__file__).resolve().parents[3] / "apps" / "frontend" / "src" / "routes"

EXPECTED = {
    "admin",
    "catalog",
    "forum",
    "issues",
    "me",
    "ops-print",
    "privacy",
    "restore-account",
    "series",
    "submissions",
    "u",
}


def test_workbench_and_studio_deep_links_are_routable():
    missing = EXPECTED - _SPA_ROUTE_PREFIXES
    assert not missing, f"deep links would 404: {sorted(missing)}"


def test_every_frontend_top_level_route_is_routable():
    """A new page must be added to the backend whitelist or direct links 404."""
    if not FRONTEND_ROUTES.is_dir():
        pytest.skip("frontend route directory is not present in this checkout")
    missing: set[str] = set()
    for route_file in FRONTEND_ROUTES.rglob("*.tsx"):
        relative = route_file.relative_to(FRONTEND_ROUTES)
        # TanStack file routes use dots for nesting: catalog.$id.tsx => catalog/$id.
        top = relative.parts[0].split(".", 1)[0]
        if top.startswith("_") or top == "index":
            continue
        if top not in _SPA_ROUTE_PREFIXES:
            missing.add(top)
    assert not missing, f"direct links would 404: {sorted(missing)}"


def test_merged_editorial_routes_return_real_404() -> None:
    """旧入口即使落在保留前缀下，也必须按已下线路径返回真 404。"""
    from app.main import _RETIRED_EXACT_PATHS

    assert {
        "studio/moderation",
        "admin/community-ops",
        "submissions",
        "submissions/new",
        "submissions/pending",
        "practice/library",
        "series",
    } <= _RETIRED_EXACT_PATHS


def test_retired_pages_are_not_routable() -> None:
    """已下线的旧页面不能再留在 SPA 白名单里，否则会先返回 200 再由前端画 404。"""
    for retired in (
        "invite",
        "library",
        "roundtables",
        "conjectures",
        "academic-verification",
        "editorial",
        "topics",
        "collection-applications",
        "moderation",
        "certifications",
        "review",
        "workbench",
    ):
        assert retired not in _SPA_ROUTE_PREFIXES, retired


@pytest.mark.asyncio
async def test_old_public_entries_return_real_404(client: AsyncClient) -> None:
    """已合并的旧入口不能再先返回 SPA 壳；直接访问就是 404。"""
    for path in (
        "/editorial",
        "/topics",
        "/collection-applications",
        "/moderation",
        "/certifications",
        "/review",
        "/review/assignments",
        "/workbench",
        "/submissions",
        "/submissions/new",
        "/submissions/pending",
        "/practice/library",
        "/practice/wrong",
        "/series",
        "/auth",
        "/u",
    ):
        response = await client.get(path, headers={"accept": "text/html"})
        assert response.status_code == 404, path
