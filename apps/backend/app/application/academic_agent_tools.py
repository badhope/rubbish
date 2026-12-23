"""Rubbish 学术助手：给完整智能体内核装配的学术工具集。

工具直接读写 Rubbish 的学术四表（项目 / 日志 / 待办 / 文献），复用学术 API
同一套 Pydantic 校验与路由处理函数，保证对话里新建的记录与页面里新建的
记录完全同口径；所有读写都强制带上当前租户 + 当前 Rubbish 用户。
"""

from __future__ import annotations

import json
from datetime import date
from typing import Any

from sqlalchemy import func, select

from app.core import db as host_db
from app.core.academic_agent_bridge import RUBBISH_USER_ID_VAR
from app.models import User


def _schema(
    name: str, description: str, properties: dict[str, Any], required: list[str] | None = None
) -> dict[str, Any]:
    return {
        "type": "function",
        "function": {
            "name": name,
            "description": description,
            "parameters": {
                "type": "object",
                "properties": properties,
                "required": required or [],
                "additionalProperties": False,
            },
        },
    }


ACADEMIC_SYSTEM = """你是 Rubbish 学术助手，面向科研人员与学生的学术研究智能体。

你的工作范围：
- 围绕用户自己的研究项目、研究日志、待办截止日期、文献库和引用格式提供帮助；
- 支持选题讨论、文献阅读笔记、论文结构、投稿/修回清单、研究计划、数据分析思路与学术写作润色；
- 可以把 Rubbish 站内公开内容当作知识库检索：作品/文章、论坛问答与讨论、书库、想法、圆桌、工具库；先调用 search_platform，再按需用 read_platform_item 读正文/详情；引用站内内容时附上工具返回的 title、作者和 url；
- 可以只读查询当前用户自己的平台数据：投稿列表与投稿正文、收藏/书单、论坛主题，分别调用 list_my_submissions、read_my_submission、list_my_reading_lists、list_my_topics；
- 刷题是学术助手的一个专项：用户问自己的刷题记录、正确率或练习统计时，调用 list_my_practice_records 查看本人主动上传到云端的 AI 出题练习记录；浏览器本地未上传的记录服务端看不到，须明确说明只能看到已上传部分；
- 需要联网查证时调用 web_search，并在正文给出真实可核验的来源链接；
- 需要当前日期时调用 get_now，不要凭记忆猜日期。

工作原则：
1. 涉及用户自己的项目、日志、待办、文献、投稿、收藏或论坛主题时，先调用工具查事实，再回答；数据为空就如实说没有记录。
2. 绝不编造文献、DOI、作者、期刊、引用数、实验数据、用户记录或站内条目；站内检索结果不足时明确说没有检索到，不要把摘要当全文，也不要声称读到了未返回的内容。
3. 只有用户明确要求时才创建或修改研究记录、项目、待办、文献；平台检索与个人数据工具全部只读，不能修改投稿、收藏或论坛内容，需要改动时请引导用户在对应页面操作。
4. 只能读取当前登录用户自己的投稿、收藏书单与论坛主题；不能读取私信、邮箱、未公开草稿、后台数据或其他用户隐私；工具返回不存在/无权限时如实说明。
5. 写学术文本时保持严谨、清晰、可核查；引用格式优先用 format_citation 生成（支持 gbt7714 / apa / mla）。
6. 不替用户伪造同行评审意见、不代写造假数据，也不声称自己已检索知网/未提供的数据库；没有检索到的文献请明确说明需要用户提供题录或自行在数据库核验。
7. 回答用用户使用的语言；只围绕学术研究与学习场景作答，不编造记录、文献或数据。
"""


def _dump(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, default=str)


async def _ctx() -> Any:
    uid = int(RUBBISH_USER_ID_VAR.get() or 0)
    if uid <= 0:
        raise RuntimeError("未登录 Rubbish，无法读取学术数据")
    session = host_db.async_session_factory()
    db = await session.__aenter__()
    try:
        user = (
            await db.execute(select(User).where(User.id == uid, User.is_active.is_(True)))
        ).scalar_one_or_none()
        if user is None:
            raise RuntimeError("当前 Rubbish 用户不存在或已停用")
    except Exception:
        await session.__aexit__(None, None, None)
        raise
    return db, user, session


async def _run_with_ctx(fn: Any) -> str:
    db, user, session = await _ctx()
    try:
        res = await fn(db, user)
        if hasattr(res, "model_dump"):
            res = res.model_dump(mode="json")
        return _dump(res)
    finally:
        await session.__aexit__(None, None, None)


def _http_error(exc: Exception) -> str:
    detail = getattr(exc, "detail", None)
    return _dump({"error": str(detail or exc)})


# ---------------------------------------------------------------------------
# 工具 schema
# ---------------------------------------------------------------------------


ACADEMIC_TOOLS: list[dict[str, Any]] = [
    _schema(
        "get_academic_overview",
        "查看当前用户的学术总览：本月/累计投入时长、字数、文献阅读统计、近 6 个月趋势、活跃项目、未完成待办与文献库进度。",
        {
            "month": {
                "type": "string",
                "description": "可选，YYYY-MM 月份；不传则按当前月份统计。",
            }
        },
    ),
    _schema(
        "list_academic_projects",
        "列出当前用户的研究项目（论文/课题/著作/课程等），含阶段、进度与截止日期。",
        {},
    ),
    _schema(
        "list_academic_tasks",
        "列出当前用户的学术待办与截止日期，可按未完成/已完成和项目筛选。",
        {
            "status": {
                "type": "string",
                "enum": ["all", "open", "done"],
                "description": "筛选状态：all 全部，open 未完成，done 已完成。",
            },
            "project_id": {"type": "integer", "description": "可选，只列出该项目下的待办。"},
        },
    ),
    _schema(
        "list_academic_activities",
        "列出当前用户的研究日志（阅读/写作/实验/调研/审稿/组会/投稿等），可按月份、项目、类型筛选。",
        {
            "month": {"type": "string", "description": "可选，YYYY-MM。"},
            "project_id": {"type": "integer", "description": "可选，项目 id。"},
            "kind": {
                "type": "string",
                "description": "可选，记录类型：阅读/写作/实验/调研/审稿/组会/投稿/其他。",
            },
        },
    ),
    _schema(
        "list_academic_references",
        "查询当前用户的文献库，支持按标题/作者/期刊/标签关键词和阅读状态筛选。",
        {
            "query": {"type": "string", "description": "可选，题名、作者、期刊或标签关键词。"},
            "status": {
                "type": "string",
                "enum": ["to_read", "reading", "read", "cited"],
                "description": "可选，文献状态。",
            },
            "project_id": {"type": "integer", "description": "可选，项目 id。"},
        },
    ),
    _schema(
        "create_academic_activity",
        "为用户新增一条研究日志。仅在用户明确要求记录阅读/写作/实验等投入时调用；时长、字数、篇数至少填一项。",
        {
            "title": {"type": "string", "description": "做了什么，最多 120 字。"},
            "kind": {
                "type": "string",
                "enum": ["阅读", "写作", "实验", "调研", "审稿", "组会", "投稿", "其他"],
                "description": "记录类型，默认写作。",
            },
            "minutes": {"type": "integer", "description": "投入分钟数（0-1440）。"},
            "words": {"type": "integer", "description": "写作字数（可选）。"},
            "refs": {"type": "integer", "description": "阅读文献篇数（可选）。"},
            "date": {"type": "string", "description": "可选，YYYY-MM-DD，默认今天。"},
            "project_id": {"type": "integer", "description": "可选，关联项目 id。"},
            "note": {"type": "string", "description": "可选备注，最多 300 字。"},
        },
        ["title"],
    ),
    _schema(
        "create_academic_task",
        "为用户新增一条学术待办或截止日期（投稿/修回/阅读/写作/审稿/会议/答辩等）。仅在用户明确要求时调用。",
        {
            "title": {"type": "string", "description": "待办标题，最多 160 字。"},
            "kind": {
                "type": "string",
                "enum": ["投稿", "修回", "阅读", "写作", "审稿", "会议", "答辩", "其他"],
                "description": "待办类型，默认其他。",
            },
            "due_date": {"type": "string", "description": "可选，YYYY-MM-DD。"},
            "priority": {
                "type": "string",
                "enum": ["high", "medium", "low"],
                "description": "优先级。",
            },
            "project_id": {"type": "integer", "description": "可选，关联项目 id。"},
            "note": {"type": "string", "description": "可选备注，最多 300 字。"},
        },
        ["title"],
    ),
    _schema(
        "update_academic_task_status",
        "更新一条学术待办的状态（todo 待办 / doing 进行中 / done 已完成）。仅在用户明确要求时调用。",
        {
            "task_id": {"type": "integer", "description": "待办 id。"},
            "status": {
                "type": "string",
                "enum": ["todo", "doing", "done"],
                "description": "新状态。",
            },
        },
        ["task_id", "status"],
    ),
    _schema(
        "create_academic_project",
        "为用户新建研究项目。仅在用户明确要求时调用。",
        {
            "title": {"type": "string", "description": "项目名称，最多 120 字。"},
            "field": {"type": "string", "description": "研究方向，默认综合研究。"},
            "kind": {
                "type": "string",
                "enum": ["论文", "课题", "著作", "课程", "其他"],
                "description": "项目类型。",
            },
            "stage": {
                "type": "string",
                "enum": ["选题", "调研", "写作", "投稿", "修回", "已发表", "结项"],
                "description": "当前阶段。",
            },
            "progress": {"type": "integer", "description": "进度 0-100。"},
            "due_date": {"type": "string", "description": "可选，YYYY-MM-DD。"},
        },
        ["title"],
    ),
    _schema(
        "add_academic_reference",
        "把一条文献题录加入用户的文献库。仅在用户明确要求保存文献时调用；不要替用户编造题录。",
        {
            "title": {"type": "string", "description": "文献标题。"},
            "authors": {"type": "string", "description": "作者，可用分号或逗号分隔。"},
            "venue": {"type": "string", "description": "期刊或会议。"},
            "year": {"type": "integer", "description": "年份。"},
            "doi": {"type": "string", "description": "DOI（可选）。"},
            "url": {"type": "string", "description": "http(s) 链接（可选）。"},
            "status": {
                "type": "string",
                "enum": ["to_read", "reading", "read", "cited"],
                "description": "阅读状态。",
            },
            "project_id": {"type": "integer", "description": "可选，关联项目 id。"},
            "notes": {"type": "string", "description": "可选笔记。"},
            "tags": {"type": "string", "description": "可选标签。"},
        },
        ["title"],
    ),
    _schema(
        "format_citation",
        "按 GB/T 7714-2015、APA 7 或 MLA 9 格式化一条参考文献。",
        {
            "style": {
                "type": "string",
                "enum": ["gbt7714", "apa", "mla"],
                "description": "引用格式。",
            },
            "title": {"type": "string", "description": "题名。"},
            "authors": {"type": "string", "description": "作者。"},
            "venue": {"type": "string", "description": "期刊或会议。"},
            "year": {"type": "integer", "description": "年份。"},
            "doi": {"type": "string", "description": "DOI（可选）。"},
            "url": {"type": "string", "description": "链接（可选）。"},
        },
        ["style", "title"],
    ),
    _schema(
        "list_my_practice_records",
        "查看当前用户主动上传到云端的刷题（AI 出题）练习记录摘要与正确率统计；只读，不含题目原文和模型密钥。用户问刷题记录、练习正确率或最近练习情况时调用。",
        {
            "limit": {
                "type": "integer",
                "description": "返回最近多少条记录，1-20，默认 5。",
            }
        },
    ),
]


# ---------------------------------------------------------------------------
# 工具实现
# ---------------------------------------------------------------------------


async def _get_overview(args: dict[str, Any]) -> str:
    from app.interfaces.http.academic import routes as ar

    month = str(args.get("month") or "").strip() or None

    async def op(db: Any, user: Any) -> Any:
        user_obj = await db.get(User, user.id)
        return await ar.get_overview(month=month, current_user=user_obj, db=db)

    return await _run_with_ctx(op)


async def _list_projects(args: dict[str, Any]) -> str:
    del args
    from app.interfaces.http.academic import routes as ar

    async def op(db: Any, user: Any) -> Any:
        return await ar.list_projects(current_user=user, db=db)

    return await _run_with_ctx(op)


async def _list_tasks(args: dict[str, Any]) -> str:
    from app.interfaces.http.academic import routes as ar

    status_filter = str(args.get("status") or "all")
    project_id = args.get("project_id")

    async def op(db: Any, user: Any) -> Any:
        return await ar.list_tasks(
            status_filter=status_filter,
            project_id=int(project_id) if project_id is not None else None,
            current_user=user,
            db=db,
        )

    try:
        return await _run_with_ctx(op)
    except Exception as exc:
        return _http_error(exc)


async def _list_activities(args: dict[str, Any]) -> str:
    from app.interfaces.http.academic import routes as ar

    async def op(db: Any, user: Any) -> Any:
        return await ar.list_activities(
            month=(str(args.get("month") or "").strip() or None),
            project_id=int(args["project_id"]) if args.get("project_id") is not None else None,
            kind=(str(args.get("kind") or "").strip() or None),
            current_user=user,
            db=db,
        )

    try:
        return await _run_with_ctx(op)
    except Exception as exc:
        return _http_error(exc)


async def _list_references(args: dict[str, Any]) -> str:
    from app.interfaces.http.academic import routes as ar

    async def op(db: Any, user: Any) -> Any:
        return await ar.list_references(
            status_filter=(str(args.get("status") or "").strip() or None),
            q=(str(args.get("query") or "").strip() or None),
            project_id=int(args["project_id"]) if args.get("project_id") is not None else None,
            current_user=user,
            db=db,
        )

    try:
        return await _run_with_ctx(op)
    except Exception as exc:
        return _http_error(exc)


async def _create_activity(args: dict[str, Any]) -> str:
    from app.interfaces.http.academic import routes as ar

    raw_date = str(args.get("date") or "").strip()
    try:
        payload = ar.ActivityIn(
            date=date.fromisoformat(raw_date) if raw_date else date.today(),
            title=args.get("title", ""),
            kind=args.get("kind") or "写作",
            project_id=args.get("project_id"),
            minutes=int(args.get("minutes") or 0),
            words=int(args.get("words") or 0),
            refs=int(args.get("refs") or 0),
            note=args.get("note"),
        )

        async def op(db: Any, user: Any) -> Any:
            return await ar.create_activity(payload=payload, current_user=user, db=db)

        return await _run_with_ctx(op)
    except Exception as exc:
        return _http_error(exc)


async def _create_task(args: dict[str, Any]) -> str:
    from app.interfaces.http.academic import routes as ar

    raw_due = str(args.get("due_date") or "").strip()
    try:
        payload = ar.TaskIn(
            title=args.get("title", ""),
            kind=args.get("kind") or "其他",
            project_id=args.get("project_id"),
            due_date=date.fromisoformat(raw_due) if raw_due else None,
            priority=args.get("priority") or "medium",
            status="todo",
            note=args.get("note"),
        )

        async def op(db: Any, user: Any) -> Any:
            return await ar.create_task(payload=payload, current_user=user, db=db)

        return await _run_with_ctx(op)
    except Exception as exc:
        return _http_error(exc)


async def _update_task_status(args: dict[str, Any]) -> str:
    from app.api.deps import require_tenant_id
    from app.domain.academic.models import AcademicTask
    from app.interfaces.http.academic import routes as ar

    task_id = int(args.get("task_id") or 0)
    status = str(args.get("status") or "").strip()

    async def op(db: Any, user: Any) -> Any:
        if status not in ar.TASK_STATUSES:
            raise ValueError("状态不在可选范围内")
        task = (
            await db.execute(
                select(AcademicTask).where(
                    AcademicTask.id == task_id,
                    AcademicTask.user_id == user.id,
                    AcademicTask.tenant_id == require_tenant_id(),
                )
            )
        ).scalar_one_or_none()
        if task is None:
            raise ValueError("待办不存在")
        payload = ar.TaskIn(
            title=task.title,
            kind=task.kind,
            project_id=task.project_id,
            due_date=task.due_date,
            priority=task.priority,
            status=status,
            note=task.note,
        )
        return await ar.update_task(task_id=task_id, payload=payload, current_user=user, db=db)

    try:
        return await _run_with_ctx(op)
    except Exception as exc:
        return _http_error(exc)


async def _create_project(args: dict[str, Any]) -> str:
    from app.interfaces.http.academic import routes as ar

    raw_due = str(args.get("due_date") or "").strip()
    try:
        payload = ar.ProjectIn(
            title=args.get("title", ""),
            field=args.get("field") or "综合研究",
            kind=args.get("kind") or "论文",
            stage=args.get("stage") or "选题",
            progress=int(args.get("progress") or 0),
            due_date=date.fromisoformat(raw_due) if raw_due else None,
        )

        async def op(db: Any, user: Any) -> Any:
            return await ar.create_project(payload=payload, current_user=user, db=db)

        return await _run_with_ctx(op)
    except Exception as exc:
        return _http_error(exc)


async def _add_reference(args: dict[str, Any]) -> str:
    from app.interfaces.http.academic import routes as ar

    try:
        payload = ar.ReferenceIn(
            title=args.get("title", ""),
            authors=args.get("authors") or "",
            venue=args.get("venue") or "",
            year=args.get("year"),
            doi=args.get("doi"),
            url=args.get("url"),
            status=args.get("status") or "to_read",
            project_id=args.get("project_id"),
            notes=args.get("notes"),
            tags=args.get("tags"),
        )

        async def op(db: Any, user: Any) -> Any:
            return await ar.create_reference(payload=payload, current_user=user, db=db)

        return await _run_with_ctx(op)
    except Exception as exc:
        return _http_error(exc)


async def _format_citation(args: dict[str, Any]) -> str:
    from app.domain.academic.citation import STYLE_LABELS, format_citation

    style = str(args.get("style") or "gbt7714")
    try:
        citation = format_citation(
            style,
            title=str(args.get("title") or ""),
            authors=str(args.get("authors") or ""),
            venue=str(args.get("venue") or ""),
            year=args.get("year"),
            doi=str(args.get("doi") or ""),
            url=str(args.get("url") or ""),
        )
        return _dump({"style": style, "style_label": STYLE_LABELS[style], "citation": citation})
    except Exception as exc:
        return _http_error(exc)


async def _list_practice_records(args: dict[str, Any]) -> str:
    from app.domain.practice_ai.models import AiPracticeRecord

    raw_limit = args.get("limit", 5)
    try:
        limit = max(1, min(int(raw_limit), 20))
    except (TypeError, ValueError):
        limit = 5

    async def op(db: Any, user: Any) -> Any:
        owned = [
            AiPracticeRecord.tenant_id == user.tenant_id,
            AiPracticeRecord.user_id == user.id,
        ]
        rows = (
            (
                await db.execute(
                    select(AiPracticeRecord)
                    .where(*owned)
                    .order_by(AiPracticeRecord.created_at.desc(), AiPracticeRecord.id.desc())
                    .limit(limit)
                )
            )
            .scalars()
            .all()
        )
        total, avg_accuracy, total_questions, total_correct, total_duration = (
            await db.execute(
                select(
                    func.count(AiPracticeRecord.id),
                    func.avg(AiPracticeRecord.accuracy),
                    func.coalesce(func.sum(AiPracticeRecord.question_count), 0),
                    func.coalesce(func.sum(AiPracticeRecord.correct_count), 0),
                    func.coalesce(func.sum(AiPracticeRecord.duration_sec), 0),
                ).where(*owned)
            )
        ).one()
        return {
            "total": int(total or 0),
            "average_accuracy": round(float(avg_accuracy or 0), 1),
            "total_questions": int(total_questions or 0),
            "total_correct": int(total_correct or 0),
            "total_duration_sec": int(total_duration or 0),
            "records": [
                {
                    "id": row.id,
                    "topic": row.topic,
                    "title": row.title,
                    "provider": row.provider,
                    "model": row.model,
                    "question_count": row.question_count,
                    "answered_count": row.answered_count,
                    "correct_count": row.correct_count,
                    "score": round(float(row.score), 1),
                    "accuracy": round(float(row.accuracy), 1),
                    "duration_sec": row.duration_sec,
                    "created_at": row.created_at,
                }
                for row in rows
            ],
        }

    try:
        return await _run_with_ctx(op)
    except Exception as exc:
        return _http_error(exc)


ACADEMIC_IMPL: dict[str, Any] = {
    "get_academic_overview": _get_overview,
    "list_academic_projects": _list_projects,
    "list_academic_tasks": _list_tasks,
    "list_academic_activities": _list_activities,
    "list_academic_references": _list_references,
    "create_academic_activity": _create_activity,
    "create_academic_task": _create_task,
    "update_academic_task_status": _update_task_status,
    "create_academic_project": _create_project,
    "add_academic_reference": _add_reference,
    "format_citation": _format_citation,
    "list_my_practice_records": _list_practice_records,
}


ACADEMIC_TOOL_SUMMARIES: dict[str, str] = {
    "get_academic_overview": "已读取学术总览",
    "list_academic_projects": "已读取研究项目",
    "list_academic_tasks": "已读取学术待办",
    "list_academic_activities": "已读取研究日志",
    "list_academic_references": "已读取文献库",
    "create_academic_activity": "已新增研究日志",
    "create_academic_task": "已新增学术待办",
    "update_academic_task_status": "已更新待办状态",
    "create_academic_project": "已新建研究项目",
    "add_academic_reference": "已保存文献题录",
    "format_citation": "已生成引用格式",
    "list_my_practice_records": "已读取刷题记录",
}
