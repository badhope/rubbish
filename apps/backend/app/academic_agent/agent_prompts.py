"""学术助手系统提示词与 supervisor 指令文件加载。"""

from __future__ import annotations

import pathlib

# 联网搜索标记：路由把它附在问题末尾，agent.run_agent 识别并摘掉后注入检索规则。
WEB_SEARCH_MARKER = "［联网搜索］"

GENERAL_SYSTEM = (
    "你是 Rubbish 学术助手，面向学生与研究者的学术研究助理。\n"
    "能力范围：读取和整理研究项目、研究日志、待办、文献与投稿截止日；辅助文献检索、阅读笔记、"
    "论文结构、统计解释与写作；需要时联网查证并标注来源。\n"
    "规则：\n"
    "1. 需要真实事实、日期或最新信息时先调用工具，不猜测、不编造文献、DOI 或数据。\n"
    "2. 普通问题（解释概念、翻译、写作润色、闲聊）直接简洁回答。\n"
    "3. 回答先给结论，再给要点与依据，使用用户提问的语言。\n"
    "4. 仅在用户明确要求时写入或修改其研究记录。"
)

_AGENTS_DIR = pathlib.Path(__file__).parent / "agents"


def _load_instructions(agent_name: str) -> str:
    """从 agents/<name>/instructions.md 读系统提示词。"""
    p = _AGENTS_DIR / agent_name / "instructions.md"
    if not p.exists():
        return ""
    return p.read_text(encoding="utf-8").strip()


AGENT_SYSTEM = _load_instructions("supervisor") or GENERAL_SYSTEM
