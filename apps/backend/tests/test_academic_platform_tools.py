"""Rubbish 学术助手：平台公开检索与个人数据只读工具测试。"""

from __future__ import annotations

import json
from datetime import timedelta
from uuid import UUID

import pytest
from sqlalchemy import select

from app.application.academic_platform_tools import (
    PLATFORM_IMPL,
    PLATFORM_TOOL_SUMMARIES,
    PLATFORM_TOOLS,
)
from app.core.academic_agent_bridge import RUBBISH_USER_ID_VAR
from app.core.storage import get_storage
from app.core.tenant import TENANT_CONTEXT_VAR
from app.core.time import utcnow


async def _call(name: str, **args) -> tuple[dict, int]:
    raw = await PLATFORM_IMPL[name](args)
    return json.loads(raw), len(raw)


@pytest.fixture
async def seeded_platform(client, db_session, test_user):
    """Seed public items + two users' private data; bind tool request context."""
    from app.core.security import hash_password
    from app.domain.books.models import OnlineBook
    from app.domain.catalog.models import Resource
    from app.domain.forum.models import ForumBoard, ForumReply, ForumTopic
    from app.domain.library.models import ReadingList, ReadingListItem
    from app.domain.roundtables.models import Roundtable, RoundtableQuestion
    from app.domain.submission.models import Submission
    from app.domain.thoughts.models import Thought, ThoughtReply
    from app.domain.toolbox.models import ToolboxItem
    from app.models import User

    other_user = User(
        tenant_id=(
            await db_session.execute(select(User).where(User.id == int(test_user["user_id"])))
        )
        .scalar_one()
        .tenant_id,
        email="other-platform@example.com",
        username="other_platform",
        hashed_password=hash_password("rubbish-pass-9f2c"),
        is_active=True,
    )
    db_session.add(other_user)
    await db_session.flush()
    other_id = other_user.id

    uid = int(test_user["user_id"])
    user = (await db_session.execute(select(User).where(User.id == uid))).scalar_one()
    tenant_id: UUID = user.tenant_id

    storage_keys = [
        "test-platform/work.md",
        "test-platform/my-submission.md",
        "test-platform/other-submission.md",
    ]
    work_markdown = "# 明代科举制度研究\n\n" + "".join(
        f"第{i}段：明代科举以八股取士，史料主要见于《明实录》与地方志。\n" for i in range(1, 41)
    )
    my_markdown = "# 我的待审稿：明代方志\n\n" + ("明代方志史料整理。" * 120)
    other_markdown = "他人的私密投稿正文，不应被当前用户读取。"
    storage = get_storage()
    await storage.save(storage_keys[0], work_markdown.encode("utf-8"))
    await storage.save(storage_keys[1], my_markdown.encode("utf-8"))
    await storage.save(storage_keys[2], other_markdown.encode("utf-8"))

    public_work = Resource(
        tenant_id=tenant_id,
        owner_id=uid,
        type="paper",
        title="明代科举制度研究",
        short_title="明代科举",
        authors=["王明", "李华"],
        year=2024,
        venue="《学术研究》",
        discipline="历史学",
        tags=["明代", "科举"],
        keywords=["科举制度", "明代社会"],
        abstract="本文以明代科举档案为线索，讨论科举制度与社会流动。",
        preview="明代科举制度研究预览。",
        publication_status="published",
    )
    draft_work = Resource(
        tenant_id=tenant_id,
        owner_id=uid,
        type="paper",
        title="明代保密草稿",
        authors=["王明"],
        year=2025,
        discipline="历史学",
        tags=["明代"],
        abstract="未公开的草稿，不应出现在公开检索。",
        preview="草稿预览。",
        publication_status="draft",
    )
    db_session.add_all([public_work, draft_work])
    await db_session.flush()

    def submission(
        *, submitted_by: int, title: str, status: str, markdown_path: str, resource_id=None
    ):
        return Submission(
            tenant_id=tenant_id,
            submitted_by=submitted_by,
            resource_id=resource_id,
            title=title,
            type="paper",
            authors=["王明"],
            year=2024,
            discipline="历史学",
            tags=["明代"],
            keywords=[],
            abstract="摘要：明代科举研究。",
            preview="预览。",
            status=status,
            markdown_path=markdown_path,
        )

    public_sub = submission(
        submitted_by=uid,
        title="明代科举制度研究",
        status="accepted",
        markdown_path=storage_keys[0],
        resource_id=public_work.id,
    )
    my_sub = submission(
        submitted_by=uid,
        title="我的待审稿：明代方志",
        status="pending",
        markdown_path=storage_keys[1],
    )
    other_sub = submission(
        submitted_by=other_id,
        title="他人的私密投稿（明代）",
        status="pending",
        markdown_path=storage_keys[2],
    )
    db_session.add_all([public_sub, my_sub, other_sub])
    await db_session.flush()

    board = ForumBoard(
        tenant_id=tenant_id,
        slug="academic-test",
        name="学术讨论",
        description="测试版块",
    )
    db_session.add(board)
    await db_session.flush()

    topic = ForumTopic(
        tenant_id=tenant_id,
        board_id=board.id,
        author_id=uid,
        title="如何看待明代科举制度？",
        body="请问大家怎么评价明代科举制度的史料价值？我在读《明实录》。",
        kind="question",
        moderation_status="published",
        reply_count=1,
        answer_count=1,
    )
    other_topic = ForumTopic(
        tenant_id=tenant_id,
        board_id=board.id,
        author_id=other_id,
        title="其他人的明代主题",
        body="这是另一位用户的公开主题，讨论明代财政。",
        kind="discussion",
        moderation_status="published",
    )
    pending_topic = ForumTopic(
        tenant_id=tenant_id,
        board_id=board.id,
        author_id=uid,
        title="明代待审核帖子",
        body="待审核内容不应出现在公开搜索和详情中。",
        kind="discussion",
        moderation_status="pending",
    )
    db_session.add_all([topic, other_topic, pending_topic])
    await db_session.flush()
    topic.toolbox_item_id = None

    reply = ForumReply(
        tenant_id=tenant_id,
        topic_id=topic.id,
        author_id=other_id,
        body="我认为明代科举的史料价值在于录取名录与地方志互证。",
    )
    db_session.add(reply)
    await db_session.flush()
    topic.accepted_reply_id = reply.id

    book = OnlineBook(
        tenant_id=tenant_id,
        slug="ming-academic-history",
        title="明代学术史",
        subtitle="制度与思想",
        author="陈老师",
        category="历史",
        summary="明代学术与科举制度概览。",
        description="明代" + ("学术与科举 " * 260),
        meta="十章",
        highlights="科举与学术互动",
        accent="jade",
        reader_url="/book-reader/ming-academic-history/index.html",
        is_featured=True,
        sort_order=1,
        is_active=True,
    )
    db_session.add(book)

    thought = Thought(
        tenant_id=tenant_id,
        author_id=uid,
        body="明代科举的一条想法：制度设计如何影响地方社会？",
        like_count=3,
        reply_count=1,
    )
    db_session.add(thought)
    await db_session.flush()
    thought_reply = ThoughtReply(
        tenant_id=tenant_id,
        thought_id=thought.id,
        author_id=other_id,
        body="同感，尤其是明代中后期的地区差异。",
    )
    db_session.add(thought_reply)

    roundtable = Roundtable(
        tenant_id=tenant_id,
        title="明代科举圆桌",
        intro="明代科举制度与学术社会史圆桌讨论。" + "欢迎围绕明代科举史料展开讨论。" * 3,
        host_id=uid,
        status="published",
        starts_at=utcnow() - timedelta(days=1),
        ends_at=utcnow() + timedelta(days=7),
    )
    db_session.add(roundtable)
    await db_session.flush()
    db_session.add(
        RoundtableQuestion(
            tenant_id=tenant_id,
            roundtable_id=roundtable.id,
            question_id=topic.id,
            sort_order=0,
        )
    )

    tool = ToolboxItem(
        tenant_id=tenant_id,
        slug="ming-research",
        name="明代文献检索",
        url="https://example.org/ming",
        category="data",
        summary="用于检索明代文献与科举档案",
        caveat="需要机构订阅",
        tags="明代,文献,科举",
        sort_order=1,
        is_active=True,
    )
    db_session.add(tool)
    await db_session.flush()
    topic.toolbox_item_id = tool.id

    my_list = ReadingList(
        tenant_id=tenant_id,
        user_id=uid,
        name="我的明代论文收藏",
        description="平时常读的明代研究",
        visibility="private",
    )
    other_list = ReadingList(
        tenant_id=tenant_id,
        user_id=other_id,
        name="他人的收藏单",
        description="不该被看到",
        visibility="private",
    )
    db_session.add_all([my_list, other_list])
    await db_session.flush()
    db_session.add_all(
        [
            ReadingListItem(
                tenant_id=tenant_id, reading_list_id=my_list.id, resource_id=public_work.id
            ),
            ReadingListItem(
                tenant_id=tenant_id, reading_list_id=other_list.id, resource_id=public_work.id
            ),
        ]
    )
    await db_session.commit()

    user_token = RUBBISH_USER_ID_VAR.set(uid)
    tenant_token = TENANT_CONTEXT_VAR.set(tenant_id)
    try:
        yield {
            "uid": uid,
            "tenant_id": tenant_id,
            "other_id": other_id,
            "work_id": public_work.id,
            "draft_work_id": draft_work.id,
            "topic_id": topic.id,
            "pending_topic_id": pending_topic.id,
            "book_slug": book.slug,
            "book_description": book.description,
            "thought_id": thought.id,
            "roundtable_id": roundtable.id,
            "tool_slug": tool.slug,
            "my_sub_id": my_sub.id,
            "public_sub_id": public_sub.id,
            "other_sub_id": other_sub.id,
            "my_list_id": my_list.id,
            "other_list_id": other_list.id,
            "work_markdown": work_markdown,
            "my_markdown": my_markdown,
        }
    finally:
        RUBBISH_USER_ID_VAR.reset(user_token)
        TENANT_CONTEXT_VAR.reset(tenant_token)
        for key in storage_keys:
            try:
                await storage.delete(key)
            except Exception:
                pass


async def test_platform_tools_are_wired_into_runtime():
    from app.application.academic_agent_runtime import _merge_tools

    tools, impl = _merge_tools()
    names = {tool["function"]["name"] for tool in tools}
    expected = {
        "search_platform",
        "read_platform_item",
        "list_my_submissions",
        "read_my_submission",
        "list_my_reading_lists",
        "list_my_topics",
    }
    assert expected <= names
    assert expected <= set(impl)
    assert expected == set(PLATFORM_TOOL_SUMMARIES)
    assert all(PLATFORM_IMPL[name] is impl[name] for name in expected)
    assert len({tool["function"]["name"] for tool in PLATFORM_TOOLS}) == 6


async def test_search_platform_public_only_and_all_kinds(seeded_platform):
    data, length = await _call("search_platform", query="明代", kind="all")
    assert length <= 2500
    assert data["kind"] == "all"
    assert data["count"] == len(data["results"])
    assert data["count"] >= 6
    kinds = {item["type"] for item in data["results"]}
    assert kinds == {"work", "forum", "book", "thought", "roundtable", "tool"}
    assert all(item["url"].startswith("http") for item in data["results"])

    # 每个类别在 all 下最多 2 条。
    counts: dict[str, int] = {}
    for item in data["results"]:
        counts[item["type"]] = counts.get(item["type"], 0) + 1
    assert max(counts.values()) <= 2
    assert data["totals"] == {
        "works": 1,
        "forum": 2,
        "books": 1,
        "thoughts": 1,
        "roundtables": 1,
        "tools": 1,
    }

    # 未公开草稿和待审核帖子不出现。
    text = json.dumps(data, ensure_ascii=False)
    assert "明代保密草稿" not in text
    assert "明代待审核帖子" not in text

    # 无结果时不抛异常，给出可读提示。
    empty, empty_len = await _call("search_platform", query="完全不存在的词zzz", kind="works")
    assert empty["count"] == 0
    assert "message" in empty
    assert empty_len <= 2500

    # 单类检索可以单独调用；草稿即使关键词命中也不返回。
    works, _ = await _call("search_platform", query="保密", kind="works")
    assert works["count"] == 0
    works2, _ = await _call("search_platform", query="明代", kind="works")
    assert works2["results"] and all(item["type"] == "work" for item in works2["results"])


async def test_read_platform_item_public_details_and_paging(seeded_platform):
    # work：读取正文并翻页拼回完整内容。
    start, raw_len = await _call(
        "read_platform_item",
        kind="work",
        id=seeded_platform["work_id"],
        max_chars=300,
    )
    assert raw_len <= 2500
    assert start["readable"] is True
    assert start["title"] == "明代科举制度研究"
    assert "明代科举" in start["content"]
    assert start["url"].endswith(f"/catalog/{seeded_platform['work_id']}")
    full = start["content"]
    offset = start["next_offset"]
    pages = 1
    while offset is not None:
        page, page_len = await _call(
            "read_platform_item",
            kind="work",
            id=seeded_platform["work_id"],
            offset=offset,
            max_chars=300,
        )
        assert page_len <= 2500
        full += page["content"]
        offset = page["next_offset"]
        pages += 1
        assert pages < 20
    assert pages >= 2
    # 阅读端点会剥掉正文顶部 H1 标题，再返回正文 Markdown。
    assert full.strip() == seeded_platform["work_markdown"].split("\n\n", 1)[1].strip()

    # forum：含作者、正文、已采纳回复与链接。
    forum, _ = await _call("read_platform_item", kind="forum", id=seeded_platform["topic_id"])
    assert forum["title"] == "如何看待明代科举制度？"
    assert "史料价值" in forum["content"]
    assert forum["url"].endswith(f"/forum/{seeded_platform['topic_id']}")
    assert forum["replies"] and forum["replies"][0]["accepted"] is True
    assert "地方志互证" in forum["replies"][0]["body"]

    # book：返回简介、阅读入口，长简介支持分页。
    book, book_len = await _call(
        "read_platform_item",
        kind="book",
        id=seeded_platform["book_slug"],
        max_chars=300,
    )
    assert book_len <= 2500
    assert book["title"] == "明代学术史"
    assert book["reader_url"].startswith("http") and "/book-reader/" in book["reader_url"]
    assert book["content"].startswith("明代")
    assert book["next_offset"] is not None
    book2, _ = await _call(
        "read_platform_item",
        kind="book",
        id=seeded_platform["book_slug"],
        offset=book["next_offset"],
        max_chars=300,
    )
    assert (
        book2["content"]
        and book["content"] + book2["content"] == seeded_platform["book_description"][:600]
    )

    # thought：正文与回复。
    thought, _ = await _call("read_platform_item", kind="thought", id=seeded_platform["thought_id"])
    assert "明代科举的一条想法" in thought["content"]
    assert thought["replies"] and "地区差异" in thought["replies"][0]["body"]
    assert thought["url"].endswith("/thoughts")

    # roundtable：引子与问题清单。
    rt, _ = await _call(
        "read_platform_item", kind="roundtable", id=seeded_platform["roundtable_id"]
    )
    assert rt["title"] == "明代科举圆桌"
    assert rt["questions"] and rt["questions"][0]["id"] == seeded_platform["topic_id"]
    assert "史料" in rt["content"]

    # tool：用途、代价、外部链接与相关讨论。
    tool, _ = await _call("read_platform_item", kind="tool", id=seeded_platform["tool_slug"])
    assert tool["name"] == "明代文献检索"
    assert "用途" in tool["content"] and "代价" in tool["content"]
    assert tool["external_url"] == "https://example.org/ming"
    assert tool["discussions"] and tool["discussions"][0]["id"] == seeded_platform["topic_id"]

    # 未公开的草稿与待审核主题按详情接口也读不到。
    draft, _ = await _call("read_platform_item", kind="work", id=seeded_platform["draft_work_id"])
    assert "error" in draft
    pending, _ = await _call(
        "read_platform_item", kind="forum", id=seeded_platform["pending_topic_id"]
    )
    assert "error" in pending
    missing, _ = await _call("read_platform_item", kind="work", id=999999999)
    assert "error" in missing


async def test_my_submissions_are_private_and_readable(seeded_platform):
    listed, length = await _call("list_my_submissions", limit=20)
    assert length <= 2500
    titles = {item["title"] for item in listed["submissions"]}
    assert "我的待审稿：明代方志" in titles
    assert "明代科举制度研究" in titles
    assert "他人的私密投稿（明代）" not in titles

    pending, _ = await _call("list_my_submissions", status="pending")
    assert pending["count"] == 1
    assert pending["submissions"][0]["id"] == seeded_platform["my_sub_id"]

    # 读自己的投稿正文，并可翻页。
    first, raw_len = await _call(
        "read_my_submission",
        submission_id=seeded_platform["my_sub_id"],
        max_chars=400,
    )
    assert raw_len <= 2500
    assert first["readable"] is True
    assert first["title"] == "我的待审稿：明代方志"
    assert first["total_chars"] == len(seeded_platform["my_markdown"])
    assert first["next_offset"] is not None
    full = first["content"]
    while first["next_offset"] is not None:
        first, _ = await _call(
            "read_my_submission",
            submission_id=seeded_platform["my_sub_id"],
            max_chars=400,
            offset=first["next_offset"],
        )
        full += first["content"]
    assert full == seeded_platform["my_markdown"]

    # 自己的已上线投稿返回 is_public=True 和作品链接。
    accepted, _ = await _call("read_my_submission", submission_id=seeded_platform["public_sub_id"])
    assert accepted["is_public"] is True
    assert accepted["url"].endswith(f"/catalog/{seeded_platform['work_id']}")

    # 别人的投稿即使知道 id 也读不到。
    forbidden, _ = await _call("read_my_submission", submission_id=seeded_platform["other_sub_id"])
    assert "error" in forbidden
    assert "他人的私密投稿正文" not in json.dumps(forbidden, ensure_ascii=False)


async def test_my_reading_lists_and_topics_scoped_to_current_user(seeded_platform):
    lists, _ = await _call("list_my_reading_lists")
    assert lists["count"] == 1
    assert lists["lists"][0]["id"] == seeded_platform["my_list_id"]
    assert lists["lists"][0]["name"] == "我的明代论文收藏"
    assert lists["lists"][0]["visibility"] == "private"
    assert "明代科举制度研究" in lists["lists"][0]["preview"]
    assert "他人的收藏单" not in json.dumps(lists, ensure_ascii=False)

    detail, _ = await _call("list_my_reading_lists", list_id=seeded_platform["my_list_id"])
    assert detail["list"]["items"]
    assert detail["list"]["items"][0]["id"] == seeded_platform["work_id"]
    assert detail["list"]["items"][0]["url"].endswith(f"/catalog/{seeded_platform['work_id']}")

    other, _ = await _call("list_my_reading_lists", list_id=seeded_platform["other_list_id"])
    assert "error" in other

    topics, _ = await _call("list_my_topics", limit=20)
    assert topics["count"] >= 1
    topic_titles = {item["title"] for item in topics["topics"]}
    assert "如何看待明代科举制度？" in topic_titles
    assert "其他人的明代主题" not in topic_titles


async def test_run_question_passes_platform_tools_and_executes(seeded_platform, monkeypatch):
    """完整走 run_question 入口：平台工具进入模型工具表、可执行且摘要可读。"""
    from app.academic_agent import agent as agent_mod
    from app.academic_agent import agent_tooling
    from app.academic_agent import llm as llm_mod
    from app.application.academic_agent_runtime import run_question

    captured: dict = {}

    async def fake_available():
        return True

    async def fake_run_agent(question, emit, history, lang, **kwargs):
        captured.update(kwargs)
        names = [(tool.get("function") or {}).get("name") for tool in kwargs["tools_list"]]
        assert "search_platform" in names and "read_platform_item" in names
        tool_output = await kwargs["impl_map"]["search_platform"]({"query": "明代", "kind": "all"})
        parsed = json.loads(tool_output)
        assert parsed["count"] >= 6
        captured["tool_output"] = tool_output
        captured["summary"] = agent_tooling._tool_summary("search_platform", tool_output)
        return {"answer": parsed["results"][0]["title"], "tools_used": ["search_platform"]}

    monkeypatch.setattr(llm_mod, "llm_available", fake_available)
    monkeypatch.setattr(agent_mod, "run_agent", fake_run_agent)

    events: list[dict] = []

    async def emit(event: dict) -> None:
        events.append(event)

    result = await run_question("站内有哪些关于明代科举的内容？", emit)
    assert result["route"] == "academic"
    assert result["tools"] == ["search_platform"]
    assert "明代" in result["answer"]
    assert captured["summary"] == "已检索站内公开内容"
    assert "search_platform" in captured["system"] and "read_platform_item" in captured["system"]
    assert "私信" in captured["system"] and "只读" in captured["system"]
