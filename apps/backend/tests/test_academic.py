"""Rubbish 学术助手：鉴权、私有隔离、CRUD、总览统计与引用格式工具。"""

from __future__ import annotations

from datetime import date, timedelta

from conftest import auth_headers, register_user
from httpx import AsyncClient

API = "/api/academic"


async def test_academic_requires_auth(client: AsyncClient) -> None:
    assert (await client.get(f"{API}/overview")).status_code == 401
    assert (await client.get(f"{API}/activities")).status_code == 401
    assert (await client.post(f"{API}/tools/citation", json={"title": "x"})).status_code == 401


async def test_academic_full_workflow_and_overview(client: AsyncClient, test_user: dict) -> None:
    headers = auth_headers(test_user)
    today = date.today().isoformat()
    tomorrow = (date.today() + timedelta(days=2)).isoformat()

    project = await client.post(
        f"{API}/projects",
        headers=headers,
        json={
            "title": "数字人文的引文网络研究",
            "field": "信息管理",
            "kind": "论文",
            "stage": "写作",
            "progress": 40,
            "due_date": tomorrow,
        },
    )
    assert project.status_code == 201, project.text
    project_id = project.json()["id"]
    assert project.json()["stage"] == "写作"

    # 三项指标全空：拒绝。
    bad = await client.post(
        f"{API}/activities",
        headers=headers,
        json={"date": today, "title": "空记录", "kind": "阅读"},
    )
    assert bad.status_code == 422

    activity = await client.post(
        f"{API}/activities",
        headers=headers,
        json={
            "date": today,
            "title": "精读引文网络综述",
            "kind": "阅读",
            "project_id": project_id,
            "minutes": 90,
            "words": 800,
            "refs": 2,
            "note": "记下三篇待追文献",
        },
    )
    assert activity.status_code == 201, activity.text
    activity_id = activity.json()["id"]

    month = today[:7]
    listed = await client.get(f"{API}/activities", headers=headers, params={"month": month})
    assert listed.status_code == 200
    body = listed.json()
    assert body["total"] == 1
    assert body["summary"] == {"minutes": 90, "words": 800, "refs": 2, "count": 1}
    assert body["items"][0]["project_id"] == project_id

    updated = await client.put(
        f"{API}/activities/{activity_id}",
        headers=headers,
        json={
            "date": today,
            "title": "精读引文网络综述（修订）",
            "kind": "阅读",
            "project_id": project_id,
            "minutes": 120,
            "words": 800,
            "refs": 3,
            "note": None,
        },
    )
    assert updated.status_code == 200
    assert updated.json()["title"].endswith("（修订）")
    assert updated.json()["minutes"] == 120

    task = await client.post(
        f"{API}/tasks",
        headers=headers,
        json={
            "title": "提交会议摘要",
            "kind": "投稿",
            "project_id": project_id,
            "due_date": tomorrow,
            "priority": "high",
            "status": "todo",
        },
    )
    assert task.status_code == 201, task.text
    task_id = task.json()["id"]

    open_tasks = await client.get(f"{API}/tasks", headers=headers, params={"status": "open"})
    assert open_tasks.status_code == 200
    assert open_tasks.json()["total"] == 1
    assert open_tasks.json()["stats"]["todo"] == 1
    assert open_tasks.json()["stats"]["overdue"] == 0

    done_task = await client.put(
        f"{API}/tasks/{task_id}",
        headers=headers,
        json={
            "title": "提交会议摘要",
            "kind": "投稿",
            "project_id": project_id,
            "due_date": tomorrow,
            "priority": "high",
            "status": "done",
            "note": "已投出",
        },
    )
    assert done_task.status_code == 200
    assert done_task.json()["status"] == "done"
    done_list = await client.get(f"{API}/tasks", headers=headers, params={"status": "done"})
    assert done_list.json()["total"] == 1
    assert done_list.json()["stats"]["done"] == 1

    reference = await client.post(
        f"{API}/references",
        headers=headers,
        json={
            "title": "Citation networks in the digital humanities",
            "authors": "Zhang San; Li Si",
            "venue": "Journal of Informetrics",
            "year": 2024,
            "doi": "https://doi.org/10.1234/abc",
            "status": "reading",
            "project_id": project_id,
            "rating": 4,
            "tags": "引文,综述",
        },
    )
    assert reference.status_code == 201, reference.text
    reference_id = reference.json()["id"]

    found = await client.get(f"{API}/references", headers=headers, params={"q": "informetrics"})
    assert found.status_code == 200
    assert found.json()["total"] == 1
    assert found.json()["stats"] == {
        "total": 1,
        "to_read": 0,
        "reading": 1,
        "read": 0,
        "cited": 0,
    }
    read_ref = await client.put(
        f"{API}/references/{reference_id}",
        headers=headers,
        json={
            "title": "Citation networks in the digital humanities",
            "authors": "Zhang San; Li Si",
            "venue": "Journal of Informetrics",
            "year": 2024,
            "doi": "10.1234/abc",
            "status": "read",
            "project_id": project_id,
            "rating": 5,
        },
    )
    assert read_ref.status_code == 200
    assert read_ref.json()["status"] == "read"

    overview_res = await client.get(f"{API}/overview", headers=headers, params={"month": month})
    assert overview_res.status_code == 200
    overview = overview_res.json()
    assert overview["totals"]["minutes"] == 120
    assert overview["monthly"]["words"] == 800
    assert len(overview["trend"]) == 6
    assert overview["trend"][-1]["month"] == month
    assert overview["trend"][-1]["minutes"] == 120
    assert overview["kinds"][0]["kind"] == "阅读"
    assert overview["kinds"][0]["share"] == 100.0
    assert overview["projects"][0]["id"] == project_id
    assert overview["tasks"] == []
    assert overview["recent"][0]["id"] == activity_id
    assert overview["library"]["read"] == 1
    assert overview["task_stats"]["done"] == 1
    assert overview["rhythm"]["week_minutes"] == 120
    assert overview["rhythm"]["streak_days"] >= 1

    # 删除项目：关联记录保留但解除归属。
    deleted = await client.delete(f"{API}/projects/{project_id}", headers=headers)
    assert deleted.status_code == 200
    after = await client.get(f"{API}/activities", headers=headers)
    assert after.json()["items"][0]["project_id"] is None
    tasks_after = await client.get(f"{API}/tasks", headers=headers)
    assert tasks_after.json()["items"][0]["project_id"] is None
    refs_after = await client.get(f"{API}/references", headers=headers)
    assert refs_after.json()["items"][0]["project_id"] is None

    assert (
        await client.delete(f"{API}/activities/{activity_id}", headers=headers)
    ).status_code == 200
    assert (await client.delete(f"{API}/tasks/{task_id}", headers=headers)).status_code == 200
    assert (
        await client.delete(f"{API}/references/{reference_id}", headers=headers)
    ).status_code == 200
    assert (
        await client.delete(f"{API}/references/{reference_id}", headers=headers)
    ).status_code == 404


async def test_academic_is_private_between_users(client: AsyncClient, test_user: dict) -> None:
    owner = auth_headers(test_user)
    other_user = await register_user(
        client, email="academic-other@example.com", username="academicother"
    )
    other = auth_headers(other_user)

    project = await client.post(f"{API}/projects", headers=owner, json={"title": "私有课题"})
    assert project.status_code == 201
    project_id = project.json()["id"]
    activity = await client.post(
        f"{API}/activities",
        headers=owner,
        json={
            "date": date.today().isoformat(),
            "title": "私有记录",
            "kind": "写作",
            "project_id": project_id,
            "words": 500,
        },
    )
    assert activity.status_code == 201
    activity_id = activity.json()["id"]

    # 另一用户什么都看不到，也不能读写或挂接到别人的项目。
    overview = await client.get(f"{API}/overview", headers=other)
    assert overview.status_code == 200
    assert overview.json()["totals"]["count"] == 0
    assert (await client.get(f"{API}/projects", headers=other)).json()["total"] == 0
    assert (await client.get(f"{API}/activities", headers=other)).json()["total"] == 0
    assert (await client.get(f"{API}/tasks", headers=other)).json()["total"] == 0
    assert (await client.get(f"{API}/references", headers=other)).json()["total"] == 0
    assert (
        await client.put(f"{API}/projects/{project_id}", headers=other, json={"title": "篡改"})
    ).status_code == 404
    assert (await client.delete(f"{API}/projects/{project_id}", headers=other)).status_code == 404
    assert (
        await client.delete(f"{API}/activities/{activity_id}", headers=other)
    ).status_code == 404
    foreign_link = await client.post(
        f"{API}/activities",
        headers=other,
        json={
            "date": date.today().isoformat(),
            "title": "挂到别人项目",
            "kind": "写作",
            "project_id": project_id,
            "words": 10,
        },
    )
    assert foreign_link.status_code == 404


async def test_academic_validation_errors(client: AsyncClient, test_user: dict) -> None:
    headers = auth_headers(test_user)
    bad_kind = await client.post(
        f"{API}/activities",
        headers=headers,
        json={"date": date.today().isoformat(), "title": "x", "kind": "摸鱼", "minutes": 10},
    )
    assert bad_kind.status_code == 422
    bad_month = await client.get(f"{API}/overview", headers=headers, params={"month": "2026-13"})
    assert bad_month.status_code == 422
    bad_url = await client.post(
        f"{API}/references",
        headers=headers,
        json={"title": "Bad link", "url": "javascript:alert(1)"},
    )
    assert bad_url.status_code == 422
    bad_stage = await client.post(
        f"{API}/projects", headers=headers, json={"title": "x", "stage": "随便"}
    )
    assert bad_stage.status_code == 422


async def test_citation_tool_formats_and_normalizes_doi(
    client: AsyncClient, test_user: dict
) -> None:
    headers = auth_headers(test_user)
    base = {
        "title": "深度阅读与学术写作",
        "authors": "张三; 李四",
        "venue": "图书情报工作",
        "year": 2024,
        "doi": "https://doi.org/10.1234/rubbish.01",
        "url": "https://example.org/paper",
    }
    gb = await client.post(
        f"{API}/tools/citation", headers=headers, json={**base, "style": "gbt7714"}
    )
    assert gb.status_code == 200
    assert gb.json()["style_label"] == "GB/T 7714-2015"
    assert gb.json()["citation"] == (
        "张三, 李四, 2024. 深度阅读与学术写作[J/OL]. 图书情报工作. DOI:10.1234/rubbish.01."
    )

    apa = await client.post(f"{API}/tools/citation", headers=headers, json={**base, "style": "apa"})
    assert apa.json()["citation"] == (
        "张三, & 李四. (2024). 深度阅读与学术写作. 图书情报工作. https://doi.org/10.1234/rubbish.01"
    )

    mla = await client.post(f"{API}/tools/citation", headers=headers, json={**base, "style": "mla"})
    assert mla.json()["citation"] == (
        "张三, and 李四. “深度阅读与学术写作”. 图书情报工作, 2024, https://doi.org/10.1234/rubbish.01."
    )

    only_url = await client.post(
        f"{API}/tools/citation",
        headers=headers,
        json={
            "style": "gbt7714",
            "title": "无作者网页资料",
            "url": "https://example.org/a",
        },
    )
    assert only_url.status_code == 200
    assert only_url.json()["citation"] == "无作者网页资料[EB/OL]. https://example.org/a."

    bad_style = await client.post(
        f"{API}/tools/citation", headers=headers, json={"style": "chicago", "title": "x"}
    )
    assert bad_style.status_code == 422
