"""Rubbish 学术助手子应用的生命周期：db / vault / Studio 默认配置 / 观测。"""

from __future__ import annotations

import os
import secrets
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI

from . import agent_config, auth_jwt, db, llm, vault
from .logging_utils import get_logger

log = get_logger(__name__)

APP_DIR = Path(__file__).resolve().parent


def _local_vault_passphrase() -> str:
    """本机自动口令：生成一次、落在数据目录（0600），重启后仍能解开旧密文。"""
    try:
        from .db.db_paths import data_dir

        path = data_dir() / ".vault_key"
        if path.exists():
            value = path.read_text(encoding="utf-8").strip()
            if len(value) >= 8:
                return value
        value = secrets.token_hex(24)
        path.write_text(value, encoding="utf-8")
        try:
            os.chmod(path, 0o600)
        except OSError:
            pass
        log.info("vault: 未设 VAULT_PASSPHRASE，已生成本机口令 %s（0600）", path.name)
        return value
    except Exception as e:  # noqa: BLE001
        log.warning("vault: 本机口令生成失败：%s", e)
        return ""


@asynccontextmanager
async def _combined_lifespan(app_ref: FastAPI):
    log.info("rubbish academic agent starting up")
    await db.init_db()
    vault_pass = os.getenv("VAULT_PASSPHRASE", "").strip() or _local_vault_passphrase()
    if vault_pass:
        try:
            vault.init_master_passphrase(vault_pass)
            vault.activate()
            log.info("vault initialized")
        except Exception as e:  # noqa: BLE001
            log.warning("vault init failed: %s — ai_api_key 将拒绝加密存储", e)
    auth_jwt.check_jwt_secret()
    from . import observability

    observability._init()
    await agent_config.init_default_config()
    from .studio import store as studio_store

    await studio_store.get_config()
    log.info("database initialised")
    yield
    log.info("rubbish academic agent shutting down")
    await llm.aclose()
    vault.reset_cache()
    await db.close_db()
    observability.flush()
    log.info("rubbish academic agent shutdown complete")
