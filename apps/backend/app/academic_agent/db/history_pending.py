"""会话摘要读写、会话用量统计与分叉。"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from ._core import _conn, fetch_all, uuid_hex
from .tenant import current_user_id


async def get_conversation_summary(thread_id: str) -> dict[str, Any] | None:
    """取会话压缩摘要；无则返回 None。"""
    rows = await fetch_all(
        "SELECT summary, source, covered_to, updated_at FROM conversation_summary"
        " WHERE user_id=? AND thread_id=?",
        (current_user_id(), thread_id),
    )
    if not rows:
        return None
    return rows[0]


async def set_conversation_summary(
    thread_id: str, summary: str, source: str, covered_to: int
) -> dict[str, Any]:
    """写入/覆盖会话摘要（长会话压缩后的持久化上下文）。"""
    conn = await _conn()
    now = datetime.now().astimezone().isoformat(timespec="seconds")
    await conn.execute(
        "INSERT INTO conversation_summary(user_id,thread_id,summary,source,covered_to,updated_at)"
        " VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,thread_id) DO UPDATE SET"
        " summary=excluded.summary, source=excluded.source,"
        " covered_to=excluded.covered_to, updated_at=excluded.updated_at",
        (
            current_user_id(),
            thread_id,
            summary[:4000],
            source[:16],
            int(covered_to or 0),
            now,
        ),
    )
    await conn.commit()
    return {"ok": True}


async def clear_conversation_summary(thread_id: str) -> dict[str, Any]:
    """删除某会话摘要（会话重置/清理时用）。"""
    conn = await _conn()
    await conn.execute(
        "DELETE FROM conversation_summary WHERE user_id=? AND thread_id=?",
        (current_user_id(), thread_id),
    )
    await conn.commit()
    return {"ok": True}


async def session_usage(thread_id: str) -> dict[str, Any]:
    """某会话的 token 用量汇总（harness 上下文仪表的数据源）。

    tokens 逐轮来自模型真实回传（无模型/模板轮为 0）；context_est 用
    近轮 tokens_in 总和 + 会话摘要长度估算，仅作仪表展示，不参与计费。
    """
    rows = await fetch_all(
        "SELECT tokens_in, tokens_out, created_at FROM runs"
        " WHERE user_id=? AND thread_id=? ORDER BY id ASC",
        (current_user_id(), thread_id),
    )
    tokens_in = sum(int(r["tokens_in"] or 0) for r in rows)
    tokens_out = sum(int(r["tokens_out"] or 0) for r in rows)
    turns = len(rows)
    summary = await get_conversation_summary(thread_id)
    summary_chars = len(str((summary or {}).get("summary") or ""))
    # 粗估：中文 ≈1.6 char/token，摘要按 1.6 折算 + 每轮 token_in 本身已含当轮上下文
    context_est = tokens_in + int(summary_chars / 1.6)
    return {
        "thread_id": thread_id,
        "turns": turns,
        "tokens_in": tokens_in,
        "tokens_out": tokens_out,
        "tokens_total": tokens_in + tokens_out,
        "context_est": context_est,
        "summary_chars": summary_chars,
        "compacted": bool(summary and (summary.get("summary"))),
    }


async def fork_session(thread_id: str, run_id: int) -> dict[str, Any] | None:
    """从某条问答处分叉出新会话（opencode 式 branch）：复制该轮及之前的全部 run。

    新线程标题取「原标题 · 分支」；摘要表不复制（分叉后各自演化）。
    run_id 不属于该会话时返回 None，绝不复制错会话的数据。
    """
    rows = await fetch_all(
        "SELECT * FROM runs WHERE user_id=? AND thread_id=? AND id<=? ORDER BY id ASC",
        (current_user_id(), thread_id, int(run_id)),
    )
    if not rows:
        return None
    sessions = await fetch_all(
        "SELECT title FROM sessions WHERE user_id=? AND thread_id=?",
        (current_user_id(), thread_id),
    )
    base_title = (sessions[0]["title"] if sessions else "") or "新会话"
    new_tid = uuid_hex()
    from ._core import write_txn

    now = datetime.now().astimezone().isoformat(timespec="seconds")
    # 会话 + 全部 run 必须成组写入，否则中途失败会留下"分支会话存在但对话只有半截"。
    async with write_txn() as conn:
        await conn.execute(
            "INSERT INTO sessions(user_id,thread_id,title,created_at,updated_at) VALUES(?,?,?,?,?)",
            (current_user_id(), new_tid, f"{base_title} · 分支"[:40], now, now),
        )
        for r in rows:
            await conn.execute(
                "INSERT INTO runs(user_id,thread_id,question,answer,level,flags_json,created_at,"
                "route,llm,route_reason,tools,actions,attachments_json,tokens_in,tokens_out,"
                "sources_json,steps_json)"
                " VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (
                    current_user_id(),
                    new_tid,
                    r["question"],
                    r["answer"],
                    r["level"] or "",
                    r["flags_json"] or "[]",
                    r["created_at"],
                    r["route"] or "",
                    r["llm"] or "",
                    r["route_reason"] or "",
                    r["tools"] or "[]",
                    r["actions"] or "[]",
                    r["attachments_json"] or "[]",
                    int(r["tokens_in"] or 0),
                    int(r["tokens_out"] or 0),
                    r["sources_json"] or "[]",
                    r["steps_json"] or "[]",
                ),
            )
    return {"ok": True, "thread_id": new_tid, "copied": len(rows)}
