"""Inquiry uses real moderation. Public views never contain unpublished evidence or reports."""

from __future__ import annotations

from pathlib import Path
from uuid import uuid4

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from alembic.script import ScriptDirectory
from conftest import auth_headers, register_user
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.domain.catalog.models import Resource
from app.domain.inquiry.models import Inquiry, InquiryEntry
from app.models import AuditLog, Tenant

pytestmark = pytest.mark.asyncio
BACKEND = Path(__file__).resolve().parents[1]
FEED = "/api/inquiries"
MINE = "/api/me/inquiries"
DESK = "/api/studio/inquiries"
THREAD = "/api/studio/inquiry-entries"
PAPER = {
    "title": "A study of queues",
    "doi": "https://doi.org/10.1234/SI6.review",
    "authors": "Ada",
    "journal": "Test journal",
    "field": "Statistics",
    "institution": "Lab",
}
CASE = {
    "paper": PAPER,
    "origin": "original",
    "standing": "unverified",
    "headline": "Check the scale",
    "observation": "The scales use different units",
    "where": "Table 2",
    "evidence": ["Column 1", "Caption 3"],
}
YES = {"revision": 1, "action": "approve"}


async def create(client: AsyncClient, member: dict, **overrides: object) -> str:
    res = await client.post(FEED, json={**CASE, **overrides}, headers=auth_headers(member))
    assert res.status_code == 201, res.text
    assert res.json()["state"] == "pending"
    return res.json()["id"]


async def accept(client: AsyncClient, admin: dict, case_id: str) -> dict:
    response = await client.post(f"{DESK}/{case_id}/review", json=YES, headers=auth_headers(admin))
    assert response.status_code == 200, response.text
    return response.json()


async def test_private_moderation_search_and_withdrawal(
    client: AsyncClient, admin_user: dict, test_user: dict, db_session: AsyncSession
) -> None:
    user = auth_headers(test_user)
    admin = auth_headers(admin_user)
    assert (await client.post(FEED, json=CASE)).status_code == 401
    case_id = await create(client, test_user)
    path = FEED + "/" + case_id
    assert (await client.get(path)).status_code == 404
    assert (await client.get(FEED)).json()["items"] == []
    assert (await client.get(DESK, headers=user)).status_code == 403
    assert (
        await client.post(f"{DESK}/{case_id}/review", headers=user, json=YES)
    ).status_code == 403
    assert (await client.get(MINE, headers=admin)).json()["items"] == []
    assert (await client.get(MINE, headers=user)).json()["items"][0]["id"] == case_id
    assert (await client.get(DESK, headers=admin)).json()["items"][0]["paper"][
        "doi"
    ] == "10.1234/si6.review"
    result = await accept(client, admin_user, case_id)
    assert result["revision"] == 2
    assert (
        await client.post(f"{DESK}/{case_id}/review", headers=admin, json=YES)
    ).status_code == 409
    for q in ("Ada", "10.1234/SI6.review", "QUEUES", "Caption", "%", "_"):
        page = (await client.get(FEED, params={"q": q})).json()
        assert page["total"] == (0 if q in {"Caption", "%", "_"} else 1)
    response = await client.get(path)
    assert response.status_code == 200, response.text
    assert "no-store" in response.headers["cache-control"]
    assert response.json()["evidence"] == CASE["evidence"]
    assert "evidence" not in (await client.get(FEED)).json()["items"][0]
    assert (
        await client.post(f"{MINE}/{case_id}/withdraw", json={"revision": 2}, headers=admin)
    ).status_code == 404
    change = f"{DESK}/{case_id}/standing"
    assert (
        await client.post(change, json={"revision": 2, "standing": "finding"}, headers=admin)
    ).status_code == 422
    update = await client.post(
        change,
        json={
            "revision": 2,
            "standing": "investigation",
            "standingSource": "Journal announcement 42",
        },
        headers=admin,
    )
    assert update.status_code == 200, update.text
    after = (await client.get(path)).json()
    assert after["entries"][0]["previous"] == "unverified"
    assert after["standing"] == "investigation"
    assert (
        await client.post(
            f"{MINE}/{case_id}/withdraw", json={"revision": after["revision"]}, headers=user
        )
    ).status_code == 200
    assert (await client.get(path)).status_code == 404
    assert (await client.get(FEED)).json()["total"] == 0
    events = (
        await db_session.scalars(sa.select(AuditLog).where(AuditLog.action.like("inquiry.%")))
    ).all()
    assert len(events) == 4
    assert all("Caption" not in str(x.payload) for x in events)


async def test_entry_signals_revision_and_report_confidentiality(
    client: AsyncClient, admin_user: dict, test_user: dict
) -> None:
    who = await register_user(client, email="reader-review@example.org", username="otherreader")
    reader = auth_headers(who)
    owner = auth_headers(test_user)
    admin = auth_headers(admin_user)
    cid = await create(client, test_user)
    await accept(client, admin_user, cid)
    path = FEED + "/" + cid
    entries = path + "/entries"
    check = {"kind": "check", "body": "Column 1 uses different units", "revision": 2}
    assert (await client.post(entries, json=check, headers=owner)).status_code == 403
    assert (
        await client.post(entries, json={**check, "role": "author"}, headers=reader)
    ).status_code == 422
    created = await client.post(entries, json=check, headers=reader)
    assert created.status_code == 201, created.text
    eid = created.json()["id"]
    assert (await client.post(entries, json=check, headers=reader)).status_code == 409
    assert (await client.get(path)).json()["entries"] == []
    assert (
        await client.post(f"{THREAD}/{eid}/review", json=YES, headers=reader)
    ).status_code == 403
    assert (await client.post(f"{THREAD}/{eid}/review", json=YES, headers=admin)).status_code == 200
    public = (await client.get(path)).json()
    assert len(public["entries"]) == 1 and public["standing"] == "unverified"
    assert (await client.get(FEED)).json()["items"][0]["checks"] == 1
    report = {
        "kind": "report",
        "body": "private explanation",
        "note": "private proof",
        "revision": 2,
    }
    assert (await client.post(entries, json=report, headers=reader)).status_code == 409
    withdraw = f"/api/me/inquiry-entries/{eid}/withdraw"
    assert (await client.post(withdraw, json={"revision": 2}, headers=owner)).status_code == 404
    assert (await client.post(withdraw, json={"revision": 2}, headers=reader)).status_code == 200
    receipt = await client.post(entries, json=report, headers=reader)
    assert receipt.status_code == 201
    rid = receipt.json()["id"]
    for h in ({}, owner):
        assert "private proof" not in (await client.get(path, headers=h)).text
        assert "private explanation" not in (await client.get(FEED, headers=h)).text
    assert "private proof" in (await client.get(DESK + "?kind=entries", headers=admin)).text
    assert "private proof" in (await client.get(path, headers=reader)).text
    assert (await client.post(f"{THREAD}/{rid}/review", headers=admin, json=YES)).status_code == 422
    decision = await client.post(
        f"{THREAD}/{rid}/review", headers=admin, json={**YES, "reason": "Source confirmed"}
    )
    assert decision.status_code == 200, decision.text
    assert (await client.get(path)).status_code == 404
    assert "private proof" not in (await client.get(MINE, headers=owner)).text


async def test_corrections_and_author_role(
    client: AsyncClient, admin_user: dict, test_user: dict, db_session: AsyncSession
) -> None:
    admin = auth_headers(admin_user)
    user = auth_headers(test_user)
    result = await client.post(
        "/api/catalog",
        json={
            "title": "Local paper",
            "abstract": "Testing the article link",
            "authors": ["Evidence"],
            "year": 2026,
            "type": "paper",
            "discipline": "computer-science",
            "publication_status": "published",
        },
        headers=admin,
    )
    assert result.status_code == 201, result.text
    resource_id = result.json()["id"]
    resource = await db_session.get(Resource, resource_id)
    assert resource
    resource.owner_id = admin_user["user_id"]
    await db_session.commit()
    cid = await create(client, test_user, resourceId=resource_id, paper=None)
    await accept(client, admin_user, cid)
    path = FEED + "/" + cid
    entries = path + "/entries"
    assert (await client.get(FEED, params={"resource_id": resource_id})).json()["total"] == 1
    assert (await client.get(path)).json()["paper"]["title"] == "Local paper"
    correction = {
        "revision": 2,
        "kind": "correction",
        "body": "Corrected words",
        "note": "Correct the units",
    }
    assert (await client.post(entries, json=correction, headers=admin)).status_code == 403
    assert (
        await client.post(
            entries, json={"revision": 2, "kind": "check", "body": "Self-check"}, headers=admin
        )
    ).status_code == 403
    for headers, entry in [
        (admin, {"revision": 2, "kind": "response", "body": "Author reply"}),
        (user, correction),
    ]:
        created = await client.post(entries, json=entry, headers=headers)
        assert created.status_code == 201, created.text
        eid = created.json()["id"]
        assert (await client.get(path)).json()["observation"] == CASE["observation"]
        assert (
            await client.post(f"{THREAD}/{eid}/review", json=YES, headers=admin)
        ).status_code == 200
    final = (await client.get(path)).json()
    assert final["observation"] == "Corrected words"
    assert final["entries"][0]["previous"] == CASE["observation"]
    assert final["entries"][1]["role"] == "author"
    assert (await client.post(entries, json=correction, headers=user)).status_code == 409
    resource.publication_status = "draft"
    await db_session.commit()
    assert (await client.get(FEED)).json()["total"] == 0
    assert (await client.get(path)).status_code == 404
    assert (
        await client.post(
            FEED, json={**CASE, "resourceId": resource_id, "paper": None}, headers=user
        )
    ).status_code == 404


async def test_validation_and_queue_isolation(
    client: AsyncClient,
    admin_user: dict,
    test_user: dict,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    h = auth_headers(test_user)
    for change in (
        {"observation": "  "},
        {"where": "\x00"},
        {"evidence": []},
        {"evidence": ["  "]},
        {"state": "published"},
        {"standing": "finding"},
        {"origin": "reported"},
        {"paper": {**PAPER, "doi": "anything"}},
        {"paper": {**PAPER, "doi": "10.5555/sec6.demo.123"}},
        {"resourceId": 1},
        {"paper": None},
    ):
        assert (await client.post(FEED, json={**CASE, **change}, headers=h)).status_code == 422
    cid = await create(client, test_user)
    admin = auth_headers(admin_user)
    decision = f"{DESK}/{cid}/review"
    no = {"revision": 1, "action": "decline", "reason": "Source is missing"}
    denied = await client.post(decision, json=no, headers=admin)
    assert (
        denied.status_code == 200
        and "Source is missing" in (await client.get(MINE, headers=h)).text
    )
    assert (await client.post(decision, json=YES, headers=admin)).status_code == 409
    monkeypatch.setattr(settings, "require_2fa_for_admin", True)
    assert (await client.get(DESK, headers=admin)).status_code == 403
    monkeypatch.setattr(settings, "require_2fa_for_admin", False)
    cid = await create(client, test_user)
    await accept(client, admin_user, cid)
    other = Tenant(id=uuid4(), name="Test journal", slug="other-inquiry")
    db_session.add(other)
    await db_session.flush()
    row = await db_session.get(Inquiry, int(cid))
    assert row
    row.tenant_id = other.id
    await db_session.commit()
    assert (await client.get(FEED)).json()["total"] == 0
    assert (await client.get(f"{FEED}/{cid}")).status_code == 404
    assert all(x["id"] != cid for x in (await client.get(MINE, headers=h)).json()["items"])


async def test_migration_inquiry_roundtrip() -> None:
    script = ScriptDirectory(str(BACKEND / "alembic")).get_revision("170_inquiries")
    assert script
    with (
        sa.create_engine("sqlite://").begin() as conn,
        Operations.context(MigrationContext.configure(conn)),
    ):
        script.module.upgrade()
        for model in (Inquiry, InquiryEntry):
            got = sa.inspect(conn).get_columns(model.__tablename__)
            newer = {"retraction_reason"}
            assert {c["name"] for c in got} == set(model.__table__.columns.keys()) - newer
            assert conn.scalar(sa.select(sa.func.count()).select_from(model)) == 0
        script.module.downgrade()
        assert not sa.inspect(conn).has_table("inquiries")


async def test_report_hidden_from_administrator_involved_in_case(
    client: AsyncClient, admin_user: dict, test_user: dict
) -> None:
    admin = auth_headers(admin_user)
    reporter = auth_headers(test_user)
    cid = await create(client, admin_user)
    await accept(client, admin_user, cid)
    path = f"{FEED}/{cid}"
    report = {"kind": "report", "body": "confidential evidence", "note": "proof", "revision": 2}
    created = await client.post(path + "/entries", json=report, headers=reporter)
    assert created.status_code == 201
    eid = created.json()["id"]
    assert (await client.get(DESK + "?kind=entries", headers=admin)).json()["items"] == []
    assert "confidential evidence" not in (await client.get(path, headers=admin)).text
    assert (
        await client.post(
            f"{THREAD}/{eid}/review", headers=admin, json={**YES, "reason": "confirmed"}
        )
    ).status_code == 403
    receipt = await client.get(MINE + "?kind=entries", headers=reporter)
    assert receipt.json()["items"][0]["body"] == "confidential evidence"
    assert "no-store" in receipt.headers["cache-control"]
    assert (
        await client.post(f"{MINE}/{cid}/withdraw", headers=admin, json={"revision": 2})
    ).status_code == 200
    hidden = await client.get(MINE + "?kind=entries", headers=reporter)
    assert not hidden.json()["items"][0]["public"]
    assert CASE["observation"] not in hidden.text
    assert (await client.get(FEED, params={"q": chr(0)})).status_code == 422
    assert (await client.get(FEED, params={"offset": 2**64})).status_code == 422


@pytest.mark.pg
@pytest.mark.skipif(
    not settings.database_url.startswith("postgresql"), reason="requires migrated PostgreSQL"
)
async def test_inquiry_and_private_evidence_are_tenant_scoped() -> None:
    from sqlalchemy.ext.asyncio import create_async_engine

    engine = create_async_engine(settings.database_url)
    try:
        async with engine.connect() as conn:
            tenants = [uuid4(), uuid4()]
            for tenant in tenants:
                await conn.execute(
                    sa.insert(Tenant),
                    {"id": tenant, "slug": f"review-{tenant.hex}", "name": "Test"},
                )
                inquiry_id = await conn.scalar(
                    sa.insert(Inquiry)
                    .values(
                        tenant_id=tenant,
                        headline="Questions",
                        paper=PAPER,
                        search_text="words",
                        observation="Evidence",
                        location="Table",
                        evidence=["source"],
                        origin="original",
                        standing="unverified",
                    )
                    .returning(Inquiry.id)
                )
                await conn.execute(
                    sa.insert(InquiryEntry),
                    {
                        "tenant_id": tenant,
                        "inquiry_id": inquiry_id,
                        "kind": "report",
                        "body": "private",
                        "note": "proof",
                    },
                )

            role = f"inquiry_reader_{uuid4().hex[:12]}"
            await conn.execute(sa.text(f"CREATE ROLE {role} NOLOGIN NOSUPERUSER NOBYPASSRLS"))
            await conn.execute(sa.text(f"GRANT USAGE ON SCHEMA public TO {role}"))
            await conn.execute(
                sa.text(f"GRANT SELECT, UPDATE ON inquiries, inquiry_entries TO {role}")
            )
            await conn.execute(sa.text(f"SET LOCAL ROLE {role}"))
            for tenant_id in [*tenants, None]:
                await conn.execute(
                    sa.text("SELECT set_config('app.current_tenant_id', :id, true)"),
                    {"id": str(tenant_id) if tenant_id else ""},
                )
                for model in (Inquiry, InquiryEntry):
                    visible = (await conn.scalars(sa.select(model.tenant_id))).all()
                    assert visible == ([tenant_id] if tenant_id else [])
                    changed = (
                        await conn.scalars(
                            sa.update(model).values(reason="test").returning(model.tenant_id)
                        )
                    ).all()
                    assert changed == visible
    finally:
        await engine.dispose()


async def test_clarified_edit_retraction_reason(
    client: AsyncClient, admin_user: dict, test_user: dict
) -> None:
    admin = auth_headers(admin_user)
    case_id = await create(client, test_user)
    accepted = await accept(client, admin_user, case_id)
    path = f"{FEED}/{case_id}"
    original = (await client.get(path)).json()
    bad = await client.post(
        f"{DESK}/{case_id}/standing",
        json={
            "revision": accepted["revision"],
            "standing": "retraction",
            "standingSource": "Journal notice",
        },
        headers=admin,
    )
    assert bad.status_code == 422
    reason = "Author requested retraction after a transcription error; no misconduct found."
    retracted = await client.post(
        f"{DESK}/{case_id}/standing",
        json={
            "revision": accepted["revision"],
            "standing": "retraction",
            "standingSource": "Journal notice",
            "retractionReason": reason,
        },
        headers=admin,
    )
    assert retracted.status_code == 200, retracted.text
    detail = (await client.get(path)).json()
    assert detail["standing"] == "retraction"
    assert detail["retractionReason"] == reason
    edit_body = {
        "revision": detail["revision"],
        "paper": original["paper"],
        "headline": "Revised title",
        "observation": "Expanded observation",
        "where": "Table 2 and appendix",
        "evidence": ["Column 1", "Caption 3", "Appendix A"],
        "origin": "original",
        "reportSource": "",
        "standing": "clarified",
        "standingSource": "Journal correction notice",
        "retractionReason": "",
        "note": "Clarified in corrigendum",
    }
    edited = await client.post(f"{DESK}/{case_id}/edit", json=edit_body, headers=admin)
    assert edited.status_code == 200, edited.text
    after = (await client.get(path)).json()
    assert after["standing"] == "clarified"
    assert after["headline"] == "Revised title"
    assert after["retractionReason"] == ""
    assert after["evidence"] == ["Column 1", "Caption 3", "Appendix A"]
    assert any(entry["kind"] == "edit" for entry in after["entries"])
    assert (
        await client.post(f"{DESK}/{case_id}/edit", json=edit_body, headers=admin)
    ).status_code == 409
