"""1.41.28 审稿导出回归：在线 Markdown 稿也要能取 PDF/Word。

线上有人问「审稿的时候不能再下载原 PDF 了吗」。定位结果是：审稿页把下载
入口挂在 ``file_path`` 上，纯在线稿件只有 ``markdown_path``，于是按钮直接
不渲染；后端其实早就支持从 Markdown 现场生成匿名 PDF/Word。这条测试盯住
后端契约——被指派的互评成员对 Markdown-only 稿件取票据必须 200，地址带
``.pdf`` 后缀；无关用户仍然 403。
"""

from __future__ import annotations

from conftest import register_reviewer, register_user
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.storage import get_storage
from app.domain.submission.models import Submission
from app.models import Tenant

MANUSCRIPT = """# 潮汐与港口调度

摘要：本文讨论潮汐窗口对港口调度的影响。

## 1 引言

潮差决定了可用泊位，调度表必须跟着潮汐走。
"""


async def test_reviewer_can_download_pdf_for_markdown_only_submission(
    client: AsyncClient,
    db_session: AsyncSession,
    admin_user: dict,
    test_user: dict,
) -> None:
    tenant = (
        await db_session.execute(select(Tenant).where(Tenant.slug == "default"))
    ).scalar_one()

    submission = Submission(
        tenant_id=tenant.id,
        title="只写了在线稿的论文",
        type="paper",
        authors=["测试作者"],
        year=2026,
        discipline="计算机科学",
        tags=[],
        keywords=[],
        jel_codes=[],
        abstract="摘要",
        preview="预览",
        status="under_review",
        submitted_by=int(test_user["user_id"]),
    )
    db_session.add(submission)
    await db_session.flush()

    path = f"{tenant.id}/{submission.id}/manuscript.md"
    await get_storage().save(path, MANUSCRIPT.encode())
    submission.markdown_path = path
    await db_session.commit()

    reviewer = await register_reviewer(
        client, admin_user, "md_download_reviewer", "md-download@example.com"
    )
    assign = await client.post(
        f"/api/submissions/{submission.id}/assignments",
        json={"reviewer_id": reviewer["user_id"]},
        headers={"Authorization": f"Bearer {admin_user['token']}"},
    )
    assert assign.status_code in (200, 201), assign.text
    assignment_id = assign.json()["id"]
    reviewer_headers = {"Authorization": f"Bearer {reviewer['token']}"}
    accept = await client.post(
        f"/api/review/assignments/{assignment_id}/accept", headers=reviewer_headers
    )
    assert accept.status_code == 200, accept.text

    detail = await client.get(
        f"/api/review/assignments/{assignment_id}/submission", headers=reviewer_headers
    )
    assert detail.status_code == 200, detail.text
    payload = detail.json()
    assert payload["manuscript_body"], "审稿详情必须带正文"
    # 纯在线稿件没有上传文件，前端据此判断是否显示下载入口。
    assert not payload.get("file_path")

    for fmt in ("pdf", "docx"):
        ticket = await client.post(
            f"/api/submissions/{submission.id}/download-ticket",
            params={"format": fmt, "inline": True},
            headers=reviewer_headers,
        )
        assert ticket.status_code == 200, ticket.text
        url = ticket.json()["url"]
        assert url.endswith(f".{fmt}") or f".{fmt}?" in url
        fetched = await client.get(url, headers=reviewer_headers)
        assert fetched.status_code == 200, fetched.text
        if fmt == "pdf":
            assert fetched.content.startswith(b"%PDF"), "PDF 必须是真文件"

    outsider = await register_user(
        client, email="md-outsider@example.com", username="md_outsider"
    )
    outsider_ticket = await client.post(
        f"/api/submissions/{submission.id}/download-ticket",
        params={"format": "pdf"},
        headers={"Authorization": f"Bearer {outsider['token']}"},
    )
    assert outsider_ticket.status_code == 403, outsider_ticket.text
