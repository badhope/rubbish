"""M3 阅读小组：建组、加入、绑定作品/更新进度、组内讨论聚合。"""

from __future__ import annotations

from conftest import auth_headers
from httpx import AsyncClient
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncSession

_RESOURCE = {
    "type": "paper",
    "title": "Group Reading Paper",
    "authors": ["Alice Author"],
    "year": 2024,
    "venue": "Journal of Testing",
    "discipline": "computer-science",
    "subdiscipline": "machine-learning",
    "tags": ["test"],
    "abstract": "Test abstract.",
    "preview": "Test preview.",
    "doi": "10.1234/groups.1",
}


async def test_groups_require_auth(client: AsyncClient) -> None:
    assert (await client.post("/api/reader/reading-groups", json={"name": "x"})).status_code == 401


async def test_group_create_join_work_progress_posts(
    client: AsyncClient, admin_user: dict, test_user: dict
) -> None:
    r = await client.post(
        "/api/catalog", json=_RESOURCE, headers={"Authorization": f"Bearer {admin_user['token']}"}
    )
    r.raise_for_status()
    rid = r.json()["id"]
    h = auth_headers(test_user)

    created = await client.post(
        "/api/reader/reading-groups",
        json={"name": "周末共读", "description": "每周读一篇", "visibility": "public"},
        headers=h,
    )
    assert created.status_code == 201
    g = created.json()
    gid = g["id"]
    assert g["is_member"] is True and g["member_count"] == 1

    joined = await client.post(
        f"/api/reader/reading-groups/{gid}/join", headers=auth_headers(admin_user)
    )
    assert joined.status_code == 200 and joined.json()["member_count"] == 2

    added = await client.post(
        f"/api/reader/reading-groups/{gid}/works", json={"resource_id": rid}, headers=h
    )
    assert added.status_code == 201
    wid = added.json()["id"]
    assert added.json()["resource_title"] == "Group Reading Paper"

    patched = await client.patch(
        f"/api/reader/reading-groups/{gid}/works/{wid}", json={"progress_percent": 65}, headers=h
    )
    assert patched.status_code == 200 and patched.json()["progress_percent"] == 65

    posted = await client.post(
        f"/api/reader/reading-groups/{gid}/posts",
        json={"body": "读到第 2 节了，欢迎一起讨论"},
        headers=h,
    )
    assert posted.status_code == 201
    assert posted.json()["username"]

    detail = await client.get(f"/api/reader/reading-groups/{gid}", headers=h)
    assert detail.status_code == 200
    body = detail.json()
    assert body["member_count"] == 2 and len(body["works"]) == 1
    assert body["works"][0]["progress_percent"] == 65
    assert body["posts"][0]["body"].startswith("读到第 2 节")

    listed = await client.get("/api/reader/reading-groups")
    assert listed.status_code == 200
    item = next(row for row in listed.json() if row["id"] == gid)
    assert item["member_count"] == 2 and item["work_count"] == 1
    assert not item["is_member"] and item["owner_name"] == g["owner_name"]
    signed_in = await client.get("/api/reader/reading-groups", headers=auth_headers(admin_user))
    assert next(row for row in signed_in.json() if row["id"] == gid)["is_member"]

    url = f"/api/reader/reading-groups/{gid}"
    assert (await client.delete(url, headers=auth_headers(admin_user))).status_code == 403
    assert (await client.delete(url, headers=h)).status_code == 204
    assert (await client.get(url, headers=h)).status_code == 404


async def test_private_group_hidden_from_outsider(
    client: AsyncClient, admin_user: dict, test_user: dict
) -> None:
    created = await client.post(
        "/api/reader/reading-groups",
        json={"name": "私密小组", "visibility": "private"},
        headers=auth_headers(test_user),
    )
    assert created.status_code == 201
    gid = created.json()["id"]
    outsider = await client.get(
        f"/api/reader/reading-groups/{gid}", headers=auth_headers(admin_user)
    )
    assert outsider.status_code == 403
    anon = await client.get(f"/api/reader/reading-groups/{gid}")
    assert anon.status_code == 403
    public_list = await client.get("/api/reader/reading-groups")
    assert all(item["id"] != gid for item in public_list.json())

    mine = "/api/reader/reading-groups?mine=true"
    assert (await client.get(mine)).status_code == 401
    private = await client.get(mine, headers=auth_headers(test_user))
    assert any(item["id"] == gid and item["is_member"] for item in private.json())
    others = await client.get(mine, headers=auth_headers(admin_user))
    assert all(item["id"] != gid for item in others.json())


async def test_group_list_has_constant_query_count(
    client: AsyncClient, test_user: dict, db_session: AsyncSession
) -> None:
    url = "/api/reader/reading-groups"
    headers = auth_headers(test_user)
    for i in range(5):
        created = await client.post(url, json={"name": f"共读 {i}"}, headers=headers)
        assert created.status_code == 201
    reads: list[str] = []

    def count_groups(_conn, _cursor, statement, *_args):
        if statement.lstrip().upper().startswith("SELECT") and "reading_group" in statement:
            reads.append(statement)

    engine = db_session.get_bind()
    event.listen(engine, "before_cursor_execute", count_groups)
    try:
        result = await client.get(url, headers=headers)
    finally:
        event.remove(engine, "before_cursor_execute", count_groups)
    assert result.status_code == 200
    rows = result.json()
    assert len(rows) == 5 and all(item["is_member"] for item in rows)
    assert all(item["member_count"] == 1 and item["work_count"] == 0 for item in rows)
    assert len(reads) == 1
