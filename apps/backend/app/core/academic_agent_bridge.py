"""Rubbish 学术助手：嵌入宿主桥接层。

- 学术助手作为独立 ASGI 子应用挂载到 ``/api/academic-agent``，提供对话、
  会话历史、长期记忆、知识库附件、个人设置与学术工具调用；
- Rubbish 的登录墙是唯一入口：请求必须带 Rubbish access token，子应用再用
  ``X-Academic-Token`` 里的映射令牌完成账号隔离与二次校验；
- 每个 Rubbish 用户映射到一个独立的本机账号与数据目录，不共享模型配置、
  会话、记忆或上传文件；
- 该模块惰性导入子应用，确保环境变量在导入前完成配置。
"""

from __future__ import annotations

import asyncio
import os
import tempfile
from contextlib import asynccontextmanager
from contextvars import ContextVar
from pathlib import Path
from typing import Any

from starlette.types import ASGIApp, Receive, Scope, Send

from app.core.config import settings
from app.core.logging import get_logger
from app.core.security import decode_access_token

logger = get_logger("rubbish.academic_agent")

# 当前请求对应的 Rubbish 用户 id；仅在挂载的 /api/academic-agent 请求期间设置。
# 子应用里的学术工具通过它访问 Rubbish 数据库，避免把用户 id 放进模型可伪造的参数。
RUBBISH_USER_ID_VAR: ContextVar[int] = ContextVar("academic_agent_rubbish_user_id", default=0)

_CONFIGURED = False
_READY_LOCK: asyncio.Lock | None = None
_READY = False


def _agent_data_dir() -> Path:
    raw = os.getenv("RUBBISH_STORAGE_PATH", "").strip() or settings.storage_path
    path = Path(raw) / "academic-agent"
    try:
        path.mkdir(parents=True, exist_ok=True)
    except OSError:
        if settings.is_production:
            raise
        # Windows has no POSIX uid. Keep its development fallback private to
        # the current OS account even when the temporary directory is shared.
        getuid = getattr(os, "getuid", None)
        path = (
            Path(tempfile.gettempdir()) / f"rubbish-academic-agent-{getuid()}"
            if getuid is not None
            else Path.home() / ".rubbish" / "academic-agent"
        )
        if path.is_symlink():
            raise RuntimeError("学术助手临时数据目录不能是符号链接") from None
        path.mkdir(parents=True, exist_ok=True, mode=0o700)
    return path


def configure_embedded_agent() -> None:
    """在导入学术助手子应用之前配置其环境变量（幂等）。"""
    global _CONFIGURED
    if _CONFIGURED:
        return
    data_dir = _agent_data_dir()
    os.environ["RUBBISH_ACADEMIC_DATA_DIR"] = str(data_dir)
    # 子应用把 JWT_SECRET 作为本地映射令牌的签名密钥；与 Rubbish 主 token 使用
    # 不同派生密钥，避免两类令牌被混用。值只存在进程环境里，不写入磁盘。
    os.environ["RUBBISH_ACADEMIC_JWT_SECRET"] = f"{settings.secret_key}:academic-agent"
    os.environ["RUBBISH_ACADEMIC_EMBEDDED"] = "1"
    # 外层 Rubbish 已有全局限流；内部限流关闭，避免 SSE 与并发页面请求双重计数。
    os.environ["RUBBISH_ACADEMIC_DISABLE_RATE_LIMIT"] = "1"
    _CONFIGURED = True


def get_agent_app() -> Any:
    """惰性导入并返回原智能体 FastAPI 子应用。"""
    configure_embedded_agent()
    from app.academic_agent.main import app as agent_app

    agent_app.title = "Rubbish Academic Agent API"
    return agent_app


async def close_embedded_agent_db() -> None:
    """关闭原智能体的 SQLite 连接（测试与进程收尾用）。"""
    global _READY, _READY_LOCK
    if _READY:
        try:
            from app.academic_agent import db as agent_db

            await agent_db.close_db()
        except Exception:
            logger.warning("academic_agent.close_db_failed", exc_info=True)
        _READY = False
    _READY_LOCK = None


@asynccontextmanager
async def embedded_agent_lifespan() -> Any:
    """在 Rubbish 进程生命周期内启动/收尾原智能体内核。"""
    configure_embedded_agent()
    if settings.is_test:
        try:
            yield
        finally:
            await close_embedded_agent_db()
        return
    agent_app = get_agent_app()
    from app.academic_agent.main_lifespan import _combined_lifespan

    try:
        async with _combined_lifespan(agent_app):
            yield
    finally:
        await close_embedded_agent_db()


async def _ensure_db_ready() -> None:
    """测试环境不会走子应用 lifespan，这里按需初始化一次数据库。"""
    global _READY_LOCK, _READY
    if _READY:
        return
    if _READY_LOCK is None:
        _READY_LOCK = asyncio.Lock()
    async with _READY_LOCK:
        if _READY:
            return
        from app.academic_agent import db

        await db.init_db()
        _READY = True


async def ensure_agent_token(user: Any) -> dict[str, Any]:
    """为当前 Rubbish 用户签发子应用令牌；首次访问时创建隔离的本地账号。"""
    await _ensure_db_ready()
    from app.academic_agent import auth_jwt
    from app.academic_agent import db as agent_db

    rid = int(getattr(user, "id", 0) or 0)
    if rid <= 0:
        raise ValueError("无效用户")
    username = f"rubbish:{rid}"
    local = await agent_db.user_get_by_username(username)
    if local is None:
        display_name = str(
            getattr(user, "display_name", "") or getattr(user, "username", "") or f"用户 {rid}"
        )[:80]
        role = "admin" if bool(getattr(user, "is_admin", False)) else "user"
        try:
            uid = await agent_db.user_create(
                username,
                display_name=display_name,
                role=role,
            )
        except Exception:
            # 并发首次访问时唯一约束冲突：重新读取已建账号。
            local = await agent_db.user_get_by_username(username)
            if local is None:
                raise
            uid = int(local["id"])
        else:
            local = await agent_db.user_get(uid)
    else:
        uid = int(local["id"])
        if local.get("disabled"):
            raise ValueError("智能体账号已停用")
    if local is None:
        raise RuntimeError("无法创建智能体账号")
    token = auth_jwt._make_jwt(local)
    return {
        "token": token,
        "user": {
            "id": uid,
            "username": local.get("username", username),
            "display_name": local.get("display_name", ""),
            "role": local.get("role", "user"),
        },
    }


class AcademicAgentContextMiddleware:
    """把 Rubbish access token 的用户 id 放进 ContextVar，供子应用学术工具使用。"""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or not str(scope.get("path", "")).startswith(
            "/api/academic-agent/"
        ):
            await self.app(scope, receive, send)
            return
        token = ""
        agent_token = ""
        for name, value in scope.get("headers", []):
            if name == b"authorization":
                raw = value.decode("ascii", errors="ignore")
                if raw.lower().startswith("bearer "):
                    token = raw[7:].strip()
            elif name == b"x-academic-token":
                agent_token = value.decode("ascii", errors="ignore").strip()
        uid = 0
        if token:
            payload = decode_access_token(token)
            if payload:
                try:
                    uid = int(payload.get("sub") or 0)
                except (TypeError, ValueError):
                    uid = 0
        # 绑定校验：X-Academic-Token 必须属于当前 Rubbish 登录用户映射出的本地账号，
        # 防止拿别人的子应用令牌和自己的登录态混用。
        if uid and agent_token:
            from fastapi import HTTPException

            from app.academic_agent.auth_jwt import _decode_jwt

            try:
                agent_payload = _decode_jwt(agent_token)
            except HTTPException:
                agent_payload = None
            if not agent_payload or str(agent_payload.get("username") or "") != f"rubbish:{uid}":
                from starlette.responses import JSONResponse

                response = JSONResponse(
                    status_code=401, content={"detail": "学术助手令牌与当前登录用户不匹配"}
                )
                await response(scope, receive, send)
                return
        token_ctx = RUBBISH_USER_ID_VAR.set(uid)
        try:
            await self.app(scope, receive, send)
        finally:
            RUBBISH_USER_ID_VAR.reset(token_ctx)
