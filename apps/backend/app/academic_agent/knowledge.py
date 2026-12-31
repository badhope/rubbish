"""知识库：把上传的文档切成片段，按 BM25 检索后注入回答。

与「长期记忆」的区别：
  - 长期记忆是用户主动记住的短句（研究方向、写作偏好），条数少、句子短；
  - 知识库是用户上传的长文档（论文、开题材料、文献笔记），必须切片才能命中。

为什么复用 BM25 而不上向量库：
  rank_bm25 已在依赖里（记忆检索在用），中文分词的领域规则也已验证；
  引入 embedding 需要外部 API 或本地模型（几百 MB），与"本地优先、零外网"冲突。
  接口按 retriever(query, docs) -> ranked 设计，将来换向量实现只需替换本函数。
"""

from __future__ import annotations

import re
from typing import Any

# 片段长度：中文按字符算。400 字约等于一段完整论述，再长会稀释关键词权重。
CHUNK_SIZE = 400
CHUNK_OVERLAP = 80
# 单次最多注入几段：太多会挤占上下文，也会让模型抓不住重点
DEFAULT_TOP_K = 4


def chunk_text(text: str, size: int = CHUNK_SIZE, overlap: int = CHUNK_OVERLAP) -> list[str]:
    """按段落优先切分，段落过长再按字符滑窗切。

    直接在字符上硬切会把一句话切断（BM25 仍然能命中，但注入给模型的片段读起来是断的）。
    先按空行/换行分段，短段落合并到 size 以内，再对超长段落做带重叠的滑窗。
    """
    raw = str(text or "").replace("\r\n", "\n").strip()
    if not raw:
        return []
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", raw) if p.strip()]
    chunks: list[str] = []
    buf = ""
    for para in paragraphs:
        if len(para) > size:
            if buf:
                chunks.append(buf)
                buf = ""
            step = max(1, size - overlap)
            for i in range(0, len(para), step):
                piece = para[i : i + size]
                if piece.strip():
                    chunks.append(piece.strip())
                if i + size >= len(para):
                    break
            continue
        if len(buf) + len(para) + 1 <= size:
            buf = f"{buf}\n{para}" if buf else para
        else:
            if buf:
                chunks.append(buf)
            buf = para
    if buf:
        chunks.append(buf)
    return chunks


def _tokens(text: str) -> list[str]:
    """与 db/memory.py 一致的中文分词：双字 + 单字兜底，英文按词。"""
    low = str(text or "").lower()
    toks: list[str] = []
    for seg in re.findall(r"[\u4e00-\u9fff]+|[a-z0-9]+", low):
        if re.fullmatch(r"[\u4e00-\u9fff]+", seg):
            for i in range(len(seg) - 1):
                toks.append(seg[i : i + 2])
            toks.extend(seg)
        else:
            toks.append(seg)
    return toks


def rank_chunks(
    query: str, chunks: list[dict[str, Any]], top_k: int = DEFAULT_TOP_K
) -> list[dict[str, Any]]:
    """给片段打分排序。chunks 元素需含 `content`（可选 `filename`/`id`）。

    返回带 score 的片段（只保留命中项）。BM25L 对长文档更稳，
    与记忆检索保持同一实现，避免两套打分口径。
    """
    q = str(query or "").strip().lower()
    if not q or not chunks:
        return []
    from rank_bm25 import BM25L  # type: ignore[import-untyped]

    corpus = [_tokens(str(c.get("content") or "")) for c in chunks]
    if not any(corpus):
        return []
    bm25 = BM25L(corpus)
    scores = bm25.get_scores(_tokens(q))
    ranked = sorted(zip(chunks, scores, strict=False), key=lambda x: x[1], reverse=True)
    out: list[dict[str, Any]] = []
    for item, score in ranked[: max(1, top_k)]:
        if score <= 0:
            continue
        row = dict(item)
        row["score"] = round(float(score), 3)
        out.append(row)
    return out


def build_context(
    hits: list[dict[str, Any]], max_chars: int = 2400, *, retrieval_mode: str = ""
) -> str:
    """把命中的片段拼成注入文本；超出预算就按得分顺序截断。"""
    parts: list[str] = []
    if retrieval_mode:
        parts.append(
            "【检索方式】"
            + (
                "混合检索（BM25 + 向量重排）"
                if retrieval_mode == "hybrid"
                else "BM25（未配置嵌入模型或向量调用失败，已自动降级）"
            )
        )
    used = 0
    for h in hits:
        name = str(h.get("filename") or "").strip()
        body = str(h.get("content") or "").strip()
        if not body:
            continue
        block = f"【{name}】\n{body}" if name else body
        if used + len(block) > max_chars:
            remain = max_chars - used
            if remain > 80:
                parts.append(block[:remain].rstrip() + "…")
            break
        parts.append(block)
        used += len(block)
    return "\n\n".join(parts)


def _bm25_ranked(query: str, chunks: list[dict[str, Any]], top_k: int) -> list[dict[str, Any]]:
    return rank_chunks(query, chunks, top_k=top_k)


def _normalize(
    rows: list[dict[str, Any]], key: str = "score"
) -> list[tuple[dict[str, Any], float]]:
    if not rows:
        return []
    hi = max(float(r.get(key) or 0.0) for r in rows)
    lo = min(float(r.get(key) or 0.0) for r in rows)
    span = hi - lo
    return [(r, (float(r.get(key) or 0.0) - lo) / span if span > 0 else 1.0) for r in rows]


async def _embed(texts: list[str], settings: dict[str, Any]) -> list[list[float]] | None:
    """ "用用户配置的 OpenAI 兼容 /embeddings 端点生成向量；未配置/失败返回 None 由上层降级。"""
    model = str(settings.get("embedding_model") or "").strip()
    api_key = str(settings.get("embedding_api_key") or settings.get("ai_api_key") or "").strip()
    if not model or not api_key:
        return None
    try:
        import litellm

        kwargs: dict[str, Any] = {"model": model, "input": texts, "api_key": api_key}
        base = str(settings.get("embedding_base_url") or settings.get("ai_base_url") or "").strip()
        if base:
            kwargs["api_base"] = base
        resp = await litellm.aembedding(**kwargs)
        data = resp.get("data") if isinstance(resp, dict) else getattr(resp, "data", None)
        if not data:
            return None
        vectors = [list(item["embedding"]) for item in data]
        return vectors if len(vectors) == len(texts) else None
    except Exception:
        return None


def _cosine(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b, strict=False))
    na = sum(x * x for x in a) ** 0.5
    nb = sum(y * y for y in b) ** 0.5
    return dot / (na * nb) if na and nb else 0.0


async def retrieve_hybrid(
    query: str,
    chunks: list[dict[str, Any]],
    top_k: int = DEFAULT_TOP_K,
    *,
    settings: dict[str, Any] | None = None,
) -> tuple[list[dict[str, Any]], str, bool]:
    """BM25 + 可选向量召回的重排检索。

    返回 (hits, mode, degraded)。未配置 embedding_model / Key、或远端调用失败时
    自动降级为纯 BM25，mode='bm25' 且 degraded=True，调用方可在回答上下文中标注。
    向量召回可用时合并 BM25 与余弦相似度（各 0.5 归一化），mode='hybrid'。
    """
    q = str(query or "").strip()
    if not q or not chunks:
        return [], "bm25", False
    bm_rows = _bm25_ranked(q, chunks, max(top_k * 3, top_k))
    if not bm_rows:
        # BM25 无命中时仍尝试向量召回（语义近似），但需要嵌入可用
        bm_rows = []
    cfg = settings or {}
    vectors = None
    if bm_rows or chunks:
        embeddings = await _embed([q] + [str(c.get("content") or "") for c in chunks], cfg)
        if embeddings:
            vectors = embeddings
    if not vectors:
        fallback_rows = bm_rows[: max(1, top_k)]
        for r in fallback_rows:
            r["retrieval_mode"] = "bm25"
            r["degraded"] = True
        return fallback_rows, "bm25", True
    qvec, dvecs = vectors[0], vectors[1:]
    bm_map = {id(r): norm for r, norm in _normalize(bm_rows)}
    scored: list[tuple[dict[str, Any], float]] = []
    for idx, chunk in enumerate(chunks):
        vec = dvecs[idx] if idx < len(dvecs) else []
        vec_score = max(0.0, _cosine(qvec, vec))
        bm_score = bm_map.get(id(chunk), 0.0)
        if bm_score <= 0 and vec_score <= 0.15:
            continue
        scored.append((chunk, 0.5 * bm_score + 0.5 * vec_score))
    scored.sort(key=lambda x: x[1], reverse=True)
    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    for chunk, score in scored:
        key = str(chunk.get("content") or "")[:180]
        if key in seen:
            continue
        seen.add(key)
        row = dict(chunk)
        row["score"] = round(float(score), 3)
        row["retrieval_mode"] = "hybrid"
        row["degraded"] = False
        out.append(row)
        if len(out) >= max(1, top_k):
            break
    if not out:
        # 向量也没有明显命中时回到 BM25（若有）
        out = bm_rows[: max(1, top_k)]
        for r in out:
            r["retrieval_mode"] = "bm25"
            r["degraded"] = True
        return out, "bm25", True
    return out, "hybrid", False
