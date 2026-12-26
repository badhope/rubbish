"""邮件自检逐账号结果解析：主账号正常、备用账号失败不能误报主账号挂了。"""

from __future__ import annotations

from dataclasses import dataclass

from app.api.admin_settings import _email_probe_flags


@dataclass
class _Account:
    key: str


def test_email_probe_flags_map_each_account_in_order() -> None:
    accounts = [_Account("info@exmail"), _Account("backup@126"), _Account("backup@qq")]
    detail = (
        "info@exmail 连接成功；"
        "backup@126 失败：(550, b'user unauthorized')；"
        "backup@qq 连接成功"
    )
    assert _email_probe_flags(accounts, detail) == [True, False, True]


def test_email_probe_flags_unknown_when_detail_does_not_align() -> None:
    accounts = [_Account("a"), _Account("b")]
    assert _email_probe_flags(accounts, "外发总闸已关闭") == [None, None]
    assert _email_probe_flags([], "任何明细") == []
