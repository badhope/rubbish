import pytest

from app.academic_agent import knowledge
from app.academic_agent.evidence_table import build_evidence_table, build_for_question


def _chunks():
    return [
        {"id": 1, "filename": "甲.pdf", "content": "睡眠不足会影响记忆巩固，深睡眠阶段尤为关键。"},
        {"id": 2, "filename": "乙.pdf", "content": "有氧运动可以改善情绪与睡眠质量。"},
    ]


async def test_hybrid_without_embedding_key_degrades_to_bm25():
    hits, mode, degraded = await knowledge.retrieve_hybrid(
        "睡眠 记忆", _chunks(), settings={}
    )
    assert mode == "bm25" and degraded is True
    assert hits and hits[0]["filename"] == "甲.pdf"
    assert hits[0]["retrieval_mode"] == "bm25"


async def test_hybrid_uses_embeddings_and_reranks(monkeypatch: pytest.MonkeyPatch):
    async def fake_embed(texts, settings):
        # 问题与乙.pdf 的向量完全一致，应排在 BM25 之前
        return [[1.0, 0.0] if "睡眠 记忆" in t or "有氧运动" in t else [0.0, 1.0] for t in texts]

    monkeypatch.setattr(knowledge, "_embed", fake_embed)
    hits, mode, degraded = await knowledge.retrieve_hybrid(
        "睡眠 记忆", _chunks(), top_k=2, settings={"embedding_model": "fake"}
    )
    assert mode == "hybrid" and degraded is False
    assert hits[0]["filename"] == "乙.pdf"
    assert hits[0]["retrieval_mode"] == "hybrid"


async def test_evidence_table_marks_degraded_and_has_sources():
    result = await build_for_question("睡眠 记忆", _chunks(), settings={})
    assert result["retrieval_mode"] == "bm25" and result["degraded"] is True
    assert "证据表" in result["markdown"] and "甲.pdf" in result["markdown"]
    assert "| # | 主张 / 回答要点 | 证据摘录 | 出处 |" in result["markdown"]
    assert result["rows"] and result["rows"][0]["source"] == "甲.pdf"


def test_evidence_table_no_hits_does_not_fabricate():
    md = build_evidence_table("没有命中", [])
    assert "未在知识库检索到直接证据" in md
