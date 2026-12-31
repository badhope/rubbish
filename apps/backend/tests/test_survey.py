"""F3 多题问卷：跳题、匿名开关、结果聚合与导出、与投票互斥。"""

from __future__ import annotations

from conftest import auth_headers
from httpx import AsyncClient

_SURVEY = {
    "anonymous": True,
    "questions": [
        {
            "id": "q1",
            "question": "你读过哪些栏目？",
            "options": ["Advances", "Rubbish", "Perspectives"],
            "multiple": True,
        },
        {
            "id": "q2",
            "question": "最喜欢 Advances 的哪类文章？",
            "options": ["论文解读", "方法教程"],
            "show_if": {"question_id": "q1", "option_index": 0},
        },
    ],
}


async def test_survey_vote_skip_logic_anonymous_and_export(
    client: AsyncClient, test_user: dict, admin_user: dict
) -> None:
    created = await client.post(
        "/api/forum/topics",
        json={"title": "读者问卷验收", "body": "请花一分钟填写这份问卷。", "survey": _SURVEY},
        headers=auth_headers(test_user),
    )
    assert created.status_code == 201, created.text
    topic_id = created.json()["id"]
    assert created.json()["survey"]["questions"][0]["question"]

    # 跳过的题目不能作答
    bad = await client.post(
        f"/api/forum/topics/{topic_id}/survey/vote",
        json={"answers": {"q1": [1], "q2": [0]}},
    )
    assert bad.status_code == 422
    # 未回答可见题
    missing = await client.post(
        f"/api/forum/topics/{topic_id}/survey/vote", json={"answers": {"q1": [0]}}
    )
    assert missing.status_code == 422

    # 匿名作答：没选 Advances，因此 q2 跳过
    voted = await client.post(
        f"/api/forum/topics/{topic_id}/survey/vote", json={"answers": {"q1": [1]}}
    )
    assert voted.status_code == 200, voted.text
    data = voted.json()
    assert data["total_respondents"] == 1
    assert data["questions"][1]["show_if"] == {"question_id": "q1", "option_index": 0}
    assert data["questions"][0]["counts"] == [0, 1, 0]

    # 另一个登录用户选了 Advances 并回答 q2
    voted2 = await client.post(
        f"/api/forum/topics/{topic_id}/survey/vote",
        json={"answers": {"q1": [0, 2], "q2": [0]}},
        headers=auth_headers(admin_user),
    )
    assert voted2.status_code == 200
    assert voted2.json()["total_respondents"] == 2
    assert voted2.json()["questions"][1]["counts"] == [1, 0]

    detail = await client.get(f"/api/forum/topics/{topic_id}")
    survey = detail.json()["survey"]
    assert survey["total_respondents"] == 2
    assert survey["questions"][0]["counts"] == [1, 1, 1]

    export = await client.get(
        f"/api/forum/topics/{topic_id}/survey/export", headers=auth_headers(test_user)
    )
    assert export.status_code == 200
    assert "text/csv" in export.headers["content-type"]
    assert "题目编号,题目,选项,票数" in export.text
    assert "最喜欢 Advances" in export.text


async def test_survey_login_required_and_poll_conflict(
    client: AsyncClient, test_user: dict
) -> None:
    survey = {**_SURVEY, "anonymous": False}
    created = await client.post(
        "/api/forum/topics",
        json={"title": "登录问卷验收", "body": "需要登录作答。", "survey": survey},
        headers=auth_headers(test_user),
    )
    assert created.status_code == 201, created.text
    topic_id = created.json()["id"]
    denied = await client.post(
        f"/api/forum/topics/{topic_id}/survey/vote", json={"answers": {"q1": [1]}}
    )
    assert denied.status_code == 401

    conflict = await client.post(
        "/api/forum/topics",
        json={
            "title": "投票和问卷不能同帖",
            "body": "两者互斥。",
            "poll": {"question": "你支持吗？", "options": ["支持", "反对"]},
            "survey": survey,
        },
        headers=auth_headers(test_user),
    )
    assert conflict.status_code == 422

    bad_ref = await client.post(
        "/api/forum/topics",
        json={
            "title": "错误跳题条件",
            "body": "引用不存在的题。",
            "survey": {
                "questions": [
                    {"id": "q1", "question": "题目一", "options": ["A", "B"]},
                    {
                        "id": "q2",
                        "question": "题目二",
                        "options": ["C", "D"],
                        "show_if": {"question_id": "q1", "option_index": 5},
                    },
                ]
            },
        },
        headers=auth_headers(test_user),
    )
    assert bad_ref.status_code == 422
