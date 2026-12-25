"""健康检查与模型探测：/api/health、/api/metrics、/api/bootstrap、模型列表。"""

from __future__ import annotations

import asyncio
import ipaddress
import socket
from typing import Any
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter
from pydantic import BaseModel

from .. import db, llm
from ..middleware import metrics_body
from .settings import _mask_secret

router = APIRouter()


@router.get("/api/health")
async def health() -> dict[str, Any]:
    return {
        "ok": True,
        "llm_configured": await llm.llm_available(),
        "model": await llm.configured_model_name(),
    }


@router.get("/api/metrics")
async def metrics() -> Any:
    return metrics_body()


@router.get("/api/bootstrap")
async def bootstrap() -> dict[str, Any]:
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
        "health": {
            "llm_configured": await llm.llm_available(),
            "model": await llm.configured_model_name(),
        },
        "model_catalog": catalog,
        "enabled_models": enabled_models,
    }


class _ModelProbeReq(BaseModel):
    base_url: str
    api_key: str = ""


def _is_public_ip(raw: str) -> bool:
    try:
        ip = ipaddress.ip_address(raw.split("%", 1)[0])
    except ValueError:
        return False
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return not (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
        or not ip.is_global
    )


async def _validate_probe_target(base: str) -> str | None:
    """拒绝本机/内网地址，避免模型探测接口被用作 SSRF 跳板。"""
    try:
        parsed = urlsplit(base)
        host = (parsed.hostname or "").strip().lower().rstrip(".")
    except Exception:
        return "base_url 格式不合法"
    if parsed.scheme not in ("http", "https") or not host:
        return "base_url 必须以 http:// 或 https:// 开头"
    if parsed.username or parsed.password:
        return "base_url 不能包含账号密码"
    if host in ("localhost", "localhost.localdomain") or host.endswith((".localhost", ".local")):
        return "base_url 不能指向本机或内网地址"
    try:
        infos = await asyncio.wait_for(
            asyncio.to_thread(socket.getaddrinfo, host, parsed.port or 443, 0, socket.SOCK_STREAM),
            timeout=3.0,
        )
    except (TimeoutError, socket.gaierror, OSError):
        return "base_url 域名无法解析"
    if not infos:
        return "base_url 域名无法解析"
    for info in infos:
        sockaddr = info[4]
        addr = str(sockaddr[0]) if sockaddr else ""
        if not _is_public_ip(addr):
            return "base_url 不能指向本机或内网地址"
    return None


@router.post("/api/models/probe")
async def probe_models(req: _ModelProbeReq) -> dict[str, Any]:
    """按用户填的 base_url + key 现场拉一次 /models，供设置页选择模型。"""
    env = llm.env_defaults()
    base = (req.base_url or "").strip().rstrip("/") or await llm.saved_base_url() or env["base"]
    if not base.startswith(("http://", "https://")):
        return {"ok": False, "error": "base_url 必须以 http:// 或 https:// 开头", "models": []}
    blocked = await _validate_probe_target(base)
    if blocked:
        return {"ok": False, "error": blocked, "models": []}
    key = (req.api_key or "").strip() or await llm.saved_api_key() or env["key"]
    headers = {"Authorization": f"Bearer {key}"} if key else {}
    try:
        async with httpx.AsyncClient(timeout=15.0) as c:
            r = await c.get(f"{base}/models", headers=headers)
    except Exception as exc:
        return {"ok": False, "error": f"连接失败：{type(exc).__name__}", "models": []}
    if r.status_code != 200:
        return {"ok": False, "error": f"端点返回 HTTP {r.status_code}", "models": []}
    try:
        payload = r.json()
    except Exception:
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
