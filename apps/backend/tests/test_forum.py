"""论坛模块集成测试：发帖 / 回帖 / 权限 / 版主操作。"""

from __future__ import annotations

import pytest
from conftest import auth_headers, register_user
from httpx import AsyncClient


async def _as_editor(client: AsyncClient, admin: dict, name: str) -> dict:
    user = await register_user(client, email=f"{name}@example.com", username=name)
    grant = await client.post(
        f"/api/admin/users/{user['user_id']}/roles",
        json={"role": "editor"},
        headers=auth_headers(admin),
    )
    grant.raise_for_status()
    return user


@pytest.mark.asyncio
async def test_forum_topics_publicly_readable(client: AsyncClient) -> None:
    """论坛公开可读：未登录也能浏览（社区是橱窗）。"""
    r = await client.get("/api/forum/topics")
    assert r.status_code == 200
    assert r.json()["data"] == []


@pytest.mark.asyncio
async def test_anonymous_can_post_topic_and_reply(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """未注册也能发帖、回帖（讨论区开放）；作者缺省，界面显示「匿名读者」。"""
    from app.interfaces.http.forum import routes as forum_routes

    monkeypatch.setattr(forum_routes, "_guest_key", lambda request, tenant_id: "guest-aaaa")

    created = await client.post("/api/forum/topics", json={"title": "路过问一句", "body": "内容"})
    assert created.status_code == 201, created.text
    topic = created.json()
    assert topic["author"] is None

    replied = await client.post(f"/api/forum/topics/{topic['id']}/replies", json={"body": "同问"})
    assert replied.status_code == 201, replied.text
    assert replied.json()["author"] is None
    # 匿名楼层不可编辑、不可删除（没有账号可追责）。
    assert replied.json()["viewer_can_edit"] is False
    assert replied.json()["viewer_can_delete"] is False


@pytest.mark.asyncio
async def test_anonymous_posting_is_rate_limited(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """同一 IP 每小时限 3 帖；第 4 帖给 429，并提示登录后不限。"""
    from app.interfaces.http.forum import routes as forum_routes

    monkeypatch.setattr(forum_routes, "_guest_key", lambda request, tenant_id: "guest-flood")

    for i in range(3):
        r = await client.post("/api/forum/topics", json={"title": f"第 {i} 帖", "body": "内容"})
        assert r.status_code == 201, r.text
    blocked = await client.post("/api/forum/topics", json={"title": "第四帖", "body": "内容"})
    assert blocked.status_code == 429
    assert "每小时最多 3 条" in blocked.json()["detail"]


@pytest.mark.asyncio
async def test_create_topic_and_list(client: AsyncClient, test_user: dict) -> None:
    created = await client.post(
        "/api/forum/topics",
        json={
            "title": "如何选择发布赛道？",
            "body": "正经和荒诞该怎么选？",
        },
        headers=auth_headers(test_user),
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["title"] == "如何选择发布赛道？"
    # 1.46.0 合并版块后，未选区默认落到「学习与科研」。
    assert body["board_slug"] == "study"
    assert "category" not in body
    assert body["board_id"]
    assert body["author"]["username"] == test_user["username"]
    assert body["reply_count"] == 0

    listing = await client.get("/api/forum/topics")
    assert len(listing.json()["data"]) == 1


@pytest.mark.asyncio
async def test_search_topics_by_title_or_body(client: AsyncClient, test_user: dict) -> None:
    """社区搜索只命中标题/正文包含关键词的帖子，版块过滤仍可叠加。"""
    hit = await client.post(
        "/api/forum/topics",
        json={"title": "海鸟观察笔记", "body": "码头边记录了一只白鹭。"},
        headers=auth_headers(test_user),
    )
    await client.post(
        "/api/forum/topics",
        json={"title": "完全无关的帖子", "body": "这里没有相关内容。"},
        headers=auth_headers(test_user),
    )
    assert hit.status_code == 201

    by_title = (await client.get("/api/forum/topics", params={"q": "海鸟"})).json()
    assert [row["id"] for row in by_title["data"]] == [hit.json()["id"]]

    by_body = (await client.get("/api/forum/topics", params={"q": "白鹭"})).json()
    assert [row["id"] for row in by_body["data"]] == [hit.json()["id"]]

    empty = (await client.get("/api/forum/topics", params={"q": "不存在的关键词"})).json()
    assert empty["data"] == []


@pytest.mark.asyncio
async def test_reply_increments_count_and_updates_last_active(
    client: AsyncClient, test_user: dict
) -> None:
    topic = (
        await client.post(
            "/api/forum/topics",
            json={"title": "讨论帖", "body": "正文内容"},
            headers=auth_headers(test_user),
        )
    ).json()
    r = await client.post(
        f"/api/forum/topics/{topic['id']}/replies",
        json={"body": "我也有同样的问题"},
        headers=auth_headers(test_user),
    )
    assert r.status_code == 201, r.text

    detail = await client.get(f"/api/forum/topics/{topic['id']}")
    assert detail.json()["reply_count"] == 1
    assert detail.json()["last_reply_at"] is not None


@pytest.mark.asyncio
async def test_locked_topic_rejects_replies(
    client: AsyncClient, test_user: dict, admin_user: dict
) -> None:
    """锁定后不能再回复（防止已结束的讨论被顶上来）。"""
    editor = await _as_editor(client, admin_user, "forum_lock_ed")
    topic = (
        await client.post(
            "/api/forum/topics",
            json={"title": "将锁定的帖子", "body": "正文"},
            headers=auth_headers(test_user),
        )
    ).json()
    lock = await client.patch(
        f"/api/forum/topics/{topic['id']}",
        json={"is_locked": True},
        headers=auth_headers(editor),
    )
    assert lock.status_code == 200
    r = await client.post(
        f"/api/forum/topics/{topic['id']}/replies",
        json={"body": "还能回复吗"},
        headers=auth_headers(test_user),
    )
    assert r.status_code == 400


@pytest.mark.asyncio
async def test_only_author_or_moderator_can_delete(
    client: AsyncClient, test_user: dict, admin_user: dict
) -> None:
    topic = (
        await client.post(
            "/api/forum/topics",
            json={"title": "待删帖", "body": "正文"},
            headers=auth_headers(test_user),
        )
    ).json()
    other = await register_user(client, email="other_forum@example.com", username="other_forum")
    r = await client.delete(f"/api/forum/topics/{topic['id']}", headers=auth_headers(other))
    assert r.status_code == 403
    ok = await client.delete(f"/api/forum/topics/{topic['id']}", headers=auth_headers(test_user))
    assert ok.status_code == 204
    # 软删除后列表不再出现
    listing = await client.get("/api/forum/topics")
    assert listing.json()["data"] == []


@pytest.mark.asyncio
async def test_pinned_topic_sorts_first(
    client: AsyncClient, test_user: dict, admin_user: dict
) -> None:
    editor = await _as_editor(client, admin_user, "forum_pin_ed")
    t1 = (
        await client.post(
            "/api/forum/topics",
            json={"title": "普通帖", "body": "正文内容"},
            headers=auth_headers(test_user),
        )
    ).json()
    t2 = (
        await client.post(
            "/api/forum/topics",
            json={"title": "要置顶的帖", "body": "正文内容"},
            headers=auth_headers(test_user),
        )
    ).json()
    await client.patch(
        f"/api/forum/topics/{t2['id']}", json={"is_pinned": True}, headers=auth_headers(editor)
    )
    listing = (await client.get("/api/forum/topics")).json()["data"]
    assert listing[0]["id"] == t2["id"], "置顶帖必须排第一"
    assert listing[1]["id"] == t1["id"]


@pytest.mark.asyncio
async def test_report_requires_login(client: AsyncClient, test_user: dict) -> None:
    """举报必须登录：未登录返回 401。"""
    topic = (
        await client.post(
            "/api/forum/topics",
            json={"title": "待举报帖", "body": "正文"},
            headers=auth_headers(test_user),
        )
    ).json()
    r = await client.post("/api/forum/reports", json={"topic_id": topic["id"], "reason": "垃圾"})
    assert r.status_code == 401


@pytest.mark.asyncio
async def test_report_topic_idempotent(client: AsyncClient, test_user: dict) -> None:
    """同一用户对同一帖子重复举报：第二次返回已存在记录，不重复入库。"""
    topic = (
        await client.post(
            "/api/forum/topics",
            json={"title": "待举报帖2", "body": "正文"},
            headers=auth_headers(test_user),
        )
    ).json()
    r1 = await client.post(
        "/api/forum/reports",
        json={"topic_id": topic["id"], "reason": "垃圾广告"},
        headers=auth_headers(test_user),
    )
    assert r1.status_code == 201, r1.text
    rid = r1.json()["id"]

    r2 = await client.post(
        "/api/forum/reports",
        json={"topic_id": topic["id"], "reason": "重复举报"},
        headers=auth_headers(test_user),
    )
    # 幂等：返回已有记录，不报错
    assert r2.status_code in (200, 201)
    assert r2.json()["id"] == rid, "重复举报必须复用同一条记录"


@pytest.mark.asyncio
async def test_report_reply_and_admin_list(
    client: AsyncClient, test_user: dict, admin_user: dict
) -> None:
    """举报回复 + 管理员能在 /reports 队列里看到。"""
    topic = (
        await client.post(
            "/api/forum/topics",
            json={"title": "举报回复测试", "body": "正文"},
            headers=auth_headers(test_user),
        )
    ).json()
    reply = (
        await client.post(
            f"/api/forum/topics/{topic['id']}/replies",
            json={"body": "回复内容"},
            headers=auth_headers(test_user),
        )
    ).json()
    r = await client.post(
        "/api/forum/reports",
        json={"reply_id": reply["id"], "reason": "不友善内容"},
        headers=auth_headers(test_user),
    )
    assert r.status_code == 201, r.text

    # 普通用户不能看举报队列
    forbidden = await client.get("/api/forum/reports", headers=auth_headers(test_user))
    assert forbidden.status_code == 403

    # 管理员能看到
    admin_list = await client.get("/api/forum/reports", headers=auth_headers(admin_user))
    assert admin_list.status_code == 200, admin_list.text
    assert any(item["reply_id"] == reply["id"] for item in admin_list.json())


@pytest.mark.asyncio
async def test_reaction_toggle_counts_and_viewer_state(
    client: AsyncClient, test_user: dict, admin_user: dict
) -> None:
    """赞同/有帮助/收藏：再点一次取消，详情页带当前用户状态。"""
    topic = (
        await client.post(
            "/api/forum/topics",
            json={"title": "多维反馈测试", "body": "正文"},
            headers=auth_headers(test_user),
        )
    ).json()

    first = await client.post(
        "/api/forum/reactions/toggle",
        json={"target_type": "topic", "target_id": topic["id"], "kind": "agree"},
        headers=auth_headers(admin_user),
    )
    assert first.status_code == 200, first.text
    assert first.json()["active"] is True
    assert first.json()["counts"]["agree"] == 1

    detail = await client.get(f"/api/forum/topics/{topic['id']}", headers=auth_headers(admin_user))
    assert detail.json()["reactions"]["agree"] == 1
    assert "agree" in detail.json()["viewer_reactions"]

    # 再点一次：取消，而不是累加
    second = await client.post(
        "/api/forum/reactions/toggle",
        json={"target_type": "topic", "target_id": topic["id"], "kind": "agree"},
        headers=auth_headers(admin_user),
    )
    assert second.json()["active"] is False
    assert second.json()["counts"]["agree"] == 0


@pytest.mark.asyncio
async def test_reaction_requires_login(client: AsyncClient, test_user: dict) -> None:
    topic = (
        await client.post(
            "/api/forum/topics",
            json={"title": "未登录反馈", "body": "正文"},
            headers=auth_headers(test_user),
        )
    ).json()
    r = await client.post(
        "/api/forum/reactions/toggle",
        json={"target_type": "topic", "target_id": topic["id"], "kind": "helpful"},
    )
    assert r.status_code == 401


@pytest.mark.asyncio
async def test_nested_reply_flattens_to_two_levels(client: AsyncClient, test_user: dict) -> None:
    """回复子楼时归到根楼，只保留两级，避免无限缩进。"""
    topic = (
        await client.post(
            "/api/forum/topics",
            json={"title": "楼中楼测试", "body": "正文"},
            headers=auth_headers(test_user),
        )
    ).json()
    root = (
        await client.post(
            f"/api/forum/topics/{topic['id']}/replies",
            json={"body": "根回复"},
            headers=auth_headers(test_user),
        )
    ).json()
    assert root["parent_id"] is None

    child = (
        await client.post(
            f"/api/forum/topics/{topic['id']}/replies",
            json={"body": "子回复", "parent_id": root["id"]},
            headers=auth_headers(test_user),
        )
    ).json()
    assert child["parent_id"] == root["id"]

    grandchild = (
        await client.post(
            f"/api/forum/topics/{topic['id']}/replies",
            json={"body": "回复子楼", "parent_id": child["id"]},
            headers=auth_headers(test_user),
        )
    ).json()
    assert grandchild["parent_id"] == root["id"], "第三层必须归到根楼"


@pytest.mark.asyncio
async def test_hot_sort_puts_replied_topic_first(client: AsyncClient, test_user: dict) -> None:
    quiet = (
        await client.post(
            "/api/forum/topics",
            json={"title": "没人回的帖", "body": "正文"},
            headers=auth_headers(test_user),
        )
    ).json()
    hot = (
        await client.post(
            "/api/forum/topics",
            json={"title": "有回复的帖", "body": "正文"},
            headers=auth_headers(test_user),
        )
    ).json()
    await client.post(
        f"/api/forum/topics/{hot['id']}/replies",
        json={"body": "顶一下"},
        headers=auth_headers(test_user),
    )
    listing = (await client.get("/api/forum/topics?sort=hot")).json()["data"]
    assert listing[0]["id"] == hot["id"]
    assert listing[1]["id"] == quiet["id"]


@pytest.mark.asyncio
async def test_admin_report_list_includes_reporter(
    client: AsyncClient, test_user: dict, admin_user: dict
) -> None:
    """举报队列必须带举报人，不能因为字段名映射丢掉。"""
    topic = (
        await client.post(
            "/api/forum/topics",
            json={"title": "举报人字段", "body": "正文"},
            headers=auth_headers(test_user),
        )
    ).json()
    await client.post(
        "/api/forum/reports",
        json={"topic_id": topic["id"], "reason": "垃圾广告"},
        headers=auth_headers(test_user),
    )
    admin_list = (await client.get("/api/forum/reports", headers=auth_headers(admin_user))).json()
    row = next(item for item in admin_list if item["topic_id"] == topic["id"])
    assert row["reporter"] is not None
    assert row["reporter"]["username"] == test_user["username"]


@pytest.mark.asyncio
async def test_parent_board_slug_filters_descendant_topics(
    client: AsyncClient, admin_user: dict, test_user: dict
) -> None:
    """多级版块：父板块 slug 必须能筛出后代版块的帖子（不能 422）。"""
    parent = await client.post(
        "/api/forum/admin/boards",
        json={"slug": "test-parent", "name": "测试父板块"},
        headers=auth_headers(admin_user),
    )
    assert parent.status_code == 201, parent.text
    child = await client.post(
        "/api/forum/admin/boards",
        json={"slug": "test-child", "name": "测试子板块", "parent_id": parent.json()["id"]},
        headers=auth_headers(admin_user),
    )
    assert child.status_code == 201, child.text

    created = await client.post(
        "/api/forum/topics",
        json={
            "title": "子板块里的帖子",
            "body": "验证父板块聚合。",
            "board_id": child.json()["id"],
        },
        headers=auth_headers(test_user),
    )
    assert created.status_code == 201, created.text

    for param in (f"board={parent.json()['slug']}",):
        listing = await client.get(f"/api/forum/topics?{param}")
        assert listing.status_code == 200, listing.text
        assert listing.json()["meta"]["total"] == 1


@pytest.mark.asyncio
async def test_list_unanswered_filters_out_replied_topics(
    client: AsyncClient, test_user: dict
) -> None:
    """待回应只留零回复帖子；有人接话后从列表消失。"""
    unanswered = (
        await client.post(
            "/api/forum/topics",
            json={"title": "还没人接的问题", "body": "正文"},
            headers=auth_headers(test_user),
        )
    ).json()
    replied = (
        await client.post(
            "/api/forum/topics",
            json={"title": "已经有人接的问题", "body": "正文"},
            headers=auth_headers(test_user),
        )
    ).json()
    await client.post(
        f"/api/forum/topics/{replied['id']}/replies",
        json={"body": "接一句"},
        headers=auth_headers(test_user),
    )

    listing = await client.get("/api/forum/topics", params={"sort": "unanswered"})
    assert listing.status_code == 200
    assert [row["id"] for row in listing.json()["data"]] == [unanswered["id"]]


@pytest.mark.asyncio
async def test_following_feed_only_returns_watched_topics(
    client: AsyncClient, test_user: dict
) -> None:
    """关注流只返回本人点过关注的帖子，并带 viewer_following 标记。"""
    watched = (
        await client.post(
            "/api/forum/topics",
            json={"title": "关注的帖子", "body": "正文"},
            headers=auth_headers(test_user),
        )
    ).json()
    ignored = (
        await client.post(
            "/api/forum/topics",
            json={"title": "没关注的帖子", "body": "正文"},
            headers=auth_headers(test_user),
        )
    ).json()
    follow = await client.post(
        f"/api/forum/topics/{watched['id']}/follow",
        headers=auth_headers(test_user),
    )
    assert follow.status_code == 200, follow.text

    listing = await client.get(
        "/api/forum/topics",
        params={"sort": "following"},
        headers=auth_headers(test_user),
    )
    assert listing.status_code == 200
    rows = listing.json()["data"]
    assert [row["id"] for row in rows] == [watched["id"]]
    assert rows[0]["viewer_following"] is True
    assert ignored["id"] not in [row["id"] for row in rows]

    anonymous = await client.get("/api/forum/topics", params={"sort": "following"})
    assert anonymous.status_code == 200
    assert anonymous.json()["data"] == []


@pytest.mark.asyncio
async def test_list_includes_reaction_counts(client: AsyncClient, test_user: dict) -> None:
    """列表卡片需要赞同数，否则每条帖子都要点进详情才知道反响。"""
    topic = (
        await client.post(
            "/api/forum/topics",
            json={"title": "值得赞同的帖子", "body": "正文"},
            headers=auth_headers(test_user),
        )
    ).json()
    reaction = await client.post(
        "/api/forum/reactions/toggle",
        json={"target_type": "topic", "target_id": topic["id"], "kind": "agree"},
        headers=auth_headers(test_user),
    )
    assert reaction.status_code == 200, reaction.text

    listing = await client.get("/api/forum/topics", headers=auth_headers(test_user))
    row = next(item for item in listing.json()["data"] if item["id"] == topic["id"])
    assert row["reactions"]["agree"] == 1
    assert "agree" in row["viewer_reactions"]


def test_admissions_auto_board_terms_do_not_fall_into_collab() -> None:
    """招生与找导师在没选版块时也能落到对应子版，不被“招募”抢走。"""
    from app.interfaces.http.forum.routes import _auto_board_slug

    assert _auto_board_slug("招收两名遥感方向博士生", "2027 年秋季入学，提供资助。") == "admissions"
    assert _auto_board_slug("寻找遥感方向导师", "附自荐信与作品链接。") == "admissions"
    assert _auto_board_slug("组队做城市热岛调查", "缺一名会 GIS 的同伴。") == "admissions"
    assert (
        _auto_board_slug("一篇影评：看完《路边野餐》之后", "写的是时间怎么在镜头里拐弯。") == "life"
    )


@pytest.mark.asyncio
async def test_tools_board_publishes_link_heavy_roundup(
    client: AsyncClient, test_user: dict
) -> None:
    """资源与工具板块：三条链接也应当自动公开，而不是被推进人工核验。"""
    # 测试库的板块是发帖时按需落地的：先打一条，确保 BOARD_TREE 全部建出来。
    await client.post(
        "/api/forum/topics",
        json={"title": "先把板块建出来", "body": "这一条会落到默认板块。"},
        headers=auth_headers(test_user),
    )
    body = (
        "整理一下文献管理：\n"
        "- https://www.zotero.org/ 免费开源，适合长期积累\n"
        "- https://www.mendeley.com/ 学校有订阅时同步快\n"
        "- https://paperpile.com/ 与 Google Docs 配合好，但要付费\n"
        "共同代价是第一次迁移要把旧 PDF 的元数据洗干净，不然引用全是脏的。"
    )
    created = await client.post(
        "/api/forum/topics",
        json={"title": "[工具] 三个文献管理工具的实际取舍", "body": body, "board_slug": "tools"},
        headers=auth_headers(test_user),
    )
    assert created.status_code == 201, created.text
    payload = created.json()
    assert payload["board_slug"] == "tools"
    assert payload["moderation_status"] in ("published", "approved", "auto_approved")


@pytest.mark.asyncio
async def test_anonymous_links_are_capped_in_tools(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """匿名在同一板块最多带两个链接，超过直接拒。"""
    from app.interfaces.http.forum import routes as forum_routes

    monkeypatch.setattr(forum_routes, "_guest_key", lambda request, tenant_id: "guest-links")
    await client.post(
        "/api/forum/topics",
        json={"title": "先把板块建出来", "body": "这一条会落到默认板块。"},
    )
    body = "三个链接：https://a.example https://b.example https://c.example"
    r = await client.post(
        "/api/forum/topics",
        json={"title": "[网站] 顺手攒的三个入口", "body": body, "board_slug": "tools"},
    )
    assert r.status_code == 422
    assert "最多带 2 个链接" in r.json()["detail"]


@pytest.mark.asyncio
async def test_topic_poll_create_vote_and_validation(
    client: AsyncClient, test_user: dict
) -> None:
    headers = auth_headers(test_user)
    created = await client.post(
        "/api/forum/topics",
        json={
            "title": "下一期读什么？",
            "body": "投一票，下面回复理由。",
            "poll": {
                "question": "下一期共读选哪本？",
                "options": ["《科学革命的结构》", "《事实》", "《人类简史》"],
                "multiple": False,
            },
        },
        headers=headers,
    )
    assert created.status_code == 201, created.text
    topic = created.json()
    assert topic["poll"]["results"] == [0, 0, 0]
    assert topic["poll"]["viewer_votes"] == []
    topic_id = topic["id"]

    voted = await client.post(
        f"/api/forum/topics/{topic_id}/poll/vote",
        json={"option_indices": [0]},
        headers=headers,
    )
    assert voted.status_code == 200, voted.text
    assert voted.json()["results"] == [1, 0, 0]
    assert voted.json()["viewer_votes"] == [0]

    # 单选改票：替换上一条，不重复计数
    changed = await client.post(
        f"/api/forum/topics/{topic_id}/poll/vote",
        json={"option_indices": [1]},
        headers=headers,
    )
    assert changed.status_code == 200
    assert changed.json()["results"] == [0, 1, 0]
    assert changed.json()["viewer_votes"] == [1]

    # 单选投多个选项被拒
    bad = await client.post(
        f"/api/forum/topics/{topic_id}/poll/vote",
        json={"option_indices": [0, 2]},
        headers=headers,
    )
    assert bad.status_code == 422

    # 多选一次投两项
    multi = await client.post(
        "/api/forum/topics",
        json={
            "title": "多选测试",
            "body": "可以选多个。",
            "poll": {
                "question": "喜欢哪些栏目？",
                "options": ["前沿", "书评", "随笔"],
                "multiple": True,
            },
        },
        headers=headers,
    )
    assert multi.status_code == 201, multi.text
    multi_id = multi.json()["id"]
    both = await client.post(
        f"/api/forum/topics/{multi_id}/poll/vote",
        json={"option_indices": [0, 2]},
        headers=headers,
    )
    assert both.status_code == 200
    assert both.json()["results"] == [1, 0, 1]
    assert both.json()["viewer_votes"] == [0, 2]

    # 未登录不能投票
    anon = await client.post(
        f"/api/forum/topics/{topic_id}/poll/vote", json={"option_indices": [0]}
    )
    assert anon.status_code == 401
