"""1.20.40: 管理端作者编辑必须按姓名保留 ORCID / 认领，不按下标搬移。

覆盖 ``PUT /api/admin/resources/{id}/authors``：
- 管理员重排作者后，原第 1 位作者的认领和 ORCID 跟着姓名走；
- 新第 1 位作者不会误继承旧第 1 位的认领。
"""

from __future__ import annotations

import pytest
from conftest import auth_headers, register_user
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.tracks import normalize_track
from app.domain.catalog.models import Resource
from app.domain.submission.models import Submission


async def _grant(client: AsyncClient, admin_user: dict, target: dict, role: str) -> dict[str, str]:
    res = await client.post(
        f"/api/admin/users/{target['user_id']}/roles",
        json={"role": role},
        headers=auth_headers(admin_user),
    )
    assert res.status_code == 201, res.text
    return auth_headers(target)


@pytest.mark.asyncio
async def test_admin_author_reorder_keeps_orcid_and_claim_by_name(
    client: AsyncClient, admin_user: dict, db_session: AsyncSession
) -> None:
    chief = await register_user(client, email="chief12040@example.com", username="chief12040")
    chief_headers = await _grant(client, admin_user, chief, "chief_editor")

    created = await client.post(
        "/api/catalog",
        headers=auth_headers(admin_user),
        json={
            "type": "paper",
            "title": "Admin author reorder",
            "authors": ["Alice Author", "Bob Researcher"],
            "year": 2026,
            "discipline": "Computer Science",
            "tags": [],
            "abstract": "Admin author reorder keeps metadata by name.",
            "authors_meta": [
                {
                    "name": "Alice Author",
                    "orcid": "0000-0002-1825-0097",
                    "claimed": True,
                    "user_id": 42,
                    "username": "alice",
                    "email": "alice@example.com",
                },
                {"name": "Bob Researcher"},
            ],
        },
    )
    assert created.status_code == 201, created.text
    resource_id = created.json()["id"]

    reordered = await client.put(
        f"/api/admin/resources/{resource_id}/authors",
        headers=chief_headers,
        json={
            "authors": [
                {
                    "name": "Bob Researcher",
                    "affiliation": "B Lab",
                    "email": "bob@example.com",
                    "roles": ["first", "corresponding"],
                    "order": 1,
                },
                {
                    "name": "Alice Author",
                    "affiliation": "A Lab",
                    "roles": [],
                    "order": 2,
                },
            ]
        },
    )
    assert reordered.status_code == 200, reordered.text

    row = (
        await db_session.execute(select(Resource).where(Resource.id == resource_id))
    ).scalar_one()
    meta = row.authors_meta
    assert [item["name"] for item in meta] == ["Bob Researcher", "Alice Author"]
    assert meta[0]["claimed"] is False
    assert meta[0].get("user_id") is None
    assert meta[1]["orcid"] == "0000-0002-1825-0097"
    assert meta[1]["claimed"] is True
    assert meta[1]["user_id"] == 42
    assert meta[1]["username"] == "alice"
    assert meta[1]["email"] == "alice@example.com"


@pytest.mark.asyncio
async def test_assign_owner_without_position_matches_actual_author(
    client: AsyncClient, admin_user: dict, db_session: AsyncSession
) -> None:
    """未显式给位次时按账号名匹配，不能默认把 owner 塞到第 1 位。"""
    chief = await register_user(
        client, email="chiefassign12040@example.com", username="chiefassign12040"
    )
    chief_headers = await _grant(client, admin_user, chief, "chief_editor")

    created = await client.post(
        "/api/catalog",
        headers=auth_headers(admin_user),
        json={
            "type": "paper",
            "title": "Assign owner by name",
            "authors": ["First Author", "chiefassign12040"],
            "year": 2026,
            "discipline": "Computer Science",
            "tags": [],
            "abstract": "Owner position should follow the matched author name.",
        },
    )
    assert created.status_code == 201, created.text
    resource_id = created.json()["id"]

    assigned = await client.post(
        f"/api/admin/resources/{resource_id}/assign-owner",
        headers=chief_headers,
        json={"user_id": chief["user_id"]},
    )
    assert assigned.status_code == 200, assigned.text
    assert assigned.json()["author_position"] == 2

    row = (
        await db_session.execute(select(Resource).where(Resource.id == resource_id))
    ).scalar_one()
    assert row.owner_id == chief["user_id"]
    assert row.authors_meta[0].get("claimed") is False
    assert row.authors_meta[1]["claimed"] is True
    assert row.authors_meta[1]["user_id"] == chief["user_id"]

    linked = (
        await db_session.execute(
            select(Submission).where(
                Submission.resource_id == resource_id,
                Submission.submitted_by == chief["user_id"],
                Submission.status == "accepted",
            )
        )
    ).scalar_one_or_none()
    assert linked is not None
    assert linked.track == normalize_track(row.track)


@pytest.mark.asyncio
async def test_assign_owner_refuses_to_overwrite_another_claim(
    client: AsyncClient, admin_user: dict, db_session: AsyncSession
) -> None:
    """署名位已被其他账号绑定时，重新指派 owner 不能悄悄过户。"""
    chief = await register_user(
        client, email="chiefconflict12040@example.com", username="chiefconflict12040"
    )
    chief_headers = await _grant(client, admin_user, chief, "chief_editor")

    created = await client.post(
        "/api/catalog",
        headers=auth_headers(admin_user),
        json={
            "type": "paper",
            "title": "Assign owner conflict",
            "authors": ["Alice Author"],
            "year": 2026,
            "discipline": "Computer Science",
            "tags": [],
            "abstract": "Assigning owner must not overwrite another claim.",
            "authors_meta": [
                {
                    "name": "Alice Author",
                    "claimed": True,
                    "user_id": 42,
                    "username": "alice",
                }
            ],
        },
    )
    assert created.status_code == 201, created.text
    resource_id = created.json()["id"]

    assigned = await client.post(
        f"/api/admin/resources/{resource_id}/assign-owner",
        headers=chief_headers,
        json={"user_id": chief["user_id"], "author_position": 1},
    )
    assert assigned.status_code == 409, assigned.text


@pytest.mark.asyncio
async def test_admin_author_edit_can_add_and_correct_orcid(
    client: AsyncClient, admin_user: dict, db_session: AsyncSession
) -> None:
    """1.20.43：后台作者编辑可以补录/修正 ORCID，而不是只保留旧值。"""
    chief = await register_user(
        client, email="chief12043orcid@example.com", username="chief12043orcid"
    )
    chief_headers = await _grant(client, admin_user, chief, "chief_editor")

    created = await client.post(
        "/api/catalog",
        headers=auth_headers(admin_user),
        json={
            "type": "paper",
            "title": "Admin author ORCID edit",
            "authors": ["Alice Author", "Bob Researcher"],
            "year": 2026,
            "discipline": "Computer Science",
            "tags": [],
            "abstract": "Admin author ORCID edit.",
        },
    )
    assert created.status_code == 201, created.text
    resource_id = created.json()["id"]

    updated = await client.put(
        f"/api/admin/resources/{resource_id}/authors",
        headers=chief_headers,
        json={
            "authors": [
                {
                    "name": "Alice Author",
                    "orcid": "0000-0002-1825-0097",
                    "affiliation": "A Lab",
                    "roles": ["first"],
                    "order": 1,
                },
                {
                    "name": "Bob Researcher",
                    "orcid": "",
                    "affiliation": "B Lab",
                    "roles": [],
                    "order": 2,
                },
            ]
        },
    )
    assert updated.status_code == 200, updated.text

    row = (
        await db_session.execute(select(Resource).where(Resource.id == resource_id))
    ).scalar_one()
    assert row.authors_meta[0]["orcid"] == "0000-0002-1825-0097"
    assert row.authors_meta[1].get("orcid") is None

    invalid = await client.put(
        f"/api/admin/resources/{resource_id}/authors",
        headers=chief_headers,
        json={
            "authors": [
                {
                    "name": "Alice Author",
                    "orcid": "not-an-orcid",
                    "roles": ["first"],
                    "order": 1,
                }
            ]
        },
    )
    assert invalid.status_code == 422


@pytest.mark.asyncio
async def test_submission_author_edit_persists_structured_meta(
    client: AsyncClient, admin_user: dict, test_user: dict, db_session: AsyncSession
) -> None:
    chief = await register_user(
        client, email="chief_sub_meta@example.com", username="chief_sub_meta"
    )
    chief_headers = await _grant(client, admin_user, chief, "chief_editor")
    created = await client.post(
        "/api/submissions",
        headers=auth_headers(test_user),
        json={
            "title": "署名结构化元数据",
            "type": "paper",
            "authors": ["第一作者", "第二作者"],
            "year": 2026,
            "discipline": "computer-science",
            "abstract": "验证编辑部整理署名的 ORCID、单位和角色会持久化。",
            "preview": "署名元数据",
            "tags": ["测试"],
            "keywords": ["署名"],
        },
    )
    assert created.status_code == 201, created.text
    sub_id = created.json()["id"]

    saved = await client.put(
        f"/api/admin/submissions/{sub_id}/authors",
        headers=chief_headers,
        json={
            "authors": [
                {
                    "name": "第一作者",
                    "orcid": "0000-0002-1825-0097",
                    "affiliation": "计算学院",
                    "email": "first@example.com",
                    "roles": ["first", "corresponding"],
                    "order": 1,
                },
                {
                    "name": "第二作者",
                    "orcid": "",
                    "affiliation": "数据实验室",
                    "roles": [],
                    "order": 2,
                },
            ]
        },
    )
    assert saved.status_code == 200, saved.text
    row = (
        await db_session.execute(select(Submission).where(Submission.id == sub_id))
    ).scalar_one()
    assert row.authors == ["第一作者", "第二作者"]
    assert row.authors_meta[0]["orcid"] == "0000-0002-1825-0097"
    assert row.authors_meta[0]["affiliation"] == "计算学院"
    assert row.authors_meta[0]["roles"] == ["first", "corresponding"]
    assert row.authors_meta[1]["affiliation"] == "数据实验室"
    assert row.author_affiliations == ["计算学院", "数据实验室"]

    detail = await client.get(f"/api/submissions/{sub_id}", headers=auth_headers(test_user))
    assert detail.status_code == 200, detail.text
    assert detail.json()["authors_meta"][0]["orcid"] == "0000-0002-1825-0097"


@pytest.mark.asyncio
async def test_claim_list_accepts_approved_filter(client: AsyncClient, admin_user: dict) -> None:
    """认领页签含「已批准」，后台查询必须接受 approved，不能打回 422。"""
    res = await client.get(
        "/api/admin/claims", params={"claim_status": "approved"}, headers=auth_headers(admin_user)
    )
    assert res.status_code == 200, res.text
    assert isinstance(res.json(), list)
