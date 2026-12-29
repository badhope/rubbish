"""#2989 互评稿件大图卡死回归：审稿正文不能原样下发内嵌 base64。

未刊稿的 ``derived.md`` 会把 Word 拆出的 220dpi 图片以 ``data:image``
base64 内嵌进正文（线上 submission 435 单篇 1.6MB）。审稿详情接口直接
下发整段正文时，下载要 20+ 秒，浏览器解析 Markdown 也会卡死，连带并发
的 ``/review/assignments/me`` 请求超时。

修复后：
1. 审稿详情把 ``![alt](data:image/...;base64,...)`` 改写成
   ``![alt](/api/review/assignments/{id}/img/{n})``，正文缩回 KB 级；
2. 新增按 assignment 鉴权的图片端点，仅被指派的互评成员可取图；
3. 双盲脱敏仍然覆盖改写后的正文（含图片 alt 文本）。
"""

from __future__ import annotations

import base64
from pathlib import Path

from conftest import register_reviewer, register_user
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.storage import get_storage
from app.domain.submission.manuscript import rewrite_embedded_images_with_prefix
from app.domain.submission.models import Submission
from app.models import Tenant

PNG_BYTES = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lD4hWQAAAABJRU5ErkJggg=="
)
PNG_DATA_URI = "data:image/png;base64," + base64.b64encode(PNG_BYTES).decode("ascii")


async def _assignment_for(
    client: AsyncClient,
    db_session: AsyncSession,
    *,
    admin: dict,
    submitter_id: int,
    manuscript: str,
    review_mode: str | None = None,
    reviewer_name: str = "review_img_reviewer",
) -> tuple[int, int, str]:
    tenant = (await db_session.execute(select(Tenant).where(Tenant.slug == "default"))).scalar_one()
    if review_mode is not None:
        tenant.settings = {**(tenant.settings or {}), "review_mode": review_mode}
    submission = Submission(
        tenant_id=tenant.id,
        title="互评正文内嵌图测试",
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
        submitted_by=submitter_id,
    )
    db_session.add(submission)
    await db_session.flush()

    path = f"{tenant.id}/{submission.id}/derived.md"
    await get_storage().save(path, manuscript.encode("utf-8"))
    submission.markdown_path = path
    await db_session.commit()

    reviewer = await register_reviewer(client, admin, reviewer_name, f"{reviewer_name}@example.com")
    assign = await client.post(
        f"/api/submissions/{submission.id}/assignments",
        json={"reviewer_id": reviewer["user_id"]},
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert assign.status_code in (200, 201), assign.text
    assignment_id = assign.json()["id"]
    headers = {"Authorization": f"Bearer {reviewer['token']}"}
    accept = await client.post(f"/api/review/assignments/{assignment_id}/accept", headers=headers)
    assert accept.status_code == 200, accept.text
    return submission.id, assignment_id, reviewer["token"]


async def test_review_detail_rewrites_base64_images_and_serves_them_with_assignment_auth(
    client: AsyncClient,
    db_session: AsyncSession,
    admin_user: dict,
    test_user: dict,
) -> None:
    big_alt = "图 1 研究框架"
    manuscript = (
        f"# 题目\n\n## 引言\n\n正文第一段。\n\n![{big_alt}]({PNG_DATA_URI})\n\n正文第二段。\n"
    )
    _sid, assignment_id, reviewer_token = await _assignment_for(
        client,
        db_session,
        admin=admin_user,
        submitter_id=int(test_user["user_id"]),
        manuscript=manuscript,
    )
    headers = {"Authorization": f"Bearer {reviewer_token}"}

    detail = await client.get(
        f"/api/review/assignments/{assignment_id}/submission", headers=headers
    )
    assert detail.status_code == 200, detail.text
    body = detail.json()["manuscript_body"]
    assert "data:image" not in body
    assert f"![{big_alt}](/api/review/assignments/{assignment_id}/img/1)" in body
    # 纯正文应缩回 KB 级，而不是把整张图的 base64 塞进 JSON。
    assert len(detail.content) < 20_000

    img = await client.get(f"/api/review/assignments/{assignment_id}/img/1", headers=headers)
    assert img.status_code == 200, img.text
    assert img.headers["content-type"].startswith("image/png")
    assert img.content == PNG_BYTES
    etag = img.headers["etag"]
    cached = await client.get(
        f"/api/review/assignments/{assignment_id}/img/1",
        headers={**headers, "If-None-Match": etag},
    )
    assert cached.status_code == 304

    missing = await client.get(f"/api/review/assignments/{assignment_id}/img/2", headers=headers)
    assert missing.status_code == 404

    outsider = await register_user(
        client, email="img-outsider@example.com", username="img_outsider"
    )
    forbidden = await client.get(
        f"/api/review/assignments/{assignment_id}/img/1",
        headers={"Authorization": f"Bearer {outsider['token']}"},
    )
    assert forbidden.status_code == 403, forbidden.text


async def test_review_image_prefers_word_core_sidecar_and_redacts_double_blind_alt(
    client: AsyncClient,
    db_session: AsyncSession,
    admin_user: dict,
    test_user: dict,
) -> None:
    manuscript = f"# 题目\n\n作者：测试作者\n\n![测试作者的图]({PNG_DATA_URI})\n"
    _sid, assignment_id, reviewer_token = await _assignment_for(
        client,
        db_session,
        admin=admin_user,
        submitter_id=int(test_user["user_id"]),
        manuscript=manuscript,
        review_mode="double_blind",
        reviewer_name="review_img_blind",
    )
    headers = {"Authorization": f"Bearer {reviewer_token}"}

    detail = await client.get(
        f"/api/review/assignments/{assignment_id}/submission", headers=headers
    )
    assert detail.status_code == 200, detail.text
    body = detail.json()["manuscript_body"]
    assert "测试作者" not in body
    assert f"/api/review/assignments/{assignment_id}/img/1" in body

    # 核心件旁路缓存存在时优先返回它；缺失时回退到正文内嵌图。
    sidecar_bytes = b"sidecar-image-bytes"
    tenant = (await db_session.execute(select(Tenant).where(Tenant.slug == "default"))).scalar_one()
    sidecar_dir = Path(get_settings().storage_path) / str(tenant.id) / str(_sid) / "derived.img"
    sidecar_dir.mkdir(parents=True, exist_ok=True)
    (sidecar_dir / "1.png").write_bytes(sidecar_bytes)

    img = await client.get(f"/api/review/assignments/{assignment_id}/img/1", headers=headers)
    assert img.status_code == 200, img.text
    assert img.content == sidecar_bytes
    assert "no-store" in img.headers["cache-control"]

    submission = await db_session.get(Submission, _sid)
    assert submission
    submission.file_scan_status = "infected"
    await db_session.commit()
    details = await client.get(
        f"/api/review/assignments/{assignment_id}/submission", headers=headers
    )
    assert details.status_code == 200
    assert details.json()["manuscript_body"] is None
    blocked = await client.get(f"/api/review/assignments/{assignment_id}/img/1", headers=headers)
    assert blocked.status_code == 451


def test_rewrite_embedded_images_with_prefix_is_idempotent_for_plain_markdown() -> None:
    plain = "# 标题\n\n没有图片的正文。"
    assert rewrite_embedded_images_with_prefix(plain, "/api/review/assignments/9/img") == plain
    md = f"![一]({PNG_DATA_URI})\n\n![二]({PNG_DATA_URI})"
    assert rewrite_embedded_images_with_prefix(md, "/api/review/assignments/9/img/") == (
        "![一](/api/review/assignments/9/img/1)\n\n![二](/api/review/assignments/9/img/2)"
    )
