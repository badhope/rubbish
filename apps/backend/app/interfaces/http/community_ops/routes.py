"""社区运营：三档处罚、学术核查、猜想接龙、后台总览。"""

from __future__ import annotations

from datetime import timedelta
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import desc, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import (
    get_current_user,
    get_current_user_optional,
    require_editor,
    require_tenant_id,
)
from app.core.db import get_db
from app.core.time import utcnow
from app.domain.appeals.models import ModerationAppeal
from app.domain.community_ops.models import (
    AcademicClaim,
    AcademicClaimResponse,
    AcademicClaimRevision,
    ClientRelease,
    Conjecture,
    ConjectureStep,
    UserSanction,
)
from app.domain.forum.models import ForumBoard, ForumReply, ForumTopic
from app.domain.gamification import service as gamification_service
from app.models import AuditLog, User

router = APIRouter(tags=["community-ops"])


# ---------------- sanctions ----------------
class SanctionIn(BaseModel):
    user_id: int = Field(ge=1)
    kind: Literal["warn", "limit", "mute", "ban"]
    days: int = Field(default=0, ge=0, le=3650)
    reason: str = Field(min_length=2, max_length=500)


class SanctionOut(BaseModel):
    id: int
    user_id: int
    kind: str
    reason: str
    duration_days: int
    expires_at: Any = None
    revoked_at: Any = None
    created_at: Any
    active: bool = True
    username: str | None = None


def _sanction_out(s: UserSanction, username: str | None = None) -> SanctionOut:
    now = utcnow()
    exp = s.expires_at
    if exp is not None and exp.tzinfo is None:
        exp = exp.replace(tzinfo=now.tzinfo)
    active = s.revoked_at is None and (exp is None or exp > now)
    return SanctionOut(
        id=s.id,
        user_id=s.user_id,
        kind=s.kind,
        reason=s.reason,
        duration_days=s.duration_days,
        expires_at=s.expires_at,
        revoked_at=s.revoked_at,
        created_at=s.created_at,
        active=active,
        username=username,
    )


@router.get("/sanctions/me", response_model=list[SanctionOut])
async def my_sanctions(
    current_user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> Any:
    tenant_id = require_tenant_id()
    rows = (
        (
            await db.execute(
                select(UserSanction)
                .where(UserSanction.tenant_id == tenant_id, UserSanction.user_id == current_user.id)
                .order_by(desc(UserSanction.created_at))
                .limit(50)
            )
        )
        .scalars()
        .all()
    )
    return [_sanction_out(s) for s in rows]


@router.get("/sanctions/admin/list", response_model=list[SanctionOut])
async def admin_sanctions(
    status_filter: str = Query(default="active", alias="status"),
    _mod: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> Any:
    tenant_id = require_tenant_id()
    rows = (
        (
            await db.execute(
                select(UserSanction)
                .where(UserSanction.tenant_id == tenant_id)
                .order_by(desc(UserSanction.created_at))
                .limit(100)
            )
        )
        .scalars()
        .all()
    )
    ids = {s.user_id for s in rows}
    names = (
        {
            u.id: u.username
            for u in (await db.execute(select(User).where(User.id.in_(ids)))).scalars().all()
        }
        if ids
        else {}
    )
    out = [_sanction_out(s, names.get(s.user_id)) for s in rows]
    if status_filter == "active":
        out = [s for s in out if s.active]
    return out


@router.post("/sanctions/admin", response_model=SanctionOut, status_code=status.HTTP_201_CREATED)
async def create_sanction(
    payload: SanctionIn, mod: User = Depends(require_editor), db: AsyncSession = Depends(get_db)
) -> Any:
    tenant_id = require_tenant_id()
    if payload.kind == "ban" or (payload.kind == "mute" and payload.days > 7):
        if not mod.is_admin:
            raise HTTPException(status_code=403, detail="封禁与 30 天以上禁言仅管理员可执行")
    if payload.kind in ("limit", "mute", "ban") and payload.days <= 0:
        raise HTTPException(status_code=400, detail="限流、禁言、封禁必须设置天数")
    if payload.kind == "ban" and payload.days == 0:
        payload.days = 3650
    target = (await db.execute(select(User).where(User.id == payload.user_id))).scalar_one_or_none()
    if target is None:
        raise HTTPException(status_code=404, detail="用户不存在")
    expires = utcnow() + timedelta(days=payload.days) if payload.days > 0 else None
    s = UserSanction(
        tenant_id=tenant_id,
        user_id=payload.user_id,
        kind=payload.kind,
        reason=payload.reason.strip(),
        duration_days=payload.days,
        expires_at=expires,
        created_by=mod.id,
        created_at=utcnow(),
    )
    db.add(s)
    await db.flush()
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=mod.id,
            action="sanction.create",
            target_type="user_sanction",
            target_id=str(s.id),
            payload={
                "user_id": payload.user_id,
                "kind": payload.kind,
                "days": payload.days,
                "reason": payload.reason,
            },
        )
    )
    from app.domain.notifications import services as notifications

    await notifications.create(
        db,
        tenant_id=tenant_id,
        user_id=payload.user_id,
        type_="sanction.created",
        title="你收到了社区处罚",
        body=f"{payload.kind}：{payload.reason}"[:300],
        related_type="user_sanction",
        related_id=str(s.id),
    )
    await db.commit()
    await db.refresh(s)
    return _sanction_out(s, target.username)


@router.post("/sanctions/admin/{sanction_id}/revoke", response_model=SanctionOut)
async def revoke_sanction(
    sanction_id: int, _admin: User = Depends(require_editor), db: AsyncSession = Depends(get_db)
) -> Any:
    tenant_id = require_tenant_id()
    s = (
        await db.execute(
            select(UserSanction).where(
                UserSanction.id == sanction_id, UserSanction.tenant_id == tenant_id
            )
        )
    ).scalar_one_or_none()
    if s is None:
        raise HTTPException(status_code=404, detail="处罚不存在")
    if s.revoked_at is None:
        s.revoked_at = utcnow()
        s.revoke_note = "提前解除"
        db.add(
            AuditLog(
                tenant_id=tenant_id,
                actor_user_id=_admin.id,
                action="sanction.revoke",
                target_type="user_sanction",
                target_id=str(s.id),
                payload={},
            )
        )
        await db.commit()
        await db.refresh(s)
    return _sanction_out(s)


@router.post("/sanctions/{sanction_id}/appeal", status_code=status.HTTP_201_CREATED)
async def appeal_sanction(
    sanction_id: int,
    payload: dict[str, Any],
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Any:
    tenant_id = require_tenant_id()
    s = (
        await db.execute(
            select(UserSanction).where(
                UserSanction.id == sanction_id, UserSanction.tenant_id == tenant_id
            )
        )
    ).scalar_one_or_none()
    if s is None or s.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="处罚不存在")
    reason = str(payload.get("reason", "")).strip()
    if len(reason) < 10:
        raise HTTPException(status_code=400, detail="请至少写 10 个字说明申诉理由")
    existing = (
        await db.execute(
            select(ModerationAppeal).where(
                ModerationAppeal.tenant_id == tenant_id,
                ModerationAppeal.target_type == "sanction",
                ModerationAppeal.target_id == sanction_id,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(status_code=409, detail="该处罚已经申诉过")
    a = ModerationAppeal(
        tenant_id=tenant_id,
        user_id=current_user.id,
        target_type="sanction",
        target_id=sanction_id,
        reason=reason,
        status="pending",
        created_at=utcnow(),
    )
    db.add(a)
    await db.commit()
    return {"id": a.id, "status": "pending"}


# ---------------- academic claims ----------------
class ClaimIn(BaseModel):
    title: str = Field(min_length=6, max_length=200)
    pen_name: str = Field(min_length=2, max_length=80)
    body: str = Field(min_length=50, max_length=200000)
    facts: str = Field(min_length=10, max_length=50000)
    evidence: str = Field(min_length=10, max_length=50000)
    inference: str = Field(min_length=5, max_length=50000)
    questions: str = Field(min_length=2, max_length=50000)
    promise: bool


class ClaimStatusIn(BaseModel):
    status: Literal["published", "under_review", "limited", "removed", "corrected", "responded"]
    note: str = Field(default="", max_length=500)


def _claim_out(
    c: AcademicClaim,
    responses: list[AcademicClaimResponse] | None = None,
    names: dict[int, str] | None = None,
    revisions: list[AcademicClaimRevision] | None = None,
) -> dict[str, Any]:
    d = {
        k: getattr(c, k)
        for k in (
            "id",
            "title",
            "pen_name",
            "body",
            "facts",
            "evidence",
            "inference",
            "questions",
            "status",
            "created_at",
            "updated_at",
        )
    }
    d["responses"] = [
        {
            "id": r.id,
            "body": r.body,
            "author": (names or {}).get(r.user_id, "用户"),
            "created_at": r.created_at,
        }
        for r in (responses or [])
    ]
    d["revisions"] = [
        {
            "id": r.id,
            "old_status": r.old_status,
            "new_status": r.new_status,
            "note": r.note,
            "created_at": r.created_at,
        }
        for r in (revisions or [])
    ]
    return d


@router.get("/academic-claims")
async def list_claims(
    status_filter: str = Query(default="published", alias="status"),
    limit: int = Query(default=30, ge=1, le=100),
    current_user: User | None = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
) -> Any:
    tenant_id = require_tenant_id()
    stmt = select(AcademicClaim).where(AcademicClaim.tenant_id == tenant_id)
    # 下架内容只对管理员可见；公开列表即使是 status=all 也不包含 removed。
    if status_filter != "all" or current_user is None or not current_user.is_admin:
        stmt = stmt.where(AcademicClaim.status != "removed")
    rows = (
        (await db.execute(stmt.order_by(desc(AcademicClaim.created_at)).limit(limit)))
        .scalars()
        .all()
    )
    ids = [c.id for c in rows]
    responses = (
        (
            await db.execute(
                select(AcademicClaimResponse)
                .where(
                    AcademicClaimResponse.tenant_id == tenant_id,
                    AcademicClaimResponse.claim_id.in_(ids),
                )
                .order_by(AcademicClaimResponse.created_at)
            )
        )
        .scalars()
        .all()
        if ids
        else []
    )
    author_ids = {r.user_id for r in responses}
    names = (
        {
            u.id: u.display_name or u.username
            for u in (await db.execute(select(User).where(User.id.in_(author_ids)))).scalars().all()
        }
        if author_ids
        else {}
    )
    by: dict[int, list[AcademicClaimResponse]] = {}
    for r in responses:
        by.setdefault(r.claim_id, []).append(r)
    revs = (
        (
            await db.execute(
                select(AcademicClaimRevision)
                .where(
                    AcademicClaimRevision.tenant_id == tenant_id,
                    AcademicClaimRevision.claim_id.in_(ids),
                )
                .order_by(AcademicClaimRevision.created_at)
            )
        )
        .scalars()
        .all()
        if ids
        else []
    )
    rev_by: dict[int, list[AcademicClaimRevision]] = {}
    for rv in revs:
        rev_by.setdefault(rv.claim_id, []).append(rv)
    return {
        "items": [_claim_out(c, by.get(c.id, []), names, rev_by.get(c.id, [])) for c in rows],
        "total": len(rows),
    }


@router.post("/academic-claims", status_code=status.HTTP_201_CREATED)
async def create_claim(
    payload: ClaimIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Any:
    tenant_id = require_tenant_id()
    if not payload.promise:
        raise HTTPException(status_code=400, detail="必须勾选真实性承诺才能发布")
    if not getattr(current_user, "is_email_verified", False) and not current_user.is_admin:
        raise HTTPException(
            status_code=403, detail="发布学术核查文章需先完成邮箱验证（编辑部可对应到真人）"
        )
    pen_name = payload.pen_name.strip()
    existing_claim = (
        await db.execute(
            select(AcademicClaim)
            .where(AcademicClaim.tenant_id == tenant_id, AcademicClaim.author_id == current_user.id)
            .order_by(AcademicClaim.created_at)
            .limit(1)
        )
    ).scalar_one_or_none()
    if existing_claim is not None and existing_claim.pen_name != pen_name:
        raise HTTPException(
            status_code=400,
            detail=f"同一作者只能使用一个固定栏目笔名，你已使用「{existing_claim.pen_name}」",
        )
    c = AcademicClaim(
        tenant_id=tenant_id,
        author_id=current_user.id,
        title=payload.title.strip(),
        pen_name=pen_name,
        body=payload.body,
        facts=payload.facts,
        evidence=payload.evidence,
        inference=payload.inference,
        questions=payload.questions,
        status="published",
        created_at=utcnow(),
        updated_at=utcnow(),
    )
    db.add(c)
    await db.commit()
    await db.refresh(c)
    return _claim_out(c)


@router.get("/academic-claims/mine")
async def my_claims(
    current_user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> Any:
    tenant_id = require_tenant_id()
    rows = (
        (
            await db.execute(
                select(AcademicClaim)
                .where(
                    AcademicClaim.tenant_id == tenant_id, AcademicClaim.author_id == current_user.id
                )
                .order_by(desc(AcademicClaim.created_at))
                .limit(50)
            )
        )
        .scalars()
        .all()
    )
    return {"items": [_claim_out(c) for c in rows]}


class ClaimResponseIn(BaseModel):
    body: str = Field(min_length=10, max_length=50000)


@router.post("/academic-claims/{claim_id}/respond", status_code=status.HTTP_201_CREATED)
async def respond_claim(
    claim_id: int,
    payload: ClaimResponseIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """被指方/知情人公开回应：回应与核查文章并列展示，状态自动标记已回应。"""
    tenant_id = require_tenant_id()
    c = (
        await db.execute(
            select(AcademicClaim).where(
                AcademicClaim.id == claim_id, AcademicClaim.tenant_id == tenant_id
            )
        )
    ).scalar_one_or_none()
    if c is None or c.status == "removed":
        raise HTTPException(status_code=404, detail="文章不存在或已下架")
    if c.author_id == current_user.id:
        raise HTTPException(status_code=400, detail="不能回应自己的核查文章")
    if not getattr(current_user, "is_email_verified", False) and not current_user.is_admin:
        raise HTTPException(status_code=403, detail="回应核查文章需先完成邮箱验证")
    r = AcademicClaimResponse(
        tenant_id=tenant_id,
        claim_id=claim_id,
        user_id=current_user.id,
        body=payload.body.strip(),
        created_at=utcnow(),
    )
    db.add(r)
    c.status = "responded"
    c.updated_at = utcnow()
    await db.commit()
    await db.refresh(r)
    return {
        "id": r.id,
        "body": r.body,
        "author": current_user.display_name or current_user.username,
        "created_at": r.created_at,
    }


@router.post("/academic-claims/admin/{claim_id}/status")
async def set_claim_status(
    claim_id: int,
    payload: ClaimStatusIn,
    mod: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> Any:
    tenant_id = require_tenant_id()
    c = (
        await db.execute(
            select(AcademicClaim).where(
                AcademicClaim.id == claim_id, AcademicClaim.tenant_id == tenant_id
            )
        )
    ).scalar_one_or_none()
    if c is None:
        raise HTTPException(status_code=404, detail="文章不存在")
    old_status = c.status
    c.status = payload.status
    c.updated_at = utcnow()
    rev = None
    if payload.status != old_status or payload.note.strip():
        rev = AcademicClaimRevision(
            tenant_id=tenant_id,
            claim_id=c.id,
            actor_id=mod.id,
            old_status=old_status,
            new_status=payload.status,
            note=payload.note.strip(),
            created_at=utcnow(),
        )
        db.add(rev)
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=mod.id,
            action="academic_claim.status",
            target_type="academic_claim",
            target_id=str(c.id),
            payload={"status": payload.status, "note": payload.note},
        )
    )
    await db.commit()
    await db.refresh(rev) if rev is not None else None
    return _claim_out(c, revisions=[rev] if rev is not None else [])


@router.get("/sanctions/me/active")
async def my_active_sanctions(
    current_user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> Any:
    tenant_id = require_tenant_id()
    now = utcnow()
    rows = (
        (
            await db.execute(
                select(UserSanction)
                .where(
                    UserSanction.tenant_id == tenant_id,
                    UserSanction.user_id == current_user.id,
                    UserSanction.kind == "warn",
                    UserSanction.acknowledged_at.is_(None),
                    UserSanction.revoked_at.is_(None),
                    or_(UserSanction.expires_at.is_(None), UserSanction.expires_at > now),
                )
                .order_by(UserSanction.created_at)
            )
        )
        .scalars()
        .all()
    )
    return {
        "items": [
            {
                "id": r.id,
                "kind": r.kind,
                "reason": r.reason,
                "duration_days": r.duration_days,
                "expires_at": r.expires_at,
                "created_at": r.created_at,
            }
            for r in rows
        ]
    }


@router.post("/sanctions/{sid}/ack")
async def acknowledge_sanction(
    sid: int, current_user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> Any:
    tenant_id = require_tenant_id()
    row = (
        await db.execute(
            select(UserSanction).where(
                UserSanction.id == sid,
                UserSanction.tenant_id == tenant_id,
                UserSanction.user_id == current_user.id,
                UserSanction.kind == "warn",
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="警告不存在")
    if row.acknowledged_at is None:
        row.acknowledged_at = utcnow()
        db.add(
            AuditLog(
                tenant_id=tenant_id,
                actor_user_id=current_user.id,
                action="sanction.warn.ack",
                target_type="user_sanction",
                target_id=str(row.id),
                payload={},
            )
        )
        await db.commit()
    return {"id": row.id, "acknowledged_at": row.acknowledged_at}


# ---------------- conjectures ----------------
class ConjectureIn(BaseModel):
    title: str = Field(min_length=4, max_length=200)
    field: str = Field(default="跨领域", max_length=80)
    statement: str = Field(min_length=20, max_length=50000)


class StepIn(BaseModel):
    body: str = Field(min_length=5, max_length=50000)
    kind: Literal["idea", "counterexample", "computation", "literature", "proof"] = "idea"
    parent_step_id: int | None = None


def _conj_out(
    c: Conjecture, steps: list[ConjectureStep] | None = None, names: dict[int, str] | None = None
) -> dict[str, Any]:
    return {
        "id": c.id,
        "title": c.title,
        "field": c.field,
        "statement": c.statement,
        "status": c.status,
        "pinned": c.pinned,
        "created_at": c.created_at,
        "steps": [
            {
                "id": s.id,
                "body": s.body,
                "kind": s.kind,
                "status": s.status,
                "parent_step_id": s.parent_step_id,
                "created_at": s.created_at,
                "author": (names or {}).get(s.author_id, "用户"),
                "validator": (names or {}).get(s.reviewed_by_id, "编辑")
                if s.status == "valid" and s.reviewed_by_id
                else None,
                "validated_at": s.reviewed_at if s.status == "valid" else None,
            }
            for s in (steps or [])
        ],
    }


@router.get("/conjectures")
async def list_conjectures(db: AsyncSession = Depends(get_db)) -> Any:
    tenant_id = require_tenant_id()
    rows = (
        (
            await db.execute(
                select(Conjecture)
                .where(Conjecture.tenant_id == tenant_id)
                .order_by(desc(Conjecture.pinned), desc(Conjecture.created_at))
                .limit(30)
            )
        )
        .scalars()
        .all()
    )
    ids = [c.id for c in rows]
    steps = (
        (
            await db.execute(
                select(ConjectureStep)
                .where(ConjectureStep.tenant_id == tenant_id, ConjectureStep.conjecture_id.in_(ids))
                .order_by(ConjectureStep.created_at)
            )
        )
        .scalars()
        .all()
        if ids
        else []
    )
    author_ids = {s.author_id for s in steps} | {
        s.reviewed_by_id for s in steps if s.reviewed_by_id
    }
    names = (
        {
            u.id: u.display_name or u.username
            for u in (await db.execute(select(User).where(User.id.in_(author_ids)))).scalars().all()
        }
        if author_ids
        else {}
    )
    by: dict[int, list[ConjectureStep]] = {}
    for s in steps:
        by.setdefault(s.conjecture_id, []).append(s)
    return {"items": [_conj_out(c, by.get(c.id, []), names) for c in rows]}


@router.post("/conjectures", status_code=status.HTTP_201_CREATED)
async def create_conjecture(
    payload: ConjectureIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Any:
    tenant_id = require_tenant_id()
    c = Conjecture(
        tenant_id=tenant_id,
        proposer_id=current_user.id,
        title=payload.title.strip(),
        field=payload.field.strip() or "跨领域",
        statement=payload.statement,
        status="open",
        pinned=False,
        created_at=utcnow(),
    )
    db.add(c)
    await db.commit()
    await db.refresh(c)
    return _conj_out(c)


@router.post("/conjectures/{cid}/steps", status_code=status.HTTP_201_CREATED)
async def add_step(
    cid: int,
    payload: StepIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Any:
    tenant_id = require_tenant_id()
    c = (
        await db.execute(
            select(Conjecture).where(Conjecture.id == cid, Conjecture.tenant_id == tenant_id)
        )
    ).scalar_one_or_none()
    if c is None:
        raise HTTPException(status_code=404, detail="猜想不存在")
    step_count = int(
        (
            await db.execute(
                select(func.count())
                .select_from(ConjectureStep)
                .where(ConjectureStep.tenant_id == tenant_id, ConjectureStep.conjecture_id == cid)
            )
        ).scalar_one()
        or 0
    )
    if step_count > 0 and payload.parent_step_id is None:
        raise HTTPException(status_code=400, detail="已有接龙步骤时，请选择你要承接的前一步")
    if payload.parent_step_id is not None:
        parent = (
            await db.execute(
                select(ConjectureStep).where(
                    ConjectureStep.id == payload.parent_step_id,
                    ConjectureStep.tenant_id == tenant_id,
                    ConjectureStep.conjecture_id == cid,
                )
            )
        ).scalar_one_or_none()
        if parent is None:
            raise HTTPException(status_code=400, detail="承接的步骤不属于这个命题")
    s = ConjectureStep(
        tenant_id=tenant_id,
        conjecture_id=cid,
        author_id=current_user.id,
        body=payload.body,
        kind=payload.kind,
        parent_step_id=payload.parent_step_id,
        status="pending",
        created_at=utcnow(),
    )
    db.add(s)
    await db.commit()
    await db.refresh(s)
    return _conj_out(c, [s], {current_user.id: current_user.display_name or current_user.username})


@router.post("/conjectures/admin/{cid}/pin")
async def pin_conjecture(
    cid: int, mod: User = Depends(require_editor), db: AsyncSession = Depends(get_db)
) -> Any:
    tenant_id = require_tenant_id()
    c = (
        await db.execute(
            select(Conjecture).where(Conjecture.id == cid, Conjecture.tenant_id == tenant_id)
        )
    ).scalar_one_or_none()
    if c is None:
        raise HTTPException(status_code=404, detail="猜想不存在")
    if not c.pinned:
        pinned_count = int(
            (
                await db.execute(
                    select(func.count())
                    .select_from(Conjecture)
                    .where(Conjecture.tenant_id == tenant_id, Conjecture.pinned.is_(True))
                )
            ).scalar_one()
            or 0
        )
        if pinned_count >= 2:
            raise HTTPException(status_code=400, detail="每期最多置顶 2 个主线命题，请先取消一个")
    c.pinned = not c.pinned
    await db.commit()
    return _conj_out(c)


# ---------------- admin overview / governance queue ----------------
@router.get("/community-ops/admin/overview")
async def admin_overview(
    _mod: User = Depends(require_editor), db: AsyncSession = Depends(get_db)
) -> Any:
    tenant_id = require_tenant_id()

    async def count(model: Any, *where: Any) -> int:
        q = select(func.count()).select_from(model).where(model.tenant_id == tenant_id, *where)
        return int((await db.execute(q)).scalar_one() or 0)

    now = utcnow()
    active_sanctions = (
        (
            await db.execute(
                select(UserSanction)
                .where(
                    UserSanction.tenant_id == tenant_id,
                    UserSanction.revoked_at.is_(None),
                    or_(UserSanction.expires_at.is_(None), UserSanction.expires_at > now),
                )
                .order_by(desc(UserSanction.created_at))
                .limit(10)
            )
        )
        .scalars()
        .all()
    )
    pending_appeals = (
        (
            await db.execute(
                select(ModerationAppeal)
                .where(
                    ModerationAppeal.tenant_id == tenant_id, ModerationAppeal.status == "pending"
                )
                .order_by(desc(ModerationAppeal.created_at))
                .limit(10)
            )
        )
        .scalars()
        .all()
    )
    recent_topics = (
        (
            await db.execute(
                select(ForumTopic)
                .where(ForumTopic.tenant_id == tenant_id, ForumTopic.deleted_at.is_(None))
                .order_by(desc(ForumTopic.created_at))
                .limit(5)
            )
        )
        .scalars()
        .all()
    )
    from datetime import timedelta as _td

    week_ago = now - _td(days=7)
    q_total = int(
        (
            await db.execute(
                select(func.count())
                .select_from(ForumTopic)
                .where(
                    ForumTopic.tenant_id == tenant_id,
                    ForumTopic.kind == "question",
                    ForumTopic.deleted_at.is_(None),
                )
            )
        ).scalar_one()
        or 0
    )
    q_answered = int(
        (
            await db.execute(
                select(func.count())
                .select_from(ForumTopic)
                .where(
                    ForumTopic.tenant_id == tenant_id,
                    ForumTopic.kind == "question",
                    ForumTopic.deleted_at.is_(None),
                    ForumTopic.answer_count > 0,
                )
            )
        ).scalar_one()
        or 0
    )
    q_accepted = int(
        (
            await db.execute(
                select(func.count())
                .select_from(ForumTopic)
                .where(
                    ForumTopic.tenant_id == tenant_id,
                    ForumTopic.kind == "question",
                    ForumTopic.deleted_at.is_(None),
                    ForumTopic.accepted_reply_id.is_not(None),
                )
            )
        ).scalar_one()
        or 0
    )
    new_users_7d = int(
        (
            await db.execute(
                select(func.count()).select_from(User).where(User.created_at >= week_ago)
            )
        ).scalar_one()
        or 0
    )
    active_users_7d = int(
        (
            await db.execute(
                select(func.count(func.distinct(ForumReply.author_id))).where(
                    ForumReply.tenant_id == tenant_id,
                    ForumReply.created_at >= week_ago,
                    ForumReply.author_id.is_not(None),
                )
            )
        ).scalar_one()
        or 0
    )
    reviewed = (
        (
            await db.execute(
                select(ModerationAppeal)
                .where(
                    ModerationAppeal.tenant_id == tenant_id,
                    ModerationAppeal.reviewed_at.is_not(None),
                )
                .order_by(desc(ModerationAppeal.reviewed_at))
                .limit(100)
            )
        )
        .scalars()
        .all()
    )
    avg_hours = 0.0
    if reviewed:
        vals = []
        for a in reviewed:
            c, rvd = a.created_at, a.reviewed_at
            if c is None or rvd is None:
                continue
            if c.tzinfo is None:
                c = c.replace(tzinfo=now.tzinfo)
            if rvd.tzinfo is None:
                rvd = rvd.replace(tzinfo=now.tzinfo)
            vals.append(max((rvd - c).total_seconds() / 3600, 0))
        avg_hours = round(sum(vals) / len(vals), 1)
    from app.domain.catalog.models import Resource
    from app.domain.comments.models import Comment
    from app.domain.thoughts.models import Thought

    async def count_since(model: Any, col: Any) -> int:
        return int(
            (
                await db.execute(
                    select(func.count())
                    .select_from(model)
                    .where(
                        model.tenant_id == tenant_id,
                        col >= week_ago,
                        *([model.deleted_at.is_(None)] if hasattr(model, "deleted_at") else []),
                    )
                )
            ).scalar_one()
            or 0
        )

    supply_7d = {
        "topics_7d": await count_since(ForumTopic, ForumTopic.created_at),
        "replies_7d": await count_since(ForumReply, ForumReply.created_at),
        "comments_7d": await count_since(Comment, Comment.created_at),
        "thoughts_7d": await count_since(Thought, Thought.created_at),
        "works_7d": await count_since(Resource, Resource.created_at),
    }
    topic_board_rows = (
        await db.execute(
            select(ForumTopic.board_id, func.count(ForumTopic.id))
            .where(
                ForumTopic.tenant_id == tenant_id,
                ForumTopic.created_at >= week_ago,
                ForumTopic.deleted_at.is_(None),
            )
            .group_by(ForumTopic.board_id)
        )
    ).all()
    reply_board_rows = (
        await db.execute(
            select(ForumTopic.board_id, func.count(ForumReply.id))
            .join(ForumTopic, ForumTopic.id == ForumReply.topic_id)
            .where(
                ForumReply.tenant_id == tenant_id,
                ForumReply.created_at >= week_ago,
                ForumReply.deleted_at.is_(None),
                ForumTopic.deleted_at.is_(None),
            )
            .group_by(ForumTopic.board_id)
        )
    ).all()
    boards = (
        (
            await db.execute(
                select(ForumBoard).where(
                    ForumBoard.tenant_id == tenant_id, ForumBoard.is_active.is_(True)
                )
            )
        )
        .scalars()
        .all()
    )
    board_map = {b.id: b for b in boards}
    topic_by_board = {int(bid): int(cnt) for bid, cnt in topic_board_rows if bid is not None}
    reply_by_board = {int(bid): int(cnt) for bid, cnt in reply_board_rows if bid is not None}

    def _board_sort_key(row: dict[str, Any]) -> tuple[int, int]:
        topics_n = int(row["topics_7d"])
        return topics_n + int(row["replies_7d"]), topics_n

    boards_7d: list[dict[str, Any]] = sorted(
        [
            {
                "board_id": b.id,
                "slug": b.slug,
                "name": b.name,
                "topics_7d": topic_by_board.get(b.id, 0),
                "replies_7d": reply_by_board.get(b.id, 0),
            }
            for b in board_map.values()
            if topic_by_board.get(b.id, 0) or reply_by_board.get(b.id, 0)
        ],
        key=_board_sort_key,
        reverse=True,
    )[:8]
    metrics = {
        "question_response_rate": round(q_answered / q_total * 100, 1) if q_total else 0.0,
        "question_accept_rate": round(q_accepted / q_total * 100, 1) if q_total else 0.0,
        "new_users_7d": new_users_7d,
        "active_responders_7d": active_users_7d,
        **supply_7d,
        "appeal_review_hours": avg_hours,
    }
    return {
        "counts": {
            "users": await count(User),
            "topics": await count(ForumTopic, ForumTopic.deleted_at.is_(None)),
            "replies": await count(ForumReply, ForumReply.deleted_at.is_(None)),
            "pending_appeals": await count(ModerationAppeal, ModerationAppeal.status == "pending"),
            "active_sanctions": int(
                (
                    await db.execute(
                        select(func.count())
                        .select_from(UserSanction)
                        .where(
                            UserSanction.tenant_id == tenant_id,
                            UserSanction.revoked_at.is_(None),
                            or_(UserSanction.expires_at.is_(None), UserSanction.expires_at > now),
                        )
                    )
                ).scalar_one()
                or 0
            ),
            "academic_claims": await count(AcademicClaim),
            "conjectures": await count(Conjecture),
            "conjecture_steps": await count(ConjectureStep),
        },
        "metrics": metrics,
        "boards_7d": boards_7d,
        "queue": {
            "appeals": [
                {
                    "id": a.id,
                    "user_id": a.user_id,
                    "target_type": a.target_type,
                    "target_id": a.target_id,
                    "reason": a.reason,
                    "created_at": a.created_at,
                }
                for a in pending_appeals
            ],
            "sanctions": [
                {
                    "id": s.id,
                    "user_id": s.user_id,
                    "kind": s.kind,
                    "reason": s.reason,
                    "expires_at": s.expires_at,
                }
                for s in active_sanctions
            ],
            "recent_topics": [
                {"id": t.id, "title": t.title, "created_at": t.created_at} for t in recent_topics
            ],
        },
    }


# ---------------- client releases ----------------
class ClientReleaseIn(BaseModel):
    channel: Literal["web", "exe", "apk", "cli", "mcp"]
    version: str = Field(min_length=1, max_length=40)
    min_supported: str | None = Field(default=None, max_length=40)
    download_url: str | None = Field(default=None, max_length=500)
    checksum: str | None = Field(default=None, max_length=128)
    release_notes: str = Field(default="", max_length=5000)
    force_update: bool = False
    active: bool = True


def _client_out(r: ClientRelease) -> dict[str, Any]:
    return {
        k: getattr(r, k)
        for k in (
            "id",
            "channel",
            "version",
            "min_supported",
            "download_url",
            "checksum",
            "release_notes",
            "force_update",
            "active",
            "published_at",
        )
    }


@router.get("/clients/releases")
async def public_client_releases(db: AsyncSession = Depends(get_db)) -> Any:
    tenant_id = require_tenant_id()
    rows = (
        (
            await db.execute(
                select(ClientRelease)
                .where(ClientRelease.tenant_id == tenant_id, ClientRelease.active.is_(True))
                .order_by(desc(ClientRelease.published_at))
                .limit(100)
            )
        )
        .scalars()
        .all()
    )
    latest: dict[str, ClientRelease] = {}
    for r in rows:
        latest.setdefault(r.channel, r)
    return {"items": [_client_out(r) for r in latest.values()]}


@router.get("/clients/admin/releases")
async def admin_client_releases(
    _mod: User = Depends(require_editor), db: AsyncSession = Depends(get_db)
) -> Any:
    tenant_id = require_tenant_id()
    rows = (
        (
            await db.execute(
                select(ClientRelease)
                .where(ClientRelease.tenant_id == tenant_id)
                .order_by(desc(ClientRelease.published_at))
                .limit(100)
            )
        )
        .scalars()
        .all()
    )
    return {"items": [_client_out(r) for r in rows]}


@router.post("/clients/admin/releases")
async def upsert_client_release(
    payload: ClientReleaseIn,
    mod: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> Any:
    tenant_id = require_tenant_id()
    r = ClientRelease(tenant_id=tenant_id, **payload.model_dump(), published_at=utcnow())
    db.add(r)
    await db.flush()
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=mod.id,
            action="client_release.create",
            target_type="client_release",
            target_id=str(r.id),
            payload=payload.model_dump(),
        )
    )
    await db.commit()
    await db.refresh(r)
    return _client_out(r)


@router.post("/clients/admin/releases/{rid}/toggle")
async def toggle_client_release(
    rid: int, mod: User = Depends(require_editor), db: AsyncSession = Depends(get_db)
) -> Any:
    tenant_id = require_tenant_id()
    r = (
        await db.execute(
            select(ClientRelease).where(
                ClientRelease.id == rid, ClientRelease.tenant_id == tenant_id
            )
        )
    ).scalar_one_or_none()
    if r is None:
        raise HTTPException(status_code=404, detail="发版记录不存在")
    r.active = not r.active
    await db.commit()
    return _client_out(r)


class ConjectureStatusIn(BaseModel):
    status: Literal["open", "active", "solved", "parked"]


class StepStatusIn(BaseModel):
    status: Literal["pending", "valid", "rejected"]


@router.post("/conjectures/admin/{cid}/status")
async def set_conjecture_status(
    cid: int,
    payload: ConjectureStatusIn,
    mod: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> Any:
    tenant_id = require_tenant_id()
    c = (
        await db.execute(
            select(Conjecture).where(Conjecture.id == cid, Conjecture.tenant_id == tenant_id)
        )
    ).scalar_one_or_none()
    if c is None:
        raise HTTPException(status_code=404, detail="猜想不存在")
    c.status = payload.status
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=mod.id,
            action="conjecture.status",
            target_type="conjecture",
            target_id=str(c.id),
            payload={"status": payload.status},
        )
    )
    await db.commit()
    return _conj_out(c)


@router.post("/conjectures/admin/steps/{sid}/status")
async def set_conjecture_step_status(
    sid: int,
    payload: StepStatusIn,
    mod: User = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
) -> Any:
    tenant_id = require_tenant_id()
    st = (
        await db.execute(
            select(ConjectureStep).where(
                ConjectureStep.id == sid, ConjectureStep.tenant_id == tenant_id
            )
        )
    ).scalar_one_or_none()
    if st is None:
        raise HTTPException(status_code=404, detail="接龙步骤不存在")
    previous = st.status
    st.status = payload.status
    xp_awarded = False
    if payload.status == "valid":
        st.reviewed_by_id = mod.id
        st.reviewed_at = utcnow()
        if previous != "valid":
            author = (
                await db.execute(select(User).where(User.id == st.author_id))
            ).scalar_one_or_none()
            if author is not None:
                xp_awarded = await gamification_service.award(
                    db, author, "conjecture.valid", ref_type="conjecture_step", ref_id=str(st.id)
                )
    else:
        st.reviewed_by_id = None
        st.reviewed_at = None
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=mod.id,
            action="conjecture.step.status",
            target_type="conjecture_step",
            target_id=str(st.id),
            payload={"status": payload.status, "previous": previous, "xp_awarded": xp_awarded},
        )
    )
    await db.commit()
    return {
        "id": st.id,
        "status": st.status,
        "validator": mod.display_name or mod.username if st.status == "valid" else None,
        "xp_awarded": xp_awarded,
    }
