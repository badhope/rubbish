export type PerspectiveKind = 'daily' | 'article'
export type PerspectiveStatus = 'draft' | 'published'

export interface PerspectiveItem {
  title: string
  summary: string
  source: string
  sourceUrl?: string
  comment?: string
}

export interface PerspectiveSummary {
  id: string
  kind: PerspectiveKind
  slug: string
  issueDate: string | null
  title: string
  summary: string
  status: PerspectiveStatus
  revision: number
  itemCount: number
  publishedAt: string | null
  createdAt: string
  updatedAt: string
  by: string
  editor?: string
}

export interface PerspectivePost extends PerspectiveSummary {
  body: string
  items: PerspectiveItem[]
  hasPublished: boolean
}

export interface PerspectiveList {
  items: PerspectiveSummary[]
  total: number
}

export interface PerspectiveSnapshot {
  issueDate: string | null
  title: string
  summary: string
  body: string
  items: PerspectiveItem[]
}

export interface PerspectiveRevision {
  id: string
  revision: number
  action: 'create' | 'save' | 'publish' | 'withdraw' | 'restore' | string
  actor: string
  createdAt: string
  payload: PerspectiveSnapshot
}

export interface WorkingDraft {
  issueDate: string
  title: string
  summary: string
  body: string
  items: PerspectiveItem[]
}

export const DAILY_DEFAULT_ITEMS = 5
export const MAX_DAILY_ITEMS = 10
export const MAX_ARTICLE_BODY = 20000

export const DAILY_ACTION_LABEL: Record<string, { zh: string; en: string }> = {
  create: { zh: '创建草稿', en: 'Draft created' },
  save: { zh: '保存草稿', en: 'Draft saved' },
  publish: { zh: '发布', en: 'Published' },
  withdraw: { zh: '撤回', en: 'Withdrawn' },
  restore: { zh: '恢复版本', en: 'Restored' },
}

export const actionLabel = (action: string, en: boolean) =>
  DAILY_ACTION_LABEL[action]?.[en ? 'en' : 'zh'] ?? action

/** Asia/Shanghai calendar day as YYYY-MM-DD, independent of the browser timezone. */
export function shanghaiToday(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? ''
  return `${pick('year')}-${pick('month')}-${pick('day')}`
}

export const validIssueDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value)

export function formatIssueDate(value: string | null | undefined, en: boolean): string {
  if (!value) return ''
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return value
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  if (Number.isNaN(date.getTime())) return value
  if (en) {
    return date.toLocaleDateString('en-GB', {
      timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    })
  }
  const weekday = date.toLocaleDateString('zh-CN', { timeZone: 'UTC', weekday: 'long' })
  return `${year}年${month}月${day}日 · ${weekday}`
}

export function emptyDailyItem(): PerspectiveItem {
  return { title: '', summary: '', source: '', sourceUrl: '', comment: '' }
}

export function normalizeItem(item?: Partial<PerspectiveItem> | null): PerspectiveItem {
  return {
    title: item?.title ?? '',
    summary: item?.summary ?? '',
    source: item?.source ?? '',
    sourceUrl: item?.sourceUrl ?? '',
    comment: item?.comment ?? '',
  }
}

export function emptyDraft(kind: PerspectiveKind, issueDate?: string): WorkingDraft {
  return {
    issueDate: kind === 'daily' ? (issueDate ?? shanghaiToday()) : '',
    title: '',
    summary: '',
    body: '',
    items: kind === 'daily' ? Array.from({ length: DAILY_DEFAULT_ITEMS }, emptyDailyItem) : [],
  }
}

export function draftFromPost(post: PerspectivePost): WorkingDraft {
  return {
    issueDate: post.issueDate ?? (post.kind === 'daily' ? shanghaiToday() : ''),
    title: post.title ?? '',
    summary: post.summary ?? '',
    body: post.body ?? '',
    items: post.kind === 'daily' ? (post.items ?? []).map(normalizeItem) : [],
  }
}

export function draftPayload(draft: WorkingDraft, kind: PerspectiveKind) {
  return {
    issueDate: kind === 'daily' ? draft.issueDate : null,
    title: draft.title,
    summary: draft.summary,
    body: draft.body,
    items: kind === 'daily' ? draft.items.map(normalizeItem) : [],
  }
}

export const itemIsEmpty = (item: PerspectiveItem) =>
  !item.title.trim() && !item.summary.trim() && !item.source.trim() && !(item.sourceUrl ?? '').trim() && !(item.comment ?? '').trim()

export const itemHasContent = (item: PerspectiveItem) => !itemIsEmpty(item)

export const itemIsComplete = (item: PerspectiveItem) =>
  Boolean(item.title.trim() && item.summary.trim() && item.source.trim())

export function itemMissingKeys(item: PerspectiveItem): Array<'title' | 'summary' | 'source'> {
  const missing: Array<'title' | 'summary' | 'source'> = []
  if (!item.title.trim()) missing.push('title')
  if (!item.summary.trim()) missing.push('summary')
  if (!item.source.trim()) missing.push('source')
  return missing
}

/** Shift a YYYY-MM-DD calendar date by whole days without touching local timezones. */
export function shiftIssueDate(value: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return value
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days))
  return date.toISOString().slice(0, 10)
}

export interface ReadingStats {
  chars: number
  minutes: number
}

/** Mixed Chinese/Latin reading estimate: ~350 CJK characters or ~220 English words a minute. */
export function readingStats(text: string): ReadingStats {
  const clean = text.trim()
  if (!clean) return { chars: 0, minutes: 0 }
  const cjk = clean.match(/[\u3400-\u9fff]/g)?.length ?? 0
  const latinWords = clean.replace(/[\u3400-\u9fff]/g, ' ').trim().split(/\s+/).filter(Boolean).length
  const chars = clean.replace(/\s+/g, '').length
  return { chars, minutes: Math.max(1, Math.ceil(cjk / 350 + latinWords / 220)) }
}

export type ArticleBlockType = 'paragraph' | 'heading' | 'subheading' | 'quote'

export interface ArticleBlock {
  type: ArticleBlockType
  text: string
}

/**
 * Lightweight plain-text structure shared by the public essay and the live preview.
 * Blank lines separate blocks; `## ` / `### ` become headings and `> ` lines a quote.
 */
export function parseArticleBody(body: string): ArticleBlock[] {
  const blocks: ArticleBlock[] = []
  let paragraph: string[] = []
  let quote: string[] = []
  const flushParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push({ type: 'paragraph', text: paragraph.join('\n') })
      paragraph = []
    }
  }
  const flushQuote = () => {
    if (quote.length > 0) {
      blocks.push({ type: 'quote', text: quote.join('\n') })
      quote = []
    }
  }
  for (const rawLine of body.replace(/\r\n?/g, '\n').split('\n')) {
    const line = rawLine.trim()
    if (!line) {
      flushParagraph()
      flushQuote()
      continue
    }
    if (/^###\s+/.test(line)) {
      flushParagraph()
      flushQuote()
      blocks.push({ type: 'subheading', text: line.replace(/^###\s+/, '').trim() })
      continue
    }
    if (/^##\s+/.test(line)) {
      flushParagraph()
      flushQuote()
      blocks.push({ type: 'heading', text: line.replace(/^##\s+/, '').trim() })
      continue
    }
    if (/^>\s?/.test(line)) {
      flushParagraph()
      quote.push(line.replace(/^>\s?/, ''))
      continue
    }
    flushQuote()
    paragraph.push(line)
  }
  flushParagraph()
  flushQuote()
  return blocks.filter((block) => block.text.trim().length > 0)
}

export type SnapshotChange = 'date' | 'title' | 'summary' | 'body' | 'items'

const cleanText = (value: string | null | undefined) => (value ?? '').replace(/\r\n?/g, '\n').trim()

/** Compare the current working draft with a saved snapshot (used by version history). */
export function snapshotChanges(working: WorkingDraft, snapshot: PerspectiveSnapshot | null | undefined): SnapshotChange[] {
  if (!snapshot) return []
  const changes: SnapshotChange[] = []
  if ((working.issueDate ?? '') !== (snapshot.issueDate ?? '')) changes.push('date')
  if (cleanText(working.title) !== cleanText(snapshot.title)) changes.push('title')
  if (cleanText(working.summary) !== cleanText(snapshot.summary)) changes.push('summary')
  if (cleanText(working.body) !== cleanText(snapshot.body)) changes.push('body')
  const currentItems = JSON.stringify((working.items ?? []).map((item) => normalizeItem(item)))
  const savedItems = JSON.stringify((snapshot.items ?? []).map((item) => normalizeItem(item)))
  if (currentItems !== savedItems) changes.push('items')
  return changes
}

/** Only publish-ready items — mirrors the server's snapshot builder. */
export function publishableItems(items: PerspectiveItem[]): PerspectiveItem[] {
  return items.filter((item) => !itemIsEmpty(item)).map((item) => {
    const clean: PerspectiveItem = {
      title: item.title.trim(),
      summary: item.summary.trim(),
      source: item.source.trim(),
    }
    if ((item.sourceUrl ?? '').trim()) clean.sourceUrl = item.sourceUrl!.trim()
    if ((item.comment ?? '').trim()) clean.comment = item.comment!.trim()
    return clean
  })
}

export const isSafeHttpUrl = (value: string | undefined | null): value is string => {
  if (!value) return false
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

export function sourceHost(value: string): string {
  try {
    return new URL(value).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

export function dailyDraftProblems(draft: WorkingDraft): string[] {
  const problems: string[] = []
  if (!validIssueDate(draft.issueDate)) problems.push('请选择有效日期')
  const filled = draft.items.filter((item) => !itemIsEmpty(item))
  if (filled.length === 0) problems.push('至少填写一条可发布的条目')
  if (filled.length > MAX_DAILY_ITEMS) problems.push(`最多 ${MAX_DAILY_ITEMS} 条`)
  if (filled.some((item) => !itemIsComplete(item))) problems.push('每条已填写条目都需要标题、摘要和来源')
  if (filled.some((item) => (item.sourceUrl ?? '').trim() && !isSafeHttpUrl(item.sourceUrl!.trim()))) {
    problems.push('来源链接需要以 http:// 或 https:// 开头')
  }
  return problems
}
