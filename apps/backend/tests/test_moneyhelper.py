"""Moneyhelper 总览与记账：私有账目、按月筛选、汇总与越权隔离。"""

from __future__ import annotations

from datetime import date

import pytest
from conftest import auth_headers, register_user
from httpx import AsyncClient


async def _post(
    client: AsyncClient,
    user: dict,
    *,
    day: date,
    item: str,
    category: str,
    amount: float,
) -> dict:
    res = await client.post(
        "/api/moneyhelper/transactions",
        json={"date": day.isoformat(), "item": item, "category": category, "amount": amount},
        headers=auth_headers(user),
    )
    assert res.status_code == 201, res.text
    return res.json()


@pytest.mark.asyncio
async def test_moneyhelper_flow_and_isolation(client: AsyncClient, test_user: dict) -> None:
    today = date.today()
    month = today.strftime("%Y-%m")
    first = await _post(
        client, test_user, day=today, item="工资", category="工资", amount=8000
    )
    await _post(client, test_user, day=today, item="午饭", category="餐饮", amount=-32.5)
    await _post(client, test_user, day=today, item="地铁", category="交通", amount=-6)

    overview = await client.get("/api/moneyhelper/overview", headers=auth_headers(test_user))
    assert overview.status_code == 200, overview.text
    data = overview.json()
    assert data["month"] == month
    assert data["totals"] == {"income": 8000.0, "expense": 38.5, "balance": 7961.5, "count": 3}
    assert data["monthly"] == data["totals"]
    assert len(data["trend"]) == 6 and data["trend"][-1]["month"] == month
    assert data["trend"][-1]["income"] == 8000.0 and data["trend"][-1]["expense"] == 38.5
    cats = {row["category"]: row for row in data["categories"]}
    assert set(cats) == {"餐饮", "交通"}
    assert cats["餐饮"]["amount"] == 32.5
    assert sum(row["share"] for row in data["categories"]) == pytest.approx(100.0, abs=0.2)
    assert len(data["recent"]) == 3

    ledger = await client.get(
        f"/api/moneyhelper/transactions?month={month}", headers=auth_headers(test_user)
    )
    assert ledger.status_code == 200, ledger.text
    body = ledger.json()
    assert body["total"] == 3 and body["summary"]["balance"] == 7961.5
    assert [row["item"] for row in body["items"]].count("工资") == 1

    updated = await client.put(
        f"/api/moneyhelper/transactions/{first['id']}",
        json={"date": today.isoformat(), "item": "兼职工资", "category": "兼职", "amount": 8200},
        headers=auth_headers(test_user),
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["amount"] == 8200.0
    assert updated.json()["item"] == "兼职工资"

    other = await register_user(client, email="money-other@example.com", username="moneyother")
    hidden = await client.get(
        f"/api/moneyhelper/transactions?month={month}", headers=auth_headers(other)
    )
    assert hidden.status_code == 200 and hidden.json()["items"] == []
    denied = await client.put(
        f"/api/moneyhelper/transactions/{first['id']}",
        json={"date": today.isoformat(), "item": "偷改", "category": "其他", "amount": 1},
        headers=auth_headers(other),
    )
    assert denied.status_code == 404
    denied_del = await client.delete(
        f"/api/moneyhelper/transactions/{first['id']}", headers=auth_headers(other)
    )
    assert denied_del.status_code == 404

    deleted = await client.delete(
        f"/api/moneyhelper/transactions/{first['id']}", headers=auth_headers(test_user)
    )
    assert deleted.status_code == 200 and deleted.json() == {"ok": True}
    after = await client.get(
        f"/api/moneyhelper/transactions?month={month}", headers=auth_headers(test_user)
    )
    assert after.json()["total"] == 2


@pytest.mark.asyncio
async def test_moneyhelper_validation_and_auth(client: AsyncClient, test_user: dict) -> None:
    assert (await client.get("/api/moneyhelper/overview")).status_code == 401

    headers = auth_headers(test_user)
    zero = await client.post(
        "/api/moneyhelper/transactions",
        json={"date": date.today().isoformat(), "item": "零钱", "category": "其他", "amount": 0},
        headers=headers,
    )
    assert zero.status_code == 422
    blank = await client.post(
        "/api/moneyhelper/transactions",
        json={"date": date.today().isoformat(), "item": "   ", "category": "其他", "amount": 10},
        headers=headers,
    )
    assert blank.status_code == 422
    bad_month = await client.get(
        "/api/moneyhelper/transactions?month=2026-13", headers=headers
    )
    assert bad_month.status_code == 422
    bad_overview = await client.get(
        "/api/moneyhelper/overview?month=2026-13", headers=headers
    )
    assert bad_overview.status_code == 422
    explicit = await client.get(
        "/api/moneyhelper/overview?month=2026-01", headers=headers
    )
    assert explicit.status_code == 200 and explicit.json()["month"] == "2026-01"
    assert explicit.json()["trend"][-1]["month"] == "2026-01"
    assert len(explicit.json()["trend"]) == 6
