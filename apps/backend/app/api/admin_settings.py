"""Admin site settings: site text/flags, review mode, invite code, email status.

Split out of ``api/admin.py`` without behaviour change — same paths
(``/admin/settings/*``, ``/admin/maintenance/email-status``), same
``require_editor`` dependencies, same payload shape. The sub-router is
included at the end of the admin router; nothing else in that router
starts with ``/settings`` or ``/maintenance``, so precedence is unchanged.
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_chief_editor, require_editor, require_tenant_id
from app.core.config import settings
from app.core.db import get_db
from app.core.site_settings import (
    generate_registration_invite_code,
    get_access_policy,
    get_all_site_flags,
    get_site_text,
    get_site_texts,
    refresh_access_policy,
    set_site_flag,
    set_site_text,
)
from app.domain.review.blinding import get_review_mode, set_review_mode
from app.models import AuditLog, User
from app.schemas import (
    ReviewModeResponse,
    ReviewModeUpdate,
    SiteSettingsCheckItem,
    SiteSettingsCheckResponse,
    SiteSettingsResponse,
    SiteSettingsUpdate,
)

router = APIRouter()


async def _site_settings_payload(db: AsyncSession, tenant_id: UUID) -> SiteSettingsResponse:
    flags = await get_all_site_flags(db, tenant_id)
    texts = await get_site_texts(db, tenant_id)
    return SiteSettingsResponse(**flags, **texts)


@router.get("/settings/site", response_model=SiteSettingsResponse)
async def get_site_settings(
    db: AsyncSession = Depends(get_db),
    current_editor: User = Depends(require_editor),
) -> SiteSettingsResponse:
    """读取本租户的访问与注册开关（编辑及以上可读，运行时可改）。"""
    tenant_id = require_tenant_id()
    return await _site_settings_payload(db, tenant_id)


@router.post("/settings/site/check", response_model=SiteSettingsCheckResponse)
async def check_site_settings(
    payload: SiteSettingsUpdate,
    db: AsyncSession = Depends(get_db),
    current_editor: User = Depends(require_editor),
) -> SiteSettingsCheckResponse:
    """保存前先跑一遍配置检查，不写库、不产生副作用。

    检查的是“这份改动提交后会不会自相矛盾”，不是替运营判断该不该开：
    - 邀请码开关打开但没有可用码：fail，保存后会把注册入口锁死；
    - 国内密码门打开但环境里没有 7 位密码：fail；
    - 登录墙和地区限制同时开：warn，访问链会叠两层；
    - 邮箱验证和算术验证都关：warn，注册口只剩字段校验；
    - 运行快照和库内值不一致：warn，保存后需要刷新一次。
    """
    tenant_id = require_tenant_id()
    current = await _site_settings_payload(db, tenant_id)
    merged = current.model_dump()
    changes = payload.model_dump(exclude_none=True)
    merged.update(changes)
    if isinstance(merged.get("registration_invite_code"), str):
        merged["registration_invite_code"] = merged["registration_invite_code"].strip().upper()

    items: list[SiteSettingsCheckItem] = []

    def add(key: str, label: str, state: str, detail: str) -> None:
        items.append(SiteSettingsCheckItem(key=key, label=label, status=state, detail=detail))

    # 1) 数据库读取：能读到当前值就说明租户设置可读，不需要写测试库。
    add(
        "storage",
        "设置存储",
        "ok",
        f"已读取租户 {tenant_id} 的当前设置；本次检查不写库。",
    )

    # 2) 访问层数：分别开都能用，但登录墙 + 地区限制叠在一起会让访客
    #    先撞登录墙再撞地区页，排查时容易误判“站点打不开”。
    access_layers = [
        name
        for name, enabled in (
            ("登录墙", bool(merged["auth_wall_enabled"])),
            ("地区限制", bool(merged["region_access_enabled"])),
            ("国内密码门", bool(merged["mainland_gate_enabled"])),
        )
        if enabled
    ]
    if len(access_layers) >= 2:
        add(
            "access",
            "访问层叠",
            "warn",
            f"同时开启：{'、'.join(access_layers)}。访客会连续遇到多层拦截，建议只留一层。",
        )
    elif access_layers:
        add("access", "访问层叠", "ok", f"当前只有一层限制：{access_layers[0]}。")
    else:
        add("access", "访问层叠", "ok", "当前没有访问限制，访客可直接浏览公开内容。")

    # 3) 国内密码门依赖环境密码，不能只改开关。
    if merged["mainland_gate_enabled"] and len(settings.mainland_gate_password.strip()) < 7:
        add(
            "mainland_gate",
            "密码门依赖",
            "fail",
            "国内密码门已打开，但 RUBBISH_MAINLAND_GATE_PASSWORD 不足 7 位；保存会被拒绝。",
        )
    elif merged["mainland_gate_enabled"]:
        add("mainland_gate", "密码门依赖", "ok", "国内密码门已打开，环境密码长度满足要求。")
    else:
        add("mainland_gate", "密码门依赖", "ok", "密码门关闭，不依赖环境密码。")

    # 4) 注册链路：邀请码没有码是硬故障；两道防刷都关只是风险提示。
    if merged["registration_invite_required"] and not merged["registration_invite_code"]:
        add(
            "registration",
            "注册链路",
            "fail",
            "邀请码开关已打开，但当前没有可用邀请码；保存后新用户无法注册。",
        )
    elif (
        not merged["registration_email_code_required"]
        and not merged["captcha_required_for_registration"]
    ):
        add(
            "registration",
            "注册链路",
            "warn",
            "邮箱验证码和算术验证码都已关闭，注册口只剩字段校验，建议至少保留一道。",
        )
    elif merged["registration_email_code_required"] and merged["captcha_required_for_registration"]:
        add(
            "registration",
            "注册链路",
            "ok",
            "邮箱验证码优先；算术验证码已开但会自动让路，不会要求连做两道题。",
        )
    else:
        add(
            "registration",
            "注册链路",
            "ok",
            "注册防刷由邮箱验证码或算术验证码之一接管。",
        )

    # 5) 邀请码格式：自定义码也能用，但非标准格式只提示，不拦保存。
    code = str(merged.get("registration_invite_code") or "")
    if code and not code.startswith("RUBBISH-"):
        add(
            "invite_format",
            "邀请码格式",
            "warn",
            "当前邀请码不是 RUBBISH-XXXX-XXXX-XXXX 标准格式，仍可使用，但人工核对更费劲。",
        )
    elif code:
        add("invite_format", "邀请码格式", "ok", "邀请码符合可读格式。")
    else:
        add("invite_format", "邀请码格式", "ok", "当前没有邀请码；邀请码开关关闭时不校验。")

    # 6) 运行快照：改完之后要等 PATCH 的 refresh_access_policy 才生效。
    policy = get_access_policy()
    policy_values = {
        "auth_wall_enabled": policy.auth_wall_enabled,
        "region_access_enabled": policy.region_access_enabled,
        "mainland_gate_enabled": policy.mainland_gate_enabled,
        "registration_invite_required": policy.registration_invite_required,
        "registration_email_code_required": policy.registration_email_code_required,
        "registration_invite_code": policy.registration_invite_code,
    }
    current_values = {key: current.model_dump()[key] for key in policy_values}
    if changes:
        add(
            "runtime",
            "运行时快照",
            "ok",
            "这份改动还没保存；保存成功后会自动刷新运行时快照。",
        )
    elif policy_values != current_values:
        add(
            "runtime",
            "运行时快照",
            "warn",
            "库内设置与当前进程快照不一致；保存任意一项或重启后会重新对齐。",
        )
    else:
        add("runtime", "运行时快照", "ok", "库内设置与当前进程快照一致。")

    failed = sum(1 for item in items if item.status == "fail")
    warned = sum(1 for item in items if item.status == "warn")
    overall = "fail" if failed else "warn" if warned else "ok"
    if failed:
        summary = f"{failed} 项必须先修，修好前不要保存。"
    elif warned:
        summary = f"{warned} 项需要确认，确认后可以保存。"
    else:
        summary = "全部通过，可以保存。"
    return SiteSettingsCheckResponse(status=overall, summary=summary, items=items)


@router.patch("/settings/site", response_model=SiteSettingsResponse)
async def update_site_settings(
    payload: SiteSettingsUpdate,
    db: AsyncSession = Depends(get_db),
    current_editor: User = Depends(require_editor),
) -> SiteSettingsResponse:
    """局部更新访问/注册开关；编辑及以上可改，未传的键保持不变，写审计日志。

    打开邀请码但库里还没有可用码时，顺手生成一枚，避免运营把开关
    打开却把注册入口锁死。邀请码保存前统一去空格并转大写。
    """
    tenant_id = require_tenant_id()
    updates = payload.model_dump(exclude_none=True)
    flag_updates = {k: bool(v) for k, v in updates.items() if k != "registration_invite_code"}
    if flag_updates.get("mainland_gate_enabled"):
        password = settings.mainland_gate_password.strip()
        if len(password) < 7:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="国内入口密码门需要先配置至少 7 位的 RUBBISH_MAINLAND_GATE_PASSWORD",
            )
    for key, value in flag_updates.items():
        await set_site_flag(db, tenant_id, key, value)
    if "registration_invite_code" in updates:
        updates["registration_invite_code"] = (
            str(updates["registration_invite_code"]).strip().upper()
        )
        await set_site_text(
            db, tenant_id, "registration_invite_code", updates["registration_invite_code"]
        )
    if updates:
        db.add(
            AuditLog(
                tenant_id=tenant_id,
                actor_user_id=current_editor.id,
                action="admin.settings.site",
                target_type="tenant",
                target_id=str(tenant_id),
                payload=updates,
            )
        )
        await db.commit()

    flags = await get_all_site_flags(db, tenant_id)
    code = await get_site_text(db, tenant_id, "registration_invite_code")
    if flags["registration_invite_required"] and not code:
        code = generate_registration_invite_code()
        await set_site_text(db, tenant_id, "registration_invite_code", code)
        db.add(
            AuditLog(
                tenant_id=tenant_id,
                actor_user_id=current_editor.id,
                action="admin.settings.invite_code",
                target_type="tenant",
                target_id=str(tenant_id),
                payload={"generated": True, "reason": "required_without_code"},
            )
        )
        await db.commit()

    await refresh_access_policy(db, tenant_id)
    return await _site_settings_payload(db, tenant_id)


@router.get("/settings/review-mode", response_model=ReviewModeResponse)
async def read_review_mode(
    db: AsyncSession = Depends(get_db),
    current_chief: User = Depends(require_chief_editor),
) -> ReviewModeResponse:
    """主编读取互评盲法。"""
    tenant_id = require_tenant_id()
    return ReviewModeResponse(review_mode=await get_review_mode(db, tenant_id))


@router.patch("/settings/review-mode", response_model=ReviewModeResponse)
async def update_review_mode(
    payload: ReviewModeUpdate,
    db: AsyncSession = Depends(get_db),
    current_chief: User = Depends(require_chief_editor),
) -> ReviewModeResponse:
    """主编切换单盲/双盲；写入租户 settings，立即影响互评侧字段裁剪。"""
    tenant_id = require_tenant_id()
    await set_review_mode(db, tenant_id, payload.review_mode)
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=current_chief.id,
            action="admin.settings.review_mode",
            target_type="tenant",
            target_id=str(tenant_id),
            payload={"review_mode": payload.review_mode},
        )
    )
    await db.commit()
    return ReviewModeResponse(review_mode=payload.review_mode)


@router.post("/settings/invite-code", response_model=SiteSettingsResponse)
async def generate_site_invite_code(
    db: AsyncSession = Depends(get_db),
    current_editor: User = Depends(require_editor),
) -> SiteSettingsResponse:
    """生成新的注册邀请码；编辑及以上可生成，只替换码，不改邀请码开关。"""
    tenant_id = require_tenant_id()
    code = generate_registration_invite_code()
    await set_site_text(db, tenant_id, "registration_invite_code", code)
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_user_id=current_editor.id,
            action="admin.settings.invite_code",
            target_type="tenant",
            target_id=str(tenant_id),
            payload={"generated": True},
        )
    )
    await db.commit()
    await refresh_access_policy(db, tenant_id)
    return await _site_settings_payload(db, tenant_id)


def _email_probe_flags(accounts: list[Any], detail: str) -> list[bool | None]:
    """把 ``verify_smtp_connection`` 的明细拆回逐账号结果。

    返回列表与 ``accounts`` 一一对齐：True=连接成功，False=认证/连接失败，
    None=没有对应探测结果（例如总闸关闭或明细格式变化）。前端据此判断
    “主账号失败但备用可用”还是“备用失败而主账号正常”，不再见到一个
    “失败”就误报主账号挂了。
    """
    if not accounts:
        return []
    parts = [part.strip() for part in (detail or "").split("；") if part.strip()]
    if len(parts) != len(accounts):
        return [None for _ in accounts]
    flags: list[bool | None] = []
    for account, part in zip(accounts, parts, strict=True):
        key = getattr(account, "key", "")
        if key and part.startswith(f"{key} 连接成功"):
            flags.append(True)
        elif key and part.startswith(f"{key} 失败："):
            flags.append(False)
        else:
            flags.append(None)
    return flags


@router.get("/maintenance/email-status")
async def email_status(
    current_admin: User = Depends(require_chief_editor),
) -> dict[str, Any]:
    """邮件通道自检：是否配置、SMTP 是否可达（不发送真实邮件）。"""
    from app.core.email import (
        configured_accounts,
        get_email_sender,
        smtp_configured,
        verify_smtp_connection,
    )
    from app.core.mail_guard import guard_stats

    ok, detail = await verify_smtp_connection()
    accounts = configured_accounts()
    probe_flags = _email_probe_flags(accounts, detail)
    sender = get_email_sender()
    pool = sender.status_snapshot() if hasattr(sender, "status_snapshot") else []
    return {
        "configured": smtp_configured(),
        "reachable": ok,
        "detail": detail,
        "backend": settings.email_backend,
        "outbound_enabled": settings.email_outbound_enabled,
        # 发件身份列表：只回地址与主机，绝不回授权码。
        "accounts": [
            {
                "from_address": a.from_address,
                "host": a.host,
                "port": a.port,
                "probe_ok": probe_flags[i] if i < len(probe_flags) else None,
            }
            for i, a in enumerate(accounts)
        ],
        "pool": pool,
        "from_address": accounts[0].from_address if accounts else "",
        "guard": guard_stats(),
    }
