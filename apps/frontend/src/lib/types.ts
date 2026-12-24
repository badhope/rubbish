// Backend API 类型镜像。从 pydantic schemas 1:1 映射；ISO 时间用 string。
// 所有 union 类型保持 Literal 等价，便于 form 校验和 Zod 推断。

// --- Core: PaginationMeta + MessageResponse ---
export interface PaginationMeta {
  total: number
  page: number
  page_size: number
  total_pages: number
}

export interface MessageResponse {
  xp_awarded?: number
  message: string
}

// --- Auth + User ---
export interface TokenResponse {
  access_token: string
  refresh_token: string
  token_type: 'bearer'
  user_id: number
  username: string
  is_admin: boolean
  // 服务端下发的角色名；旧后端不返回时按空数组处理
  roles?: string[]
  // M2 2FA: when the account requires 2FA, access/refresh are empty
  // strings and the client must redeem ``two_factor_token`` via
  // ``POST /auth/2fa/authenticate`` before storing any tokens.
  requires_2fa?: boolean
  two_factor_token?: string | null
}

// --- 2FA ---
export interface UserResponse {
  id: number
  email: string
  username: string
  is_active: boolean
  is_admin: boolean
  is_email_verified: boolean
  created_at: string
  // 一句话简介（迁移 012；PATCH /users/me 可改）
  bio?: string | null
  // 可扩展资料（迁移 026）
  display_name?: string | null
  real_name?: string | null
  affiliation?: string | null
  department?: string | null
  academic_title?: string | null
  research_interests?: string | null
  /** 科目领域（Discipline.slug 数组；迁移 075，公开主页可见） */
  subject_disciplines?: string[] | null
  reviewer_tags?: string[] | null
  /** 受控学科标签（Discipline.slug 数组；迁移 057） */
  reviewer_disciplines?: string[] | null
  website?: string | null
  google_scholar?: string | null
  location?: string | null
  // 公开主页自定义（迁移 033）
  avatar_url?: string | null
  banner_url?: string | null
  accent_color?: string
  contact_email?: string | null
  profile_visibility?: 'public' | 'private'
  coin_balance?: number
  accent_unlocked?: boolean
  // admin 端点会填入；普通 /auth/* 端点保持空数组
  roles: string[]
  /** 等级体系：XP 与生效等级（1–9） */
  xp?: number
  level?: number
  rules_accepted?: boolean
}

// 可编辑的个人资料字段（PATCH /users/me）。空串表示清除，缺键表示保持不变。
export type UserProfileUpdate = Partial<
  Pick<
    UserResponse,
    | 'bio'
    | 'display_name'
    | 'real_name'
    | 'affiliation'
    | 'department'
    | 'academic_title'
    | 'research_interests'
    | 'subject_disciplines'
    | 'reviewer_tags'
    | 'reviewer_disciplines'
    | 'website'
    | 'google_scholar'
    | 'location'
    | 'avatar_url'
    | 'banner_url'
    | 'accent_color'
    | 'contact_email'
    | 'profile_visibility'
  >
>

// 可分配的角色名（与 backend ASSIGNABLE_ROLES 一致；admin 不在此处，由 is_admin 控制）
export type AssignableRole =
  | 'reviewer'
  | 'senior_reviewer'
  | 'editor'
  | 'section_editor'
  | 'board_editor'
  | 'deputy_editor'
  | 'chief_editor'
  | 'shop_manager'
  | 'author'
  | 'reader'

export interface DeleteAccountRequest {
  password: string
  confirmation: string
}

export interface AccountDeletionResponse {
  status: 'scheduled_for_deletion'
  grace_days: number
  hard_delete_after: string
  restore_token?: string // Older servers return only the deletion deadline.
}

export interface RestoreAccountRequest {
  email: string
  username: string
  new_password: string
}

export interface AdminUserCreateResponse {
  user: UserResponse
  invite_sent: boolean
  invite_error: string | null
}

export interface UserCreate {
  accepted_agreement_version: string
  email: string
  username: string
  password: string
  captcha_token?: string
  captcha_answer?: string
  /** 邀请制注册：邮箱验证码 + 邀请码。 */
  email_code?: string
  invite_code?: string
}

export interface UserLogin {
  username: string
  password: string
}

// --- Two-factor auth (TOTP) ---
// /auth/login 在账号开启 2FA 时返回它而不是 TokenResponse
export interface TwoFactorRequiredResponse {
  two_factor_required: true
  pending_token: string
}

export type LoginResponse = TokenResponse | TwoFactorRequiredResponse

export function isTwoFactorRequired(
  r: LoginResponse,
): r is TwoFactorRequiredResponse {
  return 'two_factor_required' in r && r.two_factor_required === true
}

export interface TwoFactorLoginRequest {
  pending_token: string
  code: string
}

export interface TwoFactorSetupResponse {
  secret: string
  otpauth_uri: string
  // 10 个一次性恢复码，只在 setup 响应里出现这一次
  backup_codes: string[]
}

export interface TwoFactorStatusResponse {
  enabled: boolean
  backup_codes_remaining: number
}

export interface VerifyEmailRequest {
  token: string
}

export interface ResendVerificationRequest {
  email: string
}

export interface ForgotPasswordRequest {
  email: string
}

export interface ResetPasswordRequest {
  token: string
  new_password: string
}

// --- Module info + Health ---
export interface ModuleInfo {
  name: string
  version: string
  description: string
}

export interface HealthResponse {
  status: 'ok'
  version: string
}

// --- Public capabilities ---
export interface SiteSettingsResponse {
  captcha_required_for_registration: boolean
  doi_author_entry_enabled: boolean
  auth_wall_enabled: boolean
  mainland_gate_enabled: boolean
  region_access_enabled: boolean
  registration_invite_required: boolean
  registration_email_code_required: boolean
  registration_invite_code: string
}

export interface AdminPreflightItem {
  key: string
  label: string
  status: 'ok' | 'warn' | 'fail'
  detail: string
}

export interface AdminPreflightResponse {
  status: 'ok' | 'warn' | 'fail'
  summary: string
  items: AdminPreflightItem[]
}

export interface SiteSettingsCheckItem {
  key: string
  label: string
  status: 'ok' | 'warn' | 'fail'
  detail: string
}

export interface SiteSettingsCheckResponse {
  status: 'ok' | 'warn' | 'fail'
  summary: string
  items: SiteSettingsCheckItem[]
}

export interface CapabilitiesResponse {
  email_backend: string
  email_delivery: boolean
  email_verification_required: boolean
  oidc_enabled: boolean
  registration_open: boolean
  /** 注册是否需要邀请码 / 邮箱验证码（生产邀请制）。 */
  registration_invite_required: boolean
  registration_email_code_required: boolean
  /** 访客能否匿名浏览公开内容；关闭后前端路由放行只读页面。 */
  auth_wall_enabled: boolean
  /** 地区访问策略是否启用（大陆/港澳台与海外分开对待）。 */
  region_access_enabled: boolean
  /** 注册是否必须答自建验证码（管理员可在后台切换）。 */
  captcha_required_for_registration: boolean
  /** 投稿表单是否允许作者填写官方 DOI。 */
  doi_author_entry_enabled: boolean
  /** 服务端允许的单文件上限（字节）；前端据此做预校验与文案 */
  upload_max_bytes: number
  upload_daily_file_limit?: number
  upload_daily_bytes_limit?: number
  /** 服务端接受的扩展名清单（含点号），用于 <input accept> 与文案 */
  upload_extensions: string[]
}

// --- Catalog ---
export type ResourceType = 'paper' | 'book' | 'dataset' | 'tutorial'
export type PublicationStatus = 'published' | 'in_review' | 'draft'

/** 论文子类型：serious=学术论文 / absurd=荒诞论文。
 *  只对 content_track=paper 有意义；副刊不展示。 */
export type Track = 'serious' | 'absurd'

export interface ResourceBase {
  type: ResourceType
  /** 论文子类型：serious=研究长文 / absurd=荒诞写作。
   *  只对 content_track=paper 有意义；自由创作不展示该字段。 */
  track?: Track
  title: string
  authors: string[]
  year: number
  venue?: string | null
  discipline: string
  subdiscipline?: string | null
  tags: string[]
  abstract: string
  preview: string
  /** 编辑推荐短标题：正式 title 仍用于引用/导出；为空时显示 title。 */
  short_title?: string | null
  /** 编辑推荐语：回答“为什么现在读这篇”。 */
  editor_note?: string | null
  /** 文末讨论引子：一句具体可回答的话。 */
  discussion_prompt?: string | null
  /** 首页编辑推荐排序；为空表示不进推荐池。 */
  featured_rank?: number | null
  /** 阅读路径分组：start / research / weird。 */
  reading_path?: 'start' | 'research' | 'weird' | null
  download_url?: string | null
  external_url?: string | null
  doi?: string | null
  /** P3-1：逐篇结构化声明；空值表示未声明，不用全站默认值冒充。 */
  license?: string | null
  author_contributions?: string | null
  funding?: string | null
  coi_statement?: string | null
  data_availability?: string | null
  volume?: string | null
  issue?: string | null
  pages?: string | null
  issn?: string | null
  isbn?: string | null
  publisher?: string | null
  short_container_title?: string | null
  keywords?: string[] | null
  language: string
  publication_status: PublicationStatus
  publish_at?: string | null
  article_section?: string | null
  issue_part?: string | null
  /** 质量评分（评审质量分，0–100）与 14 档等级 A+~F */
  quality_score?: number | null
  quality_grade?: string | null
  content_category?: "academic" | "fun" | "rant" | null
  /** 内容赛道：essay 表示娱乐/随笔稿（与 content_category=fun/rant 同义，
   *  后端物化时可能只下发其一）；前端据此隐藏全部学术评分元素。 */
  content_track?: string | null
  /** 娱乐轨文体细分：joke/fiction/review/guide/essay/poetry/rant。
   *  只对 content_track=essay 有值；论文轨为 null。 */
  content_genre?: 'joke' | 'fiction' | 'review' | 'guide' | 'essay' | 'poetry' | 'rant' | null
  // 编辑部评语挂在 quality_breakdown.comment（额外键，读取处自行收窄类型）
  quality_breakdown?: Record<string, { label: string; score: number; max: number }> | null
  /** 主题封面图（/covers/xx.jpg）；为空时回退生成式封面 */
  cover_image?: string | null
  /** 移动端整幅卡片上的图片不透明度（0.55–1.0） */
  cover_opacity?: number | null
  cover_theme?: string | null
}

export interface ResourceCreate extends ResourceBase {
  slug?: string | null
}

export type ResourceUpdate = Partial<ResourceCreate>

export interface ResourceResponse extends ResourceBase {
  id: number
  /** 特别篇：篇幅超过轨道上限、经显式特许的稿件。 */
  is_special_issue?: boolean
  special_issue_reason?: string | null
  /** 本站刊号：R-六位刊号-YYYYMMDD-流水；不是 DOI */
  site_id?: string | null
  slug?: string | null
  created_at: string
  updated_at: string
  /** 作者本人最后一次修订公开页的时间；后台编辑不会刷新这一列 */
  author_revised_at?: string | null
  /** 仅作者本人可见：可用于 /submissions/revise?id=… 的投稿编号 */
  revision_submission_id?: number | null
  staff_edit_submission_id?: number | null
  /** 是否有可下载的稿件文件（列表与详情都会返回） */
  has_file?: boolean
  /** 是否还保留作者上传原件（可下载“原件”，与规范 Word/PDF 分开） */
  has_original?: boolean
  /** 是否有在线阅读用 Markdown 稿件 */
  has_markdown?: boolean
  /** 是否有持久 Word/PDF 预览资产 */
  has_preview?: boolean
  /** R 指数互动指标（列表与详情都会返回） */
  reads?: number | null
  downloads?: number | null
  saves?: number | null
  r_index?: number | null
  quartile?: string | null
  /** 中图分类号（P0）：clc_code 如 TP3，clc_label 如「计算技术、计算机技术」 */
  clc_code?: string | null
  clc_label?: string | null
  /** 结构化作者列表（v5）：未认领者 email/user_id/username 为 null；
   *  affiliation 是公开署名信息，未认领位也保留；前端绝不能从
   *  PDF/Word 抓私人邮箱展示。 */
  author_medals?: Record<number, DisplayMedal[]>
  authors_detail?: AuthorDetail[] | null
}

// --- Authors (v5) ---
export type AuthorRole = 'first' | 'corresponding'

export interface AuthorDetail {
  name: string
  order: number
  roles: AuthorRole[]
  claimed: boolean
  user_id: number | null
  // 已认领作者的公开主页标识；后端透出后作者名才可点进 /u/$username。
  username?: string | null
  affiliation: string | null
  email: string | null
  /** 仅已认领位透出；未认领位可能是 PDF 抓取值，不对外。 */
  orcid?: string | null
}

export interface AuthorEditInput {
  name: string
  /** ISO 7064 校验后的 ORCID iD；空串表示未登记。 */
  orcid?: string | null
  affiliation: string
  email?: string | null
  roles: AuthorRole[]
  order: number
}

// --- Claim (v5) ---
export interface ClaimOwner {
  user_id: number
  username: string
  claimed: boolean
}

export interface ClaimMine {
  id: number
  status: 'pending' | 'approved' | 'rejected'
  author_position?: number | null
  evidence_type?: 'email' | 'orcid' | 'manuscript_id' | null
  evidence_value?: string | null
  note?: string | null
  created_at?: string
}

export interface ClaimAuthorPosition {
  position: number
  name: string
  claimed: boolean
  pending?: boolean
}

export interface ClaimStatusResponse {
  claimable: boolean
  state: 'open' | 'claimed' | 'coauthor_open' | 'pending_review' | string
  mode?: 'owner' | 'coauthor'
  mine: ClaimMine | null
  owner: ClaimOwner | null
  author_positions?: ClaimAuthorPosition[]
}

export type ClaimEvidenceType = 'email' | 'orcid' | 'manuscript_id'

// --- Appeals ---
export type AppealKind = 'withdraw' | 'rescore' | 'rescore_zone' | 'correction'
export type AppealStatus = 'pending' | 'accepted' | 'rejected'

export interface AppealItem {
  id: number
  resource_id: number
  user_id: number
  username: string
  resource_title: string
  kind: AppealKind
  /** 更正的公开短标题；其他请求为空。 */
  title?: string | null
  reason: string
  status: AppealStatus
  editor_note?: string | null
  created_at?: string | null
  decided_at?: string | null
}

export interface AppealListResponse {
  items: AppealItem[]
  meta?: PaginationMeta
}

export interface ClaimSubmitRequest {
  author_position: number
  evidence_type: ClaimEvidenceType
  evidence_value: string
  note?: string | null
}

export interface ClaimSubmitResponse {
  id: number
  status: 'pending'
}

export interface AdminClaimEntry {
  id: number
  resource_id: number
  resource_title: string
  user_id: number
  username: string
  author_position: number
  evidence_type: ClaimEvidenceType
  evidence_value: string
  status: 'pending' | 'approved' | 'rejected'
  note?: string | null
  created_at: string
  coauthor?: boolean
}

export type AdminClaimListResponse = AdminClaimEntry[]

export interface AdminClaimDecideRequest {
  approve: boolean
  note?: string
  author_position?: number
}

export interface AssignOwnerRequest {
  user_id: number
  author_position?: number
}

export interface AdminAnalytics {
  days: number
  total: number
  unique_paths: number
  daily: { date: string; views: number }[]
  paths: { path: string; views: number }[]
  referrers: { referrer: string; views: number }[]
  funnel: { key: string; label: string; sessions: number; total: number }[]
}

export interface EditorBrief {
  days: number
  period: { start: string; end: string }
  metrics: {
    published: number
    submissions: number
    pending_submissions: number
    oldest_pending_days: number
    comments: number
    unanswered_comments: number
    forum_topics: number
    forum_replies: number
    manual_review_topics: number
    new_users: number
  }
  funnel: { key: string; label: string; sessions: number; total: number }[]
  top_works: { id: number; title: string; views: number }[]
  actions: { level: 'urgent' | 'watch' | 'info'; text: string }[]
  summary_markdown: string
}

export interface ResourceListResponse {
  data: ResourceResponse[]
  meta: PaginationMeta
}

export interface ResourceStats {
  total: number
  /** 草稿数量；单独展示，不混入“已公开文章”的 total。 */
  draft_total?: number
  by_type: Record<string, number>
  // 内容赛道（paper / essay）分布：副刊总数不能用 by_genre 相加，
  // 没有文体的公告/说明会漏掉。
  by_track?: Record<string, number>
  by_discipline: Record<string, number>
  by_genre?: Record<string, number>
  by_paper_kind?: Record<string, number>
  downloads_total?: number
  reads_total?: number
}

export interface FacetBucket {
  value: string
  count: number
}

export interface ResourceFacets {
  years: FacetBucket[]
  tags: FacetBucket[]
}

export interface ResourceListParams {
  count_only?: boolean
  owner?: string
  type?: ResourceType
  track?: 'paper' | 'essay'
  /** 论文子类型：serious=学术论文 / absurd=荒诞论文（只对 paper 生效） */
  paper_kind?: Track
  genre?: 'joke' | 'fiction' | 'review' | 'guide' | 'essay' | 'poetry' | 'rant'
  discipline?: string
  year?: number
  year_from?: number
  year_to?: number
  author?: string
  doi?: string
  volume?: string
  issue?: string
  issue_id?: number
  section?: string
  issue_part?: string
  clc?: string
  /** 标签精确筛选：命中 tags 数组里的同一个词。 */
  tag?: string
  q?: string
  page?: number
  page_size?: number
  sort?: 'created_at' | 'year' | 'title' | 'issue' | 'random' | 'popular' | 'discussed'
  order?: 'asc' | 'desc'
  /** 随机排序的稳定种子；同一 seed 下分页不重不漏。 */
  seed?: number
}

// --- Submission ---
// 完整 workflow：pending → under_review → (major_revision | minor_revision | rework_requested | accepted | rejected)
//   major_revision / minor_revision / rework_requested → resubmitted / under_review（作者重交后再分配）
export type SubmissionStatus =
  | 'pending'
  | 'under_review'
  | 'major_revision'
  | 'minor_revision'
  | 'rework_requested'
  | 'resubmitted'
  | 'accepted'
  | 'rejected'
  | 'withdrawn'
export type SubmissionType = 'paper' | 'book' | 'dataset' | 'tutorial'
export type MySubmissionFilter = SubmissionStatus | 'reviewing' | 'needs_revision'

export interface SubmissionCreate {
  title: string
  type: SubmissionType
  /** review=送评审（研究稿），direct=自由创作轨立即公开 */
  publish_intent?: 'review' | 'direct'
  /** 创作台随题录一起提交的结构化正文，避免直发时先出现空壳作品 */
  body_markdown?: string | null
  /** 论文子类型：serious=研究长文 / absurd=荒诞写作；自由创作不发送。 */
  track?: Track
  authors: string[]
  author_affiliations?: string[]
  year: number
  venue?: string | null
  discipline: string
  subdiscipline?: string | null
  /** 栏目 / 期次分部（Nature 式 part slug，录用时直通目录资源） */
  article_section?: string | null
  issue_part?: string | null
  keywords?: string[]
  jel_codes?: string[]
  tags: string[]
  abstract: string
  preview: string
  download_url?: string | null
  external_url?: string | null
  doi?: string | null
  corresponding_author_email?: string | null
  license?: string | null
  author_contributions?: string | null
  funding?: string | null
  coi_statement?: string | null
  data_availability?: string | null
  /** 预约公开时间（ISO）；null = 通过后立即公开。只影响录用后的目录排期。 */
  publish_at?: string | null
}

export interface SubmissionBatchCreate {
  items: SubmissionCreate[]
}

export interface SubmissionBatchItemResult {
  index: number
  title: string
  status: 'created' | 'failed'
  submission_id?: number | null
  error?: string | null
  code?: string | null
}

export interface SubmissionBatchResponse {
  created_count: number
  failed_count: number
  results: SubmissionBatchItemResult[]
}

// 4-元决定（编辑终决）
export type EditorDecision =
  | 'accept'
  | 'minor_revision'
  | 'major_revision'
  | 'reject'

export interface SubmissionDecision {
  decision: EditorDecision
  editor_note?: string | null
  resource_id?: number | null
  /** accept 且新建物化时生效：published（默认，录用即刊）或 draft（暂存草稿，刊前整理） */
  publication_status?: 'published' | 'draft'
  /** 审稿意见冲突时的裁决理由（冲突时必填） */
  arbitration_note?: string | null
  /** 返修稿（v2+）由主编直接录用：跳过本轮“必须有通过意见”的闸门 */
  accept_after_revision?: boolean
  /** 质量分低于 40 时仍破例录用；必须在 editor_note 写明理由 */
  force_accept_d_grade?: boolean
}

/** 结构报告单项（上传文件端点返回） */
export interface FormatCheckItem {
  key: string
  label: string
  ok: boolean
  hint: string
}

export interface FormatReport {
  ok: boolean
  word_count: number
  items: FormatCheckItem[]
}

export interface ReworkRequirement {
  id: string
  text: string
  status: 'pending' | 'addressed' | 'disputed'
  response?: string
  updated_at?: string | null
}

export interface SubmissionResponse {
  xp_awarded?: number
  id: number
  title: string
  type: string
  /** 研究长文的子类型（serious 或 absurd）。 */
  track: Track
  authors: string[]
  author_affiliations?: string[]
  /** 封面：站内图库 `/covers/...`、作者上传存储 key，或 null（发布时按学科默认） */
  cover_image?: string | null
  /** 移动端封面卡片的图片不透明度（0.55–1.0） */
  cover_opacity?: number | null
  year: number
  venue?: string | null
  discipline: string
  subdiscipline?: string | null
  article_section?: string | null
  issue_part?: string | null
  keywords: string[]
  jel_codes: string[]
  tags: string[]
  abstract: string
  preview: string
  download_url?: string | null
  external_url?: string | null
  doi?: string | null
  corresponding_author_email?: string | null
  license?: string | null
  author_contributions?: string | null
  funding?: string | null
  coi_statement?: string | null
  data_availability?: string | null
  status: SubmissionStatus
  /** 版本号：v1 首次投稿，v2+ 表示作者已返修重投 */
  latest_version?: number
  admin_note?: string | null
  editor_note?: string | null
  /** 退回修改的结构化要求；旧数据为空时回退 editor_note */
  rework_requirements?: ReworkRequirement[]
  rework_due_at?: string | null
  withdrawn_at?: string | null
  withdrawn_reason?: string | null
  /** 作者逐条回复审稿人（Response to Reviewers） */
  author_response?: string | null
  author_response_at?: string | null
  /** 关联目录条目的刊出状态（published/draft/in_review）；无关联时为 null。前端据此区分「已发表」与「刊前预览」 */
  resource_publication_status?: string | null
  resource_id?: number | null
  /** 作者预约公开时间；录用且公开后资源沿用同一时间。 */
  publish_at?: string | null
  /** 到点上线通知已发；null = 尚未发。 */
  publish_notified_at?: string | null
  /** 站内相似度（0–100）；不是外部查重库结论 */
  similarity_score?: number | null
  similarity_matches?: Array<{ kind: 'resource' | 'submission'; id: number; title: string; score: number }>
  file_path?: string | null
  /** 在线阅读 Markdown 稿件的存储 key（可空 = 仅有上传文件） */
  markdown_path?: string | null
  /** 是否有作者上传原件（可下载“原件”，与规范 Word/PDF 分开） */
  has_original?: boolean
  /** 原件的扩展名（pdf/docx/md…），用于按钮文案 */
  original_format?: string | null
  /** 是否有可解析正文，可生成规范 Word/PDF */
  has_online_manuscript?: boolean
  /** 审稿人分配端点下发的完整正文；列表/详情默认不返回 */
  manuscript_body?: string | null
  /**
   * 双盲评审下编辑提供给审稿人的匿名稿外链。
   * 与作者可控的 download_url / external_url 完全隔离：只能经编辑端点
   * PUT /submissions/{id}/anonymized-file 写入，传 null 表示清除。
   */
  anonymized_file_url?: string | null
  /** 双盲评审下，审稿人视图中该字段会被置空 */
  submitted_by: number | null
  submitted_at: string
  reviewed_by?: number | null
  reviewed_at?: string | null
  /** P1-9 两段式初筛：pending/passed/rework/rejected */
  triage_status?: 'pending' | 'passed' | 'rework' | 'rejected' | 'materials' | null
  triage_note?: string | null
  triaged_at?: string | null
  triaged_by?: number | null
  /** 初筛计时起点；补材料重投会重置 */
  triage_started_at?: string | null
  triage_reminded_at?: string | null
  triage_reminder_count?: number
  /** 结构报告：仅上传文件端点返回 */
  format_report?: FormatReport | null
  content_track?: string | null
  /** 编辑能否做最终决定（后端基于 reports_completed/conflict/免审留痕计算） */
  can_decide?: boolean
  /** 是否已记录免审通过（review_waived_at） */
  review_waived?: boolean
  /** 已完成的审稿报告数 */
  reports_completed?: number
  /** 给出录用推荐的审稿人数（发表闸门要求 ≥1） */
  accept_recommendations?: number
  /** 给出拒稿推荐的审稿人数 */
  reject_recommendations?: number
  /** 参与过审稿的不同审稿人数 */
  distinct_reviewers?: number
  /** 审稿意见是否冲突（需第三方裁决/裁决理由） */
  conflict?: boolean
  /** 是否已指定第三方裁决人 */
  adjudicator_assigned?: boolean
  /** 第三方裁决人是否已给出录用意见 */
  adjudicator_accepted?: boolean
}

export interface SubmissionListResponse {
  data: SubmissionResponse[]
  meta: PaginationMeta
}


export interface SubmissionOverview {
  total: number
  status_counts: Record<string, number>
  resource_total: number
  accepted_resources: number
  published: number
  draft: number
  duplicate_accepted: number
  revision_count: number
}

export interface AuthorWorkbenchItem {
  submission_id: number
  resource_id?: number | null
  title: string
  status: SubmissionStatus
  action_label: string
  updated_at: string
  due_at?: string | null
  overdue: boolean
}

export interface AuthorWorkbenchComment {
  comment_id: number
  resource_id: number
  resource_title: string
  body_excerpt: string
  kind: 'note' | 'question' | 'supplement' | 'challenge'
  created_at: string
}

export interface AuthorWorkbenchResponse {
  counts: Record<string, number>
  needs_action_count: number
  needs_action: AuthorWorkbenchItem[]
  unanswered_comment_count: number
  unanswered_comments: AuthorWorkbenchComment[]
}

/** 作者修改稿件：所有字段可选，只提交改动的部分 */
export type SubmissionUpdate = Partial<SubmissionCreate>

/** 稿件版本快照。payload 与 SubmissionCreate 同形（书目字段） */
export interface SubmissionVersionResponse {
  id: number
  submission_id: number
  version: number
  payload: Record<string, unknown>
  file_path?: string | null
  /** 作者重投时填写的修改说明；v1 恒为 null */
  note?: string | null
  created_by?: number | null
  created_at: string
}

export interface SubmissionVersionListResponse {
  data: SubmissionVersionResponse[]
}

export interface ResourceAnalytics {
  resource_id: number
  title: string
  days: number
  total_views: number
  downloads: number
  daily: Array<{ date: string; views: number }>
  referrers: Array<{ referrer: string; views: number }>
  sources: Array<{
    key: string
    label: string
    views: number
    percent: number
  }>
  completion: {
    tracked_reads: number
    completed_reads: number
    rate: number | null
  }
}

export interface SubmissionVersionDiff {
  from_version: number
  to_version: number
  body_diff: string[]
  field_changes: Array<{ field: string; before: unknown; after: unknown }>
  has_body_diff: boolean
}

// --- Peer review ---
export type AssignmentStatus =
  | 'pending'
  | 'accepted'
  | 'declined'
  | 'completed'
  | 'cancelled'
export type Recommendation =
  | 'accept'
  | 'minor_revision'
  | 'major_revision'
  | 'reject'

export interface AssignmentCreate {
  reviewer_id: number
  due_date?: string | null
}

export interface AssignmentResponse {
  id: number
  submission_id: number
  reviewer_id: number
  assigned_by?: number | null
  status: AssignmentStatus
  due_date?: string | null
  invited_at: string
  responded_at?: string | null
  completed_at?: string | null
  reviewer_username?: string | null
  submission_title?: string | null
  last_reminded_at?: string | null
  reminder_count?: number
  report_id?: number | null
  attachments?: ReviewAttachment[]
  round?: number
  slot?: number
  /** 第三方裁决人：意见冲突时由主编/编辑指定 */
  is_adjudicator?: boolean
  /** 外审专家（主编指定，可标注外省/外单位） */
  is_external?: boolean
  external_affiliation?: string | null
}

export interface ReviewMatrixRow {
  reviewer_id: number
  username?: string | null
  slot: number
  status: string
  recommendation?: Recommendation | null
  due_date?: string | null
  is_overdue: boolean
  is_adjudicator: boolean
  is_external?: boolean
  external_affiliation?: string | null
}

export interface ReviewMatrixResponse {
  submission_id: number
  quality_score?: number | null
  assignments: ReviewMatrixRow[]
  reports_completed: number
  distinct_reviewers: number
  accept_count: number
  reject_count: number
  major_revision_count: number
  can_decide: boolean
  review_waived: boolean
  conflict: boolean
  need_adjudication: boolean
  adjudicator_assigned: boolean
  adjudicator_accepted: boolean
}

export interface AssignmentListResponse {
  data: AssignmentResponse[]
  meta: PaginationMeta
  counts?: Record<string, number>
  overdue_count?: number
}

export interface ReviewSubmit {
  recommendation: Recommendation
  scores: Record<string, unknown>
  comments_to_editor?: string | null
  comments_to_author?: string | null
  /** 默认匿名；false 时文章页公开审稿人显示名。 */
  is_anonymous?: boolean
  special_issue?: boolean
  special_issue_reason?: string | null
}

export interface ReviewAttachment {
  filename: string
  path: string
  content_type: string
  size: number
}

export interface ReviewReportResponse {
  xp_awarded?: number
  id: number
  assignment_id: number
  recommendation: Recommendation
  scores: Record<string, unknown>
  comments_to_editor?: string | null
  comments_to_author?: string | null
  /** 公开署名选择与展示名；作者/公开接口按此裁剪。 */
  is_anonymous?: boolean
  reviewer_display_name?: string | null
  /** 审稿人身份：编辑可见，作者/审稿人接口会裁剪为 undefined */
  reviewer_id?: number | null
  reviewer_username?: string | null
  attachments?: ReviewAttachment[]
  round?: number
  assignment_status?: 'completed' | 'cancelled'
  submitted_at: string
}

export interface ReviewDraftResponse {
  payload: Record<string, unknown> | null
  updated_at: string | null
}

export interface SubmissionTimelineEvent {
  at: string
  kind: string
  title: string
  detail?: string | null
}

export interface SubmissionTimelineResponse {
  submission_id: number
  title: string
  status: string
  events: SubmissionTimelineEvent[]
}

export interface EditorReportSearchItem {
  report_id: number
  submission_id: number
  submission_title: string
  submission_status: string
  reviewer_id: number
  reviewer_username: string | null
  round: number
  slot: number
  recommendation: Recommendation
  score?: number | null
  comments_to_editor?: string | null
  comments_to_author?: string | null
  submitted_at: string
}

export interface EditorReportSearchResponse {
  count: number
  items: EditorReportSearchItem[]
}

// --- Library ---
export interface ReadingListCreate {
  name: string
  description?: string | null
  /** 缺省 private；显式 public 才对其他读者开放。 */
  visibility?: 'public' | 'private'
}

export type ReadingListUpdate = Partial<ReadingListCreate>

export interface ReadingListItemCreate {
  resource_id: number
}

export interface ResourceRef {
  id: number
  title: string
  type: string
  authors: string[]
  year: number
}

export interface ReadingListItemResponse {
  id: number
  resource_id: number
  added_at: string
  resource: ResourceRef
}

export interface ReadingListResponse {
  id: number
  name: string
  description?: string | null
  item_count: number
  visibility?: 'public' | 'private'
  owner_username?: string | null
  owner_display_name?: string | null
  /** 公开索引卡上的前三篇（后端已过滤未公开作品）。 */
  preview_items?: ResourceRef[]
  created_at: string
  updated_at: string
  subscriber_count?: number
}

export interface ReadingListDetailResponse {
  id: number
  name: string
  description?: string | null
  items: ReadingListItemResponse[]
  created_at: string
  updated_at: string
  // 可见性与归属：后端透出后用于区分公开合集（游客可读）与私有列表（仅本人）。
  // 缺省时按本人列表处理，保持旧行为。
  visibility?: 'public' | 'private'
  is_owner?: boolean
  owner_username?: string | null
  owner_display_name?: string | null
  subscriber_count?: number
  is_subscribed?: boolean
}

export interface SeriesSubscriptionStatus {
  subscribed: boolean
  subscriber_count: number
}

export interface ReadingListListResponse {
  data: ReadingListResponse[]
  meta: PaginationMeta
}

// --- Reader ---
export type StorageBackend = 'local' | 's3' | 'minio'

export interface FileAssetCreate {
  filename: string
  original_filename: string
  mime_type: string
  file_size: number
  storage_path: string
  storage_backend: StorageBackend
  sha256?: string | null
}

export interface FileAssetResponse {
  id: number
  filename: string
  original_filename: string
  mime_type: string
  file_size: number
  storage_path: string
  storage_backend: string
  sha256?: string | null
  uploaded_by?: number | null
  created_at: string
}

export interface ReadingProgressUpdate {
  page?: number
  progress_percent?: number
  duration_sec?: number
  completed?: boolean
}

export interface ReadingProgressResponse {
  resource_id: number
  page?: number | null
  progress_percent?: number | null
  duration_sec: number
  visit_count: number
  last_read_at?: string | null
  viewed_at: string
  completed: boolean
}

export interface ReadingHistoryEntryResponse {
  resource_id: number
  viewed_at: string
  last_read_at?: string | null
  visit_count: number
  page?: number | null
  progress_percent?: number | null
  duration_sec: number
  completed: boolean
  // JOIN 附加的资源元信息（继续阅读卡直接渲染用）
  title?: string | null
  authors?: string[]
  discipline?: string | null
  year?: number | null
  resource_type?: string | null
}

export interface ReadingHistoryListResponse {
  data: ReadingHistoryEntryResponse[]
  meta: PaginationMeta
}

// --- Notifications ---
export interface NotificationResponse {
  id: number
  type: string
  title: string
  body?: string | null
  related_type?: string | null
  related_id?: string | null
  is_read: boolean
  created_at: string
}

export interface NotificationListResponse {
  data: NotificationResponse[]
  meta: PaginationMeta
}

export interface UnreadCountResponse {
  unread: number
}

// --- Follows ---
export interface FollowStatusResponse {
  following: boolean
  followers_count: number
}

export interface SubscriptionStatusResponse {
  subscribed: boolean
  subscribers_count: number
}

export interface AuthorFollowEntry {
  author_name: string
  followed_at: string
}

export interface AuthorFollowListResponse {
  data: AuthorFollowEntry[]
  meta: PaginationMeta
}

export interface DisciplineSubscriptionListResponse {
  data: string[]
}

// --- 学科词表（GET /catalog/disciplines，公开） ---
export interface SubdisciplineOption {
  id: number
  slug: string
  name: string
}

export interface DisciplineOption {
  id: number
  slug: string
  name: string
  description?: string | null
  subdisciplines: SubdisciplineOption[]
}

// --- 审稿团队匿名专长画像（GET /review/public-expertise，公开） ---
export interface PublicExpertiseResponse {
  total_reviewers: number
  disciplines: Array<{ slug: string; name: string; reviewer_count: number }>
  top_tags: Array<{ tag: string; count: number }>
}

// --- Ingest ---
export type IngestResourceType =
  | 'paper'
  | 'book'
  | 'journal'
  | 'preprint'
  | 'thesis'
  | 'dataset'
  | 'tutorial'

export type ParseFormat = 'bibtex' | 'ris' | 'csv' | 'json'
export type FetchSource = 'crossref' | 'arxiv' | 'pubmed' | 'openalex' | 'semantic_scholar'

export interface IngestResource {
  title: string
  type: IngestResourceType
  authors: string[]
  year?: number | null
  venue?: string | null
  discipline: string
  subdiscipline?: string | null
  tags: string[]
  abstract: string
  doi?: string | null
  publisher?: string | null
  volume?: string | null
  issue?: string | null
  pages?: string | null
  issn?: string | null
  short_container_title?: string | null
}

export interface ParseRequest {
  format: ParseFormat
  content: string
  /** 仅 CSV：原始表头 -> 字段名，`__ignore__` 表示显式忽略。 */
  column_map?: Record<string, string>
}

export interface FetchRequest {
  source: FetchSource
  id: string
}

export interface ParseError {
  line: number
  error: string
}

export interface ParseResponse {
  data: IngestResource[]
  count: number
  errors: ParseError[]
}

// --- Recommendations ---
export interface RecommendationItem {
  id: number
  title: string
  authors: string[]
  year?: number | null
  doi?: string | null
  discipline?: string | null
  subdiscipline?: string | null
  tags: string[]
  score: number
  reason: string
}

export interface RecommendationListResponse {
  data: RecommendationItem[]
  meta: PaginationMeta
}

// --- Audit log (admin) ---
export interface AuditLogEntry {
  id: number
  tenant_id: string | null
  actor_user_id: number | null
  actor_name?: string | null
  action: string
  target_type: string | null
  target_id: string | null
  payload: Record<string, unknown> | null
  created_at: string
}

export interface MonthlyOpsDaily {
  date: string
  new_users: number
  submissions: number
  resources: number
  forum_topics: number
  forum_replies: number
  comments: number
  admin_actions: number
}

export interface MonthlyOpsReport {
  month: string
  period: { start: string; end: string }
  totals: {
    new_users: number
    submissions: number
    resources: number
    forum_topics: number
    forum_replies: number
    comments: number
    reports: number
    moderation_events: number
    admin_actions: number
    active_admins: number
    active_moderators: number
  }
  moderation_breakdown: Record<string, number>
  top_actions: Array<{ action: string; count: number }>
  top_moderators: Array<{ user_id: number; name: string; count: number }>
  backlog: {
    open_reports: number
    manual_review_topics: number
    pending_comments: number
    pending_submissions: number
  }
  daily: MonthlyOpsDaily[]
}

export type OpsPeriodKind = 'week' | 'month' | 'year'

export interface PeriodicOpsDaily {
  date: string
  new_users: number
  submissions: number
  resources: number
  forum_topics: number
  forum_replies: number
  comments: number
  admin_actions: number
  page_views: number
  read_work: number
  read_complete: number
  searches: number
  submit_start: number
  submit_success: number
}

export interface PeriodicOpsComparison {
  current: number
  previous: number
  delta: number
  delta_pct: number | null
}

export interface PeriodicOpsReport {
  kind: OpsPeriodKind
  anchor: string
  label: string
  is_partial: boolean
  period: { start: string; end: string }
  previous_period: { start: string; end: string }
  totals: MonthlyOpsReport['totals'] & {
    page_views: number
    visits: number
    read_work: number
    read_complete: number
    searches: number
    submit_start: number
    submit_success: number
  }
  comparison: Record<string, PeriodicOpsComparison>
  daily: PeriodicOpsDaily[]
  trend: PeriodicOpsDaily[]
  trend_granularity: 'day' | 'month'
  moderation_breakdown: Record<string, number>
  top_actions: Array<{ action: string; count: number }>
  top_moderators: Array<{ user_id: number; name: string; count: number }>
  top_resources: Array<{ resource_id: number; title: string; reads: number }>
  top_pages: Array<{ path: string; views: number }>
  funnel: Array<{ key: string; label: string; sessions: number; total: number }>
  backlog: {
    open_reports: number
    manual_review_topics: number
    pending_comments: number
    pending_submissions: number
  }
  generated_at: string
}

// --- Journal settings (admin) ---
export type ReviewMode = 'single_blind' | 'double_blind'

export interface ReviewModeResponse {
  review_mode: ReviewMode
}

// --- Export ---

// --- Gamification / 身份体系 ---
/**
 * 身份（3.0 口径）：四种真实身份，不再是九级 XP 阶梯。
 * ``level`` 字段保留为身份序号 1–4，兼容旧调用方。
 */
export interface LevelCapability {
  /** 身份序号 1–4（1=读者 … 4=编辑），兼容旧字段名 */
  level: number
  slug: string
  code: string
  name: string
  title: string
  /** 获得方式（"注册即得" / "编辑部授予"） */
  granted_by?: string
  /** 旧字段：保留兼容，新代码用 granted_by */
  track?: 'merit' | 'staff'
  xp_floor?: number
  roles?: string[]
  capabilities: string[]
  description: string
}

export interface LevelSnapshot extends LevelCapability {
  xp: number
  activity?: {
    level: number
    max_level: number
    xp: number
    current_floor: number
    current_ceiling: number
    next_threshold: number | null
    to_next: number
    progress: number
    title_key?: string
    level_frames?: string[]
  }
  /** 已确认当版投稿规范 = 可投稿（合规状态，不是等级） */
  author_eligible?: boolean
  /** 下一个可争取的身份与获取方式；已在顶阶时为 null */
  next_identity?: { slug: string; name: string; how: string } | null
  roles: string[]
}

export interface MedalDisplay {
  visible: boolean
  featured: string[]
  hidden: string[]
  primary: string | null
}

export interface DisplayMedal {
  key: string
  name: string
  tier: string
  category: string
  description: string
  unlocked_at?: string | null
}

export interface BadgeItem {
  key: string
  name: string
  tier: 'bronze' | 'silver' | 'gold' | 'special'
  category: string
  description: string
  threshold: number
  secret: boolean
  unlocked: boolean
  unlocked_at: string | null
  current: number
}

export interface GamificationProfile {
  showcase?: MedalDisplay
  xp_sources?: Record<string, number>
  comment_xp_cap?: number
  user_id: number
  username: string
  xp: number
  level: LevelSnapshot
  title_key?: string | null
  custom_title?: string | null
  profile_frame?: string | null
  owned_frames?: string[]
  owned_titles?: string[]
  ladder: LevelCapability[]
  badges: BadgeItem[]
  unlocked_count: number
  total_badges: number
  metrics: Record<string, number>
  recent_xp: { action: string; points: number; note: string | null; created_at: string }[]
  rules_version: string
  rules_accepted: boolean
}

export interface LadderResponse {
  version: string
  identities: LevelCapability[]
}

// --- Announcements ---
export interface Announcement {
  id: number
  slug: string
  title: string
  body: string
  level: 'info' | 'success' | 'warning' | 'critical'
  is_active: boolean
  starts_at: string
  ends_at: string | null
}

// --- Quality rubric ---
export interface QualityDimension {
  key: string
  label: string
  /** 这一维到底在问什么（v2.0 起提供） */
  hint?: string
  max_score?: number
}

/**
 * 评分口径（v3.0 起为 14 档 ABCDF± 严厉客观制）。
 * v3.0 移除了 ``coefficient_formula``（RQS/50 换算系数无人能懂），
 * 处置语义改为：<40 不合格（rejected，必须打回）、55–57 边缘稿
 * （borderline）、F（40–49）= 及格可发表。
 */
export interface QualityRubric {
  version: string
  dimensions: QualityDimension[]
  profiles: Record<string, { label: string; weights: Record<string, number> }>
  grades: { code: string; label: string; min: number; max: number }[]
  required_sections: string[]
  profile_sections: Record<string, string[]>
  min_references: Record<string, number>
  length_tiers: Record<string, { short: number; medium: number; long: number }>
  abstract_band: [number, number]
  /** 0–100 分锚点（v4.0 起） */
  score_anchors?: { score: number; meaning: string }[]
  /** 学术诚信一票否决的说明 */
  integrity_veto?: string
  /** 不合格的分数下限（v3.0 起，固定 40） */
  rejected_below?: number
  /** 不合格稿件处置说明（v3.0 起，取代旧的 grade_d_action） */
  rejected_action?: string
  /** 边缘稿分数带（v3.0 起，55–57） */
  borderline_band?: [number, number]
  /** 边缘稿处置说明（v3.0 起） */
  borderline_action?: string
}

/** 一个维度的评分（审稿人提交） */
export interface DimensionScoreInput {
  key: string
  score: number
  reason: string
  evidence: string
}

/** 评分结果（v3.0：rejected = <40 必须打回；borderline = 55–57 边缘稿） */
export interface QualityScoreResult {
  rubric_version: string
  track: 'academic' | 'absurd'
  track_label: string
  article_type: string
  article_type_label: string
  score: number
  grade: string
  grade_label: string
  breakdown: Record<
    string,
    {
      label: string
      score: number
      max_score: number
      points: number
      max_points: number
      ratio: number
      reason: string
    }
  >
  integrity_veto: boolean
  overridden: boolean
  /** 总分 <40：不合格，不予发表，必须打回（与 requires_rework 等价） */
  rejected: boolean
  /** 总分 55–57（D-）：可发表但属边缘稿，提示编辑谨慎 */
  borderline: boolean
  requires_rework: boolean
  auto_precheck?: { level: string; dimension: string; message: string }[]
}

/** 审稿评分表单里的一个检查项 */
export interface QualityCheckItem {
  key: string
  question: string
  weight: number
}

export interface QualityFormDimension {
  key: string
  label: string
  hint: string
  items: QualityCheckItem[]
}

export interface QualityForm {
  track: 'academic' | 'absurd'
  track_label: string
  dimensions: QualityFormDimension[]
  answers: { value: string; label: string }[]
  score_anchors: { score: number; meaning: string }[]
}

// --- Issue plan（发布日历）---
export interface IssuePlanEntry {
  volume: string
  issue: string
  label: string
  publish_at: string | null
  total: number
  published: number
  scheduled: number
  state: 'live' | 'scheduled' | 'empty'
}

export interface IssuePlanResponse {
  volume: string
  now: string
  entries: IssuePlanEntry[]
}

// --- Release Gate ---
export interface ReleaseCheck {
  code: string
  level: 'error' | 'warning' | 'info'
  message: string
  resource_id: number | null
}

export interface ReleaseResourceSnapshot {
  id: number
  slug: string | null
  type: string
  title: string
  authors: string[]
  year: number
  volume: string | null
  issue: string | null
  publication_status: string
  publish_at: string | null
  content_category: string | null
  discipline: string
  updated_at: string | null
  pdf: { path: string | null; exists: boolean; size: number; sha256: string | null }
  markdown: { path: string | null; exists: boolean; size: number; sha256: string | null }
}

export interface ReleaseGatePayload {
  gate_version: string
  volume: string
  issue: string
  status: 'ready' | 'blocked'
  content_hash: string
  resource_count: number
  error_count: number
  warning_count: number
  checks: ReleaseCheck[]
  resources: ReleaseResourceSnapshot[]
}

export interface ReleaseManifest {
  id: number
  volume: string
  issue: string
  status: 'blocked' | 'ready' | 'scheduled' | 'published' | 'superseded'
  content_hash: string
  resource_count: number
  error_count: number
  warning_count: number
  created_by: number | null
  created_at: string | null
  published_at: string | null
  approved_by: number | null
  approved_by_name?: string | null
  approved_at: string | null
  approval_note: string | null
  approval_signature: string | null
  scheduled_for: string | null
  rollback_of: number | null
  payload: ReleaseGatePayload
  publish_at?: string
  restored?: number
  missing?: number[]
}

export interface ReleaseIssueSummary {
  volume: string
  issue: string
  total: number
  draft: number
  published: number
  scheduled: number
  publish_at: string | null
  state: 'draft' | 'live' | 'scheduled' | 'empty'
}

export interface ResourcePublicEvent {
  id: number
  resource_id: number
  event_type: string
  title: string
  body: string
  effective_at: string | null
  created_at: string
}

export interface ResourceHistory {
  events: ResourcePublicEvent[]
  versions: { version: number; note: string | null; created_at: string }[]
  retracted: boolean
}

/** 文章页公开评审：只含作者可见评论与推荐结论。 */
export interface PublicReviewItem {
  id: number
  round: number
  recommendation: Recommendation
  comments_to_author: string | null
  reviewer_anonymous: boolean
  reviewer_label: string
  submitted_at: string
}

export interface PublicReviewResponse {
  resource_id: number
  reports: PublicReviewItem[]
  author_response: string | null
  author_response_at: string | null
}

// --- Role applications (reviewer / senior reviewer) ---
export interface RoleApplicationItem {
  id: number
  user_id: number
  username?: string | null
  target_role: 'reviewer' | 'senior_reviewer'
  status: 'pending' | 'approved' | 'rejected'
  statement: string
  subject_disciplines?: string[]
  reviewer_disciplines?: string[]
  reviewer_tags?: string[]
  decision_note?: string | null
  decided_by?: number | null
  decided_at?: string | null
  created_at: string
}

export interface RoleEligibilityProfile {
  accepted_papers: number
  best_rqs: number | null
  reviews_completed: number
  already_reviewer: boolean
}

export interface MyRoleApplications {
  applications: RoleApplicationItem[]
  eligibility: {
    reviewer: RoleEligibilityProfile & {
      already_role: boolean
      eligible: boolean
      thresholds: { accepted_papers: number; best_rqs: number }
    }
    senior_reviewer: RoleEligibilityProfile & {
      already_role: boolean
      has_reviewer_role: boolean
      eligible: boolean
      thresholds: { reviews_completed: number }
    }
  }
}

export interface AdminRoleApplications {
  data: RoleApplicationItem[]
  meta: PaginationMeta
}
