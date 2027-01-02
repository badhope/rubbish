"""Run the native C# acceptance client against an isolated instance of the site's backend."""

import asyncio
import os
import secrets
import shutil
import socket
import subprocess
from contextlib import asynccontextmanager
from pathlib import Path

import conftest
import pyotp
import pytest
import pytest_asyncio
import uvicorn
from sqlalchemy.engine import URL
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.api import auth as auth_api
from app.core import db as db_module
from app.core.config import settings
from app.main import app
from app.models import Base

CHECKS_PROJECT = Path(__file__).resolve().parents[1] / "Rubbish.Checks"


@asynccontextmanager
async def loopback_site():
    server = uvicorn.Server(
        uvicorn.Config(app, lifespan="off", access_log=False, log_level="error")
    )
    with socket.socket() as bound:
        bound.bind(("127.0.0.1", 0))
        bound.listen()
        task = asyncio.create_task(server.serve(sockets=[bound]))
        try:
            for _ in range(150):
                if server.started:
                    break
                await asyncio.sleep(0.05)
            assert server.started
            yield f"http://127.0.0.1:{bound.getsockname()[1]}/api/"
        finally:
            server.should_exit = True
            await task


@pytest.fixture
def mail_code(monkeypatch):
    code = f"0{secrets.randbelow(100_000):05d}"
    monkeypatch.setattr(settings, "email_backend", "smtp")
    monkeypatch.setattr(auth_api, "generate_code", lambda: code)
    return code


@pytest_asyncio.fixture
async def desktop_db(tmp_path, monkeypatch):
    # A loopback HTTP response can arrive while Word rendering still uses its
    # own session. A single shared SQLite connection lets that session's close
    # roll back another request. Give concurrent transactions separate handles.
    url = URL.create("sqlite+aiosqlite", database=str(tmp_path / "windows-site.sqlite"))
    engine = create_async_engine(url)
    try:
        async with engine.begin() as conn:
            await conn.exec_driver_sql("PRAGMA journal_mode=WAL")
            await conn.run_sync(Base.metadata.create_all)
        sessions = async_sessionmaker(engine, expire_on_commit=False)
        monkeypatch.setattr(conftest, "test_async_session_factory", sessions)
        monkeypatch.setattr(db_module, "engine", engine)
        monkeypatch.setattr(db_module, "async_session_factory", sessions)
        yield engine
    finally:
        await engine.dispose()


@pytest.mark.asyncio
@pytest.mark.parametrize("two_factor", [False, True])
async def test_windows_client_with_site(
    desktop_db, client, admin_user, db_session, fake_email_sender, mail_code, two_factor
):
    assert db_session.bind is desktop_db
    auth = {"Authorization": "Bearer " + admin_user["token"]}
    password = secrets.token_urlsafe(30)
    backup_code = ""
    for role in ("author", "reviewer", "editor"):
        account = await conftest.register_user(
            client,
            email=f"desktop-{role}@example.com",
            username="desktop_" + role,
            password=password,
        )
        if role == "author" and two_factor:
            headers = {"Authorization": "Bearer " + account["token"]}
            setup = await client.post("/api/auth/2fa/setup", headers=headers)
            setup.raise_for_status()
            enrollment = setup.json()
            backup_code = enrollment["backup_codes"][0]
            response = await client.post(
                "/api/auth/2fa/verify-setup",
                headers=headers,
                json={"code": pyotp.TOTP(enrollment["secret"]).now()},
            )
            response.raise_for_status()
        if role != "author":
            grant = await client.post(
                f"/api/admin/users/{account['user_id']}/roles",
                headers=auth,
                json={"role": "section_editor" if role == "editor" else "reviewer"},
            )
            grant.raise_for_status()
    (
        await client.patch(
            "/api/admin/settings/review-mode",
            headers=auth,
            json={"review_mode": "double_blind"},
        )
    ).raise_for_status()
    (
        await client.post(
            "/api/catalog",
            headers=auth,
            json={
                "type": "paper",
                "title": "桌面端观测样本",
                "authors": ["测试"],
                "year": 2026,
                "discipline": "地理",
                "abstract": "观测结果摘要。",
                "preview": "已公开的测站记录。",
                "venue": "测站报告",
                "publication_status": "published",
            },
        )
    ).raise_for_status()
    dotnet = shutil.which("dotnet")
    assert dotnet
    async with loopback_site() as root:
        result = await asyncio.to_thread(
            subprocess.run,
            [dotnet, "run", "--no-build", "--project", str(CHECKS_PROJECT), "--", root],
            env={
                **os.environ,
                "RUBBISH_DESKTOP_FIXTURE_PASSWORD": password,
                "RUBBISH_DESKTOP_FIXTURE_CODE": mail_code,
                "RUBBISH_DESKTOP_FIXTURE_FACTOR": backup_code,
            },
            capture_output=True,
            encoding="utf-8",
            errors="replace",
            timeout=120,
        )
        assert result.returncode == 0, result.stdout + result.stderr
        messages = [
            msg
            for msg in fake_email_sender.outbox
            if msg["to"] == "desktop-author@example.com" and mail_code in msg["body"]
        ]
        assert len(messages) == 1
        print(result.stdout.strip())


@pytest.mark.skipif(
    not os.environ.get("RUBBISH_GUI_EXE"),
    reason="requires a Windows desktop and a Debug WinUI build",
)
@pytest.mark.asyncio
async def test_native_email_window(client, db_session, fake_email_sender, mail_code):
    assert db_session.bind.url.database == ":memory:"
    email = "desktop-window@example.com"
    account = await conftest.register_user(
        client,
        email=email,
        username="desktop_window",
        password=secrets.token_urlsafe(30),
    )
    headers = {"Authorization": "Bearer " + account["token"]}
    setup = await client.post("/api/auth/2fa/setup", headers=headers)
    setup.raise_for_status()
    enrollment = setup.json()
    confirm = await client.post(
        "/api/auth/2fa/verify-setup",
        headers=headers,
        json={"code": pyotp.TOTP(enrollment["secret"]).now()},
    )
    confirm.raise_for_status()
    async with loopback_site() as root:
        script = Path(__file__).with_name("email_login_ui.ps1")
        result = await asyncio.to_thread(
            subprocess.run,
            ["pwsh", "-NoProfile", "-File", str(script)],
            env={
                **os.environ,
                "RUBBISH_WINDOWS_TEST_API": root,
                "RUBBISH_DESKTOP_FIXTURE_EMAIL": email,
                "RUBBISH_DESKTOP_FIXTURE_CODE": mail_code,
                "RUBBISH_DESKTOP_FIXTURE_FACTOR": enrollment["backup_codes"][0],
            },
            capture_output=True,
            encoding="utf-8",
            errors="replace",
            timeout=150,
        )
        assert result.returncode == 0, result.stdout + result.stderr
        assert (
            sum(msg["to"] == email and mail_code in msg["body"] for msg in fake_email_sender.outbox)
            == 1
        )
        print(result.stdout.strip())
