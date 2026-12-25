"""Integration tests for the library module.

Two groups:

- List CRUD (owner-only):
  POST /reading-lists, GET /reading-lists, GET /reading-lists/{id},
  PATCH /reading-lists/{id}, DELETE /reading-lists/{id}
- Item lifecycle (idempotent add/remove):
  POST /reading-lists/{id}/items, DELETE /reading-lists/{id}/items/{rid}

Cross-tenant / cross-user isolation: a list is only visible to its
owner; another user gets 404 on every operation.
"""

from __future__ import annotations

from conftest import auth_headers, register_user
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.submission.models import Submission
from app.models import User


async def _grant_published_work(db: AsyncSession, user: dict) -> None:
    row = await db.get(User, int(user["user_id"]))
    assert row is not None
    db.add(
        Submission(
            tenant_id=row.tenant_id,
            resource_id=None,
            submitted_by=row.id,
            title="已发布作品",
            type="paper",
            authors=["Test"],
            year=2026,
            discipline="physics",
            tags=[],
            abstract="用于公开专栏资格测试。",
            preview="摘要",
            status="accepted",
        )
    )
    await db.commit()


_RESOURCE_PAYLOAD = {
    "type": "paper",
    "title": "Reading-list test resource",
    "authors": ["Alice Author"],
    "year": 2024,
    "discipline": "physics",
    "tags": ["test"],
    "abstract": "An abstract for the test resource.",
    "preview": "A preview for the test resource.",
}


async def _create_resource(client: AsyncClient, admin: dict) -> int:
    """Helper: create a catalog Resource (admin only) and return its id."""
    response = await client.post(
        "/api/catalog", json=_RESOURCE_PAYLOAD, headers=auth_headers(admin)
    )
    response.raise_for_status()
    return response.json()["id"]


async def _create_list(
    client: AsyncClient,
    user: dict,
    name: str = "My Reading List",
    description: str | None = "A test list",
    visibility: str | None = None,
) -> dict:
    payload: dict = {"name": name, "description": description}
    if visibility is not None:
        payload["visibility"] = visibility
    response = await client.post(
        "/api/reading-lists",
        json=payload,
        headers=auth_headers(user),
    )
    response.raise_for_status()
    return response.json()


# ---------------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------------


async def test_list_endpoint_requires_auth(client: AsyncClient) -> None:
    response = await client.get("/api/reading-lists")
    assert response.status_code == 401


async def test_create_requires_auth(client: AsyncClient) -> None:
    response = await client.post("/api/reading-lists", json={"name": "x"})
    assert response.status_code == 401


# ---------------------------------------------------------------------------
# List CRUD
# ---------------------------------------------------------------------------


async def test_create_list_defaults(client: AsyncClient, test_user: dict) -> None:
    """POST returns 201 with the new list and empty items."""
    response = await client.post(
        "/api/reading-lists",
        json={"name": "Papers", "description": "For later"},
        headers=auth_headers(test_user),
    )
    assert response.status_code == 201
    body = response.json()
    assert body["id"] > 0
    assert body["name"] == "Papers"
    assert body["description"] == "For later"
    assert body["items"] == []
    assert body["created_at"]
    assert body["updated_at"]


async def test_create_rejects_empty_name(client: AsyncClient, test_user: dict) -> None:
    response = await client.post(
        "/api/reading-lists",
        json={"name": ""},
        headers=auth_headers(test_user),
    )
    assert response.status_code == 422


async def test_create_duplicate_name_409(client: AsyncClient, test_user: dict) -> None:
    await _create_list(client, test_user, name="Dup")
    response = await client.post(
        "/api/reading-lists",
        json={"name": "Dup"},
        headers=auth_headers(test_user),
    )
    assert response.status_code == 409
    assert "already exists" in response.json()["detail"]


async def test_list_my_lists_empty(client: AsyncClient, test_user: dict) -> None:
    response = await client.get("/api/reading-lists", headers=auth_headers(test_user))
    assert response.status_code == 200
    body = response.json()
    assert body["data"] == []
    assert body["meta"]["total"] == 0


async def test_list_my_lists_pagination(client: AsyncClient, test_user: dict) -> None:
    """Lists are returned newest first; pagination meta reflects total."""
    for i in range(3):
        await _create_list(client, test_user, name=f"L{i}")
    response = await client.get(
        "/api/reading-lists?page=1&page_size=2", headers=auth_headers(test_user)
    )
    assert response.status_code == 200
    body = response.json()
    assert body["meta"]["total"] == 3
    assert body["meta"]["page_size"] == 2
    assert body["meta"]["total_pages"] == 2
    assert len(body["data"]) == 2
    # List view excludes items; item_count is computed
    assert "items" not in body["data"][0]
    assert body["data"][0]["item_count"] == 0


async def test_get_list_owner(client: AsyncClient, test_user: dict) -> None:
    created = await _create_list(client, test_user)
    response = await client.get(
        f"/api/reading-lists/{created['id']}", headers=auth_headers(test_user)
    )
    assert response.status_code == 200
    assert response.json()["id"] == created["id"]
    assert response.json()["is_owner"] is True


async def test_get_private_list_other_user_403(client: AsyncClient, test_user: dict) -> None:
    """Another registered user cannot see someone else's private list (403, not 404)."""
    created = await _create_list(client, test_user)
    # Register a second user
    second = await register_user(client, email="other@example.com", username="otheruser")
    response = await client.get(
        f"/api/reading-lists/{created['id']}",
        headers={"Authorization": f"Bearer {second['token']}"},
    )
    assert response.status_code == 403


async def test_get_private_list_anonymous_403(client: AsyncClient, test_user: dict) -> None:
    """Anonymous visitor cannot read a private list; 403 drives the login jump."""
    created = await _create_list(client, test_user)
    response = await client.get(f"/api/reading-lists/{created['id']}")
    assert response.status_code == 403


async def test_get_list_404(client: AsyncClient, test_user: dict) -> None:
    response = await client.get("/api/reading-lists/99999", headers=auth_headers(test_user))
    assert response.status_code == 404


async def test_public_list_readable_by_other_user(
    client: AsyncClient, test_user: dict, db_session: AsyncSession
) -> None:
    await _grant_published_work(db_session, test_user)
    created = await _create_list(client, test_user, name="Shared", visibility="public")
    second = await register_user(client, email="pub@example.com", username="pubuser")
    response = await client.get(
        f"/api/reading-lists/{created['id']}",
        headers={"Authorization": f"Bearer {second['token']}"},
    )
    assert response.status_code == 200
    assert response.json()["visibility"] == "public"
    assert response.json()["is_owner"] is False


async def test_public_list_readable_by_anonymous(
    client: AsyncClient, test_user: dict, db_session: AsyncSession
) -> None:
    await _grant_published_work(db_session, test_user)
    created = await _create_list(client, test_user, name="Anon Shared", visibility="public")
    response = await client.get(f"/api/reading-lists/{created['id']}")
    assert response.status_code == 200
    assert response.json()["is_owner"] is False


async def test_public_listing_exposes_only_public(
    client: AsyncClient, test_user: dict, db_session: AsyncSession
) -> None:
    await _grant_published_work(db_session, test_user)
    public = await _create_list(client, test_user, name="Open Shelf", visibility="public")
    private = await _create_list(client, test_user, name="Private Shelf")
    response = await client.get("/api/reading-lists/public")
    assert response.status_code == 200
    ids = [row["id"] for row in response.json()["data"]]
    assert public["id"] in ids
    assert private["id"] not in ids


async def test_patch_visibility(
    client: AsyncClient, test_user: dict, db_session: AsyncSession
) -> None:
    await _grant_published_work(db_session, test_user)
    created = await _create_list(client, test_user, name="Going Public")
    response = await client.patch(
        f"/api/reading-lists/{created['id']}",
        json={"visibility": "public"},
        headers=auth_headers(test_user),
    )
    assert response.status_code == 200
    assert response.json()["visibility"] == "public"


async def test_update_list(client: AsyncClient, test_user: dict) -> None:
    created = await _create_list(client, test_user, name="Old", description="old desc")
    response = await client.patch(
        f"/api/reading-lists/{created['id']}",
        json={"name": "New", "description": "new desc"},
        headers=auth_headers(test_user),
    )
    assert response.status_code == 200
    body = response.json()
    assert body["name"] == "New"
    assert body["description"] == "new desc"


async def test_update_partial(client: AsyncClient, test_user: dict) -> None:
    """Partial update leaves other fields untouched."""
    created = await _create_list(client, test_user, name="Keep", description="keep desc")
    response = await client.patch(
        f"/api/reading-lists/{created['id']}",
        json={"description": "new desc"},
        headers=auth_headers(test_user),
    )
    assert response.status_code == 200
    body = response.json()
    assert body["name"] == "Keep"
    assert body["description"] == "new desc"


async def test_update_to_duplicate_name_409(client: AsyncClient, test_user: dict) -> None:
    await _create_list(client, test_user, name="A")
    b = await _create_list(client, test_user, name="B")
    response = await client.patch(
        f"/api/reading-lists/{b['id']}",
        json={"name": "A"},
        headers=auth_headers(test_user),
    )
    assert response.status_code == 409


async def test_delete_list(client: AsyncClient, test_user: dict) -> None:
    created = await _create_list(client, test_user)
    response = await client.delete(
        f"/api/reading-lists/{created['id']}", headers=auth_headers(test_user)
    )
    assert response.status_code == 200
    # Subsequent GET → 404
    assert (
        await client.get(f"/api/reading-lists/{created['id']}", headers=auth_headers(test_user))
    ).status_code == 404


async def test_delete_other_user_404(client: AsyncClient, test_user: dict) -> None:
    created = await _create_list(client, test_user)
    second = await register_user(client, email="other2@example.com", username="other2user")
    response = await client.delete(
        f"/api/reading-lists/{created['id']}",
        headers={"Authorization": f"Bearer {second['token']}"},
    )
    assert response.status_code == 404
    # Owner can still see the list (delete didn't happen)
    assert (
        await client.get(f"/api/reading-lists/{created['id']}", headers=auth_headers(test_user))
    ).status_code == 200


# ---------------------------------------------------------------------------
# Item lifecycle
# ---------------------------------------------------------------------------


async def test_add_item(client: AsyncClient, test_user: dict, admin_user: dict) -> None:
    rid = await _create_resource(client, admin_user)
    created = await _create_list(client, test_user)
    response = await client.post(
        f"/api/reading-lists/{created['id']}/items",
        json={"resource_id": rid},
        headers=auth_headers(test_user),
    )
    assert response.status_code == 201
    body = response.json()
    assert len(body["items"]) == 1
    item = body["items"][0]
    assert item["resource_id"] == rid
    assert item["resource"]["id"] == rid
    assert item["resource"]["title"] == _RESOURCE_PAYLOAD["title"]
    assert item["added_at"]


async def test_my_library_item_ids_one_request(
    client: AsyncClient, test_user: dict, admin_user: dict
) -> None:
    """详情页「已收藏」状态一次拿齐，不按合集逐个请求。"""
    rid = await _create_resource(client, admin_user)
    first = await _create_list(client, test_user, name="One")
    second = await _create_list(client, test_user, name="Two")
    for list_id in (first["id"], second["id"]):
        added = await client.post(
            f"/api/reading-lists/{list_id}/items",
            json={"resource_id": rid},
            headers=auth_headers(test_user),
        )
        assert added.status_code == 201

    response = await client.get("/api/reading-lists/item-ids", headers=auth_headers(test_user))
    assert response.status_code == 200
    assert response.json()["resource_ids"] == [rid]

    # 未登录不能拿到任何人的收藏集合。
    assert (await client.get("/api/reading-lists/item-ids")).status_code == 401


async def test_add_item_idempotent(client: AsyncClient, test_user: dict, admin_user: dict) -> None:
    """Re-adding the same resource returns 201 with one item (no dup)."""
    rid = await _create_resource(client, admin_user)
    created = await _create_list(client, test_user)
    first = await client.post(
        f"/api/reading-lists/{created['id']}/items",
        json={"resource_id": rid},
        headers=auth_headers(test_user),
    )
    assert first.status_code == 201
    second = await client.post(
        f"/api/reading-lists/{created['id']}/items",
        json={"resource_id": rid},
        headers=auth_headers(test_user),
    )
    assert second.status_code == 201
    body = second.json()
    assert len(body["items"]) == 1


async def test_add_item_unknown_resource_404(client: AsyncClient, test_user: dict) -> None:
    created = await _create_list(client, test_user)
    response = await client.post(
        f"/api/reading-lists/{created['id']}/items",
        json={"resource_id": 99999},
        headers=auth_headers(test_user),
    )
    assert response.status_code == 404
    assert "Resource" in response.json()["detail"]


async def test_add_item_to_other_user_list_404(
    client: AsyncClient, test_user: dict, admin_user: dict
) -> None:
    rid = await _create_resource(client, admin_user)
    created = await _create_list(client, test_user)
    second = await register_user(client, email="other3@example.com", username="other3user")
    response = await client.post(
        f"/api/reading-lists/{created['id']}/items",
        json={"resource_id": rid},
        headers={"Authorization": f"Bearer {second['token']}"},
    )
    assert response.status_code == 404


async def test_remove_item(client: AsyncClient, test_user: dict, admin_user: dict) -> None:
    rid = await _create_resource(client, admin_user)
    created = await _create_list(client, test_user)
    await client.post(
        f"/api/reading-lists/{created['id']}/items",
        json={"resource_id": rid},
        headers=auth_headers(test_user),
    )
    response = await client.delete(
        f"/api/reading-lists/{created['id']}/items/{rid}",
        headers=auth_headers(test_user),
    )
    assert response.status_code == 204
    # Subsequent list GET shows zero items
    detail = await client.get(
        f"/api/reading-lists/{created['id']}", headers=auth_headers(test_user)
    )
    assert detail.json()["items"] == []


async def test_remove_item_idempotent(client: AsyncClient, test_user: dict) -> None:
    """Removing an item that isn't in the list is a 204 no-op."""
    rid = 12345  # doesn't need to exist for remove (no resource lookup)
    created = await _create_list(client, test_user)
    response = await client.delete(
        f"/api/reading-lists/{created['id']}/items/{rid}",
        headers=auth_headers(test_user),
    )
    assert response.status_code == 204


async def test_remove_item_other_user_404(
    client: AsyncClient, test_user: dict, admin_user: dict
) -> None:
    rid = await _create_resource(client, admin_user)
    created = await _create_list(client, test_user)
    await client.post(
        f"/api/reading-lists/{created['id']}/items",
        json={"resource_id": rid},
        headers=auth_headers(test_user),
    )
    second = await register_user(client, email="other4@example.com", username="other4user")
    response = await client.delete(
        f"/api/reading-lists/{created['id']}/items/{rid}",
        headers={"Authorization": f"Bearer {second['token']}"},
    )
    assert response.status_code == 404


async def test_delete_list_cascades_items(
    client: AsyncClient, test_user: dict, admin_user: dict
) -> None:
    """Deleting a list removes all its items (cascade)."""
    rid = await _create_resource(client, admin_user)
    created = await _create_list(client, test_user)
    await client.post(
        f"/api/reading-lists/{created['id']}/items",
        json={"resource_id": rid},
        headers=auth_headers(test_user),
    )
    delete = await client.delete(
        f"/api/reading-lists/{created['id']}", headers=auth_headers(test_user)
    )
    assert delete.status_code == 200
    assert (
        await client.get(f"/api/reading-lists/{created['id']}", headers=auth_headers(test_user))
    ).status_code == 404


async def test_item_count_in_list_view(
    client: AsyncClient, test_user: dict, admin_user: dict
) -> None:
    """The list view's item_count reflects added items."""
    rid = await _create_resource(client, admin_user)
    created = await _create_list(client, test_user)
    await client.post(
        f"/api/reading-lists/{created['id']}/items",
        json={"resource_id": rid},
        headers=auth_headers(test_user),
    )
    response = await client.get("/api/reading-lists", headers=auth_headers(test_user))
    body = response.json()
    assert body["meta"]["total"] == 1
    assert body["data"][0]["item_count"] == 1
    # items should NOT be in the list view (excluded)
    assert "items" not in body["data"][0]


async def test_series_subscription_is_idempotent_and_counts_readers(
    client: AsyncClient, test_user: dict, db_session: AsyncSession
) -> None:
    """A reader can subscribe/unsubscribe; the owner cannot subscribe to self."""
    await _grant_published_work(db_session, test_user)
    created = await _create_list(client, test_user, name="Series A", visibility="public")
    reader = await register_user(client, email="series-reader@example.com", username="seriesreader")

    anonymous = await client.get(f"/api/reading-lists/{created['id']}/subscription")
    assert anonymous.status_code == 200
    assert anonymous.json() == {"subscribed": False, "subscriber_count": 0}

    first = await client.post(
        f"/api/reading-lists/{created['id']}/subscribe", headers=auth_headers(reader)
    )
    assert first.status_code == 200
    assert first.json() == {"subscribed": True, "subscriber_count": 1}

    second = await client.post(
        f"/api/reading-lists/{created['id']}/subscribe", headers=auth_headers(reader)
    )
    assert second.json()["subscriber_count"] == 1

    detail = await client.get(f"/api/reading-lists/{created['id']}", headers=auth_headers(reader))
    assert detail.json()["is_subscribed"] is True
    assert detail.json()["subscriber_count"] == 1

    owner_detail = await client.get(
        f"/api/reading-lists/{created['id']}", headers=auth_headers(test_user)
    )
    assert owner_detail.json()["is_subscribed"] is False
    assert owner_detail.json()["subscriber_count"] == 1

    self_subscribe = await client.post(
        f"/api/reading-lists/{created['id']}/subscribe", headers=auth_headers(test_user)
    )
    assert self_subscribe.status_code == 400

    removed = await client.delete(
        f"/api/reading-lists/{created['id']}/subscribe", headers=auth_headers(reader)
    )
    assert removed.json() == {"subscribed": False, "subscriber_count": 0}


async def test_private_series_cannot_be_subscribed(client: AsyncClient, test_user: dict) -> None:
    created = await _create_list(client, test_user, name="Private Series")
    reader = await register_user(
        client, email="private-reader@example.com", username="privateseriesreader"
    )
    response = await client.post(
        f"/api/reading-lists/{created['id']}/subscribe", headers=auth_headers(reader)
    )
    assert response.status_code == 403


async def test_series_update_notifies_subscribers(
    client: AsyncClient, test_user: dict, db_session: AsyncSession, admin_user: dict
) -> None:
    """Adding a public work to a public series sends one in-app card, not none."""
    rid = await _create_resource(client, admin_user)
    await _grant_published_work(db_session, test_user)
    created = await _create_list(client, test_user, name="Series Updates", visibility="public")
    reader = await register_user(client, email="series-notify@example.com", username="seriesnotify")
    subscribe = await client.post(
        f"/api/reading-lists/{created['id']}/subscribe", headers=auth_headers(reader)
    )
    assert subscribe.status_code == 200

    add = await client.post(
        f"/api/reading-lists/{created['id']}/items",
        json={"resource_id": rid},
        headers=auth_headers(test_user),
    )
    assert add.status_code == 201

    inbox = await client.get("/api/notifications", headers=auth_headers(reader))
    assert inbox.status_code == 200
    cards = [row for row in inbox.json()["data"] if row["type"] == "series.update"]
    assert len(cards) == 1
    assert cards[0]["related_type"] == "reading_list"
    assert cards[0]["related_id"] == str(created["id"])
    assert cards[0]["title"] == "系列更新：Reading-list test resource"


async def test_subscribed_series_shelf_lists_only_public_active_subscriptions(
    client: AsyncClient, test_user: dict, db_session: AsyncSession
) -> None:
    """The reader's own shelf is not a back door to private series or stale rows."""
    await _grant_published_work(db_session, test_user)
    public = await _create_list(client, test_user, name="Shelf Public", visibility="public")
    private = await _create_list(client, test_user, name="Shelf Private")
    reader = await register_user(client, email="series-shelf@example.com", username="seriesshelf")

    anonymous = await client.get("/api/reading-lists/subscribed")
    assert anonymous.status_code == 401

    subscribed = await client.post(
        f"/api/reading-lists/{public['id']}/subscribe", headers=auth_headers(reader)
    )
    assert subscribed.status_code == 200

    shelf = await client.get("/api/reading-lists/subscribed", headers=auth_headers(reader))
    assert shelf.status_code == 200
    names = [row["name"] for row in shelf.json()["data"]]
    assert names == ["Shelf Public"]
    row = shelf.json()["data"][0]
    assert row["subscriber_count"] == 1
    assert row["owner_username"] == test_user["username"]
    assert private["name"] not in names

    removed = await client.delete(
        f"/api/reading-lists/{public['id']}/subscribe", headers=auth_headers(reader)
    )
    assert removed.status_code == 200
    empty = await client.get("/api/reading-lists/subscribed", headers=auth_headers(reader))
    assert empty.json()["data"] == []


async def test_patch_private_to_public_requires_published_work(
    client: AsyncClient, test_user: dict
) -> None:
    created = await _create_list(client, test_user, name="Sneaky Public")
    response = await client.patch(
        f"/api/reading-lists/{created['id']}",
        json={"visibility": "public"},
        headers=auth_headers(test_user),
    )
    assert response.status_code == 403


async def test_patch_private_to_public_enforces_three_list_cap(
    client: AsyncClient, test_user: dict, db_session: AsyncSession
) -> None:
    await _grant_published_work(db_session, test_user)
    for idx in range(3):
        await _create_list(client, test_user, name=f"Open {idx}", visibility="public")
    extra = await _create_list(client, test_user, name="Private Extra")
    response = await client.patch(
        f"/api/reading-lists/{extra['id']}",
        json={"visibility": "public"},
        headers=auth_headers(test_user),
    )
    assert response.status_code == 409
