"""Pydantic schemas for the submission module.

Create / Review / Response shapes. Field constraints mirror catalog
``ResourceBase`` so an approval can materialize a catalog Resource
without value re-validation surprises.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any, Literal

from pydantic import AnyHttpUrl, BaseModel, ConfigDict, Field, field_validator, model_validator

from app.core.lists import normalize_string_list
from app.core.schemas import Authors, MessageResponse, PaginationMeta
from app.core.time import utcnow
from app.core.tracks import Track, normalize_track

# 正文里可能内嵌导入 Word/PDF 时产生的 base64 图片（单张常见 10–25 万字符），
# 早期把在线编辑保存卡在 100 万字符，导致已上传稿件（#471，约 114 万字符）
# 编辑时无法保存。创建、更新、在线正文和已发表修订统一放宽到 200 万字符。
MAX_BODY_MARKDOWN_CHARS = 2_000_000


def _future_publish_at(value: datetime | None) -> datetime | None:
    """Normalise an author-chosen release moment.

    A past moment would make the editor decision publish instantly while the
    author believes the work is queued; reject it instead of silently
    changing the meaning.  Naive input is treated as UTC because storage and
    the scheduler compare in UTC.
    """
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=UTC)
    if value <= utcnow():
        raise ValueError("预约公开时间必须晚于当前时间；不预约请留空")
    return value


# 完整 workflow 状态机：
#   pending → under_review → (major_revision | minor_revision | rework_requested | accepted | rejected)
#   major_revision / minor_revision / rework_requested → resubmitted / under_review（再分配互评成员）
#   accepted → 自动物化 Resource 入 catalog（通过后自动进入内容库）
# pending = 作者已提交、待编辑分配互评成员；accepted = 通过。
# 终态只有 accepted / rejected / withdrawn；不再保留 approved 别名。
SubmissionStatus = Literal[
    "pending",
    "under_review",
    "major_revision",
    "minor_revision",
    "resubmitted",
    # 退回修改：编辑对 D 级或不达标作品发起的显式退回。
    # 与 major_revision 的区别：后者是互评意见驱动的小/大修，前者是
    # 质量处置驱动的退回；本轮互评任务撤回，作者修改后必须显式重交。
    "rework_requested",
    "accepted",
    "rejected",
    # 作者在终局决定前主动撤稿；记录、版本与互评历史全部保留。
    "withdrawn",
]
SubmissionType = Literal["paper", "book", "dataset", "tutorial"]
EditorDecision = Literal[
    "accept",
    "minor_revision",
    "major_revision",
    "reject",
]


def _normalize_affiliations(values: list[str] | None) -> list[str] | None:
    """Trim, de-duplicate, cap each affiliation and the list length.

    Shared by create and update so a direct API PATCH cannot bypass the same
    institution-level COI hygiene applied to the submission form.
    """
    if values is None:
        return None
    out: list[str] = []
    seen: set[str] = set()
    for raw in values:
        text = " ".join(str(raw).split()).strip()
        if not text:
            continue
        key = text.casefold()
        if key in seen:
            continue
        seen.add(key)
        out.append(text[:300])
    return out[:20]


class SubmissionCreate(BaseModel):
    """Body for POST /submissions — author submits a record for review."""

    title: str = Field(min_length=1, max_length=1000)
    type: SubmissionType
    # 发布意图：review=进入编辑部评审（论文/著作/数据集），
    # direct=自由创作轨立即公开（仅 type=tutorial）。默认保持旧行为 review。
    publish_intent: Literal["review", "direct"] = "review"
    # 新创作台允许把结构化正文与题录一起提交：直发时必须在物化前拿到正文，
    # 否则作品会先公开成空壳再补正文。旧客户端仍可创建后再 PUT markdown。
    body_markdown: str | None = Field(default=None, max_length=MAX_BODY_MARKDOWN_CHARS)
    # 子类型仅用于研究长文；自由创作由 type=tutorial 标识。
    track: Track = "serious"
    authors: Authors = Field(min_length=1, max_length=200)
    # 作者单位（P1-8）：用于机构级 COI 匹配；可空，最多 20 条。
    author_affiliations: list[str] = Field(default_factory=list, max_length=20)
    year: int = Field(ge=-3000, le=2100)
    venue: str | None = Field(default=None, max_length=500)
    discipline: str = Field(min_length=1, max_length=100)
    subdiscipline: str | None = Field(default=None, max_length=100)
    # 分区 / 合集分部：与 catalog Resource 字段同名，通过时直接物化。
    article_section: str | None = Field(default=None, max_length=40)
    issue_part: str | None = Field(default=None, max_length=40)
    keywords: list[str] = Field(default_factory=list, max_length=50)
    jel_codes: list[str] = Field(default_factory=list, max_length=20)
    # 中图分类号（单值）；正文 front-matter 也会解析同一字段，直接提交时落这里。
    clc_code: str | None = Field(default=None, max_length=20)
    tags: list[str] = Field(default_factory=list, max_length=50)
    abstract: str = Field(min_length=1, max_length=20000)
    # preview 可选：作者通常不知道要填，留空时自动从 abstract 截取前 500 字。
    # 之所以放宽是因为旧版本必填导致大量首次发布 422 失败（实测摩擦点）。
    preview: str | None = Field(default=None, max_length=5000)
    download_url: AnyHttpUrl | None = None
    external_url: AnyHttpUrl | None = None
    doi: str | None = Field(default=None, max_length=200)
    corresponding_author_email: str | None = Field(default=None, max_length=255)
    # P3-1：发布阶段即结构化，通过后物化到目录条目，前台逐篇展示。
    license: str | None = Field(default=None, max_length=100)
    author_contributions: str | None = Field(default=None, max_length=5000)
    funding: str | None = Field(default=None, max_length=5000)
    coi_statement: str | None = Field(default=None, max_length=5000)
    data_availability: str | None = Field(default=None, max_length=5000)

    @field_validator("author_affiliations")
    @classmethod
    def _clean_author_affiliations(cls, values: list[str] | None) -> list[str]:
        return _normalize_affiliations(values) or []

    # 作者希望作品通过后公开的时间；空 = 通过即公开。只影响录用后的
    # catalog.resources.publish_at，不绕过评审。
    publish_at: datetime | None = None

    @field_validator("publish_at")
    @classmethod
    def _clean_publish_at(cls, value: datetime | None) -> datetime | None:
        return _future_publish_at(value)

    @field_validator("tags", "keywords", mode="before")
    @classmethod
    def _normalize_keyword_lists(cls, values: object) -> list[str] | None:
        # Accept both a real list and a legated "a；b；c" string.  The frontend
        # now splits Chinese punctuation too, but the API remains the contract.
        return normalize_string_list(values, max_items=50)

    @field_validator("track", mode="before")
    @classmethod
    def _normalize_track(cls, v: object) -> object:
        """论文子类型：serious=研究长文 / absurd=荒诞写作；脏值保守归 serious。"""
        if v is None:
            return None
        return normalize_track(v) if isinstance(v, str) else v

    @model_validator(mode="after")
    def _fill_preview_and_tags(self) -> SubmissionCreate:
        # A one-line note ("please put this in academic") is a routing
        # instruction, not a card summary.  Treat anything under 40 chars as
        # absent and derive the preview from the abstract instead.
        preview = (self.preview or "").strip()
        if len(preview) < 40:
            self.preview = (self.abstract or "").strip()[:500]
        else:
            self.preview = preview[:500]

        # Every accepted work must be discoverable.  The submission form has
        # no tag editor, so use the taxonomy the author already chose as the
        # baseline shelf: discipline first, then subdiscipline when present.
        if not self.tags:
            tags: list[str] = []
            seen: set[str] = set()
            for value in (self.discipline, self.subdiscipline):
                text = (value or "").strip()
                if text and text.casefold() not in seen:
                    seen.add(text.casefold())
                    tags.append(text)
            self.tags = tags
        return self


class SubmissionBatchCreate(BaseModel):
    """Body for POST /submissions/batch — one request, many author submissions.

    The cap is deliberately low: each item still runs moderation and site
    similarity checks, so a 500-row batch would turn one click into a long
    database scan.  Larger imports should be split by the client.
    """

    items: list[SubmissionCreate] = Field(min_length=1, max_length=50)


class SubmissionBatchItemResult(BaseModel):
    """Per-item outcome; one bad row must not hide the successful rows."""

    index: int = Field(ge=0)
    title: str
    status: Literal["created", "failed"]
    submission_id: int | None = None
    error: str | None = None
    code: str | None = None


class SubmissionBatchResponse(BaseModel):
    created_count: int = Field(ge=0)
    failed_count: int = Field(ge=0)
    results: list[SubmissionBatchItemResult]


class SubmissionDecision(BaseModel):
    """Body for PATCH /submissions/{id}/decision — editor final decision.

    4-元决定（accept/minor_revision/major_revision/reject）。accept 自动物化
    catalog Resource（除非 resource_id 指定现有资源）。
    major_revision / minor_revision 把状态置为相应值，等作者 resubmit。
    """

    decision: EditorDecision
    editor_note: str | None = Field(default=None, max_length=5000)
    resource_id: int | None = Field(default=None, ge=1)
    # accept 且新建物化时生效：published（默认，通过即公开，兼容旧行为）或
    # draft（暂存草稿——发布前整理阶段，之后由 admin PATCH /catalog/{id} 发布）。
    # 指定现有 resource_id 时不改动该条目的发布状态。
    publication_status: Literal["published", "draft"] = "published"
    # 质量分低于 40 默认不能通过：必须先打回互评成员补审或要求作者修改。
    # 确需破例时置 true，且必须在 editor_note 里写明理由——破例本身要
    # 可追溯，否则“硬发不合格稿”会变成常规操作。
    force_accept_d_grade: bool = False
    # 仲裁人第三方意见或编辑的冲突裁决理由；会并入 editor_note 留痕。
    arbitration_note: str | None = Field(default=None, max_length=5000)
    # 返修稿直接录用（仅 accept 有效）：作者至少重投过一次（版本号 ≥2）时，
    # 主编可在核对修改说明后跳过“本轮必须有通过意见”的互评闸门。该动作
    # 仍受质量分硬门槛约束（低于 40 需另传 force_accept_d_grade 并写明理由），
    # 并把直接录用写入 editor_note 与审计日志。非返修稿传 true 会被拒绝，
    # 不能用它绕过首次投稿的同行评审。
    accept_after_revision: bool = False


class AnonymizedFileUpdate(BaseModel):
    """Body for PUT /submissions/{id}/anonymized-file — editor only.

    双盲评审下编辑提供给互评成员的匿名稿外链。与作者可控的 download_url
    完全隔离：本字段只能经此编辑端点写入。传 null 表示清除。
    """

    anonymized_file_url: AnyHttpUrl | None = None


class TriageRequest(BaseModel):
    """P1-9 基础检查决定：送互评 / 退回修改 / 补材料 / 直接不通过。"""

    decision: Literal["send_to_review", "return_for_revision", "desk_reject", "request_materials"]
    note: str = Field(default="", max_length=2000)


class ReworkRequest(BaseModel):
    """打回作品：必须列出具体修改要求。

    ``requirements`` 下限 3 条是刻意的：一句"不合格"对作者没有行动指引，
    对互评成员也没有可补的方向。打回的成本应该落在"说清楚问题"上，而不是
    落在作者反复猜测上。
    """

    requirements: list[str] = Field(min_length=3, max_length=20)
    note: str | None = Field(default=None, max_length=5000)
    # 作者修回期限。默认 14 天；到期前 3 天自动提醒，逾期进入编辑队列告警。
    due_days: int = Field(default=14, ge=3, le=90)


class WithdrawRequest(BaseModel):
    """Body for POST /submissions/{id}/withdraw — author stops the workflow."""

    reason: str = Field(min_length=4, max_length=2000)


class ReworkRequirementUpdate(BaseModel):
    """One author response to one editor requirement."""

    requirement_id: str = Field(min_length=1, max_length=40)
    status: Literal["pending", "addressed", "disputed"] = "pending"
    note: str = Field(default="", max_length=2000)


class ReworkResponseUpdate(BaseModel):
    """Author's per-requirement response; replaces the item statuses atomically."""

    items: list[ReworkRequirementUpdate] = Field(default_factory=list, max_length=30)


class WaiveReviewRequest(BaseModel):
    """Body for POST /submissions/{id}/waive-review — desk accept 前置声明。

    ``reason`` 强制非空且≥10 字：这条理由是「为什么这篇稿子没有走同行
    评审」的唯一书面依据，会进审计日志并随通过通知发给作者。允许空理由
    等于允许无声的例外。
    """

    reason: str = Field(min_length=10, max_length=2000)


class FormatCheckItem(BaseModel):
    """结构报告的单项检查结果（给作者的"离规范还差什么"）。"""

    key: str
    label: str
    ok: bool
    hint: str = ""


class FormatReport(BaseModel):
    """作品结构报告：上传后即时生成，随响应返回。"""

    ok: bool
    word_count: int = 0
    items: list[FormatCheckItem] = []


class SubmissionResponse(BaseModel):
    xp_awarded: int | None = Field(default=None, exclude_if=lambda value: value is None)
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    type: str
    content_track: str | None = None
    # 论文子类型：serious=研究长文 / absurd=荒诞写作；自由创作轨不展示该字段。
    track: Track = "serious"
    authors: list[str]
    author_affiliations: list[str] = Field(default_factory=list)
    authors_meta: list[dict[str, Any]] = Field(default_factory=list)
    year: int
    venue: str | None = None
    discipline: str
    subdiscipline: str | None = None
    article_section: str | None = None
    issue_part: str | None = None
    keywords: list[str] = Field(default_factory=list)
    jel_codes: list[str] = Field(default_factory=list)
    clc_code: str | None = None
    clc_label: str | None = None
    tags: list[str]
    abstract: str
    preview: str
    download_url: str | None = None
    external_url: str | None = None
    # 双盲下编辑提供的匿名稿外链（互评成员可见）；作者视角本字段可空
    anonymized_file_url: str | None = None
    doi: str | None = None
    corresponding_author_email: str | None = None
    license: str | None = None
    author_contributions: str | None = None
    funding: str | None = None
    coi_statement: str | None = None
    data_availability: str | None = None
    status: SubmissionStatus
    # 版本号：v1 = 首次投稿；v2+ = 作者至少返修重投过一次。内容台据此
    # 展示「返修稿」标识并允许主编选择返修后直接录用。列表批量计算；
    # 单条详情未带统计时回退 1，不虚报返修。
    latest_version: int = 1
    admin_note: str | None = None
    editor_note: str | None = None
    # 结构化修改要求与作者逐条回应；旧数据为空时前端回退 editor_note。
    rework_requirements: list[dict[str, Any]] = Field(default_factory=list)
    rework_due_at: datetime | None = None
    withdrawn_at: datetime | None = None
    withdrawn_reason: str | None = None
    # 作者逐条回复互评成员；与版本修改说明分开，编辑可见。
    author_response: str | None = None
    author_response_at: datetime | None = None
    # 关联目录条目的发布状态（published/draft/in_review）；无关联时为 None。
    # 前端据此区分「已发表」与「发布前预览（暂存草稿）」。
    resource_publication_status: str | None = None
    resource_id: int | None = None
    # 作者预约公开时间；已录用且已公开时，资源的 publish_at 与这里一致。
    # 公开后过期时间仍保留，供作者与编辑查看“当初约的是几点”。
    publish_at: datetime | None = None
    publish_notified_at: datetime | None = None
    # 站内相似度（0–100）与 Top 3 命中；null 表示尚未计算。
    similarity_score: float | None = None
    similarity_matches: list[dict[str, Any]] = Field(default_factory=list)
    cover_image: str | None = None
    # 移动端整幅卡片上的图片不透明度（0.55–1.0，默认 0.9）。
    cover_opacity: float = 0.9
    file_path: str | None = None
    # 在线阅读用 Markdown 作品的存储 key（可空 = 回退 PDF 视图）。
    markdown_path: str | None = None
    # 给前端用的能力位：不暴露存储 key，也避免前端靠字符串猜格式。
    # has_original = 有作者上传原件（可下载“原件”）；has_online_manuscript
    # = 有可解析正文（可生成规范 Word/PDF）。两者可以同时为真。
    has_original: bool = False
    original_format: str | None = None
    has_online_manuscript: bool = False
    # 完整正文（仅互评成员分配端点按需下发；详情/列表不返回，避免把正文塞进列表响应）
    manuscript_body: str | None = None
    # 提交来源：human = 网页/表单，ai = API Token 调用（MCP 工具）。
    # 作者侧摘要与自动化排查靠它区分，ORM 对象与响应模型都带该字段。
    source: str = "human"
    # 双盲评审下互评成员视角会被抹掉，因此可空
    submitted_by: int | None = None
    submitted_at: datetime
    reviewed_by: int | None = None
    reviewed_at: datetime | None = None
    # P1-9 两段式基础检查：pending/passed/rework/rejected/materials。
    triage_status: str | None = None
    triage_note: str | None = None
    triaged_at: datetime | None = None
    triaged_by: int | None = None
    # 基础检查 48 小时计时起点与提醒状态；补材料重投会重置起点。
    triage_started_at: datetime | None = None
    triage_reminded_at: datetime | None = None
    triage_reminder_count: int = 0
    # 结构报告：仅上传文件端点返回（详情/列表不返回，避免重复计算）
    format_report: FormatReport | None = None
    # 上传结果提示（P0）：扩展名与实际格式不一致、needs_docx 原因、
    # 中图分类号待校正等。仅上传端点返回。
    upload_warnings: list[str] = []
    # 互评进度（列表页/详情页共用）：发表闸门依赖这些数字。
    reports_completed: int = 0
    distinct_reviewers: int = 0
    accept_recommendations: int = 0
    reject_recommendations: int = 0
    can_decide: bool = False
    review_waived: bool = False
    conflict: bool = False
    adjudicator_assigned: bool = False
    adjudicator_accepted: bool = False


class SubmissionListResponse(BaseModel):
    data: list[SubmissionResponse]
    meta: PaginationMeta


class SubmissionOverview(BaseModel):
    """内容台的“记录”和“作品”两种口径。

    投稿记录会包含同一作品的历史重复提交；作品数按关联资源去重。已公开数
    必须来自资源发布状态，不能直接用 submission.status=accepted 代替。
    """

    total: int
    status_counts: dict[str, int]
    resource_total: int = 0
    accepted_resources: int = 0
    published: int = 0
    draft: int = 0
    duplicate_accepted: int = 0
    # 返修稿队列计数：与 GET /submissions?status=revision 使用同一口径
    # （v2+ 且当前仍在 under_review / resubmitted），供内容台 tab 直接显示。
    revision_count: int = 0


class AuthorWorkbenchItem(BaseModel):
    """一条需要作者自己动手的稿件。"""

    submission_id: int
    resource_id: int | None = None
    title: str
    status: str
    action_label: str
    updated_at: datetime
    due_at: datetime | None = None
    overdue: bool = False


class AuthorWorkbenchComment(BaseModel):
    """读者留在作者作品下、还没有作者回应的留言。"""

    comment_id: int
    resource_id: int
    resource_title: str
    body_excerpt: str
    kind: str
    created_at: datetime


class AuthorWorkbenchResponse(BaseModel):
    """作者侧「我的待办」：只汇总自己的稿件与自己作品下的留言。"""

    counts: dict[str, int]
    needs_action_count: int
    needs_action: list[AuthorWorkbenchItem]
    unanswered_comment_count: int
    unanswered_comments: list[AuthorWorkbenchComment]


class ReviewerCandidate(BaseModel):
    """Editor 分配互评成员时的候选（持有 reviewer 角色且账号启用）。"""

    id: int
    username: str
    email: str
    # 可解释匹配分：传 submission_id 时按学科/关键词/负载计算；不传时
    # score=0，但 active/completed 仍可用于展示互评成员经验。
    score: int = 0
    active_assignments: int = 0
    completed_reviews: int = 0
    matched_keywords: list[str] = Field(default_factory=list)
    match_reasons: list[str] = Field(default_factory=list)
    # P1-7：互评成员自填能力标签；候选理由里展示重合项。
    reviewer_tags: list[str] = Field(default_factory=list)
    # 受控学科标签（Discipline.slug 数组；迁移 057），与作品学科精确匹配。
    reviewer_disciplines: list[str] = Field(default_factory=list)
    # P1-8：年度利益冲突声明。未声明不拦分派，但编辑能看见；声明命中
    # 作者姓名/通讯邮箱时 conflict=True，分派接口会 409。
    coi_declared: bool = False
    coi_year: int | None = None
    conflict: bool = False
    conflict_reasons: list[str] = Field(default_factory=list)


class ReviewerCandidateListResponse(BaseModel):
    data: list[ReviewerCandidate]


class AuthorResponseUpdate(BaseModel):
    """Body for PUT /submissions/{id}/response — 作者逐条回复互评成员."""

    response: str = Field(default="", max_length=20000)


class SubmissionCoverSelection(BaseModel):
    """Body for PUT /submissions/{id}/cover — pick a cover and tune its opacity.

    ``cover_image`` omitted means "leave the current cover alone"; explicit
    ``null``/empty clears the author's choice so materialisation falls back to
    the deterministic discipline default.  ``opacity`` is the image opacity
    used by the mobile cover card, not a text or overlay opacity.
    """

    cover_image: str | None = Field(default=None, max_length=500)
    opacity: float | None = Field(default=None, ge=0.55, le=1.0)


class SubmissionUpdate(BaseModel):
    """Body for PATCH /submissions/{id} — author edits their manuscript.

    仅在 pending / major_revision / minor_revision / rework_requested 状态下允许
    （编辑要求修改后，作者要能真正改内容，而不是只把状态翻回去）。所有字段可选，
    只更新提供的字段；约束与 SubmissionCreate 逐字段一致。
    """

    title: str | None = Field(default=None, min_length=1, max_length=1000)
    # 创作台编辑时随题录一起保存正文；与 POST /submissions 的 body_markdown
    # 同形，后端在同一事务里落盘并重建 Word 核心件，避免只改题录不改正文。
    body_markdown: str | None = Field(default=None, max_length=MAX_BODY_MARKDOWN_CHARS)
    type: SubmissionType | None = None
    # 论文子类型：serious=研究长文 / absurd=荒诞写作。None = 不修改；
    # 脏值按 normalize_track 保守归 serious。
    track: Track | None = None
    authors: Authors | None = Field(default=None, min_length=1, max_length=200)
    author_affiliations: list[str] | None = Field(default=None, max_length=20)
    year: int | None = Field(default=None, ge=-3000, le=2100)

    @field_validator("author_affiliations")
    @classmethod
    def _clean_update_author_affiliations(cls, values: list[str] | None) -> list[str] | None:
        return _normalize_affiliations(values)

    venue: str | None = Field(default=None, max_length=500)
    discipline: str | None = Field(default=None, min_length=1, max_length=100)
    subdiscipline: str | None = Field(default=None, max_length=100)
    article_section: str | None = Field(default=None, max_length=40)
    issue_part: str | None = Field(default=None, max_length=40)
    keywords: list[str] | None = Field(default=None, max_length=50)
    jel_codes: list[str] | None = Field(default=None, max_length=20)
    clc_code: str | None = Field(default=None, max_length=20)
    tags: list[str] | None = Field(default=None, max_length=50)
    abstract: str | None = Field(default=None, min_length=1, max_length=20000)
    preview: str | None = Field(default=None, max_length=5000)
    download_url: AnyHttpUrl | None = None
    external_url: AnyHttpUrl | None = None
    doi: str | None = Field(default=None, max_length=200)
    corresponding_author_email: str | None = Field(default=None, max_length=255)
    license: str | None = Field(default=None, max_length=100)
    author_contributions: str | None = Field(default=None, max_length=5000)
    funding: str | None = Field(default=None, max_length=5000)
    coi_statement: str | None = Field(default=None, max_length=5000)
    data_availability: str | None = Field(default=None, max_length=5000)
    # None = 清空预约（通过后立即公开）；传未来时间 = 改期。
    publish_at: datetime | None = None

    @field_validator("track", mode="before")
    @classmethod
    def _normalize_track(cls, v: object) -> object:
        """论文子类型：serious=研究长文 / absurd=荒诞写作；脏值保守归 serious。"""
        if v is None:
            return None
        return normalize_track(v) if isinstance(v, str) else v

    @field_validator("publish_at")
    @classmethod
    def _clean_publish_at(cls, value: datetime | None) -> datetime | None:
        return _future_publish_at(value)


class PublishedRevisionUpdate(BaseModel):
    """Body for PUT /submissions/{id}/published-revision.

    已发表作品的一次完整修订：题录、作者、摘要与正文一起提交，服务端在
    同一事务里扣积分并同步公开目录。只允许作者本人，每次保存都计费，
    不做“打开编辑器就扣费”，也不给未保存的改动留半成品。
    """

    title: str = Field(min_length=1, max_length=1000)
    authors: Authors = Field(min_length=1, max_length=200)
    year: int = Field(ge=-3000, le=2100)
    venue: str | None = Field(default=None, max_length=500)
    discipline: str = Field(min_length=1, max_length=100)
    subdiscipline: str | None = Field(default=None, max_length=100)
    keywords: list[str] = Field(default_factory=list, max_length=50)
    tags: list[str] = Field(default_factory=list, max_length=50)
    abstract: str = Field(min_length=1, max_length=20000)
    preview: str = Field(default="", max_length=5000)
    license: str | None = Field(default=None, max_length=100)
    author_contributions: str | None = Field(default=None, max_length=5000)
    funding: str | None = Field(default=None, max_length=5000)
    coi_statement: str | None = Field(default=None, max_length=5000)
    data_availability: str | None = Field(default=None, max_length=5000)
    body_markdown: str = Field(min_length=1, max_length=MAX_BODY_MARKDOWN_CHARS)
    # 修改说明只进积分流水备注，帮助作者以后回看“这次改了什么”；不公开。
    change_note: str | None = Field(default=None, max_length=500)


class PublishedRevisionResponse(BaseModel):
    submission_id: int
    resource_id: int
    cost: int
    balance: int
    updated_at: datetime


class ResubmitRequest(BaseModel):
    """Body for POST /submissions/{id}/resubmit — author note is optional."""

    note: str | None = Field(default=None, max_length=5000)


class SubmissionDraftPayload(BaseModel):
    """Wizard state written by the author.  No manuscript status implied."""

    payload: dict[str, Any] = Field(default_factory=dict)
    body: str = Field(default="", max_length=2_000_000)


class SubmissionDraftResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    payload: dict[str, Any]
    body: str
    updated_at: datetime


class SubmissionDraftState(BaseModel):
    draft: SubmissionDraftResponse | None = None
    days_left: int | None = None
    expired: bool = False
    needs_renew: bool = False


class SubmissionVersionResponse(BaseModel):
    """One immutable snapshot in a submission's version history."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    submission_id: int
    version: int
    has_saved_body: bool = False
    payload: dict[str, Any]
    cover_image: str | None = None
    file_path: str | None = None
    note: str | None = None
    created_by: int | None = None
    created_at: datetime


class SubmissionVersionListResponse(BaseModel):
    data: list[SubmissionVersionResponse]


__all__ = [
    "AnonymizedFileUpdate",
    "EditorDecision",
    "MessageResponse",
    "PaginationMeta",
    "ResubmitRequest",
    "ReviewerCandidate",
    "ReviewerCandidateListResponse",
    "ReworkResponseUpdate",
    "SubmissionBatchCreate",
    "SubmissionBatchItemResult",
    "SubmissionBatchResponse",
    "SubmissionCoverSelection",
    "SubmissionCreate",
    "SubmissionDecision",
    "SubmissionDraftPayload",
    "SubmissionDraftResponse",
    "SubmissionDraftState",
    "SubmissionListResponse",
    "SubmissionResponse",
    "SubmissionStatus",
    "SubmissionType",
    "SubmissionUpdate",
    "SubmissionVersionListResponse",
    "SubmissionVersionResponse",
    "WithdrawRequest",
]
