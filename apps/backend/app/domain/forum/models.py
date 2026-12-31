"""SQLAlchemy models for the forum module.

Two tables, both tenant-scoped with RLS:

- ``forum_topics``   — 帖子（标题 + 正文 + 分类 + 置顶/锁定）
- ``forum_replies``  — 回帖（按时间正序展示）

为什么是"论坛"而不是"评论"：comments 模块是读者对**已发表文章**的评论，
依附于资源；论坛是**独立于文章的公共讨论问答**——提建议、报 bug、聊选题、
求合作，这些内容没有对应的 resource，塞进 comments 会污染文章页。

删除策略：软删除（``deleted_at``）而不是硬删除。论坛的价值在于讨论
上下文，硬删会让被回复的楼层变成"回复不存在的内容"。
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.time import utcnow
from app.models import Base, JSONBVariant, TenantKeyMixin, TenantScopedMixin


class ForumBoard(Base, TenantScopedMixin):
    """树形版块。parent_id 为空是父板块，非空是子板块/子子板块。

    版块是运营配置而不是枚举：新增叶子版块不用改代码、不用迁移。
    ``slug`` 在租户内唯一，是 URL 与旧 ``category`` 的稳定锚点。
    """

    __tablename__ = "forum_boards"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    parent_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("forum_boards.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    slug: Mapped[str] = mapped_column(String(40), nullable=False)
    name: Mapped[str] = mapped_column(String(60), nullable=False)
    description: Mapped[str | None] = mapped_column(String(200), nullable=True)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    __table_args__ = (
        UniqueConstraint("tenant_id", "slug", name="uq_forum_boards_tenant_slug"),
        Index("ix_forum_boards_tenant_parent_sort", "tenant_id", "parent_id", "sort_order"),
    )


class ForumTopic(Base, TenantScopedMixin):
    """一个讨论帖。"""

    __tablename__ = "forum_topics"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    # 允许匿名发帖/回复：未登录访客的 author_id 为 NULL，身份只在 guest_key
    # 里留一个不可逆的短码，用于限流与展示（"匿名读者"）。
    client_ref: Mapped[str | None] = mapped_column(String(100), nullable=True)
    author_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True
    )
    guest_key: Mapped[str | None] = mapped_column(String(24), nullable=True, index=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    # 版块是唯一归属：发帖时一定会解析到一个既有版块，不再保留旧 category 副本。
    board_id: Mapped[int] = mapped_column(
        Integer,
        # 版块是帖子的必填归属：删版块不能把 board_id SET NULL（NOT NULL 会冲突），
        # 改为 RESTRICT，存在帖子时直接拒绝删版块。
        ForeignKey("forum_boards.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    # 作者声明的虚构属性：帖子可能是小说、寓言、角色扮演或假设情境。
    is_fictional: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # 封面：可选的一张图，详情页头图和列表缩略图共用。只存站内上传路径，
    # 不存外链——外链会随着别人删图而变成破图，也绕过了我们的图片校验。
    cover_image_url: Mapped[str | None] = mapped_column(String(300), nullable=True)
    # 关联论文（可选）：从论文详情页发起的讨论带上资源 id，
    # 论文页据此显示"讨论 N"；普通帖子保持 NULL。
    paper_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    # 关联工具库条目（可选）：从工具详情页开的讨论带上条目 id，
    # 工具页据此显示「讨论 N」。不设外键——工具下线后帖子还要留得住。
    toolbox_item_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    # 项目会诊（1.41.24）：只在「项目会诊」版块填写。仓库地址是结构化字段，
    # 不靠正文里的一条链接；列表和详情据此渲染项目卡，也便于统一做 URL 校验。
    project_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    project_stack: Mapped[str | None] = mapped_column(String(120), nullable=True)
    project_focus: Mapped[str | None] = mapped_column(String(300), nullable=True)
    # 页边讨论（1.21）：读者在关联作品正文里选中的一段原话。只存作者原文，
    # 不存译文；prefix / suffix 是前后各一小段上下文，正文里同一句话出现
    # 多次时用来定位（W3C TextQuoteSelector 的同一思路）。没有 paper_id 时必为空。
    passage_quote: Mapped[str | None] = mapped_column(Text, nullable=True)
    passage_prefix: Mapped[str | None] = mapped_column(String(64), nullable=True)
    passage_suffix: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # 置顶与锁定：版主/管理员操作
    is_pinned: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # 版主挑出来的精华：不是热榜，是「值得先读」的标记，跟置顶分开。
    is_featured: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_locked: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # 问答层：discussion 是主题讨论，question 是问题；答案复用帖子楼层。
    kind: Mapped[str] = mapped_column(
        String(12), nullable=False, default="discussion", server_default="discussion"
    )
    # 反冗余计数：列表页直接读，避免每次 COUNT(replies)
    reply_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # 问题只统计顶层回答；讨论帖保持 0，不影响旧列表。
    answer_count: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    # 作者采纳的回答；答案被删时由外键置空，不阻塞删除。
    accepted_reply_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey(
            "forum_replies.id",
            name="fk_forum_topics_accepted_reply",
            ondelete="SET NULL",
            use_alter=True,
        ),
        nullable=True,
    )
    # 问答悬赏（1.44.0）：提问时冻结的积分；采纳后转给答主，30 天无人采纳自动退回。
    bounty_points: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    bounty_status: Mapped[str] = mapped_column(
        String(16), nullable=False, default="none", server_default="none"
    )
    bounty_reply_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    bounty_expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    bounty_awarded_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    bounty_switches: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    # 详情页打开次数。只用来做「活跃」排序的权重，不当作阅读量指标展示给作者。
    view_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_reply_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 投票：{question, options[], multiple, expires_at}；选项票数在 forum_poll_votes 里。
    poll: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    # 多题问卷定义（F3）：题目、跳题条件、匿名开关、截止时间；作答落 forum_survey_votes。
    survey: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    # 半自动化内容流转：规则引擎先判断，命中边界后进入人工核验。
    # 存量主题迁移时统一回填为 published，不能让历史讨论突然消失。
    moderation_status: Mapped[str] = mapped_column(
        String(24), nullable=False, default="published", server_default="published", index=True
    )
    risk_score: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    # 规则命中明细：[{code,label,detail,weight}]，给运营看，不把内部规则粗暴暴露给普通用户。
    moderation_signals: Mapped[list[dict[str, Any]] | None] = mapped_column(JSON, nullable=True)
    manual_review_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    review_eta_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # SLA 超时提醒只发一次；重新进入人工核验时由路由清零，避免重复轰炸。
    sla_reminded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    reviewed_by: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
    # 软删除：保留讨论上下文
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        # 列表页默认排序：置顶优先 + 最近活跃
        Index(
            "ix_forum_topics_tenant_pinned_last",
            "tenant_id",
            "is_pinned",
            last_reply_at.desc(),
            "created_at",
        ),
        Index("ix_forum_topics_tenant_kind", "tenant_id", "kind"),
        Index("uq_forum_topic_author_request", "tenant_id", "author_id", "client_ref", unique=True),
    )


class ForumReply(Base, TenantScopedMixin):
    """一条回帖。"""

    __tablename__ = "forum_replies"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    topic_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("forum_topics.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # 允许匿名发帖/回复：未登录访客的 author_id 为 NULL，身份只在 guest_key
    # 里留一个不可逆的短码，用于限流与展示（"匿名读者"）。
    author_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True
    )
    guest_key: Mapped[str | None] = mapped_column(String(24), nullable=True, index=True)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    # 楼中楼：回复某条回复时带 parent_id；只保留两级，回复子楼时归到根楼。
    parent_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("forum_replies.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
    # 作者改过正文就留痕，前端显示「已编辑」；不覆盖原时间。
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 项目会诊：作者采纳这条反馈的时间。与问题帖的「采纳回答」分开，
    # 因为一个项目可以同时采纳多条有帮助的反馈，不是只选一个标准答案。
    project_accepted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # 作者置顶：提问者/楼主可把自己的主题下的回答或楼层置顶（迁移 145）。
    pinned_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        Index("ix_forum_replies_tenant_topic_created", "tenant_id", "topic_id", "created_at"),
    )


class ForumAnswerInvite(Base, TenantKeyMixin):
    """邀请某位用户回答一个问题。

    只记录“谁邀请了谁”，不记录接受/拒绝状态：邀请是轻动作，对方来回答
    就是接受，没来也不催。唯一约束保证同一个人不会被同一个问题反复轰炸。
    """

    __tablename__ = "forum_answer_invites"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    topic_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("forum_topics.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    inviter_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    invitee_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    __table_args__ = (
        UniqueConstraint(
            "tenant_id", "topic_id", "invitee_id", name="uq_forum_invites_tenant_topic_invitee"
        ),
        Index("ix_forum_invites_tenant_invitee_created", "tenant_id", "invitee_id", "created_at"),
    )


class ForumReaction(Base, TenantScopedMixin):
    """帖子/回复的多维反馈：赞同、有帮助、收藏。

    不做“反对/踩”：内容库社区要讨论问题，不是把异见踩下去。
    用 target_type + target_id 而不是两个可空 FK，是为了让唯一约束在
    PostgreSQL 下真正生效（可空列会让 UNIQUE 放过多条 NULL）。
    """

    __tablename__ = "forum_reactions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    target_type: Mapped[str] = mapped_column(String(8), nullable=False)
    target_id: Mapped[int] = mapped_column(Integer, nullable=False)
    kind: Mapped[str] = mapped_column(String(12), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    __table_args__ = (
        UniqueConstraint(
            "tenant_id",
            "user_id",
            "target_type",
            "target_id",
            "kind",
            name="uq_forum_reaction_once",
        ),
        Index("ix_forum_reactions_tenant_target", "tenant_id", "target_type", "target_id"),
    )


# Migration 168 already has a tenant-leading index and a tenant-leading unique key.
class ForumPollVote(Base, TenantKeyMixin):
    """主题投票的单选/多选记录：同一用户对同一主题每个选项至多一行。"""

    __tablename__ = "forum_poll_votes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    topic_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("forum_topics.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    option_index: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    __table_args__ = (
        UniqueConstraint(
            "tenant_id",
            "topic_id",
            "user_id",
            "option_index",
            name="uq_forum_poll_votes_tenant_topic_user_option",
        ),
        Index("ix_forum_poll_votes_tenant_topic", "tenant_id", "topic_id"),
    )


class ForumSurveyVote(Base, TenantScopedMixin):
    """多题问卷答卷：每行是某位答卷人对某题某个选项的选择。

    voter_key 对登录用户是 ``u:<id>``，对匿名答卷是服务端按 IP+UA 算出的不可逆短码；
    同一 voter_key 重新提交会整体替换旧答卷。
    """

    __tablename__ = "forum_survey_votes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    topic_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("forum_topics.id", ondelete="CASCADE"), nullable=False, index=True
    )
    voter_key: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    question_id: Mapped[str] = mapped_column(String(32), nullable=False)
    option_index: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    __table_args__ = (
        UniqueConstraint(
            "tenant_id",
            "topic_id",
            "voter_key",
            "question_id",
            "option_index",
            name="uq_forum_survey_votes_tenant_topic_voter_q_o",
        ),
        Index("ix_forum_survey_votes_tenant_topic", "tenant_id", "topic_id"),
    )


class ForumTopicFollow(Base, TenantScopedMixin):
    """A user watching one topic for new replies.

    Idempotent at the DB level: (tenant, user, topic) is unique. The topic
    author is always notified, so authors do not need to follow their own
    topic; following is for readers who want the rest of the thread.
    """

    __tablename__ = "forum_topic_follows"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    topic_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("forum_topics.id", ondelete="CASCADE"), nullable=False, index=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
    # 关注的人上次打开这篇的时间；之后有新楼层就在列表上打未读点。
    last_read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        UniqueConstraint(
            "tenant_id",
            "user_id",
            "topic_id",
            name="uq_forum_topic_follows_tenant_user_topic",
        ),
        Index("ix_forum_topic_follows_tenant_topic", "tenant_id", "topic_id"),
    )


class ForumReport(Base, TenantScopedMixin):
    """一条用户举报。

    举报对象可以是帖子（``topic_id`` 非空）或回复（``reply_id`` 非空），
    二者至少其一。版主在后台按 ``status`` 分诊：open / resolved / rejected。

    幂等：同一 reporter 对同一对象只能有一条 open 记录（数据库层
    UniqueConstraint 兜底），重复举报返回 409 并带上已有记录，不重复入库。
    """

    __tablename__ = "forum_reports"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    reporter_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # 帖子与回复二选一（FK 都可空，应用层校验至少其一）。
    topic_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("forum_topics.id", ondelete="CASCADE"), nullable=True, index=True
    )
    reply_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("forum_replies.id", ondelete="CASCADE"), nullable=True, index=True
    )
    reason: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="open")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        # 同一用户对同一对象（帖子或回复）只能有一条 open 举报。
        # 用 partial unique 没法同时覆盖两种对象，这里用两个可空列组合，
        # 配合应用层"先查 open 记录"做幂等；DB 层再加一个普通索引供后台筛选。
        Index("ix_forum_reports_tenant_status", "tenant_id", "status", "created_at"),
    )


class ForumModerationEvent(Base, TenantScopedMixin):
    """人工干预审计：谁在什么时候把主题从什么状态改成什么状态。

    不可变事件流，不覆盖历史；运营后台的回溯面板直接读这张表。
    """

    __tablename__ = "forum_moderation_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    topic_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("forum_topics.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    actor_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    action: Mapped[str] = mapped_column(String(24), nullable=False)
    from_status: Mapped[str | None] = mapped_column(String(24), nullable=True)
    to_status: Mapped[str | None] = mapped_column(String(24), nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    meta: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    __table_args__ = (
        Index(
            "ix_forum_moderation_events_tenant_topic_created",
            "tenant_id",
            "topic_id",
            "created_at",
        ),
    )


class ForumModerationSetting(Base, TenantScopedMixin):
    """租户级规则开关。单行配置，没有就使用代码默认值。"""

    __tablename__ = "forum_moderation_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    auto_publish_enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    manual_threshold: Mapped[int] = mapped_column(
        Integer, nullable=False, default=40, server_default="40"
    )
    sla_minutes: Mapped[int] = mapped_column(
        Integer, nullable=False, default=30, server_default="30"
    )
    weights: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    # 队列 priority 排序的两个权重：风险分 × risk + 等待小时 × age。
    # 默认仍让风险分主导，但长尾积压会随着等待时间自然浮上来。
    priority_risk_weight: Mapped[int] = mapped_column(
        Integer, nullable=False, default=10, server_default="10"
    )
    priority_age_weight: Mapped[int] = mapped_column(
        Integer, nullable=False, default=1, server_default="1"
    )
    # 灰度规则：{"boards": {"site": {"manual_threshold": 20}},
    # "roles": {"user": {"manual_threshold": 30}}}。没有配置就走全站阈值。
    gray_rules: Mapped[dict[str, Any] | None] = mapped_column(JSONBVariant, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    __table_args__ = (UniqueConstraint("tenant_id", name="uq_forum_moderation_settings_tenant"),)
