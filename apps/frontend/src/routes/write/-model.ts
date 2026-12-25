import type { IngestResource, SubmissionResponse, SubmissionType } from '@/lib/types'

// 作品创作台的纯数据层：表单形状、服务端草稿转换与编辑回填。
// 不依赖 React，也不碰 UI；组件只负责编排状态。

// 话题 / 分部选项与后台新建资源共用 lib/article-sections.ts。

// ---------------------------------------------------------------------------
// 表单状态：字段命名贴近向导语义，提交时再拍平成 SubmissionCreate。
//   clc  → clc_code（中图分类号单值，直接落到 Submission/Resource.clc_code）
//   type → 'paper'（研究文章）/ 'tutorial'（自由创作）
// ---------------------------------------------------------------------------
export interface WizardForm {
  title: string
  type: SubmissionType
  /** 文章子类型：研究/荒诞；自由创作不发送 */
  paperKind: 'serious' | 'absurd'
  year: string
  discipline: string
  subdiscipline: string
  articleSection: string
  issuePart: string
  abstract: string
  preview: string
  keywords: string
  /** 目录归档标签；从问题进来时自动带「小问题」。 */
  tags: string
  clc: string
  authors: string
  affiliations: string
  correspondingAuthorEmail: string
  body: string
  file: File | null
  venue: string
  doi: string
  externalUrl: string
  downloadUrl: string
  // 声明（纯前端勾选，提交时随 body 一起发出——后端 SubmissionCreate 无对应字段，
  // 但勾选本身是作者的承诺动作；内容整理在详情/互评环节可读到对应承诺）。
  declOriginal: boolean
  declConfidential: boolean
  declCopyright: boolean
  declRules: boolean
  // P3-1：声明与许可逐篇结构化，提交后随作品物化到目录条目。
  license: string
  authorContributions: string
  funding: string
  coiStatement: string
  dataAvailability: string
}

export const EMPTY_FORM: WizardForm = {
  title: '',
  type: 'paper',
  paperKind: 'serious',
  year: String(new Date().getFullYear()),
  discipline: '',
  subdiscipline: '',
  articleSection: '',
  issuePart: '',
  abstract: '',
  preview: '',
  keywords: '',
  tags: '',
  clc: '',
  authors: '',
  affiliations: '',
  correspondingAuthorEmail: '',
  body: '',
  file: null,
  venue: '',
  doi: '',
  externalUrl: '',
  downloadUrl: '',
  declOriginal: false,
  declConfidential: false,
  declCopyright: false,
  declRules: false,
  // 发布表单不再露出许可字段，不再替作者静默填上 CC BY-NC 4.0；
  // 许可只在编辑既有作品或修订页里显式维护。
  license: '',
  authorContributions: '',
  funding: '',
  coiStatement: '',
  dataAvailability: '',
}

const DRAFT_STRING_FIELDS = [
  'title',
  'year',
  'discipline',
  'subdiscipline',
  'articleSection',
  'issuePart',
  'abstract',
  'preview',
  'keywords',
  'tags',
  'clc',
  'authors',
  'affiliations',
  'correspondingAuthorEmail',
  'venue',
  'doi',
  'externalUrl',
  'downloadUrl',
  'license',
  'authorContributions',
  'funding',
  'coiStatement',
  'dataAvailability',
] as const

const DRAFT_BOOLEAN_FIELDS = [
  'declOriginal',
  'declConfidential',
  'declCopyright',
  'declRules',
] as const

/** 服务端草稿不包含本地 File；正文单独存 body，避免同一份 Markdown 存两遍。 */
export function formToDraftPayload(form: WizardForm): Record<string, unknown> {
  const { file: _file, body: _body, ...rest } = form
  return rest
}

export function draftPayloadToForm(
  payload: Record<string, unknown>,
  body: string,
): WizardForm {
  const next: WizardForm = { ...EMPTY_FORM, body }
  for (const field of DRAFT_STRING_FIELDS) {
    const value = payload[field]
    if (typeof value !== 'string') continue
    // 旧版本会静默写入默认许可；恢复草稿时清掉，避免新作品被挂上未选择过的许可。
    if (field === 'license' && value.trim() === 'CC BY-NC 4.0') continue
    next[field] = value
  }
  for (const field of DRAFT_BOOLEAN_FIELDS) {
    const value = payload[field]
    if (typeof value === 'boolean') next[field] = value
  }
  if (
    payload.type === 'paper' ||
    payload.type === 'book' ||
    payload.type === 'dataset' ||
    payload.type === 'tutorial'
  ) {
    next.type = payload.type
  }
  if (payload.paperKind === 'serious' || payload.paperKind === 'absurd') {
    next.paperKind = payload.paperKind
  }
  return next
}

/**
 * 在线稿在落盘时会被平台补上 `# 标题 / ## 摘要 / ## 关键词` 刊头；
 * 编辑页的标题、摘要、关键词是独立表单字段，正文编辑器只应展示作者自己的正文。
 * 否则作者在正文里看不到真实起点，改标题后旧题名还会作为正文一级标题重复出现。
 */
export function bodyForEdit(body: string, title: string): string {
  const lines = body.replace(/\r\n/g, '\n').split('\n')
  let i = 0
  const nextNonEmpty = (from: number) => {
    let j = from
    while (j < lines.length && !lines[j].trim()) j += 1
    return j
  }
  i = nextNonEmpty(i)
  const first = lines[i]?.trim() ?? ''
  const titleMatch = first.match(/^#\s+(.+)$/)
  if (titleMatch) {
    const plain = titleMatch[1].replace(/[*_`]/g, '').trim()
    const next = nextNonEmpty(i + 1)
    const nextLine = lines[next]?.trim() ?? ''
    const looksLikeFrontMatter =
      /^#{2,6}\s*(摘\s*要|abstract|关键词|关键字|keywords?)(?:$|\s*[:：])/i.test(nextLine)
    if (plain === title.trim() || looksLikeFrontMatter) {
      i = next
    }
  }
  // 只剥离开头与题录字段重复的摘要 / 关键词块；正文中间的「摘要」章节保持不动。
  while (i < lines.length) {
    const line = lines[i].trim()
    if (!line) {
      i += 1
      continue
    }
    const heading = line.match(/^#{2,6}\s+(.+)$/)
    if (!heading) break
    const name = heading[1].replace(/[*_`]/g, '').trim()
    if (!/^(摘\s*要|abstract|关键词|关键字|keywords?)(?:$|\s*[:：])/i.test(name)) break
    i += 1
    while (i < lines.length && !/^#{1,6}\s+/.test(lines[i].trim())) i += 1
  }
  return lines.slice(i).join('\n').replace(/^\n+/, '')
}

export function submissionToForm(
  s: SubmissionResponse,
  body: string,
  rulesAccepted = false,
): WizardForm {
  const validTypes: SubmissionType[] = ['paper', 'book', 'dataset', 'tutorial']
  const type = validTypes.includes(s.type as SubmissionType)
    ? (s.type as SubmissionType)
    : 'paper'
  return {
    ...EMPTY_FORM,
    title: s.title,
    // 编辑旧作品时若 type 是 book/dataset，向导只暴露 研究文章/自由创作 两档，
    // 但不把旧值清掉——提交时原样回写，避免数据被静默改成 paper。
    type,
    paperKind: s.track === 'absurd' ? 'absurd' : 'serious',
    year: String(s.year),
    discipline: s.discipline,
    subdiscipline: s.subdiscipline ?? '',
    articleSection: s.article_section ?? '',
    issuePart: s.issue_part ?? '',
    abstract: s.abstract,
    preview: s.preview,
    keywords: s.keywords.join(', '),
    tags: s.tags.join(', '),
    clc: s.clc_code || (s.jel_codes ?? []).join(', '),
    authors: s.authors.join(', '),
    affiliations: (s.author_affiliations ?? []).join(', '),
    correspondingAuthorEmail: s.corresponding_author_email ?? '',
    body,
    venue: s.venue ?? '',
    doi: s.doi ?? '',
    externalUrl: s.external_url ?? '',
    downloadUrl: s.download_url ?? '',
    // 已结构化保存的许可与补充声明按旧值回填；未保存过的字段留空。
    license: s.license ?? '',
    authorContributions: s.author_contributions ?? '',
    funding: s.funding ?? '',
    coiStatement: s.coi_statement ?? '',
    dataAvailability: s.data_availability ?? '',
    // 编辑旧作品时，作者在首次提交时已经确认过原创、隐私、授权与发布规范；
    // 后端没有逐篇存档这三项声明，不能拿空值逼作者反复重勾，直接按已确认回填。
    declOriginal: rulesAccepted,
    declConfidential: rulesAccepted,
    declCopyright: rulesAccepted,
    declRules: rulesAccepted,
  }
}

export const DRAFT_KEY = 'submission-wizard-draft-v1'

// 注册 router state 预设字段（与列表页保持一致的声明合并）
declare module '@tanstack/history' {
  interface HistoryState {
    preset?: IngestResource
  }
}
