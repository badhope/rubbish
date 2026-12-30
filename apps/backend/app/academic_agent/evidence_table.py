"""证据表：把知识库检索命中整理为 claim / 证据 / 出处 的 Markdown 表格。

只使用真实召回片段，不编造出处；没有命中时明确返回空表与说明。
"""

from __future__ import annotations

from typing import Any

from . import knowledge


def build_evidence_table(question: str, hits: list[dict[str, Any]]) -> str:
    q = str(question or "").strip() or "（未填写问题）"
    rows = ["| # | 主张 / 回答要点 | 证据摘录 | 出处 |", "|---|---|---|---|"]
    if not hits:
        rows.append("| — | 未在知识库检索到直接证据 | — | — |")
        return f"### 证据表：{q}\n\n" + "\n".join(rows)
    for idx, hit in enumerate(hits, 1):
        content = " ".join(str(hit.get("content") or "").split())
        snippet = content[:120].replace("|", "\\|")
        if len(content) > 120:
            snippet += "…"
        source = str(hit.get("filename") or "知识库资料").replace("|", "\\|")
        rows.append(f"| {idx} | {snippet[:28]}… | {snippet} | {source} |")
    return f"### 证据表：{q}\n\n" + "\n".join(rows)


async def build_for_question(
    question: str, docs: list[dict[str, Any]], settings: dict[str, Any] | None = None
) -> dict[str, Any]:
    chunks: list[dict[str, Any]] = []
    for d in docs:
        for piece in knowledge.chunk_text(str(d.get("content") or "")):
            chunks.append({"id": d.get("id"), "filename": d.get("filename"), "content": piece})
    hits, mode, degraded = await knowledge.retrieve_hybrid(
        question, chunks, settings=settings or {}
    )
    return {
        "markdown": build_evidence_table(question, hits),
        "rows": [
            {
                "claim": (" ".join(str(h.get("content") or "").split()))[:28],
                "evidence": (" ".join(str(h.get("content") or "").split()))[:120],
                "source": str(h.get("filename") or "知识库资料"),
                "score": h.get("score", 0),
            }
            for h in hits
        ],
        "retrieval_mode": mode,
        "degraded": degraded,
    }
