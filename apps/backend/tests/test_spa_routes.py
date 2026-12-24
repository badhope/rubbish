"""The SPA deep-link whitelist must cover every real top-level frontend route."""

from pathlib import Path

import pytest

from app.main import _SPA_ROUTE_PREFIXES

FRONTEND_ROUTES = Path(__file__).resolve().parents[3] / "apps" / "frontend" / "src" / "routes"

EXPECTED = {
    "admin",
    "catalog",
    "forum",
    "issues",
    "me",
    "moderation",
    "ops-print",
    "privacy",
    "restore-account",
    "review",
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

    assert {"studio/moderation", "admin/community-ops"} <= _RETIRED_EXACT_PATHS


def test_retired_pages_are_not_routable() -> None:
    """邀请函、书单旧管理页和三个空置社区模块已下线，不再回落到 SPA。"""
    for retired in ("invite", "library", "roundtables", "conjectures", "academic-verification"):
        assert retired not in _SPA_ROUTE_PREFIXES, retired
