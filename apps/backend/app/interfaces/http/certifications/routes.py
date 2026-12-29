"""领域认证 API：本人申请/查看，站务审核。"""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_tenant_id
from app.api.deps import get_current_user as current_user_dep  # noqa: F401
from app.core.db import get_db
from app.core.moderation import rejection_detail
from app.core.time import utcnow
from app.domain.certifications.models import FieldCertification
from app.models import User

router = APIRouter(prefix="/certifications", tags=["certifications"])


class CertOut(BaseModel):
    id: int
    discipline: str
    statement: str
    status: str
    review_note: str | None = None
    created_at: datetime
    reviewed_at: datetime | None = None


class CertApply(BaseModel):
    discipline: str = Field(min_length=2, max_length=40)
    statement: str = Field(min_length=20, max_length=1000)


class CertReview(BaseModel):
    approve: bool
    note: str | None = Field(default=None, max_length=300)


def _out(c: FieldCertification) -> CertOut:
    return CertOut(
        id=c.id,
        discipline=c.discipline,
        statement=c.statement,
        status=c.status,
        review_note=c.review_note,
        created_at=c.created_at,
        reviewed_at=c.reviewed_at,
    )


@router.get("/me", response_model=list[CertOut])
async def my_certifications(
    current_user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> list[CertOut]:
    tenant_id = require_tenant_id()
    rows = (
        (
            await db.execute(
                select(FieldCertification)
                .where(
                    FieldCertification.tenant_id == tenant_id,
                    FieldCertification.user_id == current_user.id,
                )
                .order_by(FieldCertification.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    return [_out(c) for c in rows]


@router.post("", response_model=CertOut, status_code=status.HTTP_201_CREATED)
async def apply_certification(
    payload: CertApply,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CertOut:
    tenant_id = require_tenant_id()
    discipline = payload.discipline.strip()
    statement = payload.statement.strip()
    if len(discipline) < 2 or len(statement) < 20:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="领域至少 2 字，说明至少 20 字",
        )
    blocked = rejection_detail(statement)
    if blocked is not None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=blocked)
    existing_pending = (
        await db.execute(
            select(FieldCertification.id).where(
                FieldCertification.tenant_id == tenant_id,
                FieldCertification.user_id == current_user.id,
                FieldCertification.status == "pending",
            )
        )
    ).scalar_one_or_none()
    if existing_pending is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="已有一条待审核的认证申请")
    already = (
        await db.execute(
            select(FieldCertification.id).where(
                FieldCertification.tenant_id == tenant_id,
                FieldCertification.user_id == current_user.id,
                FieldCertification.discipline == discipline,
                FieldCertification.status == "approved",
            )
        )
    ).scalar_one_or_none()
    if already is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="该领域已通过认证")
    cert = FieldCertification(
        tenant_id=tenant_id, user_id=current_user.id, discipline=discipline, statement=statement
    )
    db.add(cert)
    await db.commit()
    await db.refresh(cert)
    return _out(cert)


@router.get("/admin/list", response_model=list[CertOut])
async def admin_list_certifications(
    status_filter: str = Query(default="pending", alias="status"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[CertOut]:
    if not current_user.is_admin:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="只有管理员可以审核认证")
    tenant_id = require_tenant_id()
    stmt = select(FieldCertification).where(FieldCertification.tenant_id == tenant_id)
    if status_filter != "all":
        stmt = stmt.where(FieldCertification.status == status_filter)
    rows = (
        (await db.execute(stmt.order_by(FieldCertification.created_at.desc()).limit(200)))
        .scalars()
        .all()
    )
    return [_out(c) for c in rows]


@router.post("/admin/{cert_id}/review", response_model=CertOut)
async def review_certification(
    cert_id: int,
    payload: CertReview,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CertOut:
    if not current_user.is_admin:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="只有管理员可以审核认证")
    tenant_id = require_tenant_id()
    cert = (
        await db.execute(
            select(FieldCertification).where(
                FieldCertification.id == cert_id, FieldCertification.tenant_id == tenant_id
            )
        )
    ).scalar_one_or_none()
    if cert is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="申请不存在")
    cert.status = "approved" if payload.approve else "rejected"
    cert.review_note = (payload.note or "").strip() or None
    cert.reviewer_id = current_user.id
    cert.reviewed_at = utcnow()
    await db.commit()
    await db.refresh(cert)
    return _out(cert)
