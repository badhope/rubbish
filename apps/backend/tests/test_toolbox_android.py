from pathlib import Path

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from alembic.script import ScriptDirectory
from httpx import AsyncClient
from sqlalchemy import Connection
from sqlalchemy.ext.asyncio import AsyncSession


@pytest.mark.asyncio
async def test_official_android_downloads(
    client: AsyncClient, admin_user: dict, db_session: AsyncSession
) -> None:
    official = "https://rubbish.argjiemi.cn/assets/android/Rubbish-Android-0.3.4.apk"
    headers = {"Authorization": f"Bearer {admin_user['token']}"}
    other = await client.post(
        "/api/toolbox/admin/items",
        headers=headers,
        json={
            "slug": "ordinary-tool",
            "name": "Another tool",
            "category": "finder",
            "summary": "An ordinary entry.",
            "caveat": "Requires internet access.",
            "url": official,
        },
    )
    assert other.status_code == 201, other.text

    def seed(connection: Connection) -> None:
        scripts = ScriptDirectory(str(Path(__file__).resolve().parents[1] / "alembic"))
        with Operations.context(MigrationContext.configure(connection)):
            for revision_id in (
                "118_toolbox_android",
                "119_toolbox_client_category",
                "120_toolbox_android_031",
                "121_toolbox_android_032",
                "126_toolbox_android_033",
                "127_toolbox_android_034",
            ):
                revision = scripts.get_revision(revision_id)
                assert revision is not None
                revision.module.upgrade()

    await (await db_session.connection()).run_sync(seed)
    await db_session.commit()
    listed = (await client.get("/api/toolbox")).json()["items"]
    assert [item["slug"] for item in listed[:2]] == ["rubbish-android", "ordinary-tool"]
    assert listed[0]["category"] == "client"
    assert listed[1]["github_download_url"] is None
    detail_body = (await client.get("/api/toolbox/rubbish-android")).json()
    detail = detail_body["item"]
    assert detail_body["related"] == []
    assert listed[0]["url"] == detail["url"] == official
    # 0.3.4 的 GitHub Release 已发布；备用下载应指向真实资产，而不是拼一个 404。
    assert (
        listed[0]["github_download_url"]
        == "https://github.com/badhope/rubbish/releases/download/android-v0.3.4/Rubbish-Android-0.3.4.apk"
    )
    assert detail["github_download_url"] == listed[0]["github_download_url"]
    assert any(
        c["key"] == "client" and c["count"] == 1
        for c in (await client.get("/api/toolbox")).json()["categories"]
    )
    for word in ("Android", "安卓", "APK"):
        result = await client.get("/api/toolbox", params={"category": "client", "q": word})
        assert [item["id"] for item in result.json()["items"]] == [detail["id"]]

    # Archived packages must not regain a public GitHub link from an old toolbox record.
    for archived in ("0.2.0", "0.3.0"):
        changed = await client.patch(
            f"/api/toolbox/admin/items/{detail['id']}",
            headers=headers,
            json={"url": official.replace("0.3.4", archived)},
        )
        assert changed.status_code == 200, changed.text
        retired = (await client.get("/api/toolbox/rubbish-android")).json()["item"]
        assert retired["github_download_url"] is None

    updated = await client.patch(
        f"/api/toolbox/admin/items/{detail['id']}",
        headers=headers,
        json={"url": official.replace("0.3.4", "0.4.0")},
    )
    assert updated.status_code == 200, updated.text
    await (await db_session.connection()).run_sync(seed)
    await db_session.commit()
    item = (await client.get("/api/toolbox/rubbish-android")).json()["item"]
    assert item["id"] == detail["id"]
    assert item["github_download_url"] is None
