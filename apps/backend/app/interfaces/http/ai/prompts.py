"""MCP prompt catalog for academic work on Rubbish.

Prompts are not another permission layer and they never call a model by
themselves. They give an MCP client a repeatable, auditable workflow: which
tools to read first, what evidence to keep, and where a human must confirm a
write. The client's own model does the writing.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

PROMPT_VERSION = "1.0.0"


class PromptInputError(ValueError):
    """A prompt argument is missing or unusable."""


def _text(args: dict[str, Any], key: str, *, required: bool = True, default: str = "") -> str:
    value = args.get(key, default)
    if value is None:
        value = ""
    value = str(value).strip()
    if required and not value:
        raise PromptInputError(f"缺少参数：{key}")
    return value


def _int(
    args: dict[str, Any], key: str, *, default: int, minimum: int = 1, maximum: int = 50
) -> int:
    raw = args.get(key, default)
    try:
        value = int(raw)
    except (TypeError, ValueError) as exc:
        raise PromptInputError(f"{key} 必须是整数") from exc
    if value < minimum or value > maximum:
        raise PromptInputError(f"{key} 必须在 {minimum} 到 {maximum} 之间")
    return value


def _common_rules() -> str:
    return (
        "硬规则：只使用工具真实返回的题录、摘要、正文和讨论；不要补造论文、作者、DOI、"
        "页码或引用。每条外部事实都要能落到 site_id、DOI 或原文链接；找不到出处的，"
        "写“站内未找到”，不要猜。涉及投稿、修订、审稿、发帖等写操作，只产出草稿和"
        "待确认清单，不替用户调用带 confirm=true 的工具。"
    )


def _literature_map(args: dict[str, Any]) -> str:
    topic = _text(args, "topic")
    discipline = _text(args, "discipline", required=False)
    limit = _int(args, "limit", default=10, maximum=20)
    scope = f"学科限定：{discipline}。" if discipline else "不限定学科。"
    return (
        f"你是 Rubbish 的学术助手。围绕「{topic}」做一张站内文献地图。{scope}\n\n"
        f'先调用 search_papers(q="{topic}", page_size={limit})；如果结果太少，再用更短的'
        "关键词或同义词检索一次。必要时用 search_forum 看社区里是否已有讨论。\n\n"
        "输出四块：\n"
        "1. 已有研究：按问题、对象或方法分组，每组只列真实返回的论文，带 site_id 与一句"
        "“它解决了什么”。\n"
        "2. 共识与争议：只在摘要或正文明确支持时写；没有证据就删掉。\n"
        "3. 空白：站内还没有回答的问题，写成可检索、可投稿的研究问题。\n"
        "4. 下一步：建议读哪 2–3 篇、用什么关键词再搜、是否值得去论坛问。\n\n"
        f"{_common_rules()}"
    )


def _paper_critique(args: dict[str, Any]) -> str:
    paper_id = _text(args, "paper_id")
    focus = _text(args, "focus", required=False, default="贡献、方法、证据与局限")
    return (
        f"请精读 Rubbish 站内论文 #{paper_id}，重点看：{focus}。\n\n"
        f"先调用 get_paper(paper_id={paper_id}) 读题录与摘要，再调用 "
        f"get_paper_fulltext(paper_id={paper_id}) 读正文；如果正文不可读，明确说明只看了"
        "摘要与可下载件，不要假装读过全文。\n\n"
        "按下面结构写：\n"
        "- 一句话主张：作者到底想让人相信什么。\n"
        "- 证据链：哪一节/哪张图/哪组数据支撑了它，引用原文位置。\n"
        "- 方法可信度：样本、对照、测量、偏差、可复现性；没有写的就标“未交代”。\n"
        "- 反例与边界：什么情况下这个结论不成立。\n"
        "- 可继续做的问题：一条具体的后续研究或写作方向。\n\n"
        f"{_common_rules()}"
    )


def _citation_audit(args: dict[str, Any]) -> str:
    text = _text(args, "text")
    return (
        "你是参考文献核查员。下面是一段带引用的文字。请逐条检查，不要重写正文。\n\n"
        f"待核查文字：\n---\n{text}\n---\n\n"
        "步骤：\n"
        "1. 抽出所有引用标记、作者-年份、脚注或参考文献条目。\n"
        "2. 对每一条，先调用 search_papers 在站内找对应作品；找到后调用 "
        "get_paper_citation 取规范引用。\n"
        "3. 输出表格：引用原文 / 站内能否定位（site_id）/ 缺什么字段 / 建议动作。\n"
        "4. 站内找不到的，标“待核”，不要用外部记忆补全，也不要把相似标题当成同一篇。\n"
        "5. 最后给一句总判断：哪些引用可以直接用，哪些必须作者补证据。\n\n"
        f"{_common_rules()}"
    )


def _revision_response(args: dict[str, Any]) -> str:
    submission_id = _text(args, "submission_id")
    tone = _text(args, "tone", required=False, default="克制、具体、不对抗")
    return (
        f"为 Rubbish 投稿 #{submission_id} 起草一份 Response to Reviewers，语气：{tone}。\n\n"
        f"先调用 get_my_submission(submission_id={submission_id}, include_body=true) 和 "
        f"get_my_submission_reports(submission_id={submission_id})。把意见按“必须改 / "
        "建议改 / 不认同”分组。\n\n"
        "每条按这个格式写：\n"
        "> 审稿意见（摘要）\n"
        "> 回应：改了什么，改在哪一节；如果不同意，给出理由与替代证据。\n"
        "> 状态：已改 / 部分改 / 未改（说明原因）\n\n"
        "不要替作者承诺没做过的实验，不要把“会考虑”写成“已修改”。最后给一个待办清单，"
        "标明哪些需要作者补数据或补引用。写操作只给草稿，不调用 respond_to_reviewers。\n\n"
        f"{_common_rules()}"
    )


def _review_report(args: dict[str, Any]) -> str:
    assignment_id = _text(args, "assignment_id")
    return (
        f"为互评任务 #{assignment_id} 起草一份审稿报告。\n\n"
        f"先调用 get_review_task(assignment_id={assignment_id}) 读匿名稿；再调用 "
        "get_editorial_rules 确认当前规范。按站内 rubric 逐维评分，每个维度都要有"
        "至少 10 字理由和至少 10 字正文证据（章节、段落、图号或引用编号）。\n\n"
        "输出两部分：\n"
        "1. 给作者的 comments_to_author：先复述你理解的问题，再给可执行的修改建议，"
        "最后给 recommendation。\n"
        "2. 给编辑的 comments_to_editor：只写判断依据、利益冲突和需要编辑知道的风险。\n\n"
        "如果证据不足，降低分数或写“无法判断”，不要用形容词凑理由。只产出草稿；"
        "不要调用 submit_review_report，提交必须由用户确认。\n\n"
        f"{_common_rules()}"
    )


def _submission_check(args: dict[str, Any]) -> str:
    submission_id = _text(args, "submission_id")
    return (
        f"对 Rubbish 投稿 #{submission_id} 做一次投稿前体检。\n\n"
        f"调用 get_my_submission(submission_id={submission_id}, include_body=true)，"
        "再调用 preflight_submission 复跑一次字段、敏感词、站内相似度与正文质量检查。\n\n"
        "按“会挡投稿 / 建议修 / 可以交”三档输出：\n"
        "- 会挡：缺必填字段、摘要过短、正文占位、危险 HTML、相似度风险。\n"
        "- 建议修：标题是否说人话、摘要是否有问题-方法-结论、关键词是否够、图表是否在正文"
        "被引用、参考文献是否可定位。\n"
        "- 可以交：明确列出还剩哪些作者必须自己确认的署名、授权、隐私与原创性问题。\n\n"
        "不要替作者改正文，不要调用 submit_paper。\n\n"
        f"{_common_rules()}"
    )


def _research_question(args: dict[str, Any]) -> str:
    question = _text(args, "question")
    return (
        f"回答一个研究问题：「{question}」\n\n"
        "先在 Rubbish 站内检索：search_papers 找论文，search_forum 找讨论；必要时用 "
        "get_related_papers 扩展一条线索。把“站内证据”和“一般常识”分开写。\n\n"
        "输出：\n"
        "1. 直接回答（两三百字，给确定程度）。\n"
        "2. 站内证据：每条带 site_id 或 topic id，说明它支持哪一句。\n"
        "3. 还不确定的部分：缺什么数据、什么实验或哪类文献。\n"
        "4. 如果站内没有材料，明确说“站内不足”，并给出可执行的检索式，不要编造文献。\n\n"
        f"{_common_rules()}"
    )


@dataclass(frozen=True)
class PromptSpec:
    name: str
    title: str
    description: str
    arguments: tuple[dict[str, Any], ...]
    build: Callable[[dict[str, Any]], str]


PROMPT_SPECS: tuple[PromptSpec, ...] = (
    PromptSpec(
        "literature_map",
        "站内文献地图",
        "围绕一个主题检索站内论文与讨论，整理已有研究、争议和空白。",
        (
            {"name": "topic", "description": "研究主题或关键词", "required": True},
            {"name": "discipline", "description": "学科 slug，可选", "required": False},
            {"name": "limit", "description": "最多读几篇，默认 10，上限 20", "required": False},
        ),
        _literature_map,
    ),
    PromptSpec(
        "paper_critique",
        "论文精读",
        "按贡献、方法、证据、局限和后续问题精读一篇站内论文。",
        (
            {"name": "paper_id", "description": "站内论文 id", "required": True},
            {"name": "focus", "description": "想重点看的维度，可选", "required": False},
        ),
        _paper_critique,
    ),
    PromptSpec(
        "citation_audit",
        "引用核查",
        "逐条核对文字中的引用能否在站内定位，缺什么字段。",
        ({"name": "text", "description": "含引用的正文或参考文献片段", "required": True},),
        _citation_audit,
    ),
    PromptSpec(
        "revision_response",
        "修回回应草稿",
        "把互评意见分组，起草逐条 Response to Reviewers。",
        (
            {"name": "submission_id", "description": "自己的投稿 id", "required": True},
            {"name": "tone", "description": "回应语气，可选", "required": False},
        ),
        _revision_response,
    ),
    PromptSpec(
        "review_report",
        "审稿报告草稿",
        "按站内 rubric 读匿名稿，起草逐维评分与给作者/编辑的意见。",
        ({"name": "assignment_id", "description": "互评任务 id", "required": True},),
        _review_report,
    ),
    PromptSpec(
        "submission_check",
        "投稿前体检",
        "检查自己的稿件是否会挡投稿，列出建议修和必须作者确认的事项。",
        ({"name": "submission_id", "description": "自己的投稿 id", "required": True},),
        _submission_check,
    ),
    PromptSpec(
        "research_question",
        "研究问题速答",
        "先查站内论文与讨论，再回答一个研究问题，证据与常识分开。",
        ({"name": "question", "description": "要回答的研究问题", "required": True},),
        _research_question,
    ),
)


_BY_NAME = {prompt.name: prompt for prompt in PROMPT_SPECS}


def list_prompts() -> list[dict[str, Any]]:
    return [
        {
            "name": prompt.name,
            "title": prompt.title,
            "description": prompt.description,
            "arguments": list(prompt.arguments),
        }
        for prompt in PROMPT_SPECS
    ]


def get_prompt(name: str, arguments: dict[str, Any] | None = None) -> dict[str, Any]:
    prompt = _BY_NAME.get(name)
    if prompt is None:
        raise PromptInputError(f"未知提示词：{name}")
    args = arguments if isinstance(arguments, dict) else {}
    text = prompt.build(args)
    return {
        "description": prompt.description,
        "messages": [{"role": "user", "content": {"type": "text", "text": text}}],
    }


__all__ = [
    "PROMPT_SPECS",
    "PROMPT_VERSION",
    "PromptInputError",
    "get_prompt",
    "list_prompts",
]
