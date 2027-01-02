"""Regression coverage for an author's missing revision original."""

import hashlib
from uuid import uuid4

import pytest
from fastapi import HTTPException
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.storage import get_storage
from app.domain.review.models import ReviewAssignment
from app.domain.submission._helpers import _snapshot_submission
from app.domain.submission.models import Submission, SubmissionVersion
from app.models import Tenant


async def make_revision(db: AsyncSession, user: dict) -> Submission:
    tenant = (await db.execute(select(Tenant).where(Tenant.slug == "default"))).scalar_one()
    entry = Submission(
        tenant_id=tenant.id,
        submitted_by=user["user_id"],
        title="Revision test",
        status="minor_revision",
        type="paper",
        authors=["Author"],
        year=2026,
        discipline="computing",
        tags=[],
        keywords=[],
        jel_codes=[],
        abstract="Revision abstract",
        preview="Revision preview",
    )
    db.add(entry)
    await db.commit()
    await db.refresh(entry)
    return entry


def headers(user: dict) -> dict[str, str]:
    return {"Authorization": f"Bearer {user['token']}"}


def manuscript(data: bytes) -> dict:
    return {"file": ("revised.md", data, "text/markdown")}


@pytest.mark.asyncio
async def test_revision_retries_keep_prior_original_and_commit_once(
    client: AsyncClient, db_session: AsyncSession, test_user: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    entry = await make_revision(db_session, test_user)
    url = f"/api/submissions/{entry.id}"
    auth = headers(test_user)
    first = b"# Original\n\nAuthor's original text.\n"
    second = b"# Revision\n\nA different manuscript.\n"
    upload = await client.post(f"{url}/files", files=manuscript(first), headers=auth)
    assert upload.status_code == 200, upload.text
    await db_session.refresh(entry)
    original_path = entry.file_path
    await _snapshot_submission(db_session, entry, created_by=test_user["user_id"])
    await db_session.commit()

    empty = await client.post(f"{url}/resubmit-with-file", files=manuscript(b""), headers=auth)
    assert empty.status_code == 400

    # Exercise a failure after storage/processing succeeded but before the new
    # version is committed. Both the database and uploaded objects must recover.
    staged = []
    storage = get_storage()
    save = storage.save

    async def track_save(key, content, *, content_type=None):
        staged.append(key)
        await save(key, content, content_type=content_type)

    async def unavailable(*args, **kwargs):
        raise HTTPException(503, "Could not record the version")

    with monkeypatch.context() as patch:
        patch.setattr(storage, "save", track_save)
        patch.setattr("app.interfaces.http.submission.routes._snapshot_submission", unavailable)
        failed = await client.post(
            f"{url}/resubmit-with-file", files=manuscript(second), headers=auth
        )
    assert failed.status_code == 503, failed.text
    assert staged
    for key in staged:
        assert not await storage.exists(key)
    after = (await client.get(url, headers=auth)).json()
    assert (after["status"], after["file_path"], after["latest_version"]) == (
        "minor_revision",
        original_path,
        1,
    )

    sent = await client.post(
        f"{url}/resubmit-with-file",
        data={"note": "Revised section 2"},
        files=manuscript(second),
        headers=auth,
    )
    assert sent.status_code == 200, sent.text
    assert (sent.json()["status"], sent.json()["latest_version"]) == ("under_review", 2)
    assert (await client.get(f"{url}/versions/1/file", headers=auth)).content == first
    assert (await client.get(f"{url}/versions/2/file", headers=auth)).content == second
    duplicate = await client.post(
        f"{url}/resubmit-with-file", files=manuscript(second), headers=auth
    )
    assert duplicate.status_code == 400
    history = (await client.get(f"{url}/versions", headers=auth)).json()["data"]
    assert [(row["version"], row["note"]) for row in history] == [
        (2, "Revised section 2"),
        (1, None),
    ]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("triage", "expected_status"), [("passed", "under_review"), ("materials", "resubmitted")]
)
async def test_author_can_complete_only_the_current_missing_original(
    client: AsyncClient,
    db_session: AsyncSession,
    test_user: dict,
    admin_user: dict,
    triage: str,
    expected_status: str,
) -> None:
    entry = await make_revision(db_session, test_user)
    url = f"/api/submissions/{entry.id}"
    auth = headers(test_user)
    await _snapshot_submission(db_session, entry, created_by=test_user["user_id"])
    entry.triage_status = triage
    canonical = "The online text that was actually submitted."
    entry.markdown_path = f"{entry.tenant_id}/{entry.id}/{uuid4().hex}-online.md"
    await get_storage().save(entry.markdown_path, canonical.encode(), content_type="text/markdown")
    await db_session.commit()
    sent = await client.post(f"{url}/resubmit", json={"note": "Online changes"}, headers=auth)
    assert sent.status_code == 200, sent.text
    assert (sent.json()["latest_version"], sent.json()["status"]) == (2, expected_status)
    before = (await client.get(f"{url}/versions", headers=auth)).json()["data"]

    review = ReviewAssignment(
        tenant_id=entry.tenant_id,
        submission_id=entry.id,
        reviewer_id=admin_user["user_id"],
        assigned_by=admin_user["user_id"],
        round=2,
        slot=1,
        status="accepted",
    )
    db_session.add(review)
    await db_session.commit()
    original = b"# Original document\n\nThe companion original."
    attach = f"{url}/versions/2/file"
    assert (
        await client.put(attach, files=manuscript(original), headers=headers(admin_user))
    ).status_code == 403
    assert (
        await client.put(f"{url}/versions/1/file", files=manuscript(original), headers=auth)
    ).status_code == 409
    assert (await client.put(attach, files=manuscript(b""), headers=auth)).status_code == 400
    repaired = await client.put(attach, files=manuscript(original), headers=auth)
    assert repaired.status_code == 200, repaired.text
    assert repaired.json()["status"] == expected_status
    assert repaired.json()["latest_version"] == 2
    assert repaired.json()["markdown_path"] == sent.json()["markdown_path"]
    assert (await client.get(attach, headers=auth)).content == original
    assert (
        await client.put(attach, files=manuscript(b"replacement"), headers=auth)
    ).status_code == 409
    after = (await client.get(f"{url}/versions", headers=auth)).json()["data"]
    assert len(after) == 2 and after[1] == before[1]
    assert {**after[0], "file_path": None} == before[0]
    frozen = (
        await db_session.execute(
            select(SubmissionVersion).where(SubmissionVersion.id == before[0]["id"])
        )
    ).scalar_one()
    assert frozen.file_path == repaired.json()["file_path"]
    assert frozen.body == canonical
    assert frozen.file_sha256 == hashlib.sha256(original).hexdigest()
    assert await get_storage().load(repaired.json()["markdown_path"]) == canonical.encode()
    await db_session.refresh(review)
    assert review.status == "accepted"


@pytest.mark.parametrize("state", ["pending", "under_review"])
async def test_attach_initial_original_keeps_review_text_and_invites(
    client: AsyncClient, db_session: AsyncSession, test_user: dict, admin_user: dict, state: str
) -> None:
    entry = await make_revision(db_session, test_user)
    entry.status = state
    canonical = "Author text, including edits after import."
    entry.markdown_path = f"{entry.tenant_id}/{entry.id}/{uuid4().hex}-online.md"
    await get_storage().save(entry.markdown_path, canonical.encode(), content_type="text/markdown")
    snapshot = await _snapshot_submission(db_session, entry, created_by=test_user["user_id"])
    if state == "under_review":
        db_session.add(
            ReviewAssignment(
                tenant_id=entry.tenant_id,
                submission_id=entry.id,
                reviewer_id=admin_user["user_id"],
                assigned_by=None,
                round=1,
                slot=1,
                status="pending",
            )
        )
    await db_session.commit()
    url = f"/api/submissions/{entry.id}"
    attach = f"{url}/versions/1/file"
    auth = headers(test_user)
    record = (await client.get(f"{url}/versions", headers=auth)).json()["data"][0]
    assert record["has_saved_body"] is True and "body" not in record
    files = manuscript(b"# Unedited source document")
    assert (await client.put(attach, files=files, headers=headers(admin_user))).status_code == 403
    assert (await client.put(attach, files=manuscript(b""), headers=auth)).status_code == 400
    saved = await client.put(attach, files=files, headers=auth)
    assert saved.status_code == 200, saved.text
    assert saved.json()["latest_version"] == 1
    assert saved.json()["status"] == state
    assert (await client.get(attach, headers=auth)).content == b"# Unedited source document"
    replace = manuscript(b"# Another text")
    assert (await client.put(attach, files=replace, headers=auth)).status_code == 409
    if state == "under_review":
        assert (
            await client.put(f"{url}/markdown", json={"content": "rewrite"}, headers=auth)
        ).status_code == 400
    assert (await client.get(f"{url}/markdown", headers=auth)).json()["content"] == canonical
    await db_session.refresh(snapshot)
    assert snapshot.body == canonical and snapshot.file_path == saved.json()["file_path"]
    invites = (
        await db_session.scalars(
            select(ReviewAssignment).where(ReviewAssignment.submission_id == entry.id)
        )
    ).all()
    assert [row.status for row in invites] == (["pending"] if state == "under_review" else [])


@pytest.mark.parametrize(
    "state,has_body",
    [("pending", False), ("under_review", False), ("withdrawn", True), ("major_revision", True)],
)
async def test_original_attachment_requires_a_current_online_first_submission(
    client: AsyncClient, db_session: AsyncSession, test_user: dict, state: str, has_body: bool
) -> None:
    entry = await make_revision(db_session, test_user)
    entry.status = state
    if has_body:
        entry.markdown_path = f"{entry.tenant_id}/{entry.id}/{uuid4().hex}-online.md"
        await get_storage().save(
            entry.markdown_path, b"Online manuscript", content_type="text/markdown"
        )
    await _snapshot_submission(db_session, entry, created_by=test_user["user_id"])
    await db_session.commit()
    versions = await client.get(f"/api/submissions/{entry.id}/versions", headers=headers(test_user))
    assert versions.json()["data"][0]["has_saved_body"] is has_body
    res = await client.put(
        f"/api/submissions/{entry.id}/versions/1/file",
        files=manuscript(b"# Original"),
        headers=headers(test_user),
    )
    assert res.status_code == 409
    await db_session.refresh(entry)
    assert not entry.file_path
