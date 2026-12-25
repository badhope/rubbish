"""自由创作轨直发：一个事务内完成投稿记录、正文快照与作品物化。"""

from httpx import AsyncClient


def _payload(**overrides: object) -> dict[str, object]:
    data: dict[str, object] = {
        "title": "我的第一篇文章",
        "type": "tutorial",
        "publish_intent": "direct",
        "body_markdown": "# 开头\n\n这是一篇直接发布的自由创作正文，用来验证不会先公开成空壳。",
        "authors": ["testuser"],
        "year": 2026,
        "discipline": "computer-science",
        "abstract": "一篇用于验证直接发布链路的小文章。",
        "preview": "一篇用于验证直接发布链路的小文章。",
        "tags": ["随笔"],
        "keywords": ["直接发布"],
    }
    data.update(overrides)
    return data


async def test_direct_publish_essay_materializes_public_resource(
    client: AsyncClient, test_user: dict[str, str | int | bool]
) -> None:
    headers = {"Authorization": f"Bearer {test_user['token']}"}
    response = await client.post(
        "/api/submissions",
        json=_payload(),
        headers=headers,
    )
    assert response.status_code == 201, response.text
    created = response.json()
    assert created["status"] == "accepted"
    assert created["resource_id"], "直发必须在同一请求内物化公开作品"

    resource = await client.get(f"/api/catalog/{created['resource_id']}")
    assert resource.status_code == 200, resource.text
    body = resource.json()
    assert body["title"] == "我的第一篇文章"
    assert body["discipline"] == "computer-science"

    markdown = await client.get(
        f"/api/submissions/{created['id']}/markdown",
        headers=headers,
    )
    assert markdown.status_code == 200
    assert "直接发布的自由创作正文" in markdown.json()["content"]


async def test_direct_publish_rejects_paper_track(
    client: AsyncClient, test_user: dict[str, str | int | bool]
) -> None:
    headers = {"Authorization": f"Bearer {test_user['token']}"}
    response = await client.post(
        "/api/submissions",
        json=_payload(type="paper", title="应走评审的研究长文"),
        headers=headers,
    )
    assert response.status_code == 422
    detail = response.json()["detail"]
    assert detail["code"] == "review_required"

    listed = await client.get("/api/submissions/me", headers=headers)
    assert listed.status_code == 200
    assert listed.json()["data"] == []


async def test_submission_create_and_update_persist_clc_code(
    client: AsyncClient, test_user: dict[str, str | int | bool]
) -> None:
    headers = {"Authorization": f"Bearer {test_user['token']}"}
    payload = _payload(
        type="paper",
        publish_intent="review",
        clc_code="tp3",
        title="带中图分类号的研究长文",
    )
    response = await client.post("/api/submissions", json=payload, headers=headers)
    assert response.status_code == 201, response.text
    created = response.json()
    assert created["clc_code"] == "TP3"

    patched = await client.patch(
        f"/api/submissions/{created['id']}",
        json={"clc_code": "f8"},
        headers=headers,
    )
    assert patched.status_code == 200, patched.text
    assert patched.json()["clc_code"] == "F8"

    cleared = await client.patch(
        f"/api/submissions/{created['id']}",
        json={"clc_code": ""},
        headers=headers,
    )
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["clc_code"] is None
