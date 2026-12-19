"""健康检查与模型探测：/api/health、/api/metrics、/api/bootstrap、模型列表。"""

from __future__ import annotations

import os

import httpx
from fastapi import APIRouter
from pydantic import BaseModel

from .. import db, llm
from ..middleware import metrics_body
from .settings import EMBEDDED_SCHEDULER, _mask_secret

router = APIRouter()


async def _llm_model() -> str:
    try:
        s = await db.get_settings()
        return (s.get("ai_model") or "").strip() or os.getenv("LLM_MODEL", "")
    except Exception:  # noqa: BLE001
        return os.getenv("LLM_MODEL", "")


@router.get("/api/health")
async def health() -> dict:
    token_required = bool(os.getenv("API_TOKEN", "").strip())
    try:
        has_users = await db.user_count() > 0
    except Exception:  # noqa: BLE001
        has_users = False
    return {
        "ok": True,
        "llm_configured": await llm.llm_available(),
        "model": await _llm_model(),
        "auth_mode": "token" if token_required else ("accounts" if has_users else "local"),
    }


@router.get("/api/metrics")
async def metrics():
    return metrics_body()


@router.get("/api/bootstrap")
async def bootstrap() -> dict:
    settings = await db.get_settings()
    _mask_secret(settings)
    catalog = llm.model_catalog()
    raw_enabled = str(settings.get("enabled_models") or "").strip()
    enabled_models = (
        [x for x in (s.strip() for s in raw_enabled.split(",")) if x]
        if raw_enabled
        else [m["model"] for m in catalog]
    )
    return {
        "settings": settings,
        "scheduler": dict(EMBEDDED_SCHEDULER),
        "health": {"llm_configured": await llm.llm_available(), "model": await _llm_model()},
        "model_catalog": catalog,
        "enabled_models": enabled_models,
    }


class _ModelProbeReq(BaseModel):
    base_url: str
    api_key: str = ""


@router.post("/api/models/probe")
async def probe_models(req: _ModelProbeReq) -> dict:
    """按用户填的 base_url + key 现场拉一次 /models，供设置页选择模型。"""
    base = (req.base_url or "").strip().rstrip("/")
    if not base.startswith(("http://", "https://")):
        return {"ok": False, "error": "base_url 必须以 http:// 或 https:// 开头", "models": []}
    key = (req.api_key or "").strip() or os.getenv("LLM_API_KEY", "").strip()
    headers = {"Authorization": f"Bearer {key}"} if key else {}
    try:
        async with httpx.AsyncClient(timeout=15.0) as c:
            r = await c.get(f"{base}/models", headers=headers)
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": f"连接失败：{type(exc).__name__}", "models": []}
    if r.status_code != 200:
        return {"ok": False, "error": f"端点返回 HTTP {r.status_code}", "models": []}
    try:
        payload = r.json()
    except Exception:  # noqa: BLE001
        return {"ok": False, "error": "返回内容不是 JSON", "models": []}
    rows = payload.get("data") if isinstance(payload, dict) else payload
    if not isinstance(rows, list):
        return {"ok": False, "error": "返回结构里没有 data 数组", "models": []}
    models = [
        {
            "id": str(m.get("id") or "").strip(),
            "owned_by": str(m.get("owned_by") or "").strip(),
        }
        for m in rows
        if isinstance(m, dict) and str(m.get("id") or "").strip()
    ]
    return {"ok": True, "count": len(models), "models": models}
