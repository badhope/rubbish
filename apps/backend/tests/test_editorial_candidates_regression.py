"""编辑候选池回归：works 分支必须使用 Submission.submitted_at 排序。"""

from __future__ import annotations

from conftest import auth_headers
from httpx import AsyncClient


async def test_editorial_candidates_work_branch_returns_200(
    client: AsyncClient, admin_user: dict
) -> None:
    resp = await client.get(
        "/api/editorial/candidates",
        headers=auth_headers(admin_user),
        params={"content_type": "work", "limit": 5},
    )
    assert resp.status_code == 200, resp.text
    assert isinstance(resp.json(), list)
