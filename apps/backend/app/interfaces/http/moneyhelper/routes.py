"""Moneyhelper 财务助手的首批站内接口：总览与记账。

所有数据按登录用户隔离，只能读写自己的账目；不接外部账户，也不做投资建议。
金额正数为收入、负数为支出，数据库使用两位小数。
"""

from __future__ import annotations

import re
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_tenant_id
from app.core.db import get_db
from app.domain.moneyhelper.models import MoneyTransaction
from app.models import User

router = APIRouter(prefix="/moneyhelper", tags=["moneyhelper"])

_MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
_MAX_AMOUNT = Decimal("99999999.99")


def _amount(value: object) -> Decimal:
    try:
        parsed = Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError):
        raise ValueError("金额不合法") from None
    if not parsed.is_finite():
        raise ValueError("金额不合法")
    if abs(parsed) > _MAX_AMOUNT:
        raise ValueError("金额过大")
    parsed = parsed.quantize(Decimal("0.01"))
    if parsed == 0:
        raise ValueError("金额不能为 0")
    return parsed


class TransactionIn(BaseModel):
    date: date
    item: str = Field(min_length=1, max_length=80)
    category: str = Field(default="其他", min_length=1, max_length=30)
    amount: Decimal

    @field_validator("item", "category")
    @classmethod
    def _strip(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("内容不能为空")
        return cleaned

    @field_validator("amount", mode="before")
    @classmethod
    def _check_amount(cls, value: object) -> Decimal:
        return _amount(value)


class TransactionOut(BaseModel):
    id: int
    date: date
    item: str
    category: str
    amount: float
    created_at: datetime
    updated_at: datetime


class SummaryOut(BaseModel):
    income: float
    expense: float
    balance: float
    count: int


class TransactionListOut(BaseModel):
    items: list[TransactionOut]
    total: int
    summary: SummaryOut


class TrendPointOut(BaseModel):
    month: str
    income: float
    expense: float


class CategorySliceOut(BaseModel):
    category: str
    amount: float
    count: int
    share: float


class OverviewOut(BaseModel):
    month: str
    totals: SummaryOut
    monthly: SummaryOut
    trend: list[TrendPointOut]
    categories: list[CategorySliceOut]
    recent: list[TransactionOut]


def _out(row: MoneyTransaction) -> TransactionOut:
    return TransactionOut(
        id=row.id,
        date=row.date,
        item=row.item,
        category=row.category,
        amount=float(row.amount),
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


def _month_bounds(month: str) -> tuple[date, date]:
    if not _MONTH_RE.fullmatch(month):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="月份格式应为 YYYY-MM")
    year, mon = int(month[:4]), int(month[5:7])
    start = date(year, mon, 1)
    if mon == 12:
        end = date(year + 1, 1, 1)
    else:
        end = date(year, mon + 1, 1)
    return start, end


def _shift_month(year: int, mon: int, delta: int) -> tuple[int, int]:
    index = year * 12 + (mon - 1) + delta
    return index // 12, index % 12 + 1


def _summary(
    income: object, expense: object, count: int
) -> SummaryOut:
    inc = float(Decimal(str(income or 0)))
    exp = float(Decimal(str(expense or 0)))
    return SummaryOut(income=inc, expense=exp, balance=round(inc - exp, 2), count=int(count or 0))


async def _get_owned(
    db: AsyncSession, tenant_id, user_id: int, tx_id: int
) -> MoneyTransaction:
    row = (
        await db.execute(
            select(MoneyTransaction).where(
                MoneyTransaction.id == tx_id,
                MoneyTransaction.tenant_id == tenant_id,
                MoneyTransaction.user_id == user_id,
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="账目不存在")
    return row


@router.get("/overview", response_model=OverviewOut)
async def get_overview(
    month: Annotated[str | None, Query(pattern=r"^\d{4}-(0[1-9]|1[0-2])$")] = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> OverviewOut:
    tenant_id = require_tenant_id()
    user_id = current_user.id
    if month is None:
        month = date.today().strftime("%Y-%m")
    month_start, next_month = _month_bounds(month)

    scope = (
        MoneyTransaction.tenant_id == tenant_id,
        MoneyTransaction.user_id == user_id,
    )

    totals_row = (
        await db.execute(
            select(
                func.coalesce(
                    func.sum(case((MoneyTransaction.amount > 0, MoneyTransaction.amount), else_=0)), 0
                ),
                func.coalesce(
                    func.sum(case((MoneyTransaction.amount < 0, -MoneyTransaction.amount), else_=0)), 0
                ),
                func.count(MoneyTransaction.id),
            ).where(*scope)
        )
    ).one()
    totals = _summary(totals_row[0], totals_row[1], totals_row[2])

    monthly_row = (
        await db.execute(
            select(
                func.coalesce(
                    func.sum(case((MoneyTransaction.amount > 0, MoneyTransaction.amount), else_=0)), 0
                ),
                func.coalesce(
                    func.sum(case((MoneyTransaction.amount < 0, -MoneyTransaction.amount), else_=0)), 0
                ),
                func.count(MoneyTransaction.id),
            ).where(
                *scope,
                MoneyTransaction.date >= month_start,
                MoneyTransaction.date < next_month,
            )
        )
    ).one()
    monthly = _summary(monthly_row[0], monthly_row[1], monthly_row[2])

    trend_months: list[str] = []
    anchor_year, anchor_month = int(month[:4]), int(month[5:7])
    for delta in range(-5, 1):
        y, m = _shift_month(anchor_year, anchor_month, delta)
        trend_months.append(f"{y:04d}-{m:02d}")
    trend_start, _ = _month_bounds(trend_months[0])
    trend_rows = (
        await db.execute(
            select(MoneyTransaction.date, MoneyTransaction.amount).where(
                *scope, MoneyTransaction.date >= trend_start, MoneyTransaction.date < next_month
            )
        )
    ).all()
    buckets = {m: [Decimal("0"), Decimal("0")] for m in trend_months}
    for row_date, amount in trend_rows:
        key = row_date.strftime("%Y-%m")
        if key not in buckets:
            continue
        if amount > 0:
            buckets[key][0] += amount
        else:
            buckets[key][1] += -amount
    trend = [
        TrendPointOut(month=key, income=float(vals[0]), expense=float(vals[1]))
        for key, vals in buckets.items()
    ]

    category_rows = (
        await db.execute(
            select(
                MoneyTransaction.category,
                func.coalesce(func.sum(-MoneyTransaction.amount), 0),
                func.count(MoneyTransaction.id),
            )
            .where(
                *scope,
                MoneyTransaction.amount < 0,
                MoneyTransaction.date >= month_start,
                MoneyTransaction.date < next_month,
            )
            .group_by(MoneyTransaction.category)
            .order_by(func.sum(MoneyTransaction.amount).asc())
            .limit(8)
        )
    ).all()
    total_expense = monthly.expense
    categories = [
        CategorySliceOut(
            category=str(cat or "其他"),
            amount=float(Decimal(str(value or 0))),
            count=int(count or 0),
            share=round(float(Decimal(str(value or 0))) / total_expense * 100, 1)
            if total_expense > 0
            else 0.0,
        )
        for cat, value, count in category_rows
    ]

    recent_rows = (
        (
            await db.execute(
                select(MoneyTransaction)
                .where(*scope)
                .order_by(MoneyTransaction.date.desc(), MoneyTransaction.id.desc())
                .limit(8)
            )
        )
        .scalars()
        .all()
    )
    return OverviewOut(
        month=month,
        totals=totals,
        monthly=monthly,
        trend=trend,
        categories=categories,
        recent=[_out(row) for row in recent_rows],
    )


@router.get("/transactions", response_model=TransactionListOut)
async def list_transactions(
    month: Annotated[str | None, Query(pattern=r"^\d{4}-(0[1-9]|1[0-2])$")] = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TransactionListOut:
    tenant_id = require_tenant_id()
    scope = (
        MoneyTransaction.tenant_id == tenant_id,
        MoneyTransaction.user_id == current_user.id,
    )
    if month:
        start, end = _month_bounds(month)
        scope = (*scope, MoneyTransaction.date >= start, MoneyTransaction.date < end)

    summary_row = (
        await db.execute(
            select(
                func.coalesce(
                    func.sum(case((MoneyTransaction.amount > 0, MoneyTransaction.amount), else_=0)), 0
                ),
                func.coalesce(
                    func.sum(case((MoneyTransaction.amount < 0, -MoneyTransaction.amount), else_=0)), 0
                ),
                func.count(MoneyTransaction.id),
            ).where(*scope)
        )
    ).one()
    summary = _summary(summary_row[0], summary_row[1], summary_row[2])
    rows = (
        (
            await db.execute(
                select(MoneyTransaction)
                .where(*scope)
                .order_by(MoneyTransaction.date.desc(), MoneyTransaction.id.desc())
                .limit(500)
            )
        )
        .scalars()
        .all()
    )
    return TransactionListOut(
        items=[_out(row) for row in rows],
        total=summary.count,
        summary=summary,
    )


@router.post(
    "/transactions",
    response_model=TransactionOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_transaction(
    payload: TransactionIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TransactionOut:
    tenant_id = require_tenant_id()
    row = MoneyTransaction(
        tenant_id=tenant_id,
        user_id=current_user.id,
        date=payload.date,
        item=payload.item,
        category=payload.category,
        amount=payload.amount,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return _out(row)


@router.put("/transactions/{tx_id}", response_model=TransactionOut)
async def update_transaction(
    tx_id: int,
    payload: TransactionIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TransactionOut:
    tenant_id = require_tenant_id()
    row = await _get_owned(db, tenant_id, current_user.id, tx_id)
    row.date = payload.date
    row.item = payload.item
    row.category = payload.category
    row.amount = payload.amount
    await db.commit()
    await db.refresh(row)
    return _out(row)


@router.delete("/transactions/{tx_id}")
async def delete_transaction(
    tx_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    tenant_id = require_tenant_id()
    row = await _get_owned(db, tenant_id, current_user.id, tx_id)
    await db.delete(row)
    await db.commit()
    return {"ok": True}
