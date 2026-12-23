"""LiteLLM 统一模型接入：读取账号个人配置，未配置时回退到部署环境默认模型。"""

from __future__ import annotations

import os
from typing import Any

import litellm
from dotenv import load_dotenv

from .compat_env import getenv
from .llm_routing import _detect_provider, _to_litellm_model
from .logging_utils import get_logger

_log = get_logger("llm")

load_dotenv()
litellm.suppress_debug_info = True

# 按映射账号缓存配置；缓存键 = current_user_id()，设置变更走 invalidate()。
_cfg_by_tenant: dict[int, dict[str, Any] | None] = {}
# 兼容旧测试直接注入默认租户配置。
_cfg: dict[str, Any] | None = None


def _tenant_key() -> int:
    try:
        from .db.tenant import current_user_id

        return int(current_user_id() or 0)
    except Exception:
        return 0


def env_defaults() -> dict[str, str]:
    """部署级默认模型配置：RUBBISH_ACADEMIC_AI_* > OPENAI_* > LLM_*。"""
    out: dict[str, str] = {}
    for field, suffixes in (
        ("base", ("BASE_URL",)),
        ("key", ("API_KEY",)),
        ("model", ("MODEL",)),
    ):
        value = ""
        for prefix in ("RUBBISH_ACADEMIC_AI_", "OPENAI_", "LLM_"):
            for suffix in suffixes:
                candidate = os.getenv(prefix + suffix, "").strip()
                if candidate:
                    value = candidate
                    break
            if value:
                break
        out[field] = value
    out["base"] = out["base"].rstrip("/")
    return out


def _build_cfg(key: str, model: str, base: str) -> dict[str, Any]:
    provider = _detect_provider(model, base)
    return {
        "key": key,
        "model": model,
        "provider": provider,
        "base": base,
        "litellm_model": _to_litellm_model(model, provider, base),
    }


async def _decrypt_key(raw_key: str) -> str:
    raw = (raw_key or "").strip()
    if not raw:
        return ""
    from . import vault

    if vault.is_active():
        try:
            return await vault.decrypt_secret(raw)
        except Exception as exc:
            if getenv("RUBBISH_ACADEMIC_EMBEDDED") == "1":
                return raw
            _log.warning("vault decrypt failed: %s", exc)
            raise RuntimeError(
                "API Key 解密失败 — 请检查 VAULT_PASSPHRASE 是否与加密时一致"
            ) from exc
    return raw


async def saved_api_key() -> str:
    """当前账号已保存的明文 API Key（未保存返回空串）。"""
    try:
        from . import db

        data = await db.get_settings()
        return await _decrypt_key(str(data.get("ai_api_key") or ""))
    except Exception:
        return ""


async def saved_base_url() -> str:
    try:
        from . import db

        data = await db.get_settings()
        return str(data.get("ai_base_url") or "").strip().rstrip("/")
    except Exception:
        return ""


async def _config() -> dict[str, Any] | None:
    """读取模型配置：本账号设置优先，部署环境变量兜底；返回 None 表示未接入。"""
    tk = _tenant_key()
    cached = _cfg_by_tenant.get(tk)
    if tk == 0 and _cfg is not None:
        return _cfg or None
    if cached is not None:
        return cached or None

    # 1) 账号个人设置（数据库）
    try:
        from . import db

        s = await db.get_settings()
        base = (s.get("ai_base_url") or "").strip().rstrip("/")
        model = (s.get("ai_model") or "").strip()
        key = await _decrypt_key(str(s.get("ai_api_key") or ""))
        if s.get("ai_enabled") == "on" and key and model:
            _cfg_by_tenant[tk] = _build_cfg(key, model, base)
            return _cfg_by_tenant[tk]
    except Exception as exc:
        _log.warning("llm._config() 读取账号设置失败（将尝试环境变量兜底）: %s", exc)

    # 2) 部署环境变量兜底（所有未单独配置模型的账号共享）
    env = env_defaults()
    if env["key"] and env["model"]:
        _cfg_by_tenant[tk] = _build_cfg(env["key"], env["model"], env["base"])
        return _cfg_by_tenant[tk]

    _cfg_by_tenant[tk] = {}
    return None


def invalidate() -> None:
    """设置中心修改 AI 配置后调用，使下次读取重新读取 DB。"""
    global _cfg
    _cfg_by_tenant.clear()
    _cfg = None


async def llm_available() -> bool:
    return await _config() is not None


async def configured_model_name() -> str:
    """当前账号实际生效的模型名（未配置时返回空串）。"""
    cfg = await _config()
    return str((cfg or {}).get("model") or "").strip()


async def aclose() -> None:
    """关闭 LiteLLM 连接池与本地单例。"""
    global _client_singleton, _client_singleton_cfg_key
    _client_singleton = None
    _client_singleton_cfg_key = None
    closer = getattr(litellm, "close_litellm_async_clients", None)
    if closer is None:
        return
    try:
        await closer()
    except Exception as exc:
        _log.debug("llm.aclose_failed: %s", exc)


# 兼容客户端与模型目录
from .llm_catalog import (  # noqa: E402
    _PROVIDER_PREFIX,
    default_enabled_models,
    model_catalog,
)
from .llm_client import (  # noqa: E402
    _client_singleton,
    _client_singleton_cfg_key,
    _CompatChat,
    _CompatClient,
    _CompatCompletions,
    _get_client,
    _sdk,
    llm_timeout,
    llm_tool_limit,
)
from .llm_stream import (  # noqa: E402
    json_complete,
    litellm_chat,
    stream_narrate,
    stream_text_short,
)

__all__ = [
    "_PROVIDER_PREFIX",
    "_CompatChat",
    "_CompatClient",
    "_CompatCompletions",
    "_client_singleton",
    "_client_singleton_cfg_key",
    "_detect_provider",
    "_get_client",
    "_sdk",
    "_to_litellm_model",
    "aclose",
    "default_enabled_models",
    "env_defaults",
    "invalidate",
    "json_complete",
    "litellm_chat",
    "llm_timeout",
    "llm_tool_limit",
    "model_catalog",
    "saved_api_key",
    "stream_narrate",
    "stream_text_short",
]
