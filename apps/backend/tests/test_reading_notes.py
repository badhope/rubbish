"""M1 私有阅读笔记：登录可写、按作品聚合、编辑/删除、导出 Markdown。"""

from __future__ import annotations

from conftest import auth_headers
from httpx import AsyncClient

from app.domain.reader.models import ReadingNote

_RESOURCE = {
    "type": "paper",
    "title": "Notes Test Paper",
    "authors": ["Alice Author"],
    "year": 2024,
    "venue": "Journal of Testing",
    "discipline": "computer-science",
    "subdiscipline": "machine-learning",
    "tags": ["test"],
    "abstract": "Test abstract.",
    "preview": "Test preview.",
    "doi": "10.1234/notes.1",
}


def test_reading_note_indexes_match_migration_173() -> None:
    indexes = {index.name: tuple(index.columns.keys()) for index in ReadingNote.__table__.indexes}
    assert indexes["ix_reading_notes_tenant_resource"] == ("tenant_id", "resource_id")
    assert ("tenant_id",) not in indexes.values()


async def test_notes_require_auth(client: AsyncClient) -> None:
    assert (await client.get("/api/reader/notes")).status_code == 401
    assert (
        await client.post("/api/reader/notes", json={"resource_id": 1, "note": "x"})
    ).status_code == 401


async def test_reading_notes_crud_and_export(
    client: AsyncClient, admin_user: dict, test_user: dict
) -> None:
    r = await client.post(
        "/api/catalog",
        json=_RESOURCE,
        headers={"Authorization": f"Bearer {admin_user['token']}"},
    )
    r.raise_for_status()
    rid = r.json()["id"]
    h = auth_headers(test_user)

    created = await client.post(
        "/api/reader/notes",
        json={
            "resource_id": rid,
            "quote": "被窝里温度 T_body 约为 33–35 °C",
            "note": "这里可以对照手算",
        },
        headers=h,
    )
    assert created.status_code == 201
    note = created.json()
    assert note["resource_id"] == rid and note["quote"].startswith("被窝里温度")
    nid = note["id"]

    listed = await client.get(f"/api/reader/notes?resource_id={rid}", headers=h)
    assert listed.status_code == 200 and [n["id"] for n in listed.json()] == [nid]

    patched = await client.patch(
        f"/api/reader/notes/{nid}", json={"note": "改过的私人笔记"}, headers=h
    )
    assert patched.status_code == 200 and patched.json()["note"] == "改过的私人笔记"

    exported = await client.get(f"/api/reader/notes/export?resource_id={rid}", headers=h)
    assert exported.status_code == 200
    assert "# 我的阅读笔记" in exported.text
    assert "> 被窝里温度" in exported.text and "改过的私人笔记" in exported.text

    deleted = await client.delete(f"/api/reader/notes/{nid}", headers=h)
    assert deleted.status_code == 204
    after = await client.get(f"/api/reader/notes?resource_id={rid}", headers=h)
    assert after.status_code == 200 and after.json() == []
    empty_export = await client.get(f"/api/reader/notes/export?resource_id={rid}", headers=h)
    assert "还没有笔记" in empty_export.text


async def test_create_note_for_missing_resource(client: AsyncClient, test_user: dict) -> None:
    r = await client.post(
        "/api/reader/notes",
        json={"resource_id": 999999, "note": "x"},
        headers=auth_headers(test_user),
    )
    assert r.status_code == 404
