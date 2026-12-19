"""按问题相关度给工具排序：只保留模型本轮最可能需要的那几个工具。

原项目维护了庞大的领域词表；嵌入 Rubbish 后工具面主要由宿主传入的学术工具
组成，这里改为通用的名称/描述关键词匹配，避免写死任何业务词。
"""

from __future__ import annotations

import re
from typing import Any

_TOKEN = re.compile(r"[a-zA-Z_]{3,}|[\u4e00-\u9fff]{2,}")


def _tokens(text: str) -> set[str]:
    out: set[str] = set()
    for tok in _TOKEN.findall(text or ""):
        if all("\u4e00" <= ch <= "\u9fff" for ch in tok) and len(tok) > 2:
            out.update(tok[i : i + 2] for i in range(len(tok) - 1))
        else:
            out.add(tok.lower())
    return out


def rank_tools(
    question: str,
    tool_schemas: list[dict[str, Any]],
    limit: int | None = None,
) -> list[dict[str, Any]]:
    """按名称/描述与问题的词面重合度排序；同分保持原顺序，绝不丢工具除非给了 limit。"""
    if not limit or len(tool_schemas) <= limit:
        return list(tool_schemas)
    q_tokens = _tokens(question)
    scored: list[tuple[int, int, dict[str, Any]]] = []
    for idx, schema in enumerate(tool_schemas):
        fn = schema.get("function") or {}
        text = f"{fn.get('name', '')} {fn.get('description', '')}"
        score = len(q_tokens & _tokens(text))
        scored.append((-score, idx, schema))
    scored.sort(key=lambda x: (x[0], x[1]))
    return [item[2] for item in scored[:limit]]
