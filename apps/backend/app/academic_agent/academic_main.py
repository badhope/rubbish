"""SI6 学术助手子应用：只挂载对话、历史、记忆、附件与个人设置接口。

登录态由 SI6 外层负责，子应用只接受宿主映射签发的 X-Academic-Token；
不再暴露本地注册、登录与管理员总览等独立账号路由。
"""

from __future__ import annotations

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from .logging_utils import get_logger
from .main_lifespan import _combined_lifespan
from .middleware import setup as setup_middleware
from .routes.attachment import router as attachment_router
from .routes.evidence import router as evidence_router
from .routes.memory import router as memory_router
from .routes.qa import router as qa_router
from .routes.references import router as references_router
from .routes.settings import router as settings_router
from .routes.status import router as status_router
from .version import __version__

log = get_logger("rubbish.academic_agent")

app = FastAPI(title="SI6 Academic Agent API", version=__version__, lifespan=_combined_lifespan)


@app.exception_handler(ValueError)
async def _value_error_handler(request: Request, exc: ValueError) -> JSONResponse:
    detail = str(exc) or "请求参数不合法"
    log.warning("bad request in %s %s: %s", request.method, request.url.path, detail)
    return JSONResponse({"error": detail}, status_code=400)


@app.exception_handler(Exception)
async def _unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    log.exception("unhandled exception in %s %s", request.method, request.url.path)
    return JSONResponse({"error": "内部错误，请查看服务日志"}, status_code=500)


setup_middleware(app)

# 顺序：配置/健康 → 会话/问答 → 记忆 → 附件
app.include_router(status_router)
app.include_router(settings_router)
app.include_router(qa_router)
app.include_router(evidence_router)
app.include_router(memory_router)
app.include_router(attachment_router)
app.include_router(references_router)
