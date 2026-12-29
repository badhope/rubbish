from pathlib import Path

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from alembic.script import ScriptDirectory
from httpx import AsyncClient
from sqlalchemy import Connection
from sqlalchemy.ext.asyncio import AsyncSession


@pytest.mark.asyncio
async def test_mcp_toolbox_entry_sits_with_official_clients(
    client: AsyncClient, admin_user: dict, db_session: AsyncSession
) -> None:
    def seed(connection: Connection) -> None:
        scripts = ScriptDirectory(str(Path(__file__).resolve().parents[1] / "alembic"))
        with Operations.context(MigrationContext.configure(connection)):
            for rev in (
                "118_toolbox_android",
                "119_toolbox_client_category",
                "123_toolbox_windows",
                "132_toolbox_mcp",
                "166_si6_brand_cleanup",
            ):
                item = scripts.get_revision(rev)
                assert item is not None
                item.module.upgrade()

    await (await db_session.connection()).run_sync(seed)
    await db_session.commit()

    listing = (await client.get("/api/toolbox", params={"category": "client"})).json()
    assert [item["slug"] for item in listing["items"]] == [
        "rubbish-android",
        "rubbish-windows",
        "rubbish-mcp",
    ]
    item = (await client.get("/api/toolbox/rubbish-mcp")).json()["item"]
    assert item["url"] == "https://rubbish.argjiemi.cn/assets/mcp/si6-mcp.py"
    assert "MCP" in item["tags"]
    assert "Token" in item["summary"] or "Token" in item["caveat"]
