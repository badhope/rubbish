"""写操作确认端点：学术工具均为直接调用，不再使用原财务待确认队列。

保留路径以兼容旧客户端；没有待确认 token 时返回明确错误，不触碰旧财务执行器。
"""

from __future__ import annotations

from fastapi import APIRouter
from fastapi.responses import JSONResponse

router = APIRouter()


@router.post("/api/confirm")
async def confirm(payload: dict) -> JSONResponse:
    del payload
    return JSONResponse(
        {"ok": False, "error": "当前没有待确认的写操作；学术助手会直接完成你的明确指令。"},
        status_code=410,
    )
