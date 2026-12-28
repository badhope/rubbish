"""旧 /workbench 入口已并入 /studio/works，深层链接白名单只保留现行入口。"""

from app.main import _SPA_ROUTE_PREFIXES


def test_retired_workbench_is_not_spa_route() -> None:
    assert "workbench" not in _SPA_ROUTE_PREFIXES
    assert "studio" in _SPA_ROUTE_PREFIXES
