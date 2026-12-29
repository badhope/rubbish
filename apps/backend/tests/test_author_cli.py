"""Run the released zipapp against the real HTTP routes and a disposable database."""

import asyncio
import hashlib
import json
import os
import socket
import subprocess
import sys
from datetime import timedelta
from pathlib import Path

import pymupdf
import pytest
import uvicorn
from docx import Document
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.time import utcnow
from app.domain.catalog.models import Issue
from app.domain.forum.moderation_service import invalidate_policy, load_settings_row
from app.domain.submission._helpers import _materialize_resource_from_submission
from app.domain.submission.models import Submission, SubmissionVersion
from app.main import app

CLI = Path(__file__).resolve().parents[3] / "tools" / "si6-cli"


@pytest.mark.asyncio
async def test_packaged_author_workflows(
    client: AsyncClient, db_session: AsyncSession, test_user: dict, admin_user: dict, tmp_path: Path
) -> None:
    def build() -> Path:
        subprocess.run(
            [sys.executable, str(CLI / "build.py"), str(tmp_path)], check=True, capture_output=True
        )
        return next(tmp_path.glob("*.pyz"))

    package = await asyncio.to_thread(build)
    scopes = ["profile:read", "submission:write", "forum:write"]

    async def token(user, wanted):
        response = await client.post(
            "/api/ai/tokens",
            headers={"Authorization": "Bearer " + user["token"]},
            json={"name": "author integration", "scopes": wanted},
        )
        response.raise_for_status()
        return response.json()["token"]

    owner = await token(test_user, scopes)
    other = await token(admin_user, scopes)
    limited = await token(test_user, ["submission:read"])
    server = uvicorn.Server(
        uvicorn.Config(app, lifespan="off", log_level="error", access_log=False)
    )
    body = "我们沿着同一条街记录图书馆开放前后的声音，将现场观察与笔记逐条核对，再把差异留给下一次观察。"
    manuscript = tmp_path / "稿件.md"
    manuscript.write_text(body, encoding="utf-8")
    original = tmp_path / "随笔原稿.docx"
    document = Document()
    document.add_paragraph(body)
    document.save(original)
    pdf = tmp_path / "book.pdf"
    with pymupdf.open() as book:
        book.new_page().insert_text(
            (60, 80),
            "A field guide to listening in public spaces. Notes from two observation points.",
        )
        book.save(pdf)
    meta = tmp_path / "work.json"

    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        sock.listen()
        origin = f"http://127.0.0.1:{sock.getsockname()[1]}"
        run = asyncio.create_task(server.serve(sockets=[sock]))

        async def invoke(*args, secret=owner, code=0):
            proc = await asyncio.to_thread(
                subprocess.run,
                [sys.executable, str(package), *map(str, args)],
                env={
                    **os.environ,
                    "RUBBISH_API_TOKEN": secret,
                    "RUBBISH_BASE_URL": origin,
                    "NO_PROXY": "127.0.0.1",
                },
                capture_output=True,
                timeout=30,
            )
            assert proc.returncode == code, (proc.stdout, proc.stderr)
            assert secret.encode() not in proc.stdout + proc.stderr
            out = json.loads(proc.stdout if not code else proc.stderr)
            assert out["ok"] == (code == 0)
            return out["error"] if code else out["data"]

        try:
            for _ in range(200):
                if server.started:
                    break
                await asyncio.sleep(0.025)
            assert server.started
            assert (await invoke("whoami"))["user"]["id"] == test_user["user_id"]
            rules = await invoke("rules")
            assert (await invoke("ack-rules", rules["version"], "--confirm"))["acknowledged"]
            ids = {}
            for kind, expected in (
                ("research", ("paper", "serious")),
                ("absurd", ("paper", "absurd")),
                ("free", ("essay", "serious")),
                ("book", ("paper", "serious")),
                ("dataset", ("paper", "serious")),
            ):
                fields = {
                    "kind": kind,
                    "title": "田野笔记 " + kind,
                    "authors": ["测试作者"],
                    "year": 2026,
                    "discipline": "社会学",
                }
                if kind != "free":
                    fields["abstract"] = body
                if kind == "absurd":
                    fields["title"] = "虚构创作：" + fields["title"]
                media = ["--body", manuscript]
                if kind == "dataset":
                    fields["external_url"] = "https://example.org/dataset"
                    media = []
                if kind == "free":
                    media = ["--file", original]
                if kind == "book":
                    media = ["--file", pdf, "--body", manuscript]
                meta.write_text(json.dumps(fields, ensure_ascii=False), encoding="utf-8")
                assert (await invoke("check", meta, *media))["ok"]
                created = await invoke("submit", meta, *media, "--confirm")
                replay = await invoke("submit", meta, *media, "--confirm")
                assert created["id"] == replay["id"] and replay["replayed"]
                assert (created["content_track"], created["track"]) == expected
                assert created["status"] == "pending"
                ids[kind] = created["id"]
            shown = await invoke("show", ids["free"], "--body")
            assert (
                shown["is_public"] is False
                and body in shown["body_markdown"]
                and body in shown["abstract"]
            )
            version = await db_session.scalar(
                select(SubmissionVersion).where(SubmissionVersion.submission_id == ids["free"])
            )
            assert (
                version
                and version.file_path
                and version.file_sha256 == hashlib.sha256(original.read_bytes()).hexdigest()
            )
            assert body in version.body
            # A pre-CLI free-writing submission may have no track yet.
            free = await db_session.get(Submission, ids["free"])
            free.content_track = None
            record = await _materialize_resource_from_submission(
                db_session, free, publication_status="draft"
            )
            free.status, free.resource_id = "accepted", record.id
            await db_session.commit()
            assert (record.content_track, record.content_category) == ("essay", "fun")
            assert (await invoke("show", free.id))["is_public"] is False
            record.publication_status, record.publish_at = "published", utcnow() + timedelta(days=2)
            await db_session.commit()
            assert (await invoke("show", free.id))["is_public"] is False
            record.publish_at = None
            issue = await db_session.get(Issue, record.issue_id)
            assert issue is not None
            issue.status = "draft"
            await db_session.commit()
            assert (await invoke("show", free.id))["is_public"] is False
            issue.status, issue.publish_at = "live", None
            await db_session.commit()
            assert (await invoke("show", free.id))["is_public"] is True
            assert (
                await invoke(
                    "list", "--status", "pending", "--limit", "2", "--before", ids["dataset"]
                )
            )["data"][0]["id"] == ids["book"]
            sid = ids["absurd"]
            patch = tmp_path / "edit.json"
            patch.write_text(json.dumps({"title": "虚构创作：修订后的观察"}), encoding="utf-8")
            assert (await invoke("edit", sid, patch, "--expect-version", "2", "--confirm", code=4))[
                "status"
            ] == 409
            assert (await invoke("edit", sid, patch, "--expect-version", "1", "--confirm"))[
                "track"
            ] == "absurd"
            await invoke("save-body", sid, manuscript, "--confirm")
            await invoke("timeline", sid)
            await invoke("reviews", sid)
            assert (await invoke("show", sid, secret=other, code=4))["status"] == 404
            assert (
                await invoke(
                    "withdraw",
                    sid,
                    "--reason",
                    "作者决定整理后再提交",
                    "--confirm",
                    secret=limited,
                    code=3,
                )
            )["code"] == "missing_scope"
            assert (await invoke("withdraw", sid, "--reason", "作者决定整理后再提交", "--confirm"))[
                "status"
            ] == "withdrawn"
            assert (await invoke("edit", sid, patch, "--confirm", code=4))["status"] == 400

            row = await db_session.get(Submission, ids["research"])
            row.status = "rework_requested"
            await db_session.commit()
            assert (
                await invoke(
                    "resubmit",
                    row.id,
                    "--file",
                    original,
                    "--expect-version",
                    "2",
                    "--confirm",
                    code=4,
                )
            )["status"] == 409
            revised = await invoke(
                "resubmit",
                row.id,
                "--file",
                original,
                "--expect-version",
                "1",
                "--note",
                "补交访谈原件",
                "--confirm",
            )
            assert revised["latest_version"] == 2
            for kind in ("discussion", "question"):
                policy = await load_settings_row(db_session, row.tenant_id)
                policy.auto_publish_enabled = kind == "discussion"
                await db_session.commit()
                invalidate_policy(row.tenant_id)
                args = (
                    "topic",
                    "publish",
                    kind,
                    "--title",
                    "请教关于田野观察的方法" + kind,
                    "--body",
                    manuscript,
                    "--confirm",
                )
                created = await invoke(*args)
                tid = created["id"]
                assert created["author"]["id"] == test_user["user_id"] and created["kind"] == kind
                assert created["moderation_status"] == (
                    "published" if kind == "discussion" else "manual_review"
                )
                assert (await invoke(*args))["replayed"]
                assert (await invoke("topic", "show", tid))["id"] == tid
                assert (await invoke("topic", "list"))["data"][0]["id"] == tid
                assert (
                    await invoke("topic", "edit", tid, "--title", "补充现场观察说明", "--confirm")
                )["title"] == "补充现场观察说明"
                assert (await invoke("topic", "delete", tid, "--confirm", secret=other, code=4))[
                    "status"
                ] == 404
                assert (await invoke("topic", "delete", tid, "--confirm"))["deleted"]
                assert (await invoke(*args, code=4))["status"] == 409
            await invoke("topic", "list", secret=limited, code=3)
        finally:
            server.should_exit = True
            await run


@pytest.mark.asyncio
async def test_rejected_original_cannot_leave_a_submission(
    client: AsyncClient, db_session: AsyncSession, test_user: dict, monkeypatch
) -> None:
    from app.core.antivirus import ScanResult
    from app.domain.submission import security

    async def unavailable(data, filename):
        return ScanResult(
            "error", "test-scanner", None, hashlib.sha256(data).hexdigest(), "unavailable"
        )

    monkeypatch.setattr(security, "scan_bytes", unavailable)
    token = await client.post(
        "/api/ai/tokens",
        headers={"Authorization": "Bearer " + test_user["token"]},
        json={"name": "author", "scopes": ["submission:write"]},
    )
    token.raise_for_status()
    args = {
        "title": "一次现场观察",
        "authors": ["测试"],
        "year": 2026,
        "type": "tutorial",
        "discipline": "随笔",
        "body_markdown": "这是一次完整现场观察的记录，我们整理证据并保留所有原始笔记，之后将再次核对这些材料。",
        "confirm": True,
        "idempotency_key": "source-failure-test",
    }
    response = await client.post(
        "/api/ai/author/submissions/submit-file",
        headers={"Authorization": "Bearer " + token.json()["token"]},
        data={"metadata": json.dumps(args)},
        files={"file": ("article.txt", b"An original field note.", "text/plain")},
    )
    assert response.status_code == 503
    assert (
        await db_session.scalar(
            select(Submission.id).where(Submission.client_ref == args["idempotency_key"])
        )
        is None
    )
