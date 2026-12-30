export type Standing = 'disagreement' | 'unverified' | 'investigation' | 'finding' | 'retraction'
export const STANDINGS: Record<Standing, { zh: string; en: string; zhMeans: string; enMeans: string }> = {
  disagreement: {
    zh: '学术分歧', en: 'Scholarly disagreement',
    zhMeans: '对方法、统计或解释有不同看法。没有人指称造假。',
    enMeans: 'People differ on methods, statistics or interpretation. Nobody alleges fabrication.',
  },
  unverified: {
    zh: '未经证实的质疑', en: 'Unverified concern',
    zhMeans: '有人指出了一个可以核对的问题，还没有结论。',
    enMeans: 'Someone points to a problem that can be checked. There is no conclusion yet.',
  },
  investigation: {
    zh: '正在调查', en: 'Under investigation',
    zhMeans: '期刊或机构已公开表示正在处理。结果没有出来。',
    enMeans: 'A journal or institution has said publicly that it is looking into this. No result yet.',
  },
  finding: {
    zh: '机构已认定学术不端', en: 'Misconduct found by an institution',
    zhMeans: '有权处理的机构公布了正式认定，页面附有原文。',
    enMeans: 'The responsible institution has published a formal finding, linked here.',
  },
  retraction: {
    zh: '撤稿，与不端无关', en: 'Retracted, not for misconduct',
    zhMeans: '论文因诚实的错误等原因撤回，不涉及学术不端。',
    enMeans: 'The paper was withdrawn for an honest error or similar. No misconduct is involved.',
  },
}

/** 10.xxxx/…, with or without a resolver in front. Returns the bare DOI, or null. */
export function cleanDoi(value: string): string | null {
  const bare = value.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '')
  return /^10\.\d{4,9}\/[^\s<>]+$/.test(bare) ? bare : null
}


export type EntryKind = 'response' | 'report' | 'check' | 'correction' | 'standing'
export type EntryState = 'pending' | 'published' | 'declined' | 'withdrawn' | 'upheld'
export type Panel = 'inquiries' | 'entries'
export interface InquirySearch {
  q?: string
  standing?: Standing
  resource?: number
  page?: number
  view?: 'mine' | 'queue'
  panel?: Panel
}
export interface Paper {
  field: string
  authors: string
  institution: string
  title: string
  journal: string
  doi: string
  year: number
}
export interface RecordStatus {
  id: string | number
  revision: number
  at: string
  state: EntryState
  name: string
  mine: boolean
  reason?: string
}
export interface Summary extends Omit<RecordStatus, 'name' | 'mine'> {
  id: string
  resourceId: number | null
  headline: string
  standing: Standing
  origin: 'original' | 'reported'
  paper: Paper
  checks?: number
  corrected?: boolean
  authorReplied?: boolean
}
export interface Item extends Summary {
  observation: string
  where: string
  evidence: string[]
  standingSource: string
  reportSource: string
  name: string
  mine: boolean
}
export interface Entry extends RecordStatus {
  id: number
  kind: EntryKind
  role: 'author' | 'reader' | 'admin'
  body: string
  previous: string
  note: string
  inquiryId?: string
  inquiry?: Item
  public?: boolean
}
export interface Detail extends Item {
  entries: Entry[]
  own: Entry[]
  hasMore: boolean
}
export type QueueItem = Entry | Item
export interface List { items: Summary[]; counts: Partial<Record<Standing, number>>; total: number }
export interface Page { items: QueueItem[]; hasMore: boolean }

export const keys = Object.keys(STANDINGS) as Standing[]
export const numeric = (value: unknown) => {
  const n = typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value)) ? Number(value) : NaN
  return Number.isSafeInteger(n) && n > 0 && n <= 2147483647 ? n : undefined
}
export const pageNumber = (value: unknown) => {
  const n = numeric(value)
  return n && n <= Math.floor(2147483647 / 50) ? n : undefined
}
export const entryName = (kind: EntryKind, en: boolean) => ({
  check: en ? 'Reader check' : '读者核对',
  report: en ? 'Private report' : '私密举报',
  response: en ? 'Reply' : '回应',
  correction: en ? 'Correction' : '更正',
  standing: en ? 'Classification update' : '分类变更',
})[kind]
export const stateName = (state: EntryState, en: boolean) => ({
  pending: en ? 'In review' : '待审核',
  published: en ? 'Published' : '已公开',
  withdrawn: en ? 'Withdrawn' : '已撤下',
  declined: en ? 'Declined' : '未通过',
  upheld: en ? 'Report upheld' : '举报成立',
})[state]
