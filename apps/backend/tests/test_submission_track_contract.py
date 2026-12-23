"""论文子类型（研究长文 / 荒诞写作）的投稿协议回归。

设计口径见 docs/SITE_CHARTER.zh-CN.md 与 app/core/tracks.py：
serious / absurd 是 paper 轨的两种写法，不是已下线的历史字段。
"""

from httpx import AsyncClient


def _paper_payload(**overrides: object) -> dict[str, object]:
    data: dict[str, object] = {
        "title": "荒诞写作协议回归",
        "type": "paper",
        "track": "absurd",
        "authors": ["testuser"],
        "year": 2026,
        "discipline": "哲学",
        "abstract": "用严格论文格式论证一个荒诞命题，验证投稿协议保留 absurd 子类型。",
        "keywords": ["荒诞写作"],
    }
    data.update(overrides)
    return data


async def test_submission_keeps_absurd_paper_subtype(
    client: AsyncClient, test_user: dict[str, object]
) -> None:
    headers = {"Authorization": f"Bearer {test_user['token']}"}
    created = await client.post(
        "/api/submissions",
        json=_paper_payload(),
        headers=headers,
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["type"] == "paper"
    assert body["track"] == "absurd"

    updated = await client.patch(
        f"/api/submissions/{body['id']}",
        json={"track": "serious"},
        headers=headers,
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["track"] == "serious"

    restored = await client.patch(
        f"/api/submissions/{body['id']}",
        json={"track": "absurd"},
        headers=headers,
    )
    assert restored.status_code == 200, restored.text
    assert restored.json()["track"] == "absurd"


async def test_submission_unknown_track_falls_back_to_serious(
    client: AsyncClient, test_user: dict[str, object]
) -> None:
    headers = {"Authorization": f"Bearer {test_user['token']}"}
    created = await client.post(
        "/api/submissions",
        json=_paper_payload(track="not-a-track"),
        headers=headers,
    )
    assert created.status_code == 201, created.text
    assert created.json()["track"] == "serious"
