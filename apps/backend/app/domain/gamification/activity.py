"""全站活跃等级（activity level）。

等级只回答“参与了多少”，不回答“能做什么”。
权限走身份轴（成员 / 评审 / 管理），等级走经验轴；
主编和管理员也从 Level 1 开始，只能靠真实参与涨经验。

所有经验都记在 ``user_xp_events``，``users.xp`` 是运行总量；
这里只做纯函数换算，不写库、不参与任何权限判定。
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class ActivityBand:
    level: int
    floor: int


# 1–10 级；阈值写死，前端成长记录展示同一份口径。
ACTIVITY_BANDS: tuple[ActivityBand, ...] = (
    ActivityBand(1, 0),
    ActivityBand(2, 50),
    ActivityBand(3, 150),
    ActivityBand(4, 300),
    ActivityBand(5, 500),
    ActivityBand(6, 800),
    ActivityBand(7, 1200),
    ActivityBand(8, 1700),
    ActivityBand(9, 2300),
    ActivityBand(10, 3000),
)

MAX_LEVEL = ACTIVITY_BANDS[-1].level

# 每个活跃等级对应一个可展示的称号。称号只描述参与方式，不带权限：
# 「掌灯人」能做的事和「初来」完全一样，区别只在经验账本。
ACTIVITY_TITLES: tuple[str, ...] = (
    "newcomer",  # 1 初来
    "regular",  # 2 常客
    "night_reader",  # 3 夜读者
    "warden",  # 4 巡场人
    "collator",  # 5 校勘者
    "lead_writer",  # 6 主笔
    "chronicler",  # 7 编年者
    "night_watch",  # 8 守夜人
    "lamp_keeper",  # 9 掌灯人
    "archivist",  # 10 档案管理员
)


@dataclass(frozen=True)
class LevelFrame:
    """达到活跃等级后自动可用的头像框；只是展示，不是权限。"""

    level: int
    key: str


# 只给看得见的装扮，不给读、写、审、管的任何额外能力。
LEVEL_FRAMES: tuple[LevelFrame, ...] = (
    LevelFrame(5, "level-brass"),
    LevelFrame(8, "level-silver"),
    LevelFrame(10, "level-lamp"),
)


def level_frame_keys(level: int) -> tuple[str, ...]:
    current = max(1, int(level or 1))
    return tuple(frame.key for frame in LEVEL_FRAMES if current >= frame.level)


def title_key_for_level(level: int) -> str:
    index = max(1, min(MAX_LEVEL, int(level or 1))) - 1
    return ACTIVITY_TITLES[index]


def level_for_xp(xp: int) -> int:
    points = max(0, int(xp or 0))
    level = 1
    for band in ACTIVITY_BANDS:
        if points >= band.floor:
            level = band.level
        else:
            break
    return level


def activity_snapshot(xp: int) -> dict[str, object]:
    """当前活跃等级快照；字段名避开身份/权限，避免前端再次混用。"""
    points = max(0, int(xp or 0))
    level = level_for_xp(points)
    index = level - 1
    floor = ACTIVITY_BANDS[index].floor
    next_band = ACTIVITY_BANDS[index + 1] if index + 1 < len(ACTIVITY_BANDS) else None
    ceiling = next_band.floor - 1 if next_band else points
    to_next = max(0, next_band.floor - points) if next_band else 0
    progress = 1.0 if next_band is None else (points - floor) / max(1, (ceiling - floor) + 1)
    return {
        "level": level,
        "max_level": MAX_LEVEL,
        "title_key": title_key_for_level(level),
        "xp": points,
        "current_floor": floor,
        "current_ceiling": ceiling,
        "next_threshold": next_band.floor if next_band else None,
        "to_next": to_next,
        "progress": progress,
        "level_frames": list(level_frame_keys(level)),
    }


def bands_payload() -> list[dict[str, int]]:
    return [{"level": band.level, "floor": band.floor} for band in ACTIVITY_BANDS]


__all__ = [
    "ACTIVITY_BANDS",
    "LEVEL_FRAMES",
    "MAX_LEVEL",
    "activity_snapshot",
    "bands_payload",
    "level_for_xp",
    "level_frame_keys",
    "title_key_for_level",
]
