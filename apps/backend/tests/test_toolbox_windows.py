from pathlib import Path

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from alembic.script import ScriptDirectory
from httpx import AsyncClient
from sqlalchemy import Connection
from sqlalchemy.ext.asyncio import AsyncSession


@pytest.mark.asyncio
async def test_windows_toolbox_migration_and_mirror(
    client: AsyncClient, admin_user: dict, db_session: AsyncSession
) -> None:
    def seed(connection: Connection) -> None:
        scripts = ScriptDirectory(str(Path(__file__).resolve().parents[1] / "alembic"))
        with Operations.context(MigrationContext.configure(connection)):
            for rev in (
                "118_toolbox_android",
                "119_toolbox_client_category",
                "123_toolbox_windows",
                "125_windows_setup",
            ):
                item = scripts.get_revision(rev)
                assert item is not None
                item.module.upgrade()

    await (await db_session.connection()).run_sync(seed)
    await db_session.commit()
    listing = (await client.get("/api/toolbox", params={"category": "client"})).json()
    assert [item["slug"] for item in listing["items"]] == ["rubbish-android", "rubbish-windows"]
    item = (await client.get("/api/toolbox/rubbish-windows")).json()["item"]
    assert item["url"] == "https://rubbish.argjiemi.cn/assets/windows/0.1.1/set.exe"
    assert item["github_download_url"] == (
        "https://github.com/badhope/si6/releases/download/windows-v0.1.1/set.exe"
    )
    assert "19041" in item["caveat"]
    for keyword in ("Windows", "电脑版", "set.exe"):
        hits = (await client.get("/api/toolbox", params={"q": keyword})).json()["items"]
        assert [hit["id"] for hit in hits] == [item["id"]]
    changed = await client.patch(
        f"/api/toolbox/admin/items/{item['id']}",
        headers={"Authorization": f"Bearer {admin_user['token']}"},
        json={"url": "https://example.com/manual", "name": "桌面下载"},
    )
    assert changed.status_code == 200
    await (await db_session.connection()).run_sync(seed)
    await db_session.commit()
    preserved = (await client.get("/api/toolbox/rubbish-windows")).json()["item"]
    assert preserved["name"] == "桌面下载" and preserved["github_download_url"] is None
