"""站内积分 — 只记录贡献与消费，不具备任何现金价值。

积分不可充值、不可兑换现金、不可转账、不可转让；只能用于站内非现金权益。
发放规则和上限都可被站务组在后台调整，默认值刻意压低，避免刷量：

- 每日签到 1 积分
- 连续 7 天额外 2 积分
- 讨论问答发主题 1 积分 / 天，回帖默认 0
- 认领 10 积分、完成互评 5 积分、作品通过 20 积分、内容决定 3 积分
- 单用户日常收入每日最多 5 积分；互评、作品通过、认领、内容决定等一次性奖励不受此限，但计入全站月发放上限

事实源是 ``point_events.identity='coin'`` 的 append-only 流水；余额在
``users.coin_balance`` 做快照。所有发放都先过规则、每日上限、月度发放上限
和幂等唯一约束，四道闸门任一不过就不发。
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.gamification.models import CoinPolicy, CoinRule, PointEvent
from app.domain.gamification.service import _checkin_dates, _current_streak, _today_str
from app.models import User

COIN_IDENTITY = "coin"
# 历史字段兼容值：只用于旧 policy 行的 ORM 构造，不对外展示、不参与积分计算。
LEGACY_COIN_ANCHOR_DEFAULT = 100
DAILY_EARN_CAP_DEFAULT = 5
MONTHLY_ISSUE_CAP_DEFAULT = 5000
# 一次性奖励不能因为当天签到过就被 5 积分日常上限吞掉；它们仍受月发放上限约束。
DAILY_CAP_EXEMPT_REASONS = frozenset(
    {"claim.approve", "review.completed", "submission.accepted", "editor.decision"}
)
ACCENT_PRICE = 100
# 已发表文章修订：一次保存扣一次。金额刻意低于「作品通过」的 20 分，
# 让作者改错别字、补一段说明时不必先攒两天签到；但仍是一笔真实成本，
# 防止把公开页当成无限次草稿箱。
PUBLISHED_REVISION_COST = 10
# 问答悬赏（1.44.0）：四档固定额度，提问时冻结，采纳后转给答主，30 天未采纳自动退回。
BOUNTY_TIERS = (5, 10, 20, 50)
BOUNTY_EXPIRE_DAYS = 30
BOUNTY_SWITCH_HOURS = 24

# 代码内兜底；生产以 coin_rules 表为准（站务组可改）。
COIN_RULES: dict[str, int] = {
    "checkin.daily": 1,
    "checkin.weekly_bonus": 2,
    "forum.topic": 1,
    "forum.reply": 0,
    "claim.approve": 10,
    "review.completed": 5,
    "submission.accepted": 20,
    "editor.decision": 3,
}

COIN_LABELS: dict[str, str] = {
    "checkin.daily": "每日签到",
    "checkin.weekly_bonus": "连续签到 7 天奖励",
    "forum.topic": "发布讨论主题",
    "forum.reply": "讨论回复",
    "claim.approve": "作者认领通过",
    "review.completed": "完成互评",
    "submission.accepted": "作品通过",
    "editor.decision": "内容决定",
    "shop.accent": "解锁自定义主题色",
    "shop.item": "积分兑换",
    "shop.published_revision": "修订已发表文章",
    "bounty.escrow": "问答悬赏冻结",
    "bounty.award": "回答被采纳，获得悬赏",
    "bounty.refund": "悬赏退回",
    "bounty.reaward": "改选采纳，转出悬赏",
}


def _month_start(now: datetime | None = None) -> datetime:
    now = now or datetime.now(UTC)
    return now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)


async def _coin_event_exists(
    db: AsyncSession, user: User, reason: str, ref_type: str, ref_id: str
) -> bool:
    return (
        await db.execute(
            select(PointEvent.id).where(
                PointEvent.tenant_id == user.tenant_id,
                PointEvent.user_id == user.id,
                PointEvent.identity == COIN_IDENTITY,
                PointEvent.reason == reason,
                PointEvent.ref_type == ref_type,
                PointEvent.ref_id == ref_id,
            )
        )
    ).scalar_one_or_none() is not None


async def _load_rules(db: AsyncSession, user: User) -> dict[str, CoinRule]:
    rows = (
        (
            await db.execute(
                select(CoinRule).where(
                    CoinRule.tenant_id == user.tenant_id,
                )
            )
        )
        .scalars()
        .all()
    )
    if not rows:
        return {}
    return {r.reason: r for r in rows}


async def _load_policy(db: AsyncSession, user: User) -> CoinPolicy:
    policy = (
        await db.execute(select(CoinPolicy).where(CoinPolicy.tenant_id == user.tenant_id))
    ).scalar_one_or_none()
    if policy is not None:
        return policy
    # 迁移前的老租户没有 policy 行：返回临时默认值，不写库。
    return CoinPolicy(
        tenant_id=user.tenant_id,
        coin_per_yuan=LEGACY_COIN_ANCHOR_DEFAULT,
        daily_earn_cap=DAILY_EARN_CAP_DEFAULT,
        monthly_issue_cap=MONTHLY_ISSUE_CAP_DEFAULT,
    )


async def _daily_earned(db: AsyncSession, user: User) -> int:
    start = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    return int(
        (
            await db.execute(
                select(func.coalesce(func.sum(PointEvent.delta), 0)).where(
                    PointEvent.tenant_id == user.tenant_id,
                    PointEvent.user_id == user.id,
                    PointEvent.identity == COIN_IDENTITY,
                    PointEvent.delta > 0,
                    PointEvent.created_at >= start,
                )
            )
        ).scalar_one()
    )


async def monthly_issued(db: AsyncSession, tenant_id: Any) -> int:
    return int(
        (
            await db.execute(
                select(func.coalesce(func.sum(PointEvent.delta), 0)).where(
                    PointEvent.tenant_id == tenant_id,
                    PointEvent.identity == COIN_IDENTITY,
                    PointEvent.delta > 0,
                    PointEvent.created_at >= _month_start(),
                )
            )
        ).scalar_one()
    )


async def award(
    db: AsyncSession,
    user: User,
    reason: str,
    *,
    ref_type: str,
    ref_id: str,
    amount: int | None = None,
    note: str | None = None,
    commit: bool = False,
) -> bool:
    """给用户发积分；规则、日上限、月发放上限、幂等四道闸门全过才发。"""
    rule = (await _load_rules(db, user)).get(reason)
    if rule is not None and not rule.is_active:
        return False
    value = (
        (rule.amount if rule is not None else COIN_RULES.get(reason, 0))
        if amount is None
        else amount
    )
    if value <= 0:
        return False
    if await _coin_event_exists(db, user, reason, ref_type, ref_id):
        return False

    # 串行化同一用户的并发发放：锁 User 行并在锁内重读余额快照，避免两个
    # 并发 award 都通过日上限检查后各自加分（丢失更新）。统一锁序 user→policy。
    await db.execute(
        select(User)
        .where(User.id == user.id, User.tenant_id == user.tenant_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    # 租户月发放总量竞态：锁该租户唯一 coin_policy 行（uq_coin_policy_tenant）
    # 再做 monthly 检查。老租户无 policy 行时用临时默认值（无可锁行）。
    policy_row = (
        await db.execute(
            select(CoinPolicy).where(CoinPolicy.tenant_id == user.tenant_id).with_for_update()
        )
    ).scalar_one_or_none()
    policy = (
        policy_row
        if policy_row is not None
        else CoinPolicy(
            tenant_id=user.tenant_id,
            coin_per_yuan=LEGACY_COIN_ANCHOR_DEFAULT,
            daily_earn_cap=DAILY_EARN_CAP_DEFAULT,
            monthly_issue_cap=MONTHLY_ISSUE_CAP_DEFAULT,
        )
    )
    if (
        reason not in DAILY_CAP_EXEMPT_REASONS
        and await _daily_earned(db, user) + value > policy.daily_earn_cap
    ):
        return False
    if await monthly_issued(db, user.tenant_id) + value > policy.monthly_issue_cap:
        return False
    if rule is not None and rule.daily_cap > 0:
        # 单规则日上限（例如发主题每天只算 1 次，防止灌水）。
        rule_daily = int(
            (
                await db.execute(
                    select(func.coalesce(func.sum(PointEvent.delta), 0)).where(
                        PointEvent.tenant_id == user.tenant_id,
                        PointEvent.user_id == user.id,
                        PointEvent.identity == COIN_IDENTITY,
                        PointEvent.reason == reason,
                        PointEvent.delta > 0,
                        PointEvent.created_at
                        >= datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0),
                    )
                )
            ).scalar_one()
        )
        if rule_daily + value > rule.daily_cap:
            return False

    # 写入放在 SAVEPOINT 内：唯一约束冲突只回滚本次发放，不破坏调用方同一
    # 事务里的其它待提交工作（例如签到的 XP 积分）。
    try:
        async with db.begin_nested():
            db.add(
                PointEvent(
                    tenant_id=user.tenant_id,
                    user_id=user.id,
                    identity=COIN_IDENTITY,
                    delta=value,
                    reason=reason,
                    ref_type=ref_type,
                    ref_id=ref_id,
                    note=note,
                )
            )
            user.coin_balance = int(user.coin_balance or 0) + value
            await db.flush()
    except IntegrityError:
        return False
    if commit:
        await db.commit()
        await db.refresh(user)
    return True


async def award_for_reason(
    db: AsyncSession, user: User, reason: str, *, ref_type: str, ref_id: str
) -> bool:
    """把已有的身份动作映射成积分收入（金额读后台规则）。"""
    return await award(db, user, reason, ref_type=ref_type, ref_id=ref_id)


async def wallet_summary(db: AsyncSession, user: User) -> dict[str, Any]:
    dates = await _checkin_dates(db, user)
    today = _today_str()
    recent = (
        (
            await db.execute(
                select(PointEvent)
                .where(
                    PointEvent.tenant_id == user.tenant_id,
                    PointEvent.user_id == user.id,
                    PointEvent.identity == COIN_IDENTITY,
                )
                .order_by(PointEvent.created_at.desc(), PointEvent.id.desc())
                .limit(20)
            )
        )
        .scalars()
        .all()
    )
    total_earned = (
        await db.execute(
            select(func.coalesce(func.sum(PointEvent.delta), 0)).where(
                PointEvent.tenant_id == user.tenant_id,
                PointEvent.user_id == user.id,
                PointEvent.identity == COIN_IDENTITY,
                PointEvent.delta > 0,
            )
        )
    ).scalar_one()
    policy = await _load_policy(db, user)
    rules = await _load_rules(db, user)
    rule_payload = [
        {
            "reason": r.reason,
            "label": r.label,
            "amount": r.amount,
            "daily_cap": r.daily_cap,
            "is_active": r.is_active,
        }
        for r in sorted(rules.values(), key=lambda x: x.id)
    ]
    if not rule_payload:
        rule_payload = [
            {
                "reason": k,
                "label": COIN_LABELS.get(k, k),
                "amount": v,
                "daily_cap": 1 if k == "checkin.daily" else 0,
                "is_active": v > 0,
            }
            for k, v in COIN_RULES.items()
        ]
    return {
        "balance": int(user.coin_balance or 0),
        "daily_earn_cap": policy.daily_earn_cap,
        "monthly_issue_cap": policy.monthly_issue_cap,
        "monthly_issued": await monthly_issued(db, user.tenant_id),
        "checked_in_today": today in dates,
        "streak": _current_streak(dates, today),
        "total_checkins": len(dates),
        "total_earned": int(total_earned or 0),
        "accent_unlocked": bool(user.accent_unlocked),
        "accent_cost": ACCENT_PRICE,
        "published_revision_cost": PUBLISHED_REVISION_COST,
        "rules": rule_payload,
        "recent": [
            {
                "reason": e.reason,
                "label": COIN_LABELS.get(e.reason, e.reason),
                "delta": e.delta,
                "note": e.note,
                "created_at": e.created_at.isoformat(),
            }
            for e in recent
        ],
    }


class InsufficientCoins(ValueError):
    """余额不足；带余额与价格，路由层可以直接回给前端做提示。"""

    def __init__(self, balance: int, cost: int) -> None:
        self.balance = balance
        self.cost = cost
        super().__init__(f"积分不足，修订已发表文章需要 {cost} 积分，当前余额 {balance}")


async def charge_published_revision(
    db: AsyncSession, user: User, *, submission_id: int, note: str | None = None
) -> dict[str, int]:
    """锁定钱包并扣一次修订费；不 commit，跟正文/题录更新同一事务。

    行锁是必要的：两个标签页同时点保存时，不能只按旧余额各扣一次。
    """
    locked = (
        await db.execute(select(User).where(User.id == user.id).with_for_update())
    ).scalar_one()
    balance = int(locked.coin_balance or 0)
    if balance < PUBLISHED_REVISION_COST:
        raise InsufficientCoins(balance, PUBLISHED_REVISION_COST)

    db.add(
        PointEvent(
            tenant_id=locked.tenant_id,
            user_id=locked.id,
            identity=COIN_IDENTITY,
            delta=-PUBLISHED_REVISION_COST,
            reason="shop.published_revision",
            ref_type="submission",
            # 同一篇可以改多次，ref 必须每次唯一；时间戳由 uuid 兜底。
            ref_id=f"{submission_id}:{uuid4().hex[:12]}",
            note=(note or f"修订已发表文章 #{submission_id}")[:255],
        )
    )
    locked.coin_balance = balance - PUBLISHED_REVISION_COST
    return {"cost": PUBLISHED_REVISION_COST, "balance": locked.coin_balance}


async def unlock_accent(db: AsyncSession, user: User) -> dict[str, Any]:
    if user.accent_unlocked:
        return {"unlocked": True, "balance": int(user.coin_balance or 0)}
    if int(user.coin_balance or 0) < ACCENT_PRICE:
        raise ValueError(f"积分不足，解锁自定义主题色需要 {ACCENT_PRICE} 积分")
    stamp = _today_str()
    db.add(
        PointEvent(
            tenant_id=user.tenant_id,
            user_id=user.id,
            identity=COIN_IDENTITY,
            delta=-ACCENT_PRICE,
            reason="shop.accent",
            ref_type="shop",
            ref_id=f"accent:{stamp}",
            note="解锁自定义主题色",
        )
    )
    user.coin_balance = int(user.coin_balance or 0) - ACCENT_PRICE
    user.accent_unlocked = True
    await db.commit()
    await db.refresh(user)
    return {"unlocked": True, "balance": int(user.coin_balance or 0)}


# ---------------------------------------------------------------------------
# 问答悬赏（1.44.0）
# ---------------------------------------------------------------------------


def bounty_expire_at(now: datetime | None = None) -> datetime:
    from datetime import timedelta

    return (now or datetime.now(UTC)) + timedelta(days=BOUNTY_EXPIRE_DAYS)


async def escrow_bounty(
    db: AsyncSession, user: User, *, topic_id: int, amount: int
) -> dict[str, int]:
    """提问时冻结悬赏积分；余额不足抛 InsufficientCoins，由路由转成 400。"""
    if amount not in BOUNTY_TIERS:
        raise ValueError("悬赏积分只能选 5 / 10 / 20 / 50")
    locked = (
        await db.execute(
            select(User)
            .where(User.id == user.id, User.tenant_id == user.tenant_id)
            .with_for_update()
        )
    ).scalar_one()
    balance = int(locked.coin_balance or 0)
    if balance < amount:
        err = InsufficientCoins(balance, amount)
        err.args = (f"积分不足，悬赏需要 {amount} 积分，当前余额 {balance}",)
        raise err
    db.add(
        PointEvent(
            tenant_id=locked.tenant_id,
            user_id=locked.id,
            identity=COIN_IDENTITY,
            delta=-amount,
            reason="bounty.escrow",
            ref_type="forum_topic",
            ref_id=str(topic_id),
            note=f"提问悬赏冻结 {amount} 积分",
        )
    )
    locked.coin_balance = balance - amount
    await db.flush()
    return {"cost": amount, "balance": locked.coin_balance}


async def _locked_user(db: AsyncSession, user_id: int) -> User | None:
    return (
        await db.execute(
            select(User)
            .where(User.id == user_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    ).scalar_one_or_none()


async def refund_bounty(db: AsyncSession, topic: Any, *, note: str | None = None) -> bool:
    """把仍处于冻结中的悬赏退回提问者；已结算或已退过则不动。"""
    if getattr(topic, "bounty_status", "none") != "escrowed":
        return False
    amount = int(getattr(topic, "bounty_points", 0) or 0)
    asker = await _locked_user(db, topic.author_id) if topic.author_id else None
    if amount > 0 and asker is not None:
        db.add(
            PointEvent(
                tenant_id=asker.tenant_id,
                user_id=asker.id,
                identity=COIN_IDENTITY,
                delta=amount,
                reason="bounty.refund",
                ref_type="forum_topic",
                ref_id=str(topic.id),
                note=(note or f"问题 #{topic.id} 悬赏退回")[:255],
            )
        )
        asker.coin_balance = int(asker.coin_balance or 0) + amount
    topic.bounty_status = "refunded"
    await db.flush()
    return True


async def award_bounty(db: AsyncSession, topic: Any, reply: Any) -> str:
    """采纳时结算悬赏。返回结算后的状态：awarded / refunded / none。"""
    if getattr(topic, "bounty_status", "none") != "escrowed":
        return getattr(topic, "bounty_status", "none")
    amount = int(getattr(topic, "bounty_points", 0) or 0)
    # 自问自答或匿名回答不产生奖励，原路退回，避免刷分。
    if amount <= 0 or reply.author_id is None or reply.author_id == topic.author_id:
        await refund_bounty(db, topic, note=f"问题 #{topic.id} 悬赏无人可奖，退回")
        return str(topic.bounty_status)
    answerer = await _locked_user(db, reply.author_id)
    if answerer is None:
        await refund_bounty(db, topic, note=f"问题 #{topic.id} 答主已注销，悬赏退回")
        return str(topic.bounty_status)
    db.add(
        PointEvent(
            tenant_id=answerer.tenant_id,
            user_id=answerer.id,
            identity=COIN_IDENTITY,
            delta=amount,
            reason="bounty.award",
            ref_type="forum_topic",
            ref_id=f"{topic.id}:{reply.id}",
            note=f"回答被采纳，获得问题 #{topic.id} 悬赏 {amount} 积分",
        )
    )
    answerer.coin_balance = int(answerer.coin_balance or 0) + amount
    topic.bounty_status = "awarded"
    topic.bounty_reply_id = reply.id
    topic.bounty_awarded_at = datetime.now(UTC)
    await db.flush()
    return "awarded"


async def switch_bounty(db: AsyncSession, topic: Any, new_reply: Any) -> None:
    """24 小时内改选一次：从原答主扣回悬赏转给新答主；原答主余额不足则中止。"""
    amount = int(getattr(topic, "bounty_points", 0) or 0)
    old_reply_id = getattr(topic, "bounty_reply_id", None)
    if getattr(topic, "bounty_status", "none") != "awarded" or not old_reply_id or amount <= 0:
        await award_bounty(db, topic, new_reply)
        return
    from app.domain.forum.models import ForumReply

    old_answerer_id = (
        await db.execute(select(ForumReply.author_id).where(ForumReply.id == old_reply_id))
    ).scalar_one_or_none()
    if old_answerer_id is not None:
        old = await _locked_user(db, int(old_answerer_id))
        if old is None or int(old.coin_balance or 0) < amount:
            raise ValueError("原回答者的悬赏积分已使用，暂时无法改选")
        db.add(
            PointEvent(
                tenant_id=old.tenant_id,
                user_id=old.id,
                identity=COIN_IDENTITY,
                delta=-amount,
                reason="bounty.reaward",
                ref_type="forum_topic",
                ref_id=f"{topic.id}:{old_reply_id}",
                note=f"问题 #{topic.id} 改选采纳，悬赏转出",
            )
        )
        old.coin_balance = int(old.coin_balance or 0) - amount
        topic.bounty_status = "escrowed"
    await award_bounty(db, topic, new_reply)
