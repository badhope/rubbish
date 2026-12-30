"""证据表接口：基于当前用户的已索引附件生成可复制 Markdown 表格。"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Request

from .. import db
from ..evidence_table import build_for_question

router = APIRouter()


@router.post("/api/evidence-table")
async def evidence_table(payload: dict[str, Any]) -> dict[str, Any]:
    question = str(payload.get("question") or "").strip()
    if not question:
        return {"error": "请先填写要检索的问题"}
    docs = await db.list_indexed_attachments()
    settings = await db.get_settings()
    result = await build_for_question(question, docs, settings)
    result["ok"] = True
    return result
