"""GitHub Star claim — server-side verification and one-time XP."""

from __future__ import annotations

from types import SimpleNamespace

import pytest
from conftest import auth_headers, register_user
from httpx import AsyncClient

from app.domain.gamification import github_star


class _Response:
    def __init__(self, status_code: int, payload: object):
        self.status_code = status_code
        self._payload = payload

    def json(self) -> object:
        return self._payload


class _FakeClient:
    def __init__(self, *args, **kwargs):
        self.calls = 0

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    async def get(self, *args, **kwargs):
        self.calls += 1
        return _Response(
            200,
            [
                {"login": "someone-else"},
                {"login": "Night-Reader"},
            ],
        )


def test_normalize_login_accepts_github_handles() -> None:
    assert github_star.normalize_login(" @Night-Reader ") == "Night-Reader"
    assert github_star.normalize_login("a") == "a"
    with pytest.raises(ValueError):
        github_star.normalize_login("not a handle")
    with pytest.raises(ValueError):
        github_star.normalize_login("-leading-hyphen")


@pytest.mark.asyncio
async def test_check_star_reports_unavailable_without_token(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        github_star,
        "get_settings",
        lambda: SimpleNamespace(github_star_token=""),
    )
    result = await github_star.check_star("badhope/si6", "night-reader")
    assert result.status == "unavailable"


@pytest.mark.asyncio
async def test_check_star_matches_login_case_insensitively(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        github_star,
        "get_settings",
        lambda: SimpleNamespace(github_star_token="test-token"),
    )
    monkeypatch.setattr(github_star.httpx, "AsyncClient", _FakeClient)
    result = await github_star.check_star("badhope/si6", "night-reader")
    assert result.status == "starred"


@pytest.mark.asyncio
async def test_star_claim_awards_xp_only_once(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    user = await register_user(client, email="star@example.com", username="staruser")
    headers = auth_headers(user)

    async def fake_check(repo: str, username: str):
        assert repo == "badhope/si6"
        assert username == "night-reader"
        return github_star.StarCheck("starred")

    monkeypatch.setattr(github_star, "check_star", fake_check)
    # Route imports the module object; patching the module function is enough.
    from app.interfaces.http.gamification import routes as gamification_routes

    monkeypatch.setattr(
        gamification_routes,
        "get_settings",
        lambda: SimpleNamespace(
            github_star_repo="badhope/si6",
            github_star_token="test-token",
            github_star_url="https://github.com/badhope/si6",
        ),
    )

    first = await client.post(
        "/api/gamification/github/star", json={"username": "@night-reader"}, headers=headers
    )
    assert first.status_code == 200, first.text
    body = first.json()
    assert body["status"] == "verified"
    assert body["reward_xp"] == 25
    assert body["balance_xp"] == 35  # register 10 + star 25

    second = await client.post(
        "/api/gamification/github/star", json={"username": "night-reader"}, headers=headers
    )
    assert second.status_code == 200, second.text
    assert second.json()["already_claimed"] is True
    assert second.json()["balance_xp"] == 35


@pytest.mark.asyncio
async def test_star_claim_refuses_a_github_account_already_bound(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    first = await register_user(client, email="star-one@example.com", username="starone")
    second = await register_user(client, email="star-two@example.com", username="startwo")

    async def fake_check(repo: str, username: str):
        return github_star.StarCheck("starred")

    monkeypatch.setattr(github_star, "check_star", fake_check)
    from app.interfaces.http.gamification import routes as gamification_routes

    monkeypatch.setattr(
        gamification_routes,
        "get_settings",
        lambda: SimpleNamespace(
            github_star_repo="badhope/si6",
            github_star_token="test-token",
            github_star_url="https://github.com/badhope/si6",
        ),
    )
    first_claim = await client.post(
        "/api/gamification/github/star",
        json={"username": "Night-Reader"},
        headers=auth_headers(first),
    )
    assert first_claim.status_code == 200, first_claim.text
    assert first_claim.json()["github_username"] == "night-reader"

    second_claim = await client.post(
        "/api/gamification/github/star",
        json={"username": "night-reader"},
        headers=auth_headers(second),
    )
    assert second_claim.status_code == 409, second_claim.text
