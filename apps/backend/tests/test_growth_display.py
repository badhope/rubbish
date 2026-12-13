"""The wall is a public projection. XP receipts describe only the current action."""

from conftest import auth_headers
from httpx import AsyncClient
from sqlalchemy import select

from app.domain.gamification.models import UserAchievement
from app.domain.gamification.showcase import author_medals
from app.models import User
from tests.test_comments import _create_resource


async def test_wall_owner_privacy_and_receipts(
    client: AsyncClient, test_user, admin_user, db_session
):
    uid = test_user["user_id"]
    headers = auth_headers(test_user)
    profile = f"/api/users/{test_user['username']}/public"
    rid = await _create_resource(client, admin_user, "Visible work")
    request = {"headers": headers, "json": {"resource_id": rid, "body": "这段观察有意思。"}}
    first = await client.post("/api/comments", **request)
    assert first.status_code == 201, first.text
    assert first.json()["xp_awarded"] == 2
    for i in range(5):
        request["json"]["body"] = f"观察补充 {i}"
        last = await client.post("/api/comments", **request)
        assert last.status_code == 201
    assert last.json()["xp_awarded"] == 0
    for expected in (2, 0):
        read = await client.post(f"/api/reader/history/{rid}", headers=headers)
        assert read.json()["xp_awarded"] == expected
        checkin = await client.post("/api/gamification/wallet/checkin", headers=headers)
        assert checkin.json()["xp_awarded"] == expected

    me = (await client.get("/api/gamification/me?full=1", headers=headers)).json()
    assert "comment.first" in [m["key"] for m in me["badges"] if m["unlocked"]]
    user = await db_session.scalar(select(User).where(User.id == uid))
    for key in ["read.10", "explore.night"]:
        db_session.add(UserAchievement(tenant_id=user.tenant_id, user_id=uid, badge_key=key))
    await db_session.commit()
    prefs = {
        "visible": True,
        "primary": "comment.first",
        "featured": ["comment.first", "read.10"],
        "hidden": [],
    }

    async def save(status=200, **change):
        result = await client.put(
            "/api/gamification/showcase", headers=headers, json={**prefs, **change}
        )
        assert result.status_code == status, result.text

    await save(422, primary="read.100")
    await save(422, featured=["comment.first", "read.100"])
    await save(422, featured=["comment.first", "explore.night"])
    await save(422, hidden=["comment.first"])
    await save(422, featured=["comment.first"] * 2)
    await save(422, featured=["comment.first"] * 6)
    await save()
    other = await client.put(
        "/api/gamification/showcase", headers=auth_headers(admin_user), json=prefs
    )
    assert other.status_code == 422
    public = (await client.get(profile)).json()
    assert public["featured_badges"] == prefs["featured"]
    assert public["primary_badge"] == "comment.first"
    assert "explore.night" not in str(public)
    rates = (await client.get("/api/gamification/medal-rates")).json()
    assert 0 < rates["comment.first"] <= 100
    assert "explore.night" not in rates
    listing = f"/api/comments?resource_id={rid}"
    comment = (await client.get(listing)).json()["data"][0]
    assert comment["primary_badge"]["key"] == "comment.first"
    assert "xp_awarded" not in comment
    topic = await client.post(
        "/api/forum/topics",
        json={"title": "一篇作品的想法", "body": "有个问题想讨论"},
        headers=headers,
    )
    assert topic.status_code == 201, topic.text
    assert topic.json()["author"]["primary_badge"]["key"] == "comment.first"
    assert topic.json()["xp_awarded"] == 5
    path = f"/api/forum/topics/{topic.json()['id']}/replies"
    reply = await client.post(path, json={"body": "补充一个想法"}, headers=headers)
    assert reply.json()["xp_awarded"] == 2
    assert reply.json()["author"]["primary_badge"]["key"] == "comment.first"
    assert await author_medals(db_session, user.tenant_id, {uid: "someone_else"}) == {}
    shown = await author_medals(db_session, user.tenant_id, {uid: test_user["username"]})
    assert [m["key"] for m in shown[uid]] == prefs["featured"]
    await save(featured=["comment.first"], hidden=["read.10"])
    assert "read.10" not in str((await client.get(profile)).json()["badges"])
    await save(visible=False)
    hidden = (await client.get(profile)).json()
    assert hidden["badges"] == [] and not hidden["stats"]["badges"]
    assert hidden["primary_badge"] is None and not hidden["featured_badges"]
    assert not (await client.get(listing)).json()["data"][0]["primary_badge"]
    assert not (await client.get(path)).json()[0]["author"]["primary_badge"]
    assert await author_medals(db_session, user.tenant_id, {uid: test_user["username"]}) == {}
    await save()
    await client.patch("/api/users/me", json={"profile_visibility": "private"}, headers=headers)
    assert not (await client.get(listing)).json()["data"][0]["primary_badge"]
    assert (await client.get(profile)).status_code == 404


async def test_anniversary_and_hundred_are_badges_only(db_session, test_user):
    from datetime import timedelta

    from app.core.time import utcnow
    from app.domain.gamification.service import collect_metrics, evaluate_badges

    user = await db_session.get(User, test_user["user_id"])
    original_xp = user.xp
    user.created_at = utcnow() - timedelta(days=366)
    metrics = await collect_metrics(db_session, user)
    assert metrics["membership_years"] == 1
    metrics["completed_reads"] = 100
    earned = {m.badge_key for m in await evaluate_badges(db_session, user, metrics=metrics)}
    assert {"read.100", "member.1"} <= earned and "member.3" not in earned
    metrics["membership_years"] = 3
    assert [m.badge_key for m in await evaluate_badges(db_session, user, metrics=metrics)] == [
        "member.3"
    ]
    assert user.xp == original_xp
