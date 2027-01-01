import { useCallback, useEffect, useRef, useState } from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
  Columns2,
  Eye,
  GripVertical,
  History,
  ListChecks,
  Loader2,
  PenLine,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Undo2,
} from 'lucide-react'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'
import { requireAdminGuard } from '@/lib/route-guards'
import { useAuthStore } from '@/lib/auth'
import { useLang } from '@/lib/i18n'
import { formatDay } from '@/sec6/format'
import { LoadingSkeleton } from '@/components/common/state'
import {
  conflictDetail,
  createPerspective,
  formatDailyAsArticleBody,
  httpStatus,
  perspectiveProblem,
  publishPerspective,
  restorePerspective,
  updatePerspective,
  withdrawPerspective,
  usePerspectiveRevisions,
  useStudioPerspective,
  useStudioPerspectives,
} from '@/sec6/perspectives/api'
import {
  actionLabel,
  dailyDraftProblems,
  draftFromPost,
  emptyDailyItem,
  emptyDraft,
  formatIssueDate,
  isSafeHttpUrl,
  itemHasContent,
  itemIsComplete,
  itemMissingKeys,
  MAX_ARTICLE_BODY,
  MAX_DAILY_ITEMS,
  normalizeItem,
  readingStats,
  shanghaiToday,
  shiftIssueDate,
  snapshotChanges,
  validIssueDate,
  type PerspectiveItem,
  type PerspectiveKind,
  type PerspectivePost,
  type PerspectiveRevision,
  type PerspectiveSummary,
  type SnapshotChange,
  type WorkingDraft,
} from '@/sec6/perspectives/types'
import { PerspectiveArticleView, PerspectiveDailyView } from '@/sec6/perspectives/views'

type DeskSearch = { edit?: string; kind?: PerspectiveKind; date?: string }
type ViewMode = 'edit' | 'split' | 'preview'
type StatusFilter = 'all' | 'published' | 'draft'

const dayText = (value: number | string, en: boolean) => {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : formatDay(date.toISOString(), en)
}

export const Route = createFileRoute('/studio/perspectives')({
  beforeLoad: () => requireAdminGuard(),
  validateSearch: (search: Record<string, unknown>): DeskSearch => {
    const next: DeskSearch = {}
    if (typeof search.edit === 'string' && search.edit) next.edit = search.edit
    if (search.kind === 'daily' || search.kind === 'article') next.kind = search.kind
    if (typeof search.date === 'string' && validIssueDate(search.date)) next.date = search.date
    return next
  },
  component: PerspectivesDesk,
})

function PerspectivesDesk() {
  const { edit, kind, date } = Route.useSearch()
  const navigate = useNavigate({ from: '/studio/perspectives' })
  const version = useAuthStore((s) => s.sessionVersion)
  const isAdmin = useAuthStore((s) => Boolean(s.token && s.user?.is_admin))
  if (!isAdmin) return null
  const close = () => void navigate({ search: kind ? { kind } : {}, replace: true })
  if (edit === 'new') {
    const resolvedKind: PerspectiveKind = kind === 'article' ? 'article' : 'daily'
    return <PerspectiveEditor key={`new:${version}:${resolvedKind}:${date ?? ''}`} kind={resolvedKind} initialDate={date} onClose={close} />
  }
  if (edit) return <ExistingPerspective key={`${version}:${edit}`} id={edit} onClose={close} />
  return <PerspectiveDeskList key={`${version}:${kind ?? 'daily'}`} initialKind={kind} />
}

function ExistingPerspective({ id, onClose }: { id: string; onClose: () => void }) {
  const en = useLang() === 'en'
  const query = useStudioPerspective(id, true)
  if (query.data && httpStatus(query.error) !== 403) {
    return (
      <PerspectiveEditor
        key={query.data.id}
        initialPost={query.data}
        reloadPost={async () => (await query.refetch()).data}
        onClose={onClose}
      />
    )
  }
  if (query.isPending) {
    return <div className="persp-desk"><p className="persp-loading" role="status"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{en ? 'Opening Future Outlook…' : '正在打开未来展望…'}</p></div>
  }
  return (
    <div className="persp-desk" data-i18n-skip>
      <div className="persp-front-empty" role="alert">
        <h3>{en ? 'Cannot open this item' : '无法打开这条内容'}</h3>
        <p>{perspectiveProblem(query.error, en)}</p>
        <button type="button" onClick={() => void query.refetch()}><RefreshCw className="h-4 w-4" aria-hidden="true" />{en ? 'Try again' : '重试'}</button>
        <button type="button" onClick={onClose}>{en ? 'Back to list' : '返回列表'}</button>
      </div>
    </div>
  )
}

function PerspectiveDeskList({ initialKind }: { initialKind?: PerspectiveKind }) {
  const en = useLang() === 'en'
  const navigate = useNavigate({ from: '/studio/perspectives' })
  const today = shanghaiToday()
  const [kind, setKind] = useState<PerspectiveKind>(initialKind ?? 'daily')
  const [dateInput, setDateInput] = useState(today)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<StatusFilter>('all')
  const list = useStudioPerspectives('all', true)
  const allItems = list.data?.items ?? []
  const dailyItems = allItems.filter((item) => item.kind === 'daily')
  const articleItems = allItems.filter((item) => item.kind === 'article')
  const kindItems = [...(kind === 'daily' ? dailyItems : articleItems)].sort((a, b) => {
    if (kind === 'daily') {
      const byIssue = (b.issueDate ?? '').localeCompare(a.issueDate ?? '')
      if (byIssue !== 0) return byIssue
    }
    return (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0)
  })
  const needle = search.trim().toLowerCase()
  const filtered = kindItems.filter((item) => {
    if (status !== 'all' && item.status !== status) return false
    if (!needle) return true
    return `${item.title} ${item.summary} ${item.issueDate ?? ''}`.toLowerCase().includes(needle)
  })
  const hasFilters = Boolean(needle) || status !== 'all'
  const publishedCount = allItems.filter((item) => item.status === 'published').length
  const draftCount = allItems.length - publishedCount
  const latestUpdated = allItems.reduce((latest, item) => Math.max(latest, Date.parse(item.updatedAt) || 0), 0)

  const startDaily = () => {
    if (!validIssueDate(dateInput)) {
      toast.error(en ? 'Pick a valid date first.' : '请先选择有效日期。')
      return
    }
    const existing = dailyItems.find((item) => item.issueDate === dateInput)
    if (existing) {
      toast.info(existing.status === 'published'
        ? (en ? 'That date already has a published issue; opened it for editing.' : '这个日期已有已发布期次，已为你打开。')
        : (en ? 'That date already has a draft; opened it to continue.' : '这个日期已有草稿，已为你打开继续编辑。'))
      void navigate({ search: { edit: existing.id, kind: 'daily' } })
      return
    }
    void navigate({ search: { edit: 'new', kind: 'daily', date: dateInput } })
  }

  const resetFilters = () => { setSearch(''); setStatus('all') }

  return (
    <div className="persp-desk persp-desk-overview" data-i18n-skip>
      <div className="persp-desk-top">
        <div>
          <p className="persp-kicker"><CalendarDays className="h-4 w-4" aria-hidden="true" /> FUTURE OUTLOOK DESK</p>
          <p className="persp-desk-lead">{en ? 'Each date has one daily issue. Essays are separate and can be added any time.' : '每个日期只有一期每日科研五条；普通展望文章不限日期，随时可写。'}</p>
        </div>
        <Link to="/perspectives" className="persp-head-link"><Eye className="h-4 w-4" aria-hidden="true" />{en ? 'Open public page' : '打开公开页'}</Link>
      </div>

      {!list.isPending && !list.isError && (
        <div className="persp-desk-stats" aria-label={en ? 'Future Outlook summary' : '未来展望概览'}>
          <div className="persp-stat-card">
            <span className="persp-stat-label">{en ? 'All drafts & posts' : '全部稿件'}</span>
            <strong>{allItems.length}</strong>
            <small>{en ? `${dailyItems.length} daily · ${articleItems.length} essays` : `日刊 ${dailyItems.length} · 文章 ${articleItems.length}`}</small>
          </div>
          <div className="persp-stat-card is-live">
            <span className="persp-stat-label">{en ? 'Published' : '已发布'}</span>
            <strong>{publishedCount}</strong>
            <small>{en ? 'Visible on public pages' : '正在公开页展示'}</small>
          </div>
          <div className="persp-stat-card is-draft">
            <span className="persp-stat-label">{en ? 'Drafts to finish' : '待完善草稿'}</span>
            <strong>{draftCount}</strong>
            <small>{latestUpdated ? (en ? `Last edit ${dayText(latestUpdated, en)}` : `最近更新 ${dayText(latestUpdated, en)}`) : (en ? 'No edits yet' : '尚无记录')}</small>
          </div>
        </div>
      )}

      <div className="persp-desk-tabs" role="tablist" aria-label={en ? 'Future Outlook types' : '未来展望类型'}>
        <button type="button" role="tab" aria-selected={kind === 'daily'} className={kind === 'daily' ? 'is-active' : ''} onClick={() => { setKind('daily'); resetFilters() }}>
          <CalendarDays className="h-4 w-4" aria-hidden="true" />{en ? 'Daily Five' : '每日科研五条'}
          <span className="persp-tab-count">{dailyItems.length}</span>
        </button>
        <button type="button" role="tab" aria-selected={kind === 'article'} className={kind === 'article' ? 'is-active' : ''} onClick={() => { setKind('article'); resetFilters() }}>
          <PenLine className="h-4 w-4" aria-hidden="true" />{en ? 'Essays' : '普通文章'}
          <span className="persp-tab-count">{articleItems.length}</span>
        </button>
      </div>

      {kind === 'daily' ? (
        <div className="persp-desk-start">
          <label htmlFor="persp-new-date">{en ? 'Issue date (Asia/Shanghai)' : '期次日期（北京时间）'}</label>
          <input id="persp-new-date" type="date" value={dateInput} onChange={(e) => setDateInput(e.target.value)} />
          {dateInput !== today && <button type="button" className="persp-quick-date" onClick={() => setDateInput(today)}>{en ? 'Today' : '今天'}</button>}
          <button type="button" className="act-solid" onClick={startDaily}><PenLine className="h-4 w-4" aria-hidden="true" />{en ? 'Write this day' : '写这一期'}</button>
          <span className="persp-desk-hint">{en ? 'Same date opens the existing draft or issue.' : '日期已存在时会直接打开已有草稿或已发布期次。'}</span>
        </div>
      ) : (
        <div className="persp-desk-start">
          <Link to="/studio/perspectives" search={{ edit: 'new', kind: 'article' }} className="act-solid"><Plus className="h-4 w-4" aria-hidden="true" />{en ? 'New essay' : '写普通文章'}</Link>
          <span className="persp-desk-hint">{en ? 'Essays have a title, summary and body; no date is needed.' : '普通文章只需标题、摘要和正文，不需要选择日期。'}</span>
        </div>
      )}

      {!list.isPending && !list.isError && kindItems.length > 0 && (
        <div className="persp-desk-tools">
          <label className="persp-search-field">
            <Search className="h-4 w-4" aria-hidden="true" />
            <span className="sr-only">{en ? 'Search drafts' : '搜索稿件'}</span>
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={en ? 'Search title, summary or date' : '搜索标题、摘要或日期'} />
            {search && <button type="button" onClick={() => setSearch('')} aria-label={en ? 'Clear search' : '清除搜索'}>×</button>}
          </label>
          <div className="persp-filter-chips" role="group" aria-label={en ? 'Filter by status' : '按状态筛选'}>
            {([['all', en ? 'All' : '全部'], ['published', en ? 'Published' : '已发布'], ['draft', en ? 'Drafts' : '草稿']] as const).map(([value, label]) => (
              <button key={value} type="button" aria-pressed={status === value} onClick={() => setStatus(value)}>{label}</button>
            ))}
          </div>
          <span className="persp-archive-count" aria-live="polite">{hasFilters ? (en ? `${filtered.length} of ${kindItems.length}` : `筛出 ${filtered.length} / 共 ${kindItems.length} 条`) : (en ? `${kindItems.length} items` : `共 ${kindItems.length} 条`)}</span>
        </div>
      )}

      {list.isPending ? (
        <LoadingSkeleton rows={4} className="py-4" />
      ) : list.isError ? (
        <div className="persp-front-empty" role="alert">
          <p>{en ? 'Could not load the Future Outlook desk.' : '未来展望列表暂时无法加载。'}</p>
          <button type="button" onClick={() => void list.refetch()}><RefreshCw className="h-4 w-4" aria-hidden="true" />{en ? 'Try again' : '重试'}</button>
        </div>
      ) : kindItems.length === 0 ? (
        <div className="persp-front-empty persp-empty-stage is-compact">
          <div className="persp-empty-mark" aria-hidden="true">{kind === 'daily' ? <CalendarDays className="h-6 w-6" /> : <PenLine className="h-6 w-6" />}</div>
          <h3>{kind === 'daily' ? (en ? 'No daily issues yet' : '还没有每日科研五条') : (en ? 'No essays yet' : '还没有普通文章')}</h3>
          <p>{kind === 'daily' ? (en ? 'Pick a date above and write the first issue.' : '在上方选择日期，写第一期。') : (en ? 'Write the first ordinary essay.' : '写第一篇普通展望文章。')}</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="persp-front-empty persp-empty-stage is-compact">
          <h3>{en ? 'Nothing matches these filters' : '没有符合条件的条目'}</h3>
          <p>{en ? 'Try another keyword or clear the status filter.' : '换一个关键词，或清除状态筛选。'}</p>
          <button type="button" onClick={resetFilters}>{en ? 'Clear filters' : '清除筛选'}</button>
        </div>
      ) : (
        <ul className="persp-desk-list">
          {filtered.map((item) => <DeskRow key={item.id} item={item} en={en} />)}
        </ul>
      )}
    </div>
  )
}

function DeskRow({ item, en }: { item: PerspectiveSummary; en: boolean }) {
  const published = item.status === 'published'
  const publicLink = item.kind === 'daily'
    ? { to: '/perspectives/daily/$date' as const, params: { date: item.issueDate ?? '' } }
    : { to: '/perspectives/articles/$slug' as const, params: { slug: item.slug } }
  const [year, month, day] = (item.issueDate ?? '').split('-')
  const updated = item.updatedAt ? new Date(item.updatedAt) : null
  return (
    <li className="persp-desk-row">
      <div className={`persp-desk-tile ${item.kind === 'daily' ? 'is-daily' : 'is-article'}`} aria-hidden="true">
        {item.kind === 'daily' && day ? <><small>{year}.{month}</small><strong>{day}</strong></> : <PenLine className="h-5 w-5" />}
      </div>
      <div className="persp-desk-row-main">
        <div className="persp-desk-row-meta">
          <span className={`persp-badge ${published ? 'persp-badge-live' : 'persp-badge-draft'}`}>{published ? (en ? 'Published' : '已发布') : (en ? 'Draft' : '草稿')}</span>
          {item.kind === 'daily' && <span>{formatIssueDate(item.issueDate, en)}</span>}
          {item.kind === 'daily' && <span>{en ? `${item.itemCount} items` : `${item.itemCount} 条`}</span>}
          <span>{item.by} · {updated ? dayText(updated.getTime(), en) : ''}</span>
        </div>
        <strong className="persp-desk-row-title">{item.title || (en ? 'Untitled draft' : '未命名草稿')}</strong>
        {item.summary && <p className="persp-desk-row-dek">{item.summary}</p>}
      </div>
      <div className="persp-desk-row-actions">
        {published && <Link to={publicLink.to} params={publicLink.params} className="persp-head-link">{en ? 'View public' : '查看公开页'}</Link>}
        <Link to="/studio/perspectives" search={{ edit: item.id, kind: item.kind }} className="act-solid"><PenLine className="h-4 w-4" aria-hidden="true" />{en ? 'Edit' : '编辑'}</Link>
      </div>
    </li>
  )
}

interface EditorMeta {
  id: string
  revision: number
  status: 'draft' | 'published'
  hasPublished: boolean
  publishedAt: string | null
  slug: string
  updatedAt: string
}

type ConflictState =
  | { kind: 'changed' }
  | { kind: 'date'; existingId: string; published: boolean; issueDate?: string }

function toMeta(post: PerspectivePost): EditorMeta {
  return {
    id: post.id,
    revision: post.revision,
    status: post.status,
    hasPublished: post.hasPublished,
    publishedAt: post.publishedAt,
    slug: post.slug,
    updatedAt: post.updatedAt,
  }
}

/** Expand the first unfinished item (or item 1) and keep the rest compact for scannability. */
function initialCollapsed(items: PerspectiveItem[]): boolean[] {
  if (items.length === 0) return []
  const partial = items.findIndex((item) => itemHasContent(item) && !itemIsComplete(item))
  const expanded = partial >= 0 ? partial : 0
  return items.map((_, index) => index !== expanded)
}

function buildReadinessChecks(kind: PerspectiveKind, draft: WorkingDraft, en: boolean, urlWarning: boolean) {
  if (kind === 'daily') {
    const filled = draft.items.filter(itemHasContent)
    const complete = filled.filter(itemIsComplete)
    const badUrlIndex = draft.items.findIndex((item) => (item.sourceUrl ?? '').trim() && !isSafeHttpUrl((item.sourceUrl ?? '').trim()))
    const missingDetails = filled.flatMap((item) => {
      const missing = itemMissingKeys(item)
      if (missing.length === 0) return []
      const index = draft.items.indexOf(item) + 1
      const labels = missing.map((key) => key === 'title' ? (en ? 'title' : '标题') : key === 'summary' ? (en ? 'summary' : '摘要') : (en ? 'source' : '来源')).join(en ? ', ' : '、')
      return [en ? `Item ${index} needs ${labels}` : `第 ${index} 条缺${labels}`]
    })
    return {
      checks: [
        { key: 'date', label: en ? 'Issue date' : '期次日期', detail: validIssueDate(draft.issueDate) ? formatIssueDate(draft.issueDate, en) : (en ? 'Pick a valid date' : '请选择有效日期'), ok: validIssueDate(draft.issueDate) },
        { key: 'one', label: en ? 'At least one complete item' : '至少一条完整条目', detail: en ? `${filled.length} filled · ${complete.length} complete` : `已填写 ${filled.length} 条 · 完整 ${complete.length} 条`, ok: complete.length >= 1 },
        { key: 'fields', label: en ? 'Every filled item is complete' : '已填写条目字段完整', detail: filled.length === 0 ? (en ? 'Add a title, summary and source' : '填写标题、摘要和来源') : missingDetails.length === 0 ? (en ? 'Title, summary and source are all present' : '标题、摘要、来源齐全') : `${missingDetails.slice(0, 2).join('；')}${missingDetails.length > 2 ? (en ? ` (+${missingDetails.length - 2})` : ` 等 ${missingDetails.length} 条`) : ''}`, ok: filled.length > 0 && complete.length === filled.length },
        { key: 'urls', label: en ? 'Source links are valid' : '来源链接格式', detail: urlWarning ? (en ? `Item ${badUrlIndex + 1} needs an http(s):// link` : `第 ${badUrlIndex + 1} 条链接需以 http(s):// 开头`) : (en ? 'No invalid links' : '没有无效链接'), ok: !urlWarning },
      ],
      stats: [
        { label: en ? 'Filled' : '已填写', value: String(filled.length) },
        { label: en ? 'Complete' : '完整', value: String(complete.length) },
        { label: en ? 'Total' : '总条目', value: String(draft.items.length) },
      ],
    }
  }
  const stats = readingStats(draft.body)
  return {
    checks: [
      { key: 'title', label: en ? 'Title' : '标题', detail: draft.title.trim() ? draft.title.trim().slice(0, 32) : (en ? 'Not written yet' : '尚未填写'), ok: Boolean(draft.title.trim()) },
      { key: 'body', label: en ? 'Body' : '正文', detail: draft.body.trim() ? (en ? `About ${stats.minutes} min · ${stats.chars} chars` : `约 ${stats.minutes} 分钟 · ${stats.chars} 字`) : (en ? 'Not written yet' : '尚未填写正文'), ok: Boolean(draft.body.trim()) },
      { key: 'summary', label: en ? 'Summary (recommended)' : '摘要（建议填写）', detail: draft.summary.trim() ? (en ? 'Shown on the archive and top of the essay' : '会显示在归档卡片和文章顶部') : (en ? 'Helps readers scan the archive' : '便于读者在归档中快速了解文章'), ok: Boolean(draft.summary.trim()) },
    ],
    stats: [
      { label: en ? 'Chars' : '字数', value: String(stats.chars) },
      { label: en ? 'Reading' : '预计阅读', value: stats.minutes ? (en ? `${stats.minutes} min` : `${stats.minutes} 分钟`) : '—' },
    ],
  }
}

function ReadinessCard({ kind, draft, en, urlWarning }: { kind: PerspectiveKind; draft: WorkingDraft; en: boolean; urlWarning: boolean }) {
  const { checks, stats } = buildReadinessChecks(kind, draft, en, urlWarning)
  const done = checks.filter((check) => check.ok).length
  const percent = checks.length > 0 ? Math.round((done / checks.length) * 100) : 0
  return (
    <section className="persp-side-card persp-ready" aria-labelledby="persp-ready-title">
      <div className="persp-ready-head">
        <h3 id="persp-ready-title"><ListChecks className="h-4 w-4" aria-hidden="true" />{en ? 'Publishing readiness' : '发布准备'}</h3>
        <span className={done === checks.length ? 'is-done' : undefined}>{done}/{checks.length}</span>
      </div>
      <div className="persp-ready-meter" role="progressbar" aria-label={en ? 'Publishing readiness' : '发布准备度'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <span style={{ width: `${percent}%` }} />
      </div>
      <ul className="persp-ready-list">
        {checks.map((check) => (
          <li key={check.key} className={check.ok ? 'is-ok' : 'is-todo'}>
            <span className="persp-ready-icon" aria-hidden="true">{check.ok ? <CheckCircle2 className="h-4 w-4" /> : <Circle className="h-4 w-4" />}</span>
            <div>
              <strong>{check.label}</strong>
              <small>{check.detail}</small>
            </div>
          </li>
        ))}
      </ul>
      <dl className="persp-ready-stats">
        {stats.map((stat) => (
          <div key={stat.label}><dt>{stat.label}</dt><dd>{stat.value}</dd></div>
        ))}
      </dl>
    </section>
  )
}

const SNAPSHOT_LABELS: Record<SnapshotChange, { zh: string; en: string }> = {
  date: { zh: '日期', en: 'date' },
  title: { zh: '标题', en: 'title' },
  summary: { zh: '导语/摘要', en: 'summary' },
  body: { zh: '正文', en: 'body' },
  items: { zh: '条目', en: 'items' },
}

function revisionDiffText(rev: PerspectiveRevision, draft: WorkingDraft, en: boolean): string {
  const changes = snapshotChanges(draft, rev.payload)
  if (changes.length === 0) return en ? 'Same as the current draft' : '与当前草稿一致'
  if (changes.includes('items') && changes.length === 1) return en ? 'Differs from the current draft: items' : '与当前草稿不同：条目'
  return en
    ? `Differs from the current draft: ${changes.map((key) => SNAPSHOT_LABELS[key].en).join(', ')}`
    : `与当前草稿不同：${changes.map((key) => SNAPSHOT_LABELS[key].zh).join('、')}`
}

function RevisionPeek({ rev, en }: { rev: PerspectiveRevision; en: boolean }) {
  const snapshot = rev.payload
  const items = (snapshot.items ?? []).filter(itemHasContent)
  return (
    <details className="persp-rev-peek">
      <summary>{en ? 'Peek at this version' : '查看这一版内容'}</summary>
      <div className="persp-rev-snapshot">
        <strong>{snapshot.title || (snapshot.issueDate ? formatIssueDate(snapshot.issueDate, en) : (en ? 'Untitled' : '未命名'))}</strong>
        {snapshot.summary && <p>{snapshot.summary}</p>}
        {items.length > 0 && (
          <ol>
            {items.slice(0, 5).map((item, index) => <li key={index}>{item.title.trim() || (en ? `Item ${index + 1}` : `第 ${index + 1} 条`)}</li>)}
            {items.length > 5 && <li>+{items.length - 5}</li>}
          </ol>
        )}
        {snapshot.body?.trim() && <p className="persp-rev-body">{snapshot.body.trim().slice(0, 180)}{snapshot.body.trim().length > 180 ? '…' : ''}</p>}
        {!snapshot.summary && items.length === 0 && !snapshot.body?.trim() && <p>{en ? 'This version was empty.' : '这一版没有正文或条目。'}</p>}
      </div>
    </details>
  )
}

function PerspectiveEditor({
  kind,
  initialDate,
  initialPost,
  reloadPost,
  onClose,
}: {
  kind?: PerspectiveKind
  initialDate?: string
  initialPost?: PerspectivePost
  reloadPost?: () => Promise<PerspectivePost | undefined>
  onClose: () => void
}) {
  const en = useLang() === 'en'
  const navigate = useNavigate({ from: '/studio/perspectives' })
  const queryClient = useQueryClient()
  const resolvedKind: PerspectiveKind = initialPost?.kind ?? kind ?? 'daily'
  const startDraft = () => initialPost ? draftFromPost(initialPost) : emptyDraft(resolvedKind, initialDate)
  const [draft, setDraft] = useState<WorkingDraft>(startDraft)
  const [meta, setMeta] = useState<EditorMeta | null>(() => initialPost ? toMeta(initialPost) : null)
  const [savedKey, setSavedKey] = useState(() => JSON.stringify(startDraft()))
  const [saveState, setSaveState] = useState<'idle' | 'dirty' | 'saving' | 'saved' | 'error'>('idle')
  const [saveError, setSaveError] = useState<unknown>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [conflict, setConflict] = useState<ConflictState | null>(null)
  const [viewMode, setViewMode] = useState<ViewMode>('edit')
  const [historyOpen, setHistoryOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [flushing, setFlushing] = useState(false)
  const [restoringId, setRestoringId] = useState<string | null>(null)
  const [confirmWithdraw, setConfirmWithdraw] = useState(false)
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null)
  const [collapsed, setCollapsed] = useState<boolean[]>(() => initialCollapsed(startDraft().items))
  const [dragging, setDragging] = useState<number | null>(null)
  const [dragOver, setDragOver] = useState<number | null>(null)

  const draftRef = useRef(draft)
  const metaRef = useRef(meta)
  const savedKeyRef = useRef(savedKey)
  const lastPostRef = useRef<PerspectivePost | null>(initialPost ?? null)
  const saveChainRef = useRef<Promise<PerspectivePost | null>>(Promise.resolve(null))
  const queryClientRef = useRef(queryClient)
  const reloadPostRef = useRef(reloadPost)
  const conflictRef = useRef(conflict)
  useEffect(() => { draftRef.current = draft }, [draft])
  useEffect(() => { metaRef.current = meta }, [meta])
  useEffect(() => { savedKeyRef.current = savedKey }, [savedKey])
  useEffect(() => { queryClientRef.current = queryClient }, [queryClient])
  useEffect(() => { reloadPostRef.current = reloadPost }, [reloadPost])
  useEffect(() => { conflictRef.current = conflict }, [conflict])

  const revisions = usePerspectiveRevisions(meta?.id, historyOpen && Boolean(meta?.id))
  const dirty = JSON.stringify(draft) !== savedKey
  const draftKey = JSON.stringify(draft)
  const today = shanghaiToday()
  const urlWarning = resolvedKind === 'daily' && draft.items.some((item) => (item.sourceUrl ?? '').trim() && !isSafeHttpUrl(item.sourceUrl!.trim()))
  const draftProblems = resolvedKind === 'daily' ? dailyDraftProblems(draft) : []
  const preview = viewMode === 'preview'

  const applyPost = useCallback((post: PerspectivePost, options?: { keepDraft?: boolean }) => {
    lastPostRef.current = post
    setMeta(toMeta(post))
    metaRef.current = toMeta(post)
    queryClientRef.current.invalidateQueries({ queryKey: ['perspective'] })
    if (!options?.keepDraft) {
      const next = draftFromPost(post)
      const key = JSON.stringify(next)
      draftRef.current = next
      savedKeyRef.current = key
      setDraft(next)
      setSavedKey(key)
      setCollapsed(initialCollapsed(next.items))
      setDragging(null)
      setDragOver(null)
      setSaveState('idle')
      setSaveError(null)
    }
  }, [])

  const changeDraft = useCallback((updater: (prev: WorkingDraft) => WorkingDraft) => {
    setDraft((prev) => {
      const next = updater(prev)
      draftRef.current = next
      return next
    })
    setActionError(null)
    setSaveError(null)
    setSaveState((prev) => (prev === 'saving' ? prev : 'dirty'))
  }, [])

  const patchDraft = useCallback((patch: Partial<WorkingDraft>) => {
    changeDraft((prev) => ({ ...prev, ...patch }))
  }, [changeDraft])

  const updateItem = useCallback((index: number, patch: Partial<PerspectiveItem>) => {
    changeDraft((prev) => ({
      ...prev,
      items: prev.items.map((item, i) => (i === index ? normalizeItem({ ...item, ...patch }) : item)),
    }))
  }, [changeDraft])

  const moveItemTo = useCallback((from: number, to: number) => {
    if (from === to) return
    changeDraft((prev) => {
      if (from < 0 || to < 0 || from >= prev.items.length || to >= prev.items.length) return prev
      const items = [...prev.items]
      const [moved] = items.splice(from, 1)
      items.splice(to, 0, moved)
      return { ...prev, items }
    })
    setCollapsed((prev) => {
      if (from === to || from < 0 || to < 0 || from >= prev.length || to >= prev.length) return prev
      const next = [...prev]
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)
      return next
    })
    setDragOver(null)
    setDragging(null)
  }, [changeDraft])

  const moveItem = useCallback((index: number, direction: -1 | 1) => {
    moveItemTo(index, index + direction)
  }, [moveItemTo])

  const removeItem = useCallback((index: number) => {
    changeDraft((prev) => ({ ...prev, items: prev.items.filter((_, i) => i !== index) }))
    setCollapsed((prev) => prev.filter((_, i) => i !== index))
    setDragOver(null)
    setDragging(null)
  }, [changeDraft])

  const addItem = useCallback(() => {
    if (draftRef.current.items.length >= MAX_DAILY_ITEMS) return
    changeDraft((prev) => prev.items.length >= MAX_DAILY_ITEMS ? prev : { ...prev, items: [...prev.items, emptyDailyItem()] })
    setCollapsed((prev) => [...prev, false])
  }, [changeDraft])

  const toggleCollapse = useCallback((index: number) => {
    setCollapsed((prev) => prev.map((value, i) => (i === index ? !value : value)))
  }, [])

  const setAllCollapsed = (value: boolean) => {
    setCollapsed(draft.items.map(() => value))
  }

  const handleFailure = useCallback((error: unknown) => {
    const detail = conflictDetail(error)
    if (detail?.code === 'perspective_date_exists' && detail.id) {
      setConflict({ kind: 'date', existingId: detail.id, published: Boolean(detail.published), issueDate: detail.issueDate })
      setSaveState('error')
      return
    }
    if (httpStatus(error) === 409) {
      setConflict({ kind: 'changed' })
      setSaveState('error')
      return
    }
    if (httpStatus(error) === 404 && metaRef.current) {
      setConflict({ kind: 'changed' })
      setSaveState('error')
      return
    }
    setSaveState('error')
    setSaveError(error)
  }, [])

  const persistLatest = useCallback(async (): Promise<PerspectivePost | null> => {
    const run = async (): Promise<PerspectivePost | null> => {
      const snapshot = draftRef.current
      const key = JSON.stringify(snapshot)
      const currentMeta = metaRef.current
      if (currentMeta?.id && key === savedKeyRef.current) {
        const cached = lastPostRef.current
        if (cached && cached.id === currentMeta.id && cached.revision === currentMeta.revision) return cached
        return null
      }
      if (resolvedKind === 'daily' && snapshot.items.some((item) => (item.sourceUrl ?? '').trim() && !isSafeHttpUrl(item.sourceUrl!.trim()))) {
        setSaveState('dirty')
        return null
      }
      setSaveState('saving')
      setSaveError(null)
      try {
        const result = currentMeta?.id
          ? await updatePerspective(currentMeta.id, resolvedKind, snapshot, currentMeta.revision)
          : await createPerspective(resolvedKind, snapshot)
        lastPostRef.current = result
        const nextMeta = toMeta(result)
        metaRef.current = nextMeta
        setMeta(nextMeta)
        if (!currentMeta?.id && typeof window !== 'undefined') {
          // Canonicalise a first-saved draft without triggering a route remount
          // that could race with text typed while the create request was in flight.
          const nextUrl = new URL(window.location.href)
          nextUrl.search = ''
          nextUrl.searchParams.set('edit', result.id)
          window.history.replaceState(window.history.state, '', nextUrl)
        }
        const savedSnapshotKey = JSON.stringify(snapshot)
        savedKeyRef.current = savedSnapshotKey
        setSavedKey(savedSnapshotKey)
        setLastSavedAt(new Date())
        setSaveState(JSON.stringify(draftRef.current) === savedSnapshotKey ? 'saved' : 'dirty')
        queryClientRef.current.invalidateQueries({ queryKey: ['perspective'] })
        return result
      } catch (error) {
        handleFailure(error)
        return null
      }
    }
    const next = saveChainRef.current.catch(() => null).then(run)
    saveChainRef.current = next.catch(() => null)
    return next
  }, [resolvedKind, handleFailure])

  // Debounced autosave for edits. A conflict pauses autosave until resolved so
  // local text is never overwritten by a poll or a retry loop.
  useEffect(() => {
    if (conflict || !dirty) return
    if (resolvedKind === 'daily' && draft.items.some((item) => (item.sourceUrl ?? '').trim() && !isSafeHttpUrl(item.sourceUrl!.trim()))) {
      setSaveState('dirty')
      return
    }
    // Errors wait for the next edit or an explicit retry; never spin in a loop.
    if (saveState === 'saving' || saveState === 'error') return
    const timer = window.setTimeout(() => { void persistLatest() }, 1200)
    return () => window.clearTimeout(timer)
  }, [draftKey, dirty, conflict, persistLatest, resolvedKind, draft.items, saveState])

  // Leaving by another link still saves what was typed; the close button and
  // beforeunload guard handle the visible paths explicitly.
  useEffect(() => {
    return () => {
      if (!conflictRef.current && JSON.stringify(draftRef.current) !== savedKeyRef.current) {
        void persistLatest()
      }
    }
  }, [persistLatest])

  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => {
      if (!dirty && saveState !== 'saving') return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty, saveState])

  const manualSave = useCallback(async () => {
    setActionError(null)
    if (resolvedKind === 'daily' && urlWarning) {
      setActionError(en ? 'Source links must start with http:// or https://.' : '来源链接需以 http:// 或 https:// 开头，改好后再保存。')
      return
    }
    setBusy(true)
    try {
      const result = await persistLatest()
      if (result) toast.success(en ? 'Draft saved' : '草稿已保存')
    } finally {
      setBusy(false)
    }
  }, [en, persistLatest, resolvedKind, urlWarning])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return
      const key = event.key.toLowerCase()
      if (key === 's' && !event.shiftKey && !event.altKey) {
        event.preventDefault()
        if (!busy && saveState !== 'saving' && dirty) void manualSave()
      } else if (key === 'p' && event.shiftKey && !event.altKey) {
        event.preventDefault()
        setViewMode((mode) => mode === 'preview' ? 'edit' : 'preview')
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [busy, dirty, manualSave, saveState])

  const flushThen = async (after: () => void) => {
    if (flushing) return
    if (conflict) {
      toast.error(en ? 'Resolve the conflict notice before leaving.' : '请先处理上方的冲突提示，再离开。')
      return
    }
    if (resolvedKind === 'daily' && urlWarning) {
      const message = en ? 'Fix the source link format before leaving, or save will fail.' : '来源链接格式不正确，请改好后再离开或保存。'
      setActionError(message)
      toast.error(message)
      return
    }
    if (!dirty && saveState !== 'saving') {
      after()
      return
    }
    setFlushing(true)
    try {
      const saved = await persistLatest()
      const stillDirty = JSON.stringify(draftRef.current) !== savedKeyRef.current
      if (!saved || stillDirty) {
        toast.error(en ? 'Could not save your latest edits, so the editor stays open.' : '最新修改尚未保存成功，已留在编辑页，请重试保存。')
        return
      }
      after()
    } finally {
      setFlushing(false)
    }
  }

  const handlePublish = async () => {
    setActionError(null)
    const snapshot = draftRef.current
    if (resolvedKind === 'daily') {
      const problems = dailyDraftProblems(snapshot)
      if (problems.length > 0) {
        setActionError(en ? 'Fix the item list before publishing.' : `发布前请先处理：${problems.join('；')}。`)
        return
      }
    } else if (!snapshot.title.trim()) {
      setActionError(en ? 'Add a title before publishing.' : '发布前需要填写标题。')
      return
    } else if (!snapshot.body.trim()) {
      setActionError(en ? 'Add a body before publishing.' : '发布前需要填写正文。')
      return
    }
    setBusy(true)
    try {
      const saved = await persistLatest()
      if (!saved) return
      const result = await publishPerspective(saved.id, saved.revision)
      applyPost(result)
      setConflict(null)
      toast.success(en ? (saved.status === 'published' ? 'Public page updated' : 'Published') : (saved.status === 'published' ? '已更新公开版本' : '已发布'))
    } catch (error) {
      if (httpStatus(error) === 409 || httpStatus(error) === 404) {
        handleFailure(error)
      } else {
        setActionError(perspectiveProblem(error, en))
      }
    } finally {
      setBusy(false)
    }
  }

  const handleWithdraw = async () => {
    setActionError(null)
    setBusy(true)
    try {
      const saved = await persistLatest()
      if (!saved) return
      const result = await withdrawPerspective(saved.id, saved.revision)
      applyPost(result)
      setConfirmWithdraw(false)
      toast.success(en ? 'Withdrawn from the public page; the working draft is kept.' : '已从公开页撤回，工作草稿保留。')
    } catch (error) {
      if (httpStatus(error) === 409 || httpStatus(error) === 404) handleFailure(error)
      else setActionError(perspectiveProblem(error, en))
      setConfirmWithdraw(false)
    } finally {
      setBusy(false)
    }
  }

  const reloadLatest = async () => {
    const currentId = metaRef.current?.id
    if (!currentId) return
    setBusy(true)
    setActionError(null)
    try {
      const fresh = reloadPostRef.current ? await reloadPostRef.current() : undefined
      if (fresh) {
        applyPost(fresh)
        setConflict(null)
        toast.success(en ? 'Loaded the latest version' : '已载入最新版本')
      } else {
        setActionError(en ? 'Could not load the latest version. Check your connection and try again.' : '暂时无法载入最新版本，请检查网络后重试。')
      }
    } finally {
      setBusy(false)
    }
  }

  const saveAsNewDraft = async () => {
    const snapshot = draftRef.current
    setBusy(true)
    setActionError(null)
    try {
      let created: PerspectivePost
      if (resolvedKind === 'article') {
        created = await createPerspective('article', snapshot)
        toast.success(en ? 'Saved your text as a new essay draft' : '已把当前内容另存为新的普通文章草稿')
      } else {
        const articleCopy: WorkingDraft = {
          issueDate: '',
          title: `${snapshot.issueDate || shanghaiToday()} 每日五条草稿副本${snapshot.title.trim() ? ` · ${snapshot.title.trim()}` : ''}`,
          summary: snapshot.summary,
          body: formatDailyAsArticleBody(snapshot),
          items: [],
        }
        created = await createPerspective('article', articleCopy)
        toast.success(en ? 'Daily dates are unique, so your text was saved as a separate essay draft.' : '每日期次按日期唯一，已将当前内容另存为一篇普通文章草稿。')
      }
      setConflict(null)
      void navigate({ search: { edit: created.id, kind: resolvedKind }, replace: true })
    } catch (error) {
      setActionError(perspectiveProblem(error, en))
    } finally {
      setBusy(false)
    }
  }

  const handleRestore = async (revisionId: string) => {
    setActionError(null)
    if (!metaRef.current?.id) return
    setRestoringId(revisionId)
    try {
      const saved = await persistLatest()
      if (!saved) return
      const result = await restorePerspective(saved.id, revisionId, saved.revision)
      applyPost(result)
      setConflict(null)
      toast.success(en ? 'Restored into the working draft. Publish again to change the public page.' : '已恢复到工作草稿；公开版本没有变化，需要重新发布后才会生效。')
    } catch (error) {
      if (httpStatus(error) === 409 || httpStatus(error) === 404) handleFailure(error)
      else setActionError(perspectiveProblem(error, en))
    } finally {
      setRestoringId(null)
    }
  }

  const statusBadge = meta?.status === 'published'
    ? <span className="persp-badge persp-badge-live">{en ? 'Published' : '已发布'}</span>
    : <span className="persp-badge persp-badge-draft">{en ? 'Draft' : '草稿'}</span>

  const publicPath = meta?.status === 'published'
    ? (resolvedKind === 'daily'
      ? `/perspectives/daily/${draft.issueDate}`
      : `/perspectives/articles/${meta.slug}`)
    : null

  const saveLabel = saveState === 'saving'
    ? (en ? 'Saving…' : '正在保存…')
    : saveError
      ? (en ? 'Save failed' : '保存失败')
      : dirty
        ? (en ? 'Unsaved changes' : '有未保存更改')
        : lastSavedAt
          ? (en ? `Saved ${lastSavedAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : `已保存 ${lastSavedAt.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`)
          : meta ? (en ? 'All changes saved' : '已保存') : (en ? 'New draft' : '新草稿')

  const previewNode = resolvedKind === 'daily' ? (
    <PerspectiveDailyView
      issueDate={draft.issueDate}
      title={draft.title || (en ? 'Daily Research Five' : '每日科研五条')}
      summary={draft.summary}
      body={draft.body}
      items={draft.items}
      preview
      status={meta?.status ?? 'draft'}
    />
  ) : (
    <PerspectiveArticleView
      title={draft.title}
      summary={draft.summary}
      body={draft.body}
      preview
      status={meta?.status ?? 'draft'}
    />
  )

  const allCollapsed = draft.items.length > 0 && collapsed.slice(0, draft.items.length).every(Boolean)

  return (
    <div className={`persp-desk persp-editor ${viewMode === 'split' ? 'is-split' : ''}`} data-i18n-skip>
      <div className="persp-editor-bar">
        <button type="button" className="persp-back-btn" onClick={() => void flushThen(onClose)} disabled={flushing} title={dirty ? (en ? 'Saves pending edits before leaving' : '离开前会先保存未保存的修改') : undefined}>
          {flushing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ArrowLeft className="h-4 w-4" aria-hidden="true" />}
          {en ? 'All Future Outlook' : '全部未来展望'}
        </button>
        <div className="persp-editor-bar-title">
          <strong>{resolvedKind === 'daily' ? (en ? 'Daily Five' : '每日科研五条') : (en ? 'Essay' : '普通文章')}</strong>
          {statusBadge}
          <span className={`persp-save-state is-${saveState}`} role="status" aria-live="polite">
            {saveState === 'saving' && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            {saveState === 'saved' && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
            {saveState === 'error' && <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />}
            {saveLabel}
          </span>
        </div>
        <div className="persp-editor-bar-actions">
          <div className="persp-view-switch" role="group" aria-label={en ? 'Editor view' : '编辑视图'}>
            <button type="button" className={viewMode === 'edit' ? 'is-active' : ''} aria-pressed={viewMode === 'edit'} onClick={() => setViewMode('edit')} title={en ? 'Write and edit' : '编辑'}>
              <PenLine className="h-4 w-4" aria-hidden="true" /><span>{en ? 'Edit' : '编辑'}</span>
            </button>
            <button type="button" className={`persp-view-split ${viewMode === 'split' ? 'is-active' : ''}`} aria-pressed={viewMode === 'split'} onClick={() => setViewMode('split')} title={en ? 'Edit with live preview' : '编辑并实时预览'}>
              <Columns2 className="h-4 w-4" aria-hidden="true" /><span>{en ? 'Split' : '并排'}</span>
            </button>
            <button type="button" className={viewMode === 'preview' ? 'is-active' : ''} aria-pressed={viewMode === 'preview'} onClick={() => setViewMode('preview')} title={en ? 'Full preview (Ctrl/⌘+Shift+P)' : '完整预览（Ctrl/⌘+Shift+P）'}>
              <Eye className="h-4 w-4" aria-hidden="true" /><span>{en ? 'Preview' : '预览'}</span>
            </button>
          </div>
          <button type="button" className="persp-save-btn" onClick={() => void manualSave()} disabled={busy || saveState === 'saving' || !dirty} title={en ? 'Save draft (Ctrl/⌘+S)' : '保存草稿（Ctrl/⌘+S）'}>
            <Save className="h-4 w-4" aria-hidden="true" />{en ? 'Save draft' : '保存草稿'}
          </button>
        </div>
      </div>

      {conflict && (
        <div className="persp-conflict" role="alert">
          <div>
            <strong><AlertTriangle className="h-4 w-4" aria-hidden="true" />{conflict.kind === 'date' ? (en ? 'This date is already taken' : '这个日期已有期次') : (en ? 'This item changed elsewhere' : '这条内容已被其他管理员更新')}</strong>
            <p>{conflict.kind === 'date'
              ? (conflict.published ? (en ? 'An issue is already published on that date. Open it, or change the date to continue here.' : '该日期已有已发布期次。可以打开已有期次，或换一个日期继续编辑。') : (en ? 'A draft already exists on that date. Open it, or change the date to continue here.' : '该日期已有草稿。可以打开已有草稿，或换一个日期继续编辑。'))
              : (en ? 'Your local text is still here. Reload the latest saved version, or save your text as a new draft.' : '你当前输入的内容仍保留在页面上。可以重新载入最新版本，或把当前内容另存为新草稿。')}</p>
          </div>
          <div className="persp-conflict-actions">
            {conflict.kind === 'date' && (
              <>
                <button type="button" className="act-solid" onClick={() => void navigate({ search: { edit: conflict.existingId, kind: resolvedKind } })}>{en ? 'Open existing' : '打开已有期次'}</button>
                <button type="button" onClick={() => { setConflict(null); setSaveState('dirty') }}>{en ? 'Change date and continue' : '换日期继续编辑'}</button>
              </>
            )}
            {conflict.kind === 'changed' && (
              <>
                <button type="button" className="act-solid" onClick={() => void reloadLatest()} disabled={busy}>{en ? 'Reload latest version' : '重新载入最新版本'}</button>
                <button type="button" onClick={() => void saveAsNewDraft()} disabled={busy}>{en ? 'Save my text as a new draft' : '另存为新草稿'}</button>
              </>
            )}
          </div>
          {conflict.kind === 'changed' && resolvedKind === 'daily' && (
            <p className="persp-conflict-note">{en ? 'Daily issues are unique per date, so saving as a new draft creates an ordinary essay draft containing this daily text.' : '每日科研五条按日期唯一，另存时会生成一篇包含当前五条内容的普通文章草稿。'}</p>
          )}
        </div>
      )}

      {actionError && <div className="persp-action-error" role="alert"><AlertTriangle className="h-4 w-4" aria-hidden="true" />{actionError}</div>}
      {saveError ? <div className="persp-action-error" role="alert"><AlertTriangle className="h-4 w-4" aria-hidden="true" />{perspectiveProblem(saveError, en)}</div> : null}
      {saveError ? <button type="button" className="persp-retry-btn" onClick={() => void manualSave()} disabled={busy || saveState === 'saving'}><RefreshCw className="h-4 w-4" aria-hidden="true" />{en ? 'Retry saving' : '重试保存'}</button> : null}

      {preview ? (
        <div className="persp-preview-wrap">
          <p className="persp-preview-note">{en ? 'Preview only — the public page updates after you publish. Use Edit or press Ctrl/⌘+Shift+P to return.' : '这里只是预览，公开页面会在点击发布后更新。点「编辑」或按 Ctrl/⌘+Shift+P 返回。'}</p>
          {previewNode}
        </div>
      ) : (
        <div className="persp-editor-grid">
          <main className={`persp-editor-main ${viewMode === 'split' ? 'has-split' : ''}`}>
            <div className="persp-editor-workspace">
              <div className="persp-editor-fields">
                {resolvedKind === 'daily' ? (
                  <>
                    <div className="persp-form-grid persp-form-top">
                      <div className="persp-field">
                        <label htmlFor="persp-issue-date">{en ? 'Issue date (Asia/Shanghai)' : '期次日期（北京时间）'}</label>
                        <div className="persp-date-row">
                          <input
                            id="persp-issue-date"
                            type="date"
                            value={draft.issueDate}
                            onChange={(e) => patchDraft({ issueDate: e.target.value })}
                            disabled={meta?.status === 'published'}
                            aria-describedby="persp-issue-date-hint"
                          />
                          <div className="persp-date-chips">
                            <button type="button" onClick={() => patchDraft({ issueDate: today })} disabled={meta?.status === 'published'}>{en ? 'Today' : '今天'}</button>
                            <button type="button" onClick={() => patchDraft({ issueDate: shiftIssueDate(today, -1) })} disabled={meta?.status === 'published'}>{en ? 'Yesterday' : '昨天'}</button>
                          </div>
                        </div>
                        <small id="persp-issue-date-hint">{meta?.status === 'published' ? (en ? 'Published issues are locked to their date. Withdraw first to change it.' : '已发布期次不能直接改日期，撤回后才能改。') : (en ? 'One issue per date. Changing the date saves the same draft under the new date.' : '每个日期只有一期；修改日期会把这份草稿保存到新日期。')}</small>
                      </div>
                      <div className="persp-field">
                        <label htmlFor="persp-title">{en ? 'Title (optional)' : '标题（选填）'}</label>
                        <input
                          id="persp-title"
                          value={draft.title}
                          maxLength={200}
                          placeholder={draft.issueDate ? formatIssueDate(draft.issueDate, en) : (en ? 'Daily Research Five' : '每日科研五条')}
                          onChange={(e) => patchDraft({ title: e.target.value })}
                        />
                        <small>{en ? 'Leave blank to use the date as the title.' : '留空时使用日期作为标题。'}</small>
                      </div>
                    </div>
                    <div className="persp-field">
                      <label htmlFor="persp-summary">{en ? 'Summary (optional)' : '导语（选填）'}</label>
                      <textarea id="persp-summary" rows={2} maxLength={600} value={draft.summary} onChange={(e) => patchDraft({ summary: e.target.value })} placeholder={en ? 'One or two sentences introducing today’s five items.' : '用一两句话介绍今天这五条。'} />
                      <small className="persp-count-hint">{draft.summary.length}/600</small>
                    </div>

                    <div className="persp-items-head">
                      <div>
                        <h2>{en ? `Items (${draft.items.length}/${MAX_DAILY_ITEMS})` : `五条条目（${draft.items.length}/${MAX_DAILY_ITEMS}）`}</h2>
                        <p>{en ? 'Each published item needs a title, summary and source. Drag the handle or use Alt+↑/↓ to reorder; click a card header to fold it.' : '每条被填写的条目都需要标题、摘要和来源；拖动排序手柄或按 Alt+↑/↓ 排序；点击卡片标题可折叠。'}</p>
                      </div>
                      <div className="persp-items-actions">
                        {draft.items.length > 0 && (
                          <button type="button" onClick={() => setAllCollapsed(!allCollapsed)}>
                            {allCollapsed ? (en ? 'Expand all' : '全部展开') : (en ? 'Collapse all' : '全部收起')}
                          </button>
                        )}
                        <button type="button" onClick={addItem} disabled={draft.items.length >= MAX_DAILY_ITEMS}><Plus className="h-4 w-4" aria-hidden="true" />{en ? 'Add item' : '加一条'}</button>
                      </div>
                    </div>

                    <div className="persp-items-list">
                      {draft.items.map((item, index) => (
                        <ItemEditor
                          key={index}
                          index={index}
                          item={item}
                          total={draft.items.length}
                          en={en}
                          collapsed={Boolean(collapsed[index])}
                          onToggle={() => toggleCollapse(index)}
                          onChange={(patch) => updateItem(index, patch)}
                          onMove={(direction) => moveItem(index, direction)}
                          onRemove={() => removeItem(index)}
                          dragging={dragging === index}
                          isDropTarget={dragOver === index && dragging !== null && dragging !== index}
                          onDragStart={() => setDragging(index)}
                          onDragEnd={() => { setDragging(null); setDragOver(null) }}
                          onDragOverItem={() => setDragOver(index)}
                          onDragLeaveItem={() => setDragOver((current) => current === index ? null : current)}
                          onDropItem={(from) => moveItemTo(from, index)}
                        />
                      ))}
                    </div>
                    {draft.items.length === 0 && <p className="persp-items-empty">{en ? 'Add at least one item to publish.' : '至少加回一条完整条目后才能发布。'}</p>}

                    <details className="persp-optional-body">
                      <summary>{en ? 'Add a closing note / preface (optional)' : '补充按语或长说明（选填）'}</summary>
                      <label htmlFor="persp-body" className="sr-only">{en ? 'Closing note' : '按语'}</label>
                      <textarea id="persp-body" rows={4} maxLength={MAX_ARTICLE_BODY} value={draft.body} onChange={(e) => patchDraft({ body: e.target.value })} placeholder={en ? 'Optional text shown after the five items. Blank lines separate paragraphs; ## heading and > quote are supported.' : '显示在五条之后的补充文字。空行分段，支持 ## 小标题与 > 引文。'} />
                    </details>
                  </>
                ) : (
                  <>
                    <div className="persp-field">
                      <label htmlFor="persp-title">{en ? 'Title' : '标题'}</label>
                      <input id="persp-title" value={draft.title} maxLength={200} onChange={(e) => patchDraft({ title: e.target.value })} placeholder={en ? 'Essay title' : '文章标题'} />
                    </div>
                    <div className="persp-field">
                      <label htmlFor="persp-summary">{en ? 'Summary (optional)' : '摘要（选填）'}</label>
                      <textarea id="persp-summary" rows={2} maxLength={600} value={draft.summary} onChange={(e) => patchDraft({ summary: e.target.value })} placeholder={en ? 'Short description shown on the archive and at the top of the essay.' : '显示在归档卡片和文章顶部的简短摘要。'} />
                      <small className="persp-count-hint">{draft.summary.length}/600</small>
                    </div>
                    <div className="persp-field">
                      <label htmlFor="persp-body">{en ? 'Body' : '正文'}</label>
                      <textarea id="persp-body" rows={16} maxLength={MAX_ARTICLE_BODY} value={draft.body} onChange={(e) => patchDraft({ body: e.target.value })} placeholder={en ? 'Write the essay here. Separate paragraphs with a blank line.\n\n## Heading\n> Quote' : '在这里写正文，段与段之间用空行分隔。\n\n## 小标题\n> 引文'} />
                      <small>{en ? `${draft.body.length}/${MAX_ARTICLE_BODY} chars · about ${readingStats(draft.body).minutes} min read; blank lines separate paragraphs, ## heading and > quote are supported.` : `${draft.body.length}/${MAX_ARTICLE_BODY} 字 · 约 ${readingStats(draft.body).minutes} 分钟阅读；空行分段，支持 ## 小标题与 > 引文。`}</small>
                    </div>
                  </>
                )}
              </div>

              {viewMode === 'split' && (
                <aside className="persp-live-preview" aria-label={en ? 'Live preview' : '实时预览'}>
                  <div className="persp-live-preview-head">
                    <span><Eye className="h-4 w-4" aria-hidden="true" />{en ? 'Live preview' : '实时预览'}</span>
                    <small>{en ? 'Updates as you type' : '随输入实时更新'}</small>
                  </div>
                  <div className="persp-live-preview-body" aria-live="off">{previewNode}</div>
                </aside>
              )}
            </div>
          </main>

          <aside className="persp-editor-side">
            <ReadinessCard kind={resolvedKind} draft={draft} en={en} urlWarning={urlWarning} />

            <section className="persp-side-card">
              <h3>{en ? 'Publishing' : '发布'}</h3>
              <p className="persp-side-status">
                {statusBadge}
                {meta?.publishedAt && <span>{en ? `Published ${dayText(meta.publishedAt, en)}` : `发布于 ${dayText(meta.publishedAt, en)}`}</span>}
              </p>
              {meta?.status === 'published' && dirty && (
                <p className="persp-side-warn">{en ? 'Your edits are saved as a working draft; the public page still shows the last published version until you publish again.' : '当前修改只保存在工作草稿中；公开页面仍显示上次发布的版本，重新发布后才会更新。'}</p>
              )}
              {meta?.status !== 'published' && meta?.hasPublished && (
                <p className="persp-side-note">{en ? 'A previous public version exists but is withdrawn. Publishing makes the working draft public again.' : '之前发布过的版本已撤回；重新发布后会把当前工作草稿再次公开。'}</p>
              )}
              {publicPath && meta?.status === 'published' && (
                <Link className="persp-public-link" to={resolvedKind === 'daily' ? '/perspectives/daily/$date' : '/perspectives/articles/$slug'} params={resolvedKind === 'daily' ? { date: draft.issueDate } : { slug: meta.slug }}>
                  <Eye className="h-4 w-4" aria-hidden="true" />{en ? 'View public page' : '查看公开页面'}
                </Link>
              )}
              <div className="persp-side-actions">
                <button type="button" className="act-solid" onClick={() => void handlePublish()} disabled={busy || saveState === 'saving'}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />}
                  {meta?.status === 'published' ? (en ? 'Update public page' : '更新公开版本') : (en ? 'Publish' : '发布')}
                </button>
                {meta?.status === 'published' && (
                  confirmWithdraw ? (
                    <div className="persp-withdraw-confirm" role="group" aria-label={en ? 'Confirm withdrawal' : '确认撤回'}>
                      <p>{en ? 'Withdraw from the public page? The working draft stays in the editor.' : '确认从公开页面撤回？工作草稿会保留。'}</p>
                      <button type="button" className="is-danger" onClick={() => void handleWithdraw()} disabled={busy}>{en ? 'Yes, withdraw' : '确认撤回'}</button>
                      <button type="button" onClick={() => setConfirmWithdraw(false)}>{en ? 'Keep published' : '保持发布'}</button>
                    </div>
                  ) : (
                    <button type="button" onClick={() => setConfirmWithdraw(true)} disabled={busy}><Undo2 className="h-4 w-4" aria-hidden="true" />{en ? 'Withdraw' : '撤回'}</button>
                  )
                )}
              </div>
              {resolvedKind === 'daily' && draftProblems.length > 0 && (
                <ul className="persp-publish-checklist" aria-label={en ? 'Still needed before publishing' : '发布前还需处理'}>
                  {draftProblems.map((problem) => <li key={problem}>{problem}</li>)}
                </ul>
              )}
              <p className="persp-shortcuts"><kbd>Ctrl/⌘ S</kbd> {en ? 'save' : '保存'} · <kbd>Ctrl/⌘ ⇧ P</kbd> {en ? 'preview' : '预览'}</p>
            </section>

            <section className="persp-side-card">
              <div className="persp-side-card-head">
                <h3><History className="h-4 w-4" aria-hidden="true" />{en ? 'Version history' : '版本历史'}</h3>
                <button type="button" onClick={() => setHistoryOpen((value) => !value)} aria-expanded={historyOpen}>
                  {historyOpen ? (en ? 'Hide' : '收起') : (en ? 'Show' : '查看')}
                </button>
              </div>
              {!meta?.id ? (
                <p className="persp-side-note">{en ? 'Save the draft to start its version history.' : '保存草稿后开始记录版本历史。'}</p>
              ) : historyOpen ? (
                revisions.isPending ? (
                  <LoadingSkeleton rows={3} className="py-1" />
                ) : revisions.isError ? (
                  <p role="alert">{en ? 'Could not load revisions.' : '版本历史暂时无法加载。'}<button type="button" onClick={() => void revisions.refetch()}>{en ? 'Retry' : '重试'}</button></p>
                ) : (
                  <>
                    <p className="persp-side-note">{en ? 'Restoring replaces only the working draft. The public page stays unchanged until you publish again.' : '恢复只会替换工作草稿；公开版本不变，需要重新发布才会生效。'}</p>
                    <ol className="persp-revision-list">
                      {(revisions.data?.items ?? []).length === 0 && <li className="persp-side-note">{en ? 'No saved versions yet.' : '还没有保存的版本。'}</li>}
                      {(revisions.data?.items ?? []).map((rev) => (
                        <li key={rev.id}>
                          <div className="persp-rev-main">
                            <strong>{actionLabel(rev.action, en)} <span>#{rev.revision}</span></strong>
                            <small>{rev.actor} · {new Date(rev.createdAt).toLocaleString(en ? 'en-GB' : 'zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</small>
                            <p className={`persp-rev-diff ${snapshotChanges(draft, rev.payload).length === 0 ? 'is-same' : ''}`}>{revisionDiffText(rev, draft, en)}</p>
                            <RevisionPeek rev={rev} en={en} />
                          </div>
                          <button type="button" onClick={() => void handleRestore(rev.id)} disabled={busy || restoringId !== null || (meta.revision === rev.revision && !dirty)}>
                            {restoringId === rev.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
                            {en ? 'Restore' : '恢复'}
                          </button>
                        </li>
                      ))}
                    </ol>
                  </>
                )
              ) : (
                <p className="persp-side-note">{en ? 'Open to see saved versions, what differs, and restore one into the working draft.' : '展开可查看已保存版本、与当前草稿的差异，并恢复到工作草稿。'}</p>
              )}
            </section>
          </aside>
        </div>
      )}
    </div>
  )
}

function ItemEditor({
  index,
  item,
  total,
  en,
  collapsed,
  onToggle,
  onChange,
  onMove,
  onRemove,
  dragging,
  isDropTarget,
  onDragStart,
  onDragEnd,
  onDragOverItem,
  onDragLeaveItem,
  onDropItem,
}: {
  index: number
  item: PerspectiveItem
  total: number
  en: boolean
  collapsed: boolean
  onToggle: () => void
  onChange: (patch: Partial<PerspectiveItem>) => void
  onMove: (direction: -1 | 1) => void
  onRemove: () => void
  dragging: boolean
  isDropTarget: boolean
  onDragStart: () => void
  onDragEnd: () => void
  onDragOverItem: () => void
  onDragLeaveItem: () => void
  onDropItem: (from: number) => void
}) {
  const url = (item.sourceUrl ?? '').trim()
  const urlInvalid = Boolean(url) && !isSafeHttpUrl(url)
  const prefix = `persp-item-${index}`
  const number = String(index + 1).padStart(2, '0')
  const complete = itemIsComplete(item)
  const hasContent = itemHasContent(item)
  const missing = itemMissingKeys(item).map((key) => key === 'title' ? (en ? 'title' : '标题') : key === 'summary' ? (en ? 'summary' : '摘要') : (en ? 'source' : '来源'))
  const statusText = complete
    ? (en ? 'Complete' : '已完整')
    : hasContent
      ? (en ? `Needs ${missing.join(', ')}` : `缺${missing.join('、')}`)
      : (en ? 'Empty' : '空白')
  const statusClass = complete ? 'is-complete' : hasContent ? 'is-partial' : 'is-empty'
  return (
    <fieldset
      className={`persp-item-editor ${collapsed ? 'is-collapsed' : ''} ${dragging ? 'is-dragging' : ''} ${isDropTarget ? 'is-drop-target' : ''}`}
      onKeyDown={(event) => {
        if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
          event.preventDefault()
          onMove(event.key === 'ArrowUp' ? -1 : 1)
        }
      }}
      onDragOver={(event) => {
        if (dragging) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        onDragOverItem()
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onDragLeaveItem()
      }}
      onDrop={(event) => {
        event.preventDefault()
        const raw = event.dataTransfer.getData('text/plain')
        const from = Number(raw)
        if (Number.isInteger(from) && from >= 0 && from < total && from !== index) onDropItem(from)
        else onDragEnd()
      }}
    >
      <legend className="sr-only">{en ? `Item ${index + 1}` : `第 ${index + 1} 条`}</legend>
      <div className="persp-item-head">
        <button type="button" className="persp-item-toggle" onClick={onToggle} aria-expanded={!collapsed} aria-controls={`${prefix}-fields`}>
          <span className="persp-daily-no" aria-hidden="true">{number}</span>
          <span className="persp-item-heading">
            <strong>{item.title.trim() || (en ? 'Empty item' : '空白条目')}</strong>
            <small className={`persp-item-status ${statusClass}`}>{statusText}</small>
          </span>
          <ChevronDown className={`persp-item-chevron h-4 w-4 ${collapsed ? '' : 'is-open'}`} aria-hidden="true" />
        </button>
        <div className="persp-item-tools">
          <button
            type="button"
            className="persp-drag-handle"
            draggable
            onDragStart={(event) => {
              event.dataTransfer.setData('text/plain', String(index))
              event.dataTransfer.effectAllowed = 'move'
              onDragStart()
            }}
            onDragEnd={onDragEnd}
            aria-label={en ? `Drag to reorder item ${index + 1}` : `拖动调整第 ${index + 1} 条顺序`}
            title={en ? 'Drag to reorder' : '拖动排序'}
          >
            <GripVertical className="h-4 w-4" aria-hidden="true" />
          </button>
          <button type="button" onClick={() => onMove(-1)} disabled={index === 0} aria-label={en ? `Move item ${index + 1} up (Alt+ArrowUp)` : `第 ${index + 1} 条上移（Alt+↑）`}><ArrowUp className="h-4 w-4" aria-hidden="true" /></button>
          <button type="button" onClick={() => onMove(1)} disabled={index === total - 1} aria-label={en ? `Move item ${index + 1} down (Alt+ArrowDown)` : `第 ${index + 1} 条下移（Alt+↓）`}><ArrowDown className="h-4 w-4" aria-hidden="true" /></button>
          <button type="button" className="is-danger" onClick={onRemove} aria-label={en ? `Remove item ${index + 1}` : `删除第 ${index + 1} 条`}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
        </div>
      </div>
      <div id={`${prefix}-fields`} className="persp-item-fields" hidden={collapsed}>
        <div className="persp-field">
          <label htmlFor={`${prefix}-title`}>{en ? 'Title' : '标题'} <span aria-hidden="true">*</span></label>
          <input id={`${prefix}-title`} value={item.title} maxLength={200} onChange={(e) => onChange({ title: e.target.value })} />
        </div>
        <div className="persp-field">
          <label htmlFor={`${prefix}-summary`}>{en ? 'Summary' : '摘要'} <span aria-hidden="true">*</span> <em className="persp-count">{item.summary.length}/600</em></label>
          <textarea id={`${prefix}-summary`} rows={2} maxLength={600} value={item.summary} onChange={(e) => onChange({ summary: e.target.value })} />
        </div>
        <div className="persp-form-grid">
          <div className="persp-field">
            <label htmlFor={`${prefix}-source`}>{en ? 'Source' : '来源'} <span aria-hidden="true">*</span></label>
            <input id={`${prefix}-source`} value={item.source} maxLength={200} onChange={(e) => onChange({ source: e.target.value })} placeholder={en ? 'Journal, institution or site name' : '期刊、机构或网站名称'} />
          </div>
          <div className="persp-field">
            <label htmlFor={`${prefix}-url`}>{en ? 'Source URL (optional)' : '来源链接（选填）'}</label>
            <input id={`${prefix}-url`} type="url" value={item.sourceUrl ?? ''} maxLength={500} onChange={(e) => onChange({ sourceUrl: e.target.value })} placeholder="https://…" aria-invalid={urlInvalid} aria-describedby={urlInvalid ? `${prefix}-url-error` : undefined} />
            {urlInvalid && <small id={`${prefix}-url-error`} className="persp-field-error" role="alert">{en ? 'Use a full http:// or https:// link.' : '需以 http:// 或 https:// 开头。'}</small>}
          </div>
        </div>
        <div className="persp-field">
          <label htmlFor={`${prefix}-comment`}>{en ? 'Editor’s note (optional)' : '评论（选填）'}</label>
          <textarea id={`${prefix}-comment`} rows={2} maxLength={1000} value={item.comment ?? ''} onChange={(e) => onChange({ comment: e.target.value })} placeholder={en ? 'A short comment shown under the source.' : '显示在来源下方的简短点评。'} />
        </div>
      </div>
    </fieldset>
  )
}

export type { PerspectiveSummary }
