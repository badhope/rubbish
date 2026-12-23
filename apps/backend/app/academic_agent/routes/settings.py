"""助手设置：GET/PUT /api/settings（个人模型端点、密钥与助手偏好）。"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter
from fastapi.responses import JSONResponse

from .. import db, llm, vault


def _mask_secret(settings: dict[str, str]) -> dict[str, str]:
    if settings.get("ai_api_key"):
        settings["ai_api_key"] = "********"
    return settings


router = APIRouter()

NUMERIC_KEYS = ("agent_tool_turns", "agent_context_tokens")
ONOFF_KEYS = ("ai_enabled", "agent_reflect", "knowledge_enabled")
AI_TEXT_KEYS = ("ai_base_url", "ai_api_key", "ai_model")
FREE_TEXT_KEYS = ("custom_system_prompt",)
MODEL_LIST_KEYS = ("enabled_models",)
AI_KEY_MAX_LEN = 2000
NUMERIC_RANGES: dict[str, tuple[float, float]] = {
    "agent_tool_turns": (1, 30),
    "agent_context_tokens": (2000, 128000),
}


@router.get("/api/settings")
async def get_settings() -> dict[str, Any]:
    settings = await db.get_settings()
    _mask_secret(settings)
    return {"settings": settings}


@router.put("/api/settings", response_model=None)
async def put_settings(payload: dict[str, Any]) -> dict[str, Any] | JSONResponse:
    updates = (payload or {}).get("settings")
    if not isinstance(updates, dict) or not updates:
        return JSONResponse({"error": "settings 对象必填"}, status_code=400)

    applied: dict[str, str] = {}
    errors: list[str] = []
    for key, raw in updates.items():
        if key in NUMERIC_KEYS:
            try:
                num = float(raw)
                lo, hi = NUMERIC_RANGES[key]
                if num < lo or num > hi:
                    errors.append(f"{key} 需在 {lo:g}–{hi:g} 之间")
                    continue
                applied[key] = str(int(num)) if float(num).is_integer() else str(num)
            except (TypeError, ValueError):
                errors.append(f"{key} 的值不合法：{raw!r}")
        elif key in ONOFF_KEYS:
            if raw not in ("on", "off"):
                errors.append(f"{key} 只能是 on/off")
                continue
            applied[key] = raw
        elif key in FREE_TEXT_KEYS:
            applied[key] = str(raw).strip()[:4000]
        elif key in AI_TEXT_KEYS:
            text_val = str(raw).strip()
            if (
                key == "ai_base_url"
                and text_val
                and not text_val.startswith(("http://", "https://"))
            ):
                errors.append("AI 接口地址需以 http:// 或 https:// 开头，或留空走默认端点")
                continue
            if key == "ai_api_key" and len(text_val) > AI_KEY_MAX_LEN:
                errors.append("API Key 过长（最多 2000 字）")
                continue
            if key == "ai_api_key":
                if text_val and text_val != "********":
                    if vault.is_active():
                        try:
                            applied[key] = await vault.encrypt_secret(text_val[:AI_KEY_MAX_LEN])
                        except Exception as e:
                            errors.append(f"API Key 加密失败：{e}")
                    else:
                        # 嵌入 Rubbish 后每个映射账号拥有独立数据目录；未配置
                        # VAULT_PASSPHRASE 时允许存入该账号私有 SQLite，保证开箱可用。
                        applied[key] = text_val[:AI_KEY_MAX_LEN]
            else:
                applied[key] = text_val
        elif key in MODEL_LIST_KEYS:
            catalog = {m["model"] for m in llm.model_catalog()}
            if isinstance(raw, str) and raw.strip():
                items = [x.strip() for x in raw.split(",") if x.strip()]
                valid = [x for x in items if x in catalog]
                if valid:
                    applied[key] = ",".join(valid)
                else:
                    errors.append(f"模型点亮清单里没有可用的模型：{raw!r}")
            elif isinstance(raw, list):
                valid = [str(x).strip() for x in raw if str(x).strip() in catalog]
                if valid:
                    applied[key] = ",".join(valid)
                else:
                    errors.append("模型点亮清单为空")
            else:
                applied[key] = ""
        else:
            errors.append(f"未知配置项：{key}")

    if (
        any(k in applied for k in ("ai_base_url", "ai_api_key", "ai_model"))
        and "ai_enabled" not in updates
    ):
        applied["ai_enabled"] = "on"
    for setting_key, setting_value in applied.items():
        await db.set_setting(setting_key, setting_value)
    if any(k in applied for k in ("ai_enabled", "ai_base_url", "ai_api_key", "ai_model")):
        llm.invalidate()
    return {
        "ok": True,
        "applied": applied,
        "errors": errors,
        "settings": _mask_secret(await db.get_settings()),
    }
