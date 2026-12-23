"""Agent 配置系统：角色 / skills / 工具开关。

默认配置在 agents/default_config.json，启动时写入账号私有 settings 表。
"""

from __future__ import annotations

import json
import pathlib
import re
from typing import Any

from . import db
from .logging_utils import get_logger

log = get_logger(__name__)

_CONFIG_FILE = pathlib.Path(__file__).parent / "agents" / "default_config.json"
_SETTINGS_KEY = "agent_config"


def _load_default() -> dict[str, Any]:
    """从 default_config.json 读默认配置。"""
    if not _CONFIG_FILE.exists():
        return {}
    data = json.loads(_CONFIG_FILE.read_text(encoding="utf-8"))
    return data if isinstance(data, dict) else {}


def mark_removed(cfg: dict[str, Any], bucket: str, asset_id: str) -> None:
    """在**当前租户的配置对象**上记墓碑（不能放进程级全局：多租户会串）。

    bucket 用 agent_config 自己的键名（agents / skills），与 Studio 的 roles 区分。
    """
    removed = cfg.setdefault("removed", {})
    ids = removed.setdefault(bucket, [])
    if asset_id not in ids:
        ids.append(asset_id)


def unmark_removed(cfg: dict[str, Any], bucket: str, asset_id: str) -> None:
    removed = cfg.setdefault("removed", {})
    ids = removed.setdefault(bucket, [])
    if asset_id in ids:
        ids.remove(asset_id)


def _apply_removed(cfg: dict[str, Any]) -> tuple[dict[str, Any], bool]:
    """按 cfg["removed"] 删掉对应内置项（墓碑随配置落库，跨重启、按租户生效）。"""
    changed = False
    for bucket, ids in (cfg.get("removed") or {}).items():
        target = cfg.get(bucket)
        if not isinstance(target, dict):
            continue
        for aid in list(ids or []):
            if aid in target:
                target.pop(aid)
                changed = True
    return cfg, changed


def _merge_defaults(cfg: dict[str, Any]) -> tuple[dict[str, Any], bool]:
    """把默认包里的角色/技能补进已有配置（不覆盖用户改过的同名项）。

    为什么需要：老库的 agent_config 是历史默认值的快照，新增内置角色与技能
    不会自动出现，用户会看到「设置里是空的」。只补缺失项，不覆盖用户配置。
    """
    default = _load_default()
    if not default:
        return cfg, False
    changed = False
    removed = cfg.setdefault("removed", {})
    for bucket_name in ("agents", "skills"):
        bucket = cfg.setdefault(bucket_name, {})
        gone = set(removed.get(bucket_name) or [])
        for aid, asset in (default.get(bucket_name) or {}).items():
            if aid in bucket or aid in gone:
                continue
            bucket[aid] = json.loads(json.dumps(asset, ensure_ascii=False))
            changed = True
    defaults = cfg.setdefault("defaults", {})
    for k, v in (default.get("defaults") or {}).items():
        if k not in defaults:
            defaults[k] = v
            changed = True
    if "version" not in cfg:
        cfg["version"] = default.get("version", "3.0")
        changed = True
    return cfg, changed


async def init_default_config() -> None:
    """启动时调用：没有配置就写默认值；已有配置则补齐新增内置项。"""
    existing = (await db.get_settings()).get(_SETTINGS_KEY)
    if existing:
        try:
            cfg = json.loads(existing)
        except Exception:
            cfg = {}
        merged, changed = _merge_defaults(cfg)
        if changed:
            await db.set_setting(_SETTINGS_KEY, json.dumps(merged, ensure_ascii=False))
            log.info("agent.config.merged_new_builtins")
        else:
            log.info("agent.config.loaded from_db=true")
        return
    default = _load_default()
    if not default:
        return
    await db.set_setting(_SETTINGS_KEY, json.dumps(default, ensure_ascii=False))
    log.info("agent.config.init_default version=%s", default.get("version", "?"))


async def get_config() -> dict[str, Any]:
    """读当前 agent 配置（数据库里的；缺失的内置项按默认包补齐，删除过的跳过）。"""
    raw = (await db.get_settings()).get(_SETTINGS_KEY)
    cfg: dict[str, Any] = {}
    if raw:
        try:
            cfg = json.loads(raw)
        except Exception:
            cfg = {}
    merged, _ = _merge_defaults(cfg)
    merged, _ = _apply_removed(merged)
    return merged


async def update_config(new_config: dict[str, Any]) -> None:
    """保存用户修改后的配置（墓碑随配置一起落库）。"""
    await db.set_setting(_SETTINGS_KEY, json.dumps(new_config, ensure_ascii=False))
    log.info("agent.config.updated")


async def is_skill_enabled(skill_name: str) -> bool:
    """检查某个 skill 是否启用。"""
    cfg = await get_config()
    skill_cfg = cfg.get("skills", {}).get(skill_name, {})
    return bool(skill_cfg.get("enabled", True))


# 内置技能（default_config.json 预置）；其余为用户自定义技能。
BUILTIN_SKILLS = frozenset((_load_default().get("skills") or {}).keys()) or frozenset(
    {"long_memory", "research_writing", "literature_review", "data_analysis"}
)


async def custom_skill_prompt() -> str:
    """启用中的「自定义技能」（非内置）→ 注入 agent 的个性化指令块。

    这一块让「设置 → Agent → AI 生成技能」真正生效：生成的技能以
    「名称：描述」形式进入系统提示，模型会在相关场景遵循。
    """
    cfg = await get_config()
    lines: list[str] = []
    for sid, s in (cfg.get("skills") or {}).items():
        if sid in BUILTIN_SKILLS or not s.get("enabled", True):
            continue
        name = str(s.get("name") or sid).strip()
        desc = str(s.get("description") or "").strip()
        if name:
            lines.append(f"- {name}：{desc}" if desc else f"- {name}")
    if not lines:
        return ""
    return "用户自定义技能（用户主动启用，请在相关场景遵循）：\n" + "\n".join(lines[:10])


# 定时动作的星期编号：0=周一 … 6=周日（与 Python date.weekday() 一致）。
# 时间一律按 Asia/Shanghai 解释。
_SKILL_ACTION_TIME_RE = re.compile(r"(?:[01]\d|2[0-3]):[0-5]\d")


def normalize_skill_action(action: Any) -> dict[str, Any] | None:
    """校验并规范化技能动作；非法返回 None（fail-closed，调用方决定剔除或报错）。

    合法形状：{"prompt": "≤200 字", "time": "HH:MM", "weekdays": [0..6]}
    weekdays 缺省或空数组 = 每天；未知/越界值一律判非法（不静默篡改）。
    """
    if not isinstance(action, dict):
        return None
    prompt = str(action.get("prompt") or "").strip()
    if not prompt or len(prompt) > 200:
        return None
    time_raw = str(action.get("time") or "").strip()
    if not _SKILL_ACTION_TIME_RE.fullmatch(time_raw):
        return None
    days_raw = action.get("weekdays") or []
    if not isinstance(days_raw, list):
        return None
    days: set[int] = set()
    for d in days_raw:
        if isinstance(d, bool) or not isinstance(d, int) or d < 0 or d > 6:
            return None
        days.add(d)
    return {"prompt": prompt, "time": time_raw, "weekdays": sorted(days)}
