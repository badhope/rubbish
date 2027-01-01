import { useCallback, useEffect, useRef, useState } from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CalendarDays,
  Check,
  Eye,
  History,
  Loader2,
  PenLine,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  Undo2,
} from 'lucide-react'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'
import { requireAdminGuard } from '@/lib/route-guards'
import { useAuthStore } from '@/lib/auth'
import { useLang } from '@/lib/i18n'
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
  MAX_ARTICLE_BODY,
  MAX_DAILY_ITEMS,
  normalizeItem,
  shanghaiToday,
  validIssueDate,
  type PerspectiveItem,
  type PerspectiveKind,
  type PerspectivePost,
  type PerspectiveSummary,
  type WorkingDraft,
} from '@/sec6/perspectives/types'
import { PerspectiveArticleView, PerspectiveDailyView } from '@/sec6/perspectives/views'

type DeskSearch = { edit?: string; kind?: PerspectiveKind; date?: string }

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
  const close = () => void navigate({ search: {}, replace: true })
  if (edit === 'new') {
    const resolvedKind: PerspectiveKind = kind === 'article' ? 'article' : 'daily'
    return <PerspectiveEditor key={`new:${version}:${resolvedKind}:${date ?? ''}`} kind={resolvedKind} initialDate={date} onClose={close} />
  }
  if (edit) return <ExistingPerspective key={`${version}:${edit}`} id={edit} onClose={close} />
  return <PerspectiveDeskList key={version} />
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

function PerspectiveDeskList() {
  const en = useLang() === 'en'
  const navigate = useNavigate({ from: '/studio/perspectives' })
  const [kind, setKind] = useState<PerspectiveKind>('daily')
  const [dateInput, setDateInput] = useState(() => shanghaiToday())
  const list = useStudioPerspectives(kind, true)
  const items = list.data?.items ?? []

  const startDaily = () => {
    if (!validIssueDate(dateInput)) {
      toast.error(en ? 'Pick a valid date first.' : '请先选择有效日期。')
      return
    }
    const existing = items.find((item) => item.issueDate === dateInput)
    if (existing) {
      toast.info(existing.status === 'published'
        ? (en ? 'That date already has a published issue; opened it for editing.' : '这个日期已有已发布期次，已为你打开。')
        : (en ? 'That date already has a draft; opened it to continue.' : '这个日期已有草稿，已为你打开继续编辑。'))
      void navigate({ search: { edit: existing.id } })
      return
    }
    void navigate({ search: { edit: 'new', kind: 'daily', date: dateInput } })
  }

  return (
    <div className="persp-desk" data-i18n-skip>
      <div className="persp-desk-top">
        <div>
          <p className="persp-kicker"><CalendarDays className="h-4 w-4" aria-hidden="true" /> FUTURE OUTLOOK DESK</p>
          <p className="persp-desk-lead">{en ? 'Each date has one daily issue. Essays are separate and can be added any time.' : '每个日期只有一期每日科研五条；普通展望文章不限日期，随时可写。'}</p>
        </div>
        <Link to="/perspectives" className="persp-head-link"><Eye className="h-4 w-4" aria-hidden="true" />{en ? 'Open public page' : '打开公开页'}</Link>
      </div>

      <div className="persp-desk-tabs" role="tablist" aria-label={en ? 'Future Outlook types' : '未来展望类型'}>
        <button type="button" role="tab" aria-selected={kind === 'daily'} className={kind === 'daily' ? 'is-active' : ''} onClick={() => setKind('daily')}>
          <CalendarDays className="h-4 w-4" aria-hidden="true" />{en ? 'Daily Five' : '每日科研五条'}
        </button>
        <button type="button" role="tab" aria-selected={kind === 'article'} className={kind === 'article' ? 'is-active' : ''} onClick={() => setKind('article')}>
          <PenLine className="h-4 w-4" aria-hidden="true" />{en ? 'Essays' : '普通文章'}
        </button>
      </div>

      {kind === 'daily' ? (
        <div className="persp-desk-start">
          <label htmlFor="persp-new-date">{en ? 'Issue date (Asia/Shanghai)' : '期次日期（北京时间）'}</label>
          <input id="persp-new-date" type="date" value={dateInput} onChange={(e) => setDateInput(e.target.value)} />
          <button type="button" className="act-solid" onClick={startDaily}><PenLine className="h-4 w-4" aria-hidden="true" />{en ? 'Write this day' : '写这一期'}</button>
          <span className="persp-desk-hint">{en ? 'Same date opens the existing draft or issue.' : '日期已存在时会直接打开已有草稿或已发布期次。'}</span>
        </div>
      ) : (
        <div className="persp-desk-start">
          <Link to="/studio/perspectives" search={{ edit: 'new', kind: 'article' }} className="act-solid"><Plus className="h-4 w-4" aria-hidden="true" />{en ? 'New essay' : '写普通文章'}</Link>
          <span className="persp-desk-hint">{en ? 'Essays have a title, summary and body; no date is needed.' : '普通文章只需标题、摘要和正文，不需要选择日期。'}</span>
        </div>
      )}

      {list.isPending ? (
        <LoadingSkeleton rows={4} className="py-4" />
      ) : list.isError ? (
        <div className="persp-front-empty" role="alert">
          <p>{en ? 'Could not load the Future Outlook desk.' : '未来展望列表暂时无法加载。'}</p>
          <button type="button" onClick={() => void list.refetch()}><RefreshCw className="h-4 w-4" aria-hidden="true" />{en ? 'Try again' : '重试'}</button>
        </div>
      ) : items.length === 0 ? (
        <div className="persp-front-empty">
          <div className="persp-empty-mark" aria-hidden="true">{kind === 'daily' ? <CalendarDays className="h-6 w-6" /> : <PenLine className="h-6 w-6" />}</div>
          <h3>{kind === 'daily' ? (en ? 'No daily issues yet' : '还没有每日科研五条') : (en ? 'No essays yet' : '还没有普通文章')}</h3>
          <p>{kind === 'daily' ? (en ? 'Pick a date above and write the first issue.' : '在上方选择日期，写第一期。') : (en ? 'Write the first ordinary essay.' : '写第一篇普通展望文章。')}</p>
        </div>
      ) : (
        <ul className="persp-desk-list">
          {items.map((item) => <DeskRow key={item.id} item={item} en={en} />)}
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
  return (
    <li className="persp-desk-row">
      <div className="persp-desk-row-main">
        <div className="persp-desk-row-meta">
          <span className={`persp-badge ${published ? 'persp-badge-live' : 'persp-badge-draft'}`}>{published ? (en ? 'Published' : '已发布') : (en ? 'Draft' : '草稿')}</span>
          {item.kind === 'daily' && <span>{formatIssueDate(item.issueDate, en)}</span>}
          {item.kind === 'daily' && <span>{en ? `${item.itemCount} items` : `${item.itemCount} 条`}</span>}
          <span>{en ? `Updated by ${item.by}` : `${item.by} 更新于 ${new Date(item.updatedAt).toLocaleDateString('zh-CN')}`}</span>
        </div>
        <strong className="persp-desk-row-title">{item.title || (en ? 'Untitled draft' : '未命名草稿')}</strong>
        {item.summary && <p className="persp-desk-row-dek">{item.summary}</p>}
      </div>
      <div className="persp-desk-row-actions">
        {published && <Link to={publicLink.to} params={publicLink.params} className="persp-head-link">{en ? 'View public' : '查看公开页'}</Link>}
        <Link to="/studio/perspectives" search={{ edit: item.id }} className="act-solid"><PenLine className="h-4 w-4" aria-hidden="true" />{en ? 'Edit' : '编辑'}</Link>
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
  const [preview, setPreview] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [restoringId, setRestoringId] = useState<string | null>(null)
  const [confirmWithdraw, setConfirmWithdraw] = useState(false)
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null)

  const draftRef = useRef(draft)
  const metaRef = useRef(meta)
  const savedKeyRef = useRef(savedKey)
  const lastPostRef = useRef<PerspectivePost | null>(initialPost ?? null)
  const saveChainRef = useRef<Promise<PerspectivePost | null>>(Promise.resolve(null))
  const queryClientRef = useRef(queryClient)
  const reloadPostRef = useRef(reloadPost)
  useEffect(() => { draftRef.current = draft }, [draft])
  useEffect(() => { metaRef.current = meta }, [meta])
  useEffect(() => { savedKeyRef.current = savedKey }, [savedKey])
  useEffect(() => { queryClientRef.current = queryClient }, [queryClient])
  useEffect(() => { reloadPostRef.current = reloadPost }, [reloadPost])

  const revisions = usePerspectiveRevisions(meta?.id, historyOpen && Boolean(meta?.id))
  const dirty = JSON.stringify(draft) !== savedKey
  const draftKey = JSON.stringify(draft)
  const urlWarning = resolvedKind === 'daily' && draft.items.some((item) => (item.sourceUrl ?? '').trim() && !isSafeHttpUrl(item.sourceUrl!.trim()))
  const draftProblems = resolvedKind === 'daily' ? dailyDraftProblems(draft) : []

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

  const moveItem = useCallback((index: number, direction: -1 | 1) => {
    changeDraft((prev) => {
      const target = index + direction
      if (target < 0 || target >= prev.items.length) return prev
      const items = [...prev.items]
      ;[items[index], items[target]] = [items[target], items[index]]
      return { ...prev, items }
    })
  }, [changeDraft])

  const removeItem = useCallback((index: number) => {
    changeDraft((prev) => ({ ...prev, items: prev.items.filter((_, i) => i !== index) }))
  }, [changeDraft])

  const addItem = useCallback(() => {
    changeDraft((prev) => prev.items.length >= MAX_DAILY_ITEMS ? prev : { ...prev, items: [...prev.items, emptyDailyItem()] })
  }, [changeDraft])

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

  const manualSave = async () => {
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
      void navigate({ search: { edit: created.id }, replace: true })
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

  return (
    <div className="persp-desk persp-editor" data-i18n-skip>
      <div className="persp-editor-bar">
        <button type="button" className="persp-back-btn" onClick={onClose}><ArrowLeft className="h-4 w-4" aria-hidden="true" />{en ? 'All Future Outlook' : '全部未来展望'}</button>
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
          <button type="button" className={preview ? 'is-active' : ''} onClick={() => setPreview((value) => !value)} aria-pressed={preview}>
            {preview ? <PenLine className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
            {preview ? (en ? 'Back to editing' : '回到编辑') : (en ? 'Preview' : '预览')}
          </button>
          <button type="button" onClick={() => void manualSave()} disabled={busy || saveState === 'saving' || !dirty}>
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
                <button type="button" className="act-solid" onClick={() => void navigate({ search: { edit: conflict.existingId } })}>{en ? 'Open existing' : '打开已有期次'}</button>
                <button type="button" onClick={() => setConflict(null)}>{en ? 'Change date and continue' : '换日期继续编辑'}</button>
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
          <p className="persp-preview-note">{en ? 'Preview only — the public page changes after you publish.' : '这里只是预览，公开页面会在点击发布后更新。'}</p>
          {resolvedKind === 'daily' ? (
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
          )}
        </div>
      ) : (
        <div className="persp-editor-grid">
          <main className="persp-editor-main">
            {resolvedKind === 'daily' ? (
              <>
                <div className="persp-form-grid persp-form-top">
                  <div className="persp-field">
                    <label htmlFor="persp-issue-date">{en ? 'Issue date (Asia/Shanghai)' : '期次日期（北京时间）'}</label>
                    <input
                      id="persp-issue-date"
                      type="date"
                      value={draft.issueDate}
                      onChange={(e) => patchDraft({ issueDate: e.target.value })}
                      disabled={meta?.status === 'published'}
                      aria-describedby="persp-issue-date-hint"
                    />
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
                </div>

                <div className="persp-items-head">
                  <div>
                    <h2>{en ? `Items (${draft.items.length}/${MAX_DAILY_ITEMS})` : `五条条目（${draft.items.length}/${MAX_DAILY_ITEMS}）`}</h2>
                    <p>{en ? 'Each published item needs a title, summary and source. Empty rows are ignored. Use Alt+↑/↓ or the arrow buttons to reorder.' : '每条被填写的条目都需要标题、摘要和来源；完全空白的行会在发布时忽略。可用 Alt+↑/↓ 或右侧按钮调整顺序，编号自动重排。'}</p>
                  </div>
                  <button type="button" onClick={addItem} disabled={draft.items.length >= MAX_DAILY_ITEMS}><Plus className="h-4 w-4" aria-hidden="true" />{en ? 'Add item' : '加一条'}</button>
                </div>

                <div className="persp-items-list">
                  {draft.items.map((item, index) => (
                    <ItemEditor
                      key={index}
                      index={index}
                      item={item}
                      total={draft.items.length}
                      en={en}
                      onChange={(patch) => updateItem(index, patch)}
                      onMove={(direction) => moveItem(index, direction)}
                      onRemove={() => removeItem(index)}
                    />
                  ))}
                </div>
                {draft.items.length === 0 && <p className="persp-items-empty">{en ? 'Add at least one item to publish.' : '至少加回一条完整条目后才能发布。'}</p>}

                <details className="persp-optional-body">
                  <summary>{en ? 'Add a closing note / preface (optional)' : '补充按语或长说明（选填）'}</summary>
                  <label htmlFor="persp-body" className="sr-only">{en ? 'Closing note' : '按语'}</label>
                  <textarea id="persp-body" rows={4} maxLength={MAX_ARTICLE_BODY} value={draft.body} onChange={(e) => patchDraft({ body: e.target.value })} placeholder={en ? 'Optional text shown after the five items.' : '显示在五条之后的补充文字。'} />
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
                </div>
                <div className="persp-field">
                  <label htmlFor="persp-body">{en ? 'Body' : '正文'}</label>
                  <textarea id="persp-body" rows={16} maxLength={MAX_ARTICLE_BODY} value={draft.body} onChange={(e) => patchDraft({ body: e.target.value })} placeholder={en ? 'Write the essay here. Separate paragraphs with a blank line.' : '在这里写正文，段与段之间用空行分隔。'} />
                  <small>{en ? `${draft.body.length}/${MAX_ARTICLE_BODY} characters; blank lines separate paragraphs.` : `${draft.body.length}/${MAX_ARTICLE_BODY} 字；空行分段。`}</small>
                </div>
              </>
            )}
          </main>

          <aside className="persp-editor-side">
            <section className="persp-side-card">
              <h3>{en ? 'Publishing' : '发布'}</h3>
              <p className="persp-side-status">
                {statusBadge}
                {meta?.publishedAt && <span>{en ? `Published ${new Date(meta.publishedAt).toLocaleDateString('en-GB')}` : `发布于 ${new Date(meta.publishedAt).toLocaleDateString('zh-CN')}`}</span>}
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
                          <div>
                            <strong>{actionLabel(rev.action, en)} <span>#{rev.revision}</span></strong>
                            <small>{rev.actor} · {new Date(rev.createdAt).toLocaleString(en ? 'en-GB' : 'zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</small>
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
                <p className="persp-side-note">{en ? 'Open to see saved versions and restore one into the working draft.' : '展开可查看已保存版本，并恢复到工作草稿。'}</p>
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
  onChange,
  onMove,
  onRemove,
}: {
  index: number
  item: PerspectiveItem
  total: number
  en: boolean
  onChange: (patch: Partial<PerspectiveItem>) => void
  onMove: (direction: -1 | 1) => void
  onRemove: () => void
}) {
  const url = (item.sourceUrl ?? '').trim()
  const urlInvalid = Boolean(url) && !isSafeHttpUrl(url)
  const prefix = `persp-item-${index}`
  const number = String(index + 1).padStart(2, '0')
  return (
    <fieldset
      className="persp-item-editor"
      onKeyDown={(event) => {
        if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
          event.preventDefault()
          onMove(event.key === 'ArrowUp' ? -1 : 1)
        }
      }}
    >
      <legend><span className="persp-daily-no" aria-hidden="true">{number}</span>{en ? `Item ${index + 1}` : `第 ${index + 1} 条`}</legend>
      <div className="persp-item-tools">
        <button type="button" onClick={() => onMove(-1)} disabled={index === 0} aria-label={en ? `Move item ${index + 1} up (Alt+ArrowUp)` : `第 ${index + 1} 条上移（Alt+↑）`}><ArrowUp className="h-4 w-4" aria-hidden="true" /></button>
        <button type="button" onClick={() => onMove(1)} disabled={index === total - 1} aria-label={en ? `Move item ${index + 1} down (Alt+ArrowDown)` : `第 ${index + 1} 条下移（Alt+↓）`}><ArrowDown className="h-4 w-4" aria-hidden="true" /></button>
        <button type="button" className="is-danger" onClick={onRemove} aria-label={en ? `Remove item ${index + 1}` : `删除第 ${index + 1} 条`}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
      </div>
      <div className="persp-item-fields">
        <div className="persp-field">
          <label htmlFor={`${prefix}-title`}>{en ? 'Title' : '标题'} <span aria-hidden="true">*</span></label>
          <input id={`${prefix}-title`} value={item.title} maxLength={200} onChange={(e) => onChange({ title: e.target.value })} />
        </div>
        <div className="persp-field">
          <label htmlFor={`${prefix}-summary`}>{en ? 'Summary' : '摘要'} <span aria-hidden="true">*</span></label>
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
