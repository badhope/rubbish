"""SQLAlchemy model for the submission module.

Single table, tenant-scoped with RLS:

- ``submissions`` — author-submitted bibliographic record awaiting
  editor review. Mirrors the catalog ``Resource`` field shape so an
  approval can materialize a Resource with no field reshuffling. The
  ``resource_id`` column is set when (and only when) the submission is
  accepted and the corresponding catalog Resource has been created.

The reviewer + submitter FKs point at ``users.id`` in the core schema;
the resource FK points at ``catalog.resources.id``. All cross-module FKs
resolve naturally because the submission model inherits from the core
``Base`` (ARCHITECTURE.md "All modules share the tenant's PostgreSQL
database").
"""

from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import (
    JSON,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.time import utcnow
from app.models import Base, JSONBVariant, TenantScopedMixin, User

if TYPE_CHECKING:
    # Resource lives in the catalog module; import lazily under
    # TYPE_CHECKING to avoid a circular import at module load time
    # (submission depends on catalog; importing catalog here would
    # re-trigger its own __init__ registration).
    from app.domain.catalog.models import Resource
    from app.domain.review.models import ReviewAssignment


REVIEWING_STATUSES = ("pending", "under_review", "resubmitted")
REVISION_STATUSES = ("major_revision", "minor_revision", "rework_requested")


class Submission(Base, TenantScopedMixin):
    """An author-submitted record awaiting editor review.

    Status lifecycle: ``pending`` → ``accepted`` | ``rejected``
    (terminal). Once accepted, ``resource_id`` points at the
    catalog Resource materialized from this submission; until then it
    is NULL.
    """

    __tablename__ = "submissions"
    __table_args__ = (
        # 定时公开扫描只查 (tenant_id, publish_at <= now)。没有这个索引，
        # 30 秒一次的任务会把整张 submissions 表扫一遍。
        Index("ix_submissions_tenant_publish_at", "tenant_id", "publish_at"),
        Index("ix_submissions_ai_ref", "tenant_id", "submitted_by", "client_ref"),
        Index("ix_submissions_similarity_score", "tenant_id", "similarity_score"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    # Author / submitter. CASCADE so deleting a user removes their
    # submissions (consistent with how catalog handles ownership).
    submitted_by: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    # Reviewer. SET NULL so historical approvals survive a reviewer
    # account being deleted (the approved resource must outlive the
    # reviewer's account).
    reviewed_by: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    # Catalog Resource created on approval. SET NULL so deleting a
    # catalog Resource does not silently rewrite submission history
    # (the submission record itself is the source of truth for "this
    # author submitted this on this date").
    resource_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("resources.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    # Bibliographic payload — mirrors catalog ResourceBase so approval
    # can materialize a Resource with no field reshuffling.
    title: Mapped[str] = mapped_column(Text, nullable=False)
    type: Mapped[str] = mapped_column(String(50), nullable=False)
    authors: Mapped[list[str]] = mapped_column(JSONBVariant, nullable=False)
    # 作者单位（P1-8）：逐行/逐项自由文本。用于机构级利益冲突匹配；
    # 可空数组不阻塞发布，作者未填时只做姓名/邮箱匹配。
    author_affiliations: Mapped[list[str]] = mapped_column(
        JSONBVariant, nullable=False, default=list, server_default="[]"
    )
    # 编辑部在发布前整理署名时的结构化作者位（ORCID/单位/角色/邮箱…）。
    # 空值时沿用作者列表自动推导；物化到 Resource 时带入，避免整理白做。
    authors_meta: Mapped[list[dict[str, Any]] | None] = mapped_column(JSON, nullable=True)
    year: Mapped[int] = mapped_column(Integer, nullable=False)
    venue: Mapped[str | None] = mapped_column(Text, nullable=True)
    discipline: Mapped[str] = mapped_column(String(100), nullable=False)
    subdiscipline: Mapped[str | None] = mapped_column(String(100), nullable=True)
    # Nature 式分区 / 合集分部：发布时即确定，通过物化时原样带入
    # Resource，避免“表单能选、目录永远是空分区”的断链。
    article_section: Mapped[str | None] = mapped_column(String(40), nullable=True, index=True)
    issue_part: Mapped[str | None] = mapped_column(String(40), nullable=True, index=True)
    # 关键词：补 submission → catalog 物化时丢失的字段，与 catalog.Resource
    # 对齐。jel_codes 暂不同步——catalog.Resource 没有该列（功能未落地），
    # 仅 keywords 参与物化，避免声称不存在的字段对齐。
    keywords: Mapped[list[str]] = mapped_column(JSONBVariant, nullable=False, default=list)
    jel_codes: Mapped[list[str]] = mapped_column(JSONBVariant, nullable=False, default=list)
    tags: Mapped[list[str]] = mapped_column(JSONBVariant, nullable=False)
    abstract: Mapped[str] = mapped_column(Text, nullable=False)
    preview: Mapped[str] = mapped_column(Text, nullable=False)
    download_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    external_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    # 编辑在双盲评审下提供的匿名稿外链（http/https）。与 download_url 的
    # 关键区别：download_url/external_url 都是**作者可控**的（创建与作者
    # 编辑端点均可写），双盲下直接放行等于把身份信息端点交给作者；本列
    # 只由编辑端点 PUT /submissions/{id}/anonymized-file 写入。
    anonymized_file_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    doi: Mapped[str | None] = mapped_column(String(200), nullable=True)
    corresponding_author_email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    # P3-1 学术声明：发布时即结构化，通过物化到 Resource 后前台逐篇展示。
    # 空值表示作者未填，不用默认文案冒充声明。
    license: Mapped[str | None] = mapped_column(String(100), nullable=True)
    author_contributions: Mapped[str | None] = mapped_column(Text, nullable=True)
    funding: Mapped[str | None] = mapped_column(Text, nullable=True)
    coi_statement: Mapped[str | None] = mapped_column(Text, nullable=True)
    data_availability: Mapped[str | None] = mapped_column(Text, nullable=True)

    # 站内相似度（0–100）：提交时与本站已发表 Resource / 已有发布比对。
    # 仅作编辑与作者的提示，不是外部查重库结论，不自动不通过。
    similarity_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    # 作品来源：web / ai。AI 来源便于后台区分自动化发布，不影响评审权重。
    source: Mapped[str] = mapped_column(
        String(20), nullable=False, default="web", server_default="web"
    )
    # 调用方幂等键（MCP / 脚本传入 Idempotency-Key）；同一作者重复调用
    # 返回同一作品，不重复入库。
    client_ref: Mapped[str | None] = mapped_column(String(100), nullable=True)
    # Top 3 命中：[{kind: resource|submission, id, title, score}]
    similarity_matches: Mapped[list[dict[str, Any]] | None] = mapped_column(JSON, nullable=True)

    # Workflow fields。
    # status 当前状态机：pending/under_review/rework_requested/major_revision/
    # minor_revision/resubmitted/accepted/rejected/withdrawn。
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="pending", index=True)
    # 论文子类型（serious / absurd，见 core/tracks.py）：研究长文 / 荒诞写作。
    # 仅对 paper 轨生效，自由创作不展示该字段；通过物化时原样带到
    # catalog.resources.track，目录按 paper_kind 分区。
    track: Mapped[str] = mapped_column(
        String(16), nullable=False, default="serious", server_default="serious"
    )
    admin_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    # 免评审通过（desk accept）的显式豁免记录。
    # 正常情况下通过必须有至少一份已完成的互评意见（见 routes_editor
    # decide_submission）。真实内容库确实存在"编辑直接通过"的场景（约稿、
    # 站务组特稿、纪念专辑），但那必须是一个被明确声明、可审计的例外，
    # 而不是沉默的默认路径。置位后才允许零互评通过，且理由进审计日志。
    review_waived_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    review_waived_by: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    review_waive_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    # 编辑 4 元决定（accept/minor_revision/major_revision/reject）的备注，
    # 区别于 admin_note（兼容旧 review 端点的备注字段）
    editor_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    # 退回修改的逐条要求（结构化）：[{id,text,status,response,updated_at}]。
    # editor_note 仍保留纯文本版本，供邮件、旧客户端与通知正文使用。
    rework_requirements: Mapped[list[dict[str, Any]] | None] = mapped_column(JSON, nullable=True)
    # 作者修回截止时间。到期前 3 天自动提醒一次；逾期后编辑队列标红。
    rework_due_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, index=True
    )
    # 作者主动撤稿。与删除不同：记录、版本和互评历史全部保留。
    withdrawn_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, index=True
    )
    withdrawn_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    # 作者逐条回复互评成员（Response to Reviewers）。与重投时的
    # SubmissionVersion.note 分开：后者是版本变更说明，这里是作者对
    # 互评意见的正式回应，编辑在裁决/查看作品时直接可见。
    author_response: Mapped[str | None] = mapped_column(Text, nullable=True)
    author_response_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # P1-9 两段式基础检查：编辑先做 triage（送互评 / 退回修改 / 直接不通过），
    # 之后才进入分派与同行评审。旧库迁移时按 status 回填，避免把已在互评
    # 的作品重新排进基础检查队列。
    # pending=待基础检查, passed=已送互评, rework=退回修改, rejected=直接不通过
    triage_status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="pending", server_default="pending", index=True
    )
    triage_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    triaged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    triaged_by: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    # P1-9 基础检查 48 小时提醒：最近一次自动提醒时间与累计次数。只提醒一次，
    # 避免每 6 小时给编辑重复发同一篇的催促。
    triage_started_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=True
    )
    triage_reminded_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    triage_reminder_count: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    # 封面图（作者上传 / 编辑指定）。存储 key 与 file_path 同族，
    # 物化到 catalog.resources.cover_image 时原样带过去。
    # 空 = 未上传，前端回退到按学科自动分配的默认封面。
    cover_image: Mapped[str | None] = mapped_column(String(500), nullable=True)
    # 封面图在移动端整幅卡片上的不透明度：0.55–1.0，默认 0.90。
    # 只作用于「图片作为背景」的展示层；文章页 hero 仍按原图显示。
    cover_opacity: Mapped[float] = mapped_column(
        Float, nullable=False, default=0.9, server_default="0.9"
    )
    file_path: Mapped[str | None] = mapped_column(String(500), nullable=True)
    # 上传安全扫描：clean / infected / error / legacy / unscanned。
    # 新上传必须 clean 才会写入 file_path；历史文件由调度器分批补扫。
    # infected 时下载端点返回 451，不把恶意文件继续交给编辑/互评成员。
    file_scan_status: Mapped[str | None] = mapped_column(String(20), nullable=True, index=True)
    file_scan_engine: Mapped[str | None] = mapped_column(String(40), nullable=True)
    file_scan_signature: Mapped[str | None] = mapped_column(String(200), nullable=True)
    file_scan_detail: Mapped[str | None] = mapped_column(Text, nullable=True)
    file_scan_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    file_scan_attempts: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    file_sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # 在线阅读用 Markdown 作品（上传 PDF/Word 后服务端转换，见
    # manuscript.py）；可空 = 未转换或转换失败（needs_docx，见
    # ``{file_path}.needs_docx`` 侧car 存具体原因）。
    markdown_path: Mapped[str | None] = mapped_column(String(500), nullable=True)
    # Word 核心件：2.0 之后每篇稿子以 Word 为事实源，markdown_path 只是从
    # Word 解析出来的阅读缓存（见 domain/submission/word_core.py）。
    core_docx_path: Mapped[str | None] = mapped_column(String(500), nullable=True)
    # 中图分类号（P0）：从正文 front-matter ``clc`` / ``clc_label`` 解析，
    # 入库两列；非法值原样保留并由 clc_status_of 标记待校正。
    clc_code: Mapped[str | None] = mapped_column(String(20), nullable=True)
    clc_label: Mapped[str | None] = mapped_column(String(80), nullable=True)
    # 内容赛道派生值（P0）：paper|essay。与历史 track(serious|absurd)
    # 无关——由 content_category 派生（academic→paper，fun/rant→essay）。
    content_track: Mapped[str | None] = mapped_column(String(8), nullable=True)

    submitted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 作者预约公开时间。只在录用且资源已公开时写入 catalog.resources.publish_at；
    # 未录用、被退回或不公开的稿件永远看不到这个时间。
    # 时间已过仍处在评审中：录用后按“立即公开”处理，不会补一条迟到的上线通知。
    publish_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 到点上线通知的发件标记。只有调度器越过公开时间、且资源确实可见后才写入；
    # 写入后不再重复发作者卡与关注者卡。为空 = 还没发过。
    publish_notified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    submitter: Mapped[User] = relationship("User", foreign_keys="Submission.submitted_by")
    reviewer: Mapped[User | None] = relationship("User", foreign_keys="Submission.reviewed_by")
    # Resource lives in the catalog module; import lazily (string ref)
    # to avoid a circular import at module load time.
    resource: Mapped[Resource | None] = relationship("Resource")
    # 显式声明反向关系，替换 review 模块里的 backref，便于类型检查与静态分析。
    review_assignments: Mapped[list[ReviewAssignment]] = relationship(
        "ReviewAssignment", back_populates="submission"
    )


class SubmissionVersion(Base, TenantScopedMixin):
    """Immutable snapshot of a submission's bibliographic payload.

    版本产生时机（追加式，绝不回写）：

    - **v1**：作者创建发布时立即快照，保证「最初提交了什么」永远可查。
    - **v2..n**：作者在退回修改/修改后再交后点「重投」时，把当前（可能已被作者
      编辑过的）payload 再快照一份，并可附「给编辑的修改说明」。

    快照存 JSONB 整体 payload 而不是逐列复制：submission 的字段形状
    还会继续演化（keywords/jel_codes 就是后加的），逐列复制会让每次
    加字段都牵动版本表迁移；JSONB 快照只增不改，天然向前兼容。

    ``file_path`` 单独抽出来存：文件是版本间最常见的差异（改了稿子重
    传 PDF），且下载链路需要按 key 直达存储层，不适合埋在 JSON 里。
    """

    __tablename__ = "submission_versions"
    # 版本号从 1 开始、按 submission 单调递增；唯一约束防并发重投产生
    # 重号。此前只由迁移创建、metadata 未声明，导致 `alembic check`
    # 误报漂移 — 现补齐命名声明与迁移一致。
    __table_args__ = (
        UniqueConstraint("submission_id", "version", name="uq_submission_version_number"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    submission_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("submissions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    # 完整书目 payload 快照（title/authors/abstract/... 与 Submission 列同形）
    payload: Mapped[dict[str, Any]] = mapped_column(JSONBVariant, nullable=False)
    # 该版本对应的作品文件 key（可能为 None：作者还没传文件）
    # 封面图（作者上传 / 编辑指定）。存储 key 与 file_path 同族，
    # 物化到 catalog.resources.cover_image 时原样带过去。
    # 空 = 未上传，前端回退到按学科自动分配的默认封面。
    cover_image: Mapped[str | None] = mapped_column(String(500), nullable=True)
    file_path: Mapped[str | None] = mapped_column(String(500), nullable=True)
    # 版本文件的安全扫描结果。版本文件不可变，但仍可能来自历史未扫描
    # 上传；下载旧版本时按这里的状态拦截。
    file_scan_status: Mapped[str | None] = mapped_column(String(20), nullable=True, index=True)
    file_scan_engine: Mapped[str | None] = mapped_column(String(40), nullable=True)
    file_scan_signature: Mapped[str | None] = mapped_column(String(200), nullable=True)
    file_scan_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    file_sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)
    file_scan_attempts: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    # 作者附言：v1 恒空；重投版本可填「针对互评意见做了哪些修改」
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    # 版本正文快照。旧版本可能为空；新版本在重投时尽力读取 Markdown 正文，
    # 用于服务端版本 diff，而不是让前端只能对比本地草稿。
    body: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    @property
    def has_saved_body(self) -> bool:
        """Distinguish an online snapshot from a metadata-only submission."""
        return bool(self.body and not self.body.isspace())


class SubmissionDraft(Base, TenantScopedMixin):
    """Author's in-progress submission wizard, stored server-side.

    One row per (tenant, user).  It is deliberately separate from
    ``submissions``: a draft is not a manuscript yet, has no review
    status, and must never appear in editor queues.  ``payload`` mirrors
    the wizard's bibliographic fields (minus the local ``File`` object);
    ``body`` holds the Markdown draft.  The row is overwritten in place
    so a draft cannot silently accumulate or resurrect old versions —
    submitted manuscripts use ``SubmissionVersion`` instead.
    """

    __tablename__ = "submission_drafts"
    __table_args__ = (UniqueConstraint("tenant_id", "user_id", name="uq_submission_draft_user"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    payload: Mapped[dict[str, Any]] = mapped_column(JSONBVariant, nullable=False, default=dict)
    body: Mapped[str] = mapped_column(Text, nullable=False, default="")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


__all__ = ["Submission", "SubmissionDraft", "SubmissionVersion"]
