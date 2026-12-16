"""XP rules — one table, frozen values.

Every point source names its ``action``; the ledger's unique constraint uses
(action, ref_type, ref_id) so awarding is idempotent per target. Values are
deliberately small and boring: the ladder should reward participation over
months, not a single burst.
"""

from __future__ import annotations

XP_RULES: dict[str, int] = {
    # 账号
    "register": 10,
    "verify_email": 10,
    "complete_profile": 10,
    # 新手引导：确认作品规范 + 申请作者身份（一次性）
    # 10(注册) + 30(社区规范) + 120(写作规范) = 160 → L3（门槛 150）。
    # 2.0 起 XP 单独封顶 L3：L4 需要 XP>=400 且通过 >= 1（作品通过才是升级的重磅）。
    "onboarding.ack_rules": 30,
    "onboarding.author": 120,
    # 阅读（每篇一次）
    "read.article": 2,
    "read.complete": 3,
    # 每日签到：基础 2 XP，连续每满 7 天额外 5 XP（ref_id=UTC 日期，天然幂等）
    "checkin.daily": 2,
    "checkin.weekly_bonus": 5,
    # 社区：主题与回复都计入全站活跃经验（评论另有每日上限）
    "forum.topic": 5,
    "forum.reply": 2,
    # 项目会诊：作者采纳一条反馈时给反馈者的经验；同一楼只发一次。
    "forum.project_review_accepted": 10,
    # 猜想接龙：编辑把一步标为「有效推进」时奖励作者；同一步只发一次。
    "conjecture.valid": 20,
    # 新手四项全部完成后的手动领取，一次性，幂等
    "forum.newbie_complete": 25,
    # 讨论（每日上限由调用方控制）
    "comment.create": 2,
    "comment.received_like": 1,
    # 收藏与关注
    "library.create": 3,
    "library.save": 1,
    "follow.author": 2,
    "subscribe.discipline": 2,
    # 发布
    "submission.create": 10,
    "submission.accepted": 60,
    "submission.rejected": 5,
    # 互评
    "review.accepted": 5,
    "review.completed": 25,
    # 编辑
    "editor.decision": 8,
    # 开源支持：在 GitHub 给主仓库点 Star，服务端核验后一次性发放
    "github.star": 25,
    # 系统奖励（管理员手动发放）
    "admin.grant": 0,
    "editorial.pick": 10,
}

DAILY_COMMENT_XP_CAP = 10

__all__ = ["DAILY_COMMENT_XP_CAP", "XP_RULES"]
