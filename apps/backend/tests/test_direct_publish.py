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


async def test_web_retry_returns_one_resource_no_second_award_or_preview(
    client: AsyncClient, test_user: dict, monkeypatch
) -> None:
    from app.domain.catalog import preview_assets

    prepared = []

    async def warm(tenant_id, resource_id):
        prepared.append(resource_id)

    monkeypatch.setattr(preview_assets, "prepare_direct_preview", warm)
    headers = {
        "Authorization": f"Bearer {test_user['token']}",
        "Idempotency-Key": "228f5e72-fe8b-4745-8eb8-55f96a61c621",
    }
    first = await client.post("/api/submissions", json=_payload(), headers=headers)
    assert first.status_code == 201, first.text
    retry = await client.post("/api/submissions", json=_payload(), headers=headers)
    assert retry.status_code == 201, retry.text
    assert retry.json()["id"] == first.json()["id"]
    assert retry.json()["resource_id"] == first.json()["resource_id"]
    assert retry.json()["xp_awarded"] == 0
    assert prepared == [first.json()["resource_id"]]
    # Same key + different body is a conflict, never the old success receipt.
    changed = await client.post(
        "/api/submissions", json=_payload(body_markdown="修订正文"), headers=headers
    )
    assert changed.status_code == 409
    assert prepared == [first.json()["resource_id"]]


async def test_web_key_scoped_to_author_and_review_intent(
    client: AsyncClient, test_user: dict, admin_user: dict, monkeypatch
) -> None:
    from app.domain.catalog import preview_assets

    prepared = []

    async def warm(tenant_id, resource_id):
        prepared.append(resource_id)

    monkeypatch.setattr(preview_assets, "prepare_direct_preview", warm)
    ids = []
    for account in (test_user, admin_user):
        headers = {
            "Authorization": f"Bearer {account['token']}",
            "Idempotency-Key": "c26a25aa-606e-4b06-bb21-dafeb3636d17",
        }
        ack = await client.post("/api/gamification/rules/ack", headers=headers)
        assert ack.is_success
        body = _payload(publish_intent="review", type="paper")
        first = await client.post("/api/submissions", json=body, headers=headers)
        assert first.status_code == 201, first.text
        retry = await client.post("/api/submissions", json=body, headers=headers)
        assert retry.status_code == 201
        assert retry.json()["id"] == first.json()["id"]
        ids.append(first.json()["id"])
    assert len(set(ids)) == 2
    assert prepared == []


async def test_web_preview_generation_runs_as_a_background_task(
    client: AsyncClient, test_user: dict, monkeypatch
) -> None:
    from fastapi import BackgroundTasks

    from app.domain.catalog import preview_assets

    events = []
    original = BackgroundTasks.add_task

    def tasks(self, fn, *args, **kwargs):
        if fn is preview_assets.prepare_direct_preview:
            events.append("scheduled")
        return original(self, fn, *args, **kwargs)

    async def converter(db, resource):
        events.append("preview")
        raise OSError("optional converter unavailable")

    monkeypatch.setattr(BackgroundTasks, "add_task", tasks)
    monkeypatch.setattr(preview_assets, "ensure_resource_preview", converter)
    headers = {"Authorization": f"Bearer {test_user['token']}"}
    response = await client.post("/api/submissions", json=_payload(), headers=headers)
    assert response.status_code == 201
    assert events == ["scheduled", "preview"]
    resource = await client.get(f"/api/catalog/{response.json()['resource_id']}", headers=headers)
    assert resource.status_code == 200
