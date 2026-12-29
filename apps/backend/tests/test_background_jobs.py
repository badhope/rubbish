"""后台任务队列：排队、取任务、重试、死信、下载边界。

导出从「请求里同步跑」改成「排队 + worker」之后，最怕的是任务卡在
running 不动、失败无限重试、或者下载接口把别人的文件给出去。这里守
住这三条，另外验一次端到端：worker 拿到任务、写文件、状态变 succeeded。
"""

from __future__ import annotations

from pathlib import Path

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.domain.jobs import service, worker
from app.domain.jobs.models import BackgroundJob
from app.models import Tenant


async def _tenant_id(db_session: AsyncSession):
    """测试库是空的：租户由中间件在首个请求里懒创建，这里自己造一个。"""

    import uuid

    tenant = Tenant(slug=f"jobs-{uuid.uuid4().hex[:8]}", name="Jobs Test")
    db_session.add(tenant)
    await db_session.commit()
    return tenant.id


@pytest.mark.asyncio
async def test_enqueue_claim_and_succeed(db_session: AsyncSession) -> None:
    job = await service.enqueue(
        db_session, "export.documents", {"ids": [1], "format": "pdf"}, await _tenant_id(db_session)
    )
    await db_session.commit()

    claimed = await service.claim(db_session)
    await db_session.commit()
    assert claimed is not None and claimed.id == job.id
    assert claimed.status == "running"
    assert claimed.attempts == 1

    await service.succeed(db_session, job.id, {"path": "/tmp/x.pdf"})
    await db_session.commit()
    refreshed = await db_session.get(BackgroundJob, job.id)
    assert refreshed is not None
    assert refreshed.status == "succeeded"
    assert refreshed.result == {"path": "/tmp/x.pdf"}


@pytest.mark.asyncio
async def test_failure_retries_twice_then_dead_letter(db_session: AsyncSession) -> None:
    job = await service.enqueue(
        db_session, "export.documents", {"ids": [1]}, await _tenant_id(db_session)
    )
    await db_session.commit()

    for attempt in (1, 2):
        claimed = await service.claim(db_session)
        await db_session.commit()
        assert claimed is not None
        await service.fail(db_session, claimed.id, "render exploded")
        await db_session.commit()
        row = await db_session.get(BackgroundJob, job.id)
        assert row is not None
        assert row.status == "queued", f"attempt {attempt} should be retried"

    claimed = await service.claim(db_session)
    await db_session.commit()
    assert claimed is not None
    await service.fail(db_session, claimed.id, "still broken")
    await db_session.commit()
    row = await db_session.get(BackgroundJob, job.id)
    assert row is not None
    assert row.status == "failed"
    assert row.finished_at is not None


@pytest.mark.asyncio
async def test_stale_running_job_is_reclaimed(db_session: AsyncSession) -> None:
    job = await service.enqueue(
        db_session, "export.documents", {"ids": [1]}, await _tenant_id(db_session)
    )
    await db_session.commit()
    job.status = "running"
    job.attempts = 1
    job.started_at = job.created_at.replace(year=job.created_at.year - 1)
    await db_session.commit()

    claimed = await service.claim(db_session)
    await db_session.commit()
    assert claimed is not None and claimed.id == job.id
    assert claimed.status == "running"


@pytest.mark.asyncio
async def test_worker_writes_file_and_marks_succeeded(
    db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    async def fake_handler(db: AsyncSession, payload: dict) -> dict:
        return {
            "content": b"%PDF-1.4 fake",
            "filename": "SI6-合集-1篇.pdf",
            "content_type": "application/pdf",
            "extension": "pdf",
            "count": 1,
            "skipped_ids": [],
        }

    monkeypatch.setitem(worker.HANDLERS, "test.echo", fake_handler)
    monkeypatch.setattr(settings, "job_dir", str(tmp_path))

    job = await service.enqueue(db_session, "test.echo", {}, await _tenant_id(db_session))
    await db_session.commit()
    claimed = await service.claim(db_session)
    await db_session.commit()
    assert claimed is not None
    await worker._execute(claimed)

    row = await db_session.get(BackgroundJob, job.id)
    assert row is not None
    await db_session.refresh(row)
    assert row.status == "succeeded"
    produced = tmp_path / f"{job.id}.pdf"
    assert produced.read_bytes() == b"%PDF-1.4 fake"
    assert row.result is not None and row.result["filename"] == "SI6-合集-1篇.pdf"


@pytest.mark.asyncio
async def test_job_api_rejects_bad_input_and_unknown_ids(client: AsyncClient) -> None:
    bad = await client.post("/api/export/documents/jobs", json={"ids": [], "format": "pdf"})
    assert bad.status_code == 400

    unknown = await client.get("/api/export/jobs/not-a-real-job")
    assert unknown.status_code == 404

    bad_format = await client.post(
        "/api/export/documents/jobs", json={"ids": [1], "format": "epub"}
    )
    assert bad_format.status_code == 400


@pytest.mark.asyncio
async def test_job_api_accepts_export_and_reports_queue_state(client: AsyncClient) -> None:
    submitted = await client.post(
        "/api/export/documents/jobs", json={"ids": [999999], "format": "pdf"}
    )
    assert submitted.status_code == 202, submitted.text
    job_id = submitted.json()["id"]

    state = await client.get(f"/api/export/jobs/{job_id}")
    assert state.status_code == 200
    assert state.json()["status"] == "queued"
    assert state.json()["download_url"] is None

    early = await client.get(f"/api/export/jobs/{job_id}/download")
    assert early.status_code == 409
