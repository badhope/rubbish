import { resourceQuery } from '@/hooks/api/resource-query'
import { useXpBubble } from '@/components/growth/xp-bubble'
import { FeaturedMedals } from '@/components/growth/medal'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useLang, translateText } from '@/lib/i18n'
import { displayAuthors, recordNumber, authorSentence } from '@/lib/evidence'
import { ReadingBack } from '@/components/catalog/reading-back'
import { ReadingSheet } from '@/components/catalog/reading-sheet'
import { ReadingPrefsControls } from '@/components/common/manuscript-reading-prefs'
import { PalettePicker } from '@/components/palette-picker'
import { ResumeTicket, SavePlaceButton } from '@/components/catalog/resume-ticket'
import { ParagraphLocators } from '@/components/catalog/paragraph-locators'
import { PaperMargins } from '@/components/margins/paper-margins'
import { createFileRoute, Link, useLocation, useNavigate } from '@tanstack/react-router'
import { ArrowUp, ChevronDown, FilePenLine, Gavel, Pencil, Trash2 } from 'lucide-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import axios from 'axios'
import { toast } from 'sonner'
import { validationError } from '@/lib/notify'
import { useAuth } from '@/hooks/use-auth'
import { isEditorRole } from '@/lib/editor-roles'
import { useIsMobile } from '@/hooks/use-is-mobile'
import { useMediaQuery } from '@/hooks/use-media-query'
import {
  useClaimStatus,
  useDeleteResource,
  useMyLibraryItemIds,
  usePutAuthors,
  useRecordView,
  useResource,
  usePublicReviews,
  useUpdateResource,
} from '@/hooks/api/use-modules'
import { api } from '@/lib/api'
import { trackProductEventOnce } from '@/lib/product-events'
import { downloadCatalogArtifactWithFeedback } from '@/lib/catalog-download'
import type {
  AuthorDetail,
  AuthorEditInput,
  ResourceHistory,
  ResourceResponse,
  ResourceUpdate,
} from '@/lib/types'
import { normalizeAbstract } from '@/lib/abstract'
import { AuthorEditor } from '@/components/common/author-editor'
import { extractError, formatDateTime, parseListField, sanitizeAuthors } from '@/lib/utils'
import { formatSiteCitation } from '@/lib/citation'
import { safeHref } from '@/lib/url-safety'
import {
  contentTrackKind,
  displayTypeLabel,
  issueLabel,
  languageLabel,
  statusLabel,
  type ContentKind,
} from '@/lib/resource-labels'
import { ManuscriptView, TOC_OPEN_EVENT, type TocEntry } from '@/components/common/manuscript-view'
import PdfImagePreview from '@/components/pdf-image-preview'
import { ArticleEngagement } from '@/components/catalog/article-engagement'
import { PublicReviewCard } from '@/components/catalog/public-review'
import { RelatedReading } from '@/components/catalog/related-reading'
import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { AddToListDialog } from '@/components/common/add-to-list-dialog'
import { AppealDialog } from '@/components/catalog/appeal-dialog'
import { ClaimDialog } from '@/components/catalog/claim-dialog'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FunArticle } from '@/components/catalog/fun-article'
import { Masthead } from '@/components/layout/masthead'
import { coverThemeVars } from '@/lib/cover-theme'
import { PaperBoard, usePaperLayers, useReadingPlace } from '@/components/layers/paper-board'
import { RingMark } from '@/components/layers/paper-ring'
import { titlePhrases } from '@/lib/title'
import { jumpTo } from '@/lib/reading-jump'
import { arrival, usePinnedEdge } from '@/lib/arrival'
import { MetaItem } from '@/components/common/meta-item'
import { ShareDialog } from '@/components/common/share-dialog'
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/common/state'

// 详情页向访客开放（后端 GET /catalog/{id} 本就是公开接口）。
// v5：点开即正文——标题/作者/标签后直接渲染 Markdown 正文，不再跳 /reader。
export const Route = createFileRoute('/catalog/$resourceId')({
  // ?passage=<topicId>：页边讨论的“在原文里读这一段”落到那句话上。其它参数（如 lang）原样保留。
  validateSearch: (search: Record<string, unknown>): { passage?: number; quote?: string; [key: string]: unknown } => {
    const passage = Number(search.passage)
    const quote = typeof search.quote === 'string' ? search.quote.slice(0, 600) : undefined
    return {
      ...search,
      passage: Number.isInteger(passage) && passage > 0 ? passage : undefined,
      quote: quote && quote.trim().length >= 2 ? quote : undefined,
    }
  },
  // Parent beforeLoad has resolved the session and the reading gate. Start
  // metadata now, in parallel with downloading the reader, never on hover.
  beforeLoad: ({ params, context, preload }) => {
    const id = Number(params.resourceId)
    if (!preload && Number.isSafeInteger(id) && id > 0) {
      void context.queryClient.prefetchQuery(resourceQuery(id))
    }
  },
  remountDeps: ({ params }) => params.resourceId,
  component: CatalogDetailPage,
})

interface DiscussionPreviewTopic {
  id: number
  title: string
  board_name?: string | null
  reply_count: number
  last_reply_at?: string | null
  author?: { display_name?: string | null; username: string } | null
  anonymous?: boolean
}

function CatalogDetailPage() {
  const { resourceId } = Route.useParams()
  const id = Number(resourceId)
  const en = useLang() === 'en'
  const routeSearch = Route.useSearch()
  const queryClient = useQueryClient()
  const [sheet, setSheet] = useState<string | null>(null)
  const [article, setArticle] = useState<HTMLElement | null>(null)
  const [marginWrapper, setMarginWrapper] = useState<HTMLDivElement | null>(null)
  const [marginCount, setMarginCount] = useState(0)
  // 先确认正文本身能不能打开，再决定要不要发可选请求。
  // 文章被删除或旧链接失效时，history / claim-status 的 404 不该再触发
  // 全局诊断弹窗：页面只报一次「这篇内容不在了」就够了。
  const resourceQ = useResource(id)
  const { data, isLoading, isError, refetch } = resourceQ
  const resourceReady = !isLoading && !isError && Boolean(data)
  const locatorToken = typeof routeSearch.p === 'string' ? routeSearch.p : new URLSearchParams(window.location.search).get('p')
  useLayoutEffect(() => {
    // A step back or forward returns to the place the reader left; only a link starts at the top.
    if (!resourceReady || data?.content_track === 'essay' || locatorToken || arrival() === 'history') return
    document.getElementById('article')?.closest('main')?.scrollTo({ top: 0, behavior: 'instant' })
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [resourceReady, id, locatorToken, data?.content_track])
  const forumQ = useQuery({
    queryKey: ['forum', 'paper-discussion', id],
    queryFn: async () =>
      (await api.get('/forum/topics', { params: { paper_id: id, page_size: 3, sort: 'latest' } })).data,
    enabled: resourceReady,
  })
  const discussCount: number = forumQ.data?.meta?.total ?? 0
  const discussTopics: DiscussionPreviewTopic[] = forumQ.data?.data ?? []
  const { isAdmin, isAuthenticated, user } = useAuth()
  const historyQ = useQuery<ResourceHistory>({
    queryKey: ['catalog', 'history', id],
    queryFn: async () => (await api.get(`/catalog/${id}/history`)).data,
    enabled: resourceReady,
  })
  const canShowReviews = data?.content_track !== 'essay' && data?.publication_status === 'published' && !historyQ.data?.retracted
  const reviewsQ = usePublicReviews(id, canShowReviews)
  const claimStatus = useClaimStatus(
    Number.isFinite(id) && id > 0 ? id : null,
    isAuthenticated && resourceReady,
  )
  const navigate = useNavigate()
  const location = useLocation()
  // 收藏关系以服务端为准：当前用户任一合集收录了这篇，按钮才显示已收藏。
  const savedQ = useMyLibraryItemIds(isAuthenticated)
  const saved = savedQ.data?.has(id) ?? false

  const recordView = useRecordView()
  const showXp = useXpBubble()
  const updateMut = useUpdateResource()
  const putAuthorsMut = usePutAuthors()
  const deleteMut = useDeleteResource()
  const isMobile = useIsMobile()
  const wide = useMediaQuery('(min-width: 1280px)')
  // The bars that stay on screen set where a paragraph link or a heading stops (scroll-margin).
  usePinnedEdge(resourceReady, isMobile, wide, article)

  const viewRecordedRef = useRef<number | null>(null)
  const recordViewRef = useRef(recordView)
  useEffect(() => {
    if (!isAuthenticated || !resourceReady || viewRecordedRef.current === id) return
    viewRecordedRef.current = id
    void recordViewRef.current.mutateAsync(id).then(result => {
      if (viewRecordedRef.current === id && result?.xp_awarded) showXp('read', result.xp_awarded)
    }).catch(() => {})
  }, [id, isAuthenticated, resourceReady, showXp])

  // 读到文末才算完读：观察正文末尾的标记，不按滚动百分比猜。
  // 同一会话同一作品只发一次匿名事件，不记录读者身份。
  useEffect(() => {
    // Neither a placeholder nor a failed manuscript is a completed read.
    if (!resourceReady || !data || (data.content_track !== 'essay' && !article)) return
    const node = document.querySelector('[data-article-end]')
    if (!node) return
    let sent = false
    const observer = new IntersectionObserver(
      (entries) => {
        if (sent || !entries.some((entry) => entry.isIntersecting)) return
        sent = true
        observer.disconnect()
        trackProductEventOnce('read_complete', `work:${id}`, {
          path: `/catalog/${id}`,
          resourceId: id,
        })
      },
      { threshold: 0 },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [article, data, id, resourceReady])

  const [editOpen, setEditOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)

  // 管理端作者保存：元数据与正文分开提交；先改正文，再改署名，失败整体提示。
  const saveResourceEdit = async (body: ResourceUpdate, authors: AuthorEditInput[]) => {
    await updateMut.mutateAsync({ id, body })
    try {
      await putAuthorsMut.mutateAsync({ path: 'resource', id, authors })
    } catch (err) {
      throw new Error(`正文已保存，但作者信息未保存：${extractError(err, '作者编辑失败')}`, {
        cause: err,
      })
    }
  }
  const [eventOpen, setEventOpen] = useState(false)
  const [listOpen, setListOpen] = useState(false)

  // 游客点收藏：引导登录并带回当前深链；登录后再打开合集选择。
  const handleSave = () => {
    if (!isAuthenticated) {
      void navigate({ to: '/login', search: { redirect: location.pathname } })
      return
    }
    setListOpen(true)
  }
  const [claimOpen, setClaimOpen] = useState(false)
  const [appealOpen, setAppealOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [pdfPreviewOpen, setPdfPreviewOpen] = useState(false)

  // ManuscriptView 把 TOC 上提到这里，供右侧 sticky 侧栏渲染。
  const [toc, setToc] = useState<TocEntry[]>([])
  // 层板结构只依赖地址里的作品 id，和作品元数据并行取；等元数据回来再取会让
  // 页头先以单列排一遍、结构到齐后右侧 exploded 才出现，标题换行把整页再顶下去。
  const { structure, ready: layersReady } = usePaperLayers(id > 0 ? id : 0)
  const place = useReadingPlace(toc, structure)
  const [progress, setProgress] = useState(0)
  const [showTop, setShowTop] = useState(false)
  // 正文加载失败（409 needs_docx / 404 无正文）时由 ManuscriptView 回调上来。
  const [manuscriptError, setManuscriptError] = useState<unknown>(null)

  useEffect(() => {
    // Phones scroll the main element instead of the window.
    const onScroll = () => {
      const inner = document.querySelector<HTMLElement>('main[data-scroll-restoration-id]')
      const [top, max] = inner ? [inner.scrollTop, inner.scrollHeight - inner.clientHeight]
        : [window.scrollY, document.documentElement.scrollHeight - window.innerHeight]
      setProgress(max > 0 ? Math.min(100, (top / max) * 100) : 0)
      setShowTop(top > 640)
    }
    onScroll()
    document.addEventListener('scroll', onScroll, { capture: true, passive: true })
    return () => document.removeEventListener('scroll', onScroll, { capture: true })
  }, [])

  // 页头通过 portal 渲染到顶部 slot，不在本页的 DOM 子树里：主题变量必须挂在
  // 根元素上，桌面壳与移动壳才能同时读到。只在详情页期间打这个类名，离开即清。
  useEffect(() => {
    if (!data) return
    const root = document.documentElement
    const vars = coverThemeVars(data.cover_image)
    Object.entries(vars).forEach(([key, value]) => root.style.setProperty(key, value))
    root.classList.add('article-theme')
    return () => {
      Object.entries(vars).forEach(([key]) => root.style.removeProperty(key))
      root.classList.remove('article-theme')
    }
  }, [data])

  if (isLoading) return <><Masthead className="paper-board"><div className="paper-board-wait" /></Masthead><LoadingSkeleton rows={6} /></>
  if (isError || !data) {
    const status = axios.isAxiosError(resourceQ.error)
      ? resourceQ.error.response?.status
      : undefined
    if (status === 404 || !Number.isFinite(id) || id <= 0) {
      return (
        <EmptyState
          kind="missing"
          title="这篇内容不在了"
          description="它可能已被作者删除，或者旧链接少了一截。内容库还在，换一篇接着读。"
          action={
            <Button asChild>
              <Link to="/catalog">回内容库</Link>
            </Button>
          }
        />
      )
    }
    return (
      <ErrorState
        message="这篇内容暂时打不开"
        onRetry={() => refetch()}
      />
    )
  }

  const onDelete = async () => {
    try {
      await deleteMut.mutateAsync(id)
      toast.success('已删除')
      void navigate({
        to: '/catalog',
        search: data?.content_track === 'essay' ? { track: 'essay' } : { track: 'paper' },
      })
    } catch {
      toast.error('删除失败')
    }
  }

  const kind: ContentKind = contentTrackKind(data.content_category, data.content_track)
  // 以 content_track 为唯一判据：essay=自由创作，paper=研究档案。
  const isEssayTrack = data.content_track === 'essay'
  const isPaperTrack = data.content_track === 'paper'
  const cleanAuthors = displayAuthors(sanitizeAuthors(data.authors))
  const isStaff = isEditorRole(isAdmin, user?.roles)
  // 作者、编辑部、管理员在文章正文上方常驻管理入口：点进来就能直接改，
  // 不用去“更多”里翻，也不用先记住后台地址（手机端同样直接可见）。
  const articleManageBar = (data.revision_submission_id || data.staff_edit_submission_id || isStaff) ? (
    <div
      data-testid="article-manage-bar"
      className="article-manage-bar mx-4 my-3 flex flex-wrap items-center gap-2 rounded-lg border border-primary/25 bg-primary/[0.04] p-2 text-sm sm:mx-0"
    >
      {data.revision_submission_id ? (
        <Button size="sm" asChild>
          <Link to="/submissions/revise" search={{ id: data.revision_submission_id }}>
            <FilePenLine className="h-4 w-4" />
            {en ? 'Revise published article' : '修订已发表'}
          </Link>
        </Button>
      ) : null}
      {data.staff_edit_submission_id ? (
        <Button size="sm" asChild>
          <Link to="/submissions/revise" search={{ id: data.staff_edit_submission_id }}>
            <FilePenLine className="h-4 w-4" />
            {en ? 'Edit article' : '编辑文章'}
          </Link>
        </Button>
      ) : null}
      {isAdmin ? (
        <>
          <Button size="sm" variant="outline" onClick={() => setEditOpen(true)}>
            <Pencil className="h-4 w-4" />
            {en ? 'Edit record' : '更新记录'}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setEventOpen(true)}>
            <Gavel className="h-4 w-4" />
            {en ? 'Correct / retract' : '更正 / 撤回'}
          </Button>
          {data.publication_status === 'draft' ? (
            <Button
              size="sm"
              variant="outline"
              disabled={updateMut.isPending}
              onClick={() => updateMut.mutate({ id, body: { publication_status: 'published' } })}
            >
              {en ? 'Publish' : '公开'}
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            className="text-destructive hover:text-destructive"
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 className="h-4 w-4" />
            {en ? 'Delete' : '删除资源'}
          </Button>
        </>
      ) : null}
    </div>
  ) : null
  // 自由创作走独立版式，不渲染研究档案的概要、目录与侧栏。
  if (isEssayTrack) {
    return (
      <>
        <FunArticle
          data={data}
          progress={progress}
          isAdmin={isAdmin}
          saved={saved}
          onEdit={() => setEditOpen(true)}
          onDelete={() => setDeleteOpen(true)}
          onSave={handleSave}
          revisionSubmissionId={data.revision_submission_id}
          manageBar={articleManageBar}
        />
        {editOpen && (
          <EditDialog
            open={editOpen}
            onOpenChange={setEditOpen}
            initial={data}
            onSubmit={async (body, authors) => {
              try {
                await saveResourceEdit(body, authors)
                toast.success('已更新')
                setEditOpen(false)
              } catch (err) {
                toast.error(extractError(err, '更新失败'))
              }
            }}
          />
        )}
        {isAuthenticated && (
          <AddToListDialog resourceId={id} open={listOpen} onOpenChange={setListOpen} />
        )}
        <ConfirmDialog
          open={deleteOpen}
          title="删除资源"
          description="确认删除该资源？此操作不可撤销。"
          confirmText="删除"
          destructive
          onOpenChange={setDeleteOpen}
          onConfirm={onDelete}
        />
      </>
    )
  }

  const records = [
    { key: 'declarations', label: en ? 'Author declarations' : '作者声明', show: [data.license, data.author_contributions, data.funding, data.coi_statement, data.data_availability].some((value) => value?.trim()), content: <DeclarationsCard data={data} /> },
    { key: 'history', label: en ? 'Versions and public record' : '版本与公开记录', show: Boolean(historyQ.data?.events.length || historyQ.data?.versions.length), content: historyQ.data && <PublicHistoryCard history={historyQ.data} /> },
    { key: 'reviews', label: en ? 'Review record' : '评审记录', show: canShowReviews && Boolean(reviewsQ.data?.reports.length || reviewsQ.data?.author_response), content: <PublicReviewCard resourceId={id} enabled={canShowReviews} /> },
  ].filter((item) => item.show)
  const recordLinks = records.map((item) => <button key={item.key} onClick={() => setSheet(item.key)}>{item.label}</button>)
  const sheetTitle = records.find((item) => item.key === sheet)?.label ?? (sheet === 'reference' ? (en ? 'Site reference' : '站内标注') : sheet === 'reading' ? (en ? 'Reading settings' : '阅读设置') : (en ? 'More' : '更多'))
  const reference = formatSiteCitation({ ...data, authors: cleanAuthors })
  const saveLabel = isAuthenticated ? (saved ? (en ? 'Saved' : '已收藏') : (en ? 'Save' : '收藏')) : (en ? 'Sign in to save' : '登录后收藏')
  const openToc = () => window.dispatchEvent(new Event(TOC_OPEN_EVENT))
  const openMargins = () => {
    document.getElementById('margins')?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start',
    })
  }
  // 零讨论时点进去直接弹出写帖表单；已有讨论时只落到板块列表，不打断浏览。
  const discussionLink = <Link to="/forum" search={{ board: 'discussion', paperId: id, paperTitle: data.title, prompt: data.discussion_prompt || undefined, compose: discussCount === 0 ? 1 : undefined }}>
    {discussCount > 0
      ? en ? `Discuss ${discussCount}` : `讨论 ${discussCount}`
      : en ? 'Start a discussion' : '开个讨论'}
  </Link>
  const researchLinks = canShowReviews && data.type === 'paper' && !isEssayTrack && (
    <>
      <Link to="/inquiry" search={{ resource: id }}>{en ? 'Check or raise concerns' : '查看或提出质疑'}</Link>
      <Link to="/toolbox/academic" search={{ paper: id }}>{en ? 'Ask the research assistant' : '问学术助手'}</Link>
    </>
  )
  const mobileSlot = isMobile && document.getElementById('mobile-reader-slot')
  return (
    <div className="locator-paper">
      {/* 顶栏阅读进度：读者随时知道还剩多少，不占正文空间 */}
      <div className="fixed left-0 top-0 z-50 h-[2px] w-full bg-transparent"
        role="progressbar" aria-label={en ? 'Reading progress' : '阅读进度'}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}>
        <div
          className="reading-progress h-full transition-[width] duration-150"
          style={{ width: `${progress}%` }}
        />
      </div>
      {mobileSlot && createPortal(<ReadingBack id={id} origin={routeSearch.from} />, mobileSlot)}
      <PaperBoard structure={structure} ready={layersReady} headings={toc} lit={place.lit} progress={progress}
        back={<div className="paper-back-desktop"><ReadingBack id={id} origin={routeSearch.from} /></div>}>
        <header className="paper-heading">
          <span className="paper-record-number locator-id">{recordNumber(id)}</span>
          <h1 data-i18n-skip data-long={data.title.length > 34 || undefined}>{titlePhrases(data.title).map((part, i) => <span key={i}>{part}</span>)}</h1>
          <AuthorRow medals={data.author_medals} detail={data.authors_detail ?? null} fallbackNames={cleanAuthors} />
          <p className="paper-meta" data-i18n-skip>{[data.site_id, translateText(displayTypeLabel(data.type, data.content_category, data.content_track, data.track), en ? 'en' : 'zh'), translateText(data.discipline ?? '', en ? 'en' : 'zh'), data.year, data.publication_status !== 'published' && statusLabel(data.publication_status), data.author_revised_at && (en ? `revised ${formatDateTime(data.author_revised_at)}` : `作者修订于 ${formatDateTime(data.author_revised_at)}`)].filter(Boolean).join(' · ')}</p>
        </header>
      </PaperBoard>
      <div className="tool paper-tools">
        <div className="paper-desktop-actions">
          <button className="paper-tool-primary" onClick={handleSave}>{saveLabel}</button>
          {discussionLink}
          <button onClick={openMargins}>页边{marginCount > 0 ? ` ${marginCount}` : ''}</button>
          {/* 高频工具留在一级条：收藏、讨论、页边、Aa 阅读设置；其余都收进「更多」的分组折叠里。 */}
          <button onClick={() => setSheet('reading')}>Aa {en ? 'Reading' : '阅读'}</button>
          <button onClick={() => setSheet('more')}>{en ? 'More' : '更多'}</button>
        </div>
        <div className="paper-tablet-links">
          {toc.length > 2 && <button onClick={openToc}>{en ? 'Contents' : '目录'}</button>}{recordLinks}
        </div>
      </div>
      <div className="paper-layout">
        <div className="paper-column" id="article">
          {historyQ.data?.retracted && <p role="status" className="paper-withdrawn">{en ? 'Withdrawn. See the public record for the date and reason.' : '已撤回。撤回原因和时间见版本与公开记录。'}</p>}
          {articleManageBar}


          <ResumeTicket
            resourceId={id}
            progress={progress}
            ready={Boolean(article) && !manuscriptError}
            article={article}
            auto={Boolean(routeSearch.resume)}
            explicitTarget={Boolean(locatorToken || routeSearch.passage || (typeof window !== 'undefined' && window.location.hash))}
          />

          {/* 概要卡：研究档案=概要，科普=导语，自由创作不渲染 */}
          {!isEssayTrack && (kind === 'paper' || kind === 'sci_pop') && authorSentence(data.abstract) ? (
            <AbstractCard
              text={data.abstract}
              collapsible
              label={kind === 'sci_pop' ? '导语' : '概要'}
            />
          ) : null}

          {/* 正文：ManuscriptView 内联渲染，window 原生滚动 */}
          {manuscriptError ? (
            <section className="paper-unavailable" role="status"><p>{en ? "The manuscript can't be loaded right now. The summary, site reference and discussion still work." : '正文暂时读不到。概要、站内标注和讨论仍然可用。'}</p>
              <button onClick={() => {
                queryClient.removeQueries({ queryKey: ['catalog', 'manuscript', id], exact: true })
                setManuscriptError(null)
              }}>{en ? 'Try again' : '重新加载'}</button>
              {data.has_file && <button onClick={() => setPdfPreviewOpen(true)}>{en ? 'Open PDF preview' : '看 PDF 版式'}</button>}</section>
          ) : (
            <div ref={setMarginWrapper} className="relative">
              <ManuscriptView
                resourceId={id}
                initialPercent={0}
                onProgress={setProgress}
                onArticleElement={setArticle}
                useWindowScroll
                hideTocNav
                onTocReady={setToc}
                onFatalError={setManuscriptError}
                contentCategory={data.content_category}
                contentTrack={data.content_track}
                title={data.title}
                abstract={data.abstract}
              />
              {article && !manuscriptError ? (
                <PaperMargins
                  resourceId={id}
                  title={data.title}
                  article={article}
                  wrapper={marginWrapper}
                  canWrite={isAuthenticated}
                  isAuthenticated={isAuthenticated}
                  loginRedirect={location.pathname}
                  deepTopic={Number(routeSearch.passage) || 0}
                  deepQuote={routeSearch.quote}
                  onCountChange={setMarginCount}
                />
              ) : null}
            </div>
          )}

          {article && isPaperTrack && <ParagraphLocators key={locatorToken ?? ''} article={article} id={id} token={locatorToken} />}
          {data.editor_note && <p className="mt-5" data-i18n-skip>{data.editor_note}</p>}
          {/* 社区内容声明：正文由作者发布，站点不做学术背书。 */}
          <p className="mt-8 border-t pt-4 text-xs leading-6 text-muted-foreground">
            本文由社区成员发布，观点、数据与出处由作者负责。
            科情六处不做学术评价，也不出具职称、学分、学历或公开证明。
          </p>

          {discussTopics.length > 0 ? (
            <section className="paper-discussion" aria-label={en ? 'Recent discussion' : '最近讨论'}>
              <div className="paper-discussion-head">
                <h2>{en ? 'Recent discussion' : '最近讨论'}</h2>
                <Link to="/forum" search={{ board: 'discussion', paperId: id, paperTitle: data.title }}>
                  {en ? `All ${discussCount}` : `全部 ${discussCount} 条`} →
                </Link>
              </div>
              <div className="paper-discussion-list">
                {discussTopics.map((topic) => {
                  const authorName = topic.anonymous
                    ? '匿名读者'
                    : topic.author?.display_name || topic.author?.username
                  return (
                    <Link
                      key={topic.id}
                      to="/forum/$topicId"
                      params={{ topicId: String(topic.id) }}
                    >
                      <span data-i18n-skip>{topic.title}</span>
                      <small data-i18n-skip>
                        {[
                          authorName,
                          en
                            ? `${topic.reply_count} ${topic.reply_count === 1 ? 'reply' : 'replies'}`
                            : `${topic.reply_count} 条回应`,
                        ].filter(Boolean).join(' · ')}
                      </small>
                    </Link>
                  )
                })}
              </div>
              <div className="paper-discussion-foot">
                {discussionLink}
              </div>
            </section>
          ) : data.content_track !== 'essay' ? (
            // 零讨论曾经整块不渲染：读者读完一篇文章，看不到任何「这里可以说话」的
            // 痕迹，只有顶栏一个孤零零的「讨论」。空态不是占位，是入口。
            <section className="paper-discussion paper-discussion-empty" aria-label={en ? 'Discussion' : '讨论'}>
              <div className="paper-discussion-head">
                <h2>{en ? 'Discussion' : '讨论'}</h2>
              </div>
              <p>
                {en
                  ? 'Nobody has picked this up yet. One question is enough to start.'
                  : '这篇还没有人开口。读完有想法，就起个头——一句话就够。'}
              </p>
              <div className="paper-discussion-foot">{discussionLink}</div>
            </section>
          ) : null}

        </div>

        <aside className="paper-rail">
          <div className="paper-progress" aria-hidden="true">
            <div className="paper-progress-head"><span>{en ? 'Read' : '已读'}</span><span>{Math.round(progress)}%</span></div>
            <div className="paper-progress-track"><div className="paper-progress-fill" style={{ width: `${progress}%` }} /></div>
          </div>
          {structure && <RingMark structure={structure} lit={place.lit} progress={progress} />}
          {toc.length > 2 && <nav aria-label={en ? 'Contents' : '目录'}><h2>{en ? 'Contents' : '目录'}</h2>
            {toc.map((item) => <button key={item.id} data-lit={item.id === place.current || undefined} aria-current={item.id === place.current ? 'true' : undefined} onClick={() => jumpTo(document.getElementById(item.id))}>{item.text}</button>)}</nav>}
          {records.length > 0 && <nav><h2>{en ? 'This record' : '这条记录'}</h2>{recordLinks}</nav>}
        </aside>
      </div>

      {/* Wait for the body or its fallback. The loading skeleton can collapse mid-click. */}
      {(article || manuscriptError) ? (
        <section data-article-end className="tool tool-between paper-end" aria-label={en ? 'After reading' : '读完之后'}>
          <h2>{en ? 'After reading' : '读完之后'}</h2>
          {data.discussion_prompt && <p data-i18n-skip>{data.discussion_prompt}</p>}
          <div className="paper-end-actions">
            {discussionLink}
            <button onClick={() => setSheet('reference')}>{en ? 'Copy site reference' : '复制站内标注'}</button>
            <button onClick={handleSave}>{saveLabel}</button>
          </div>
          {researchLinks && <div className="paper-research-links">{researchLinks}</div>}
        </section>
      ) : null}
      <section className="sheet paper-record">
      {/* 文末折叠区 */}
      <div className="article-tail space-y-4">
        {data.tags.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">标签</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex min-w-0 max-w-full flex-wrap gap-2">
                {data.tags.map((t) => (
                  <Link key={t} to="/tags/$tag" params={{ tag: t }}>
                    <Badge
                      variant="outline"
                      className="max-w-full whitespace-normal break-words text-left transition-colors hover:border-primary/40 hover:text-primary"
                    >
                      {t}
                    </Badge>
                  </Link>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {/* 研究档案：只保留记录本身需要的元信息。 */}
        {isPaperTrack && (
          <FoldCard title="记录信息" defaultOpen={!isMobile}>
            <CardContent>
              {issueLabel(data.volume, data.issue) ? (
                <MetaItem label="合集" value={issueLabel(data.volume, data.issue)!} />
              ) : null}
              <MetaItem label="年份" value={String(data.year)} />
              {data.venue ? <MetaItem label="来源说明" value={data.venue} /> : null}
              <MetaItem label="话题" value={data.discipline} />
              <MetaItem label="子话题" value={data.subdiscipline} />
              <MetaItem label="站内编号" value={data.site_id} />
              <MetaItem label="语言" value={languageLabel(data.language)} />
              {data.keywords && data.keywords.length > 0 && (
                <MetaItem label="标签" value={data.keywords.join('；')} />
              )}
            </CardContent>
          </FoldCard>
        )}

        <FoldCard title="阅读与互动" defaultOpen={false}>
          <CardContent>
            {data.r_index != null && <MetaItem label="热度" value={data.r_index.toFixed(1)} />}
            {isAuthenticated && <ArticleEngagement resourceId={id} authors={cleanAuthors.length ? cleanAuthors : data.authors} discipline={data.discipline} />}
            <MetaItem label="阅读次数" value={String(data.reads ?? 0)} />
            <MetaItem label="下载次数" value={String(data.downloads ?? 0)} />
            <MetaItem label="收藏次数" value={String(data.saves ?? 0)} />
          </CardContent>
        </FoldCard>

        <RelatedReading resourceId={id} />
      </div>
      </section>

      {showTop && (
        <button
          type="button"
          onClick={() =>
            window.scrollTo({
              top: 0,
              behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
            })
          }
          aria-label="回到顶部"
          className="fixed bottom-6 right-5 z-40 hidden h-10 w-10 items-center justify-center rounded-full border bg-background/90 text-muted-foreground shadow-md backdrop-blur transition hover:text-primary sm:flex"
        >
          <ArrowUp className="h-4 w-4" />
        </button>
      )}

      {isMobile && <nav className="paper-phone-bar" aria-label={en ? 'Reading actions' : '阅读操作'}>
        {toc.length > 2 && <button onClick={openToc}>{structure && <RingMark structure={structure} lit={place.lit} progress={progress} />}{en ? 'Contents' : '目录'}</button>}
        <button className="font-semibold" onClick={() => setSheet('reference')}>{en ? 'Reference' : '标注'}</button>{discussionLink}
        <button onClick={() => setSheet('more')}>{en ? 'More' : '更多'}</button>
      </nav>}
      <ReadingSheet open={sheet !== null} onClose={() => setSheet(null)} title={sheetTitle}>
        {sheet === 'reference' && <>
          <p className="site-reference" data-i18n-skip>{reference}</p>
          <p className="locator-coverage">{en ? 'For mentioning this work on the site or in a chat. Not a formal citation.' : '用来在站内或聊天里提到这篇，不是正式引用。'}</p>
          <button className="paper-copy" onClick={async () => {
            try { await navigator.clipboard.writeText(reference); toast.success(en ? 'Reference copied' : '站内标注已复制') }
            catch { toast.error(en ? 'Select the text to copy.' : '请选择文字手动复制') }
          }}>{en ? 'Copy' : '复制'}</button></>}
        {sheet === 'reading' && <>
          <ReadingPrefsControls />
          <div className="px-2 pb-4 pt-3">
            <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">{en ? 'Palette' : '配色方案'}</p>
            <PalettePicker />
          </div>
          {isAuthenticated && Boolean(article) && !manuscriptError ? (
            <div className="border-t px-2 py-3">
              <SavePlaceButton resourceId={id} ready={Boolean(article) && !manuscriptError} article={article} />
            </div>
          ) : null}
        </>}
        {sheet === 'more' && (
          <div className="paper-more">
            <button type="button" className="paper-more-reading-entry" onClick={() => setSheet('reading')}>
              <span className="paper-more-aa" aria-hidden="true">Aa</span>
              <span className="flex-1 text-start">{en ? 'Reading settings & palette' : '阅读设置与配色'}</span>
              <span aria-hidden="true" className="text-muted-foreground">→</span>
            </button>
            <button type="button" className="paper-more-reading-entry" onClick={() => { setSheet(null); window.setTimeout(openMargins, 80) }}>
              <span className="paper-more-aa" aria-hidden="true">页</span>
              <span className="flex-1 text-start">{en ? `Margin notes${marginCount ? ` (${marginCount})` : ''}` : `页边讨论${marginCount ? `（${marginCount}）` : ''}`}</span>
              <span aria-hidden="true" className="text-muted-foreground">→</span>
            </button>
            <details className="paper-more-group">
              <summary>{en ? 'Download & share' : '下载与分享'}</summary>
              <div className="paper-more-group-body">
                {data.has_file && <button onClick={() => { setSheet(null); setPdfPreviewOpen(true) }}>{en ? 'Open PDF preview' : '看 PDF 版式'}</button>}
                {data.has_file && (isAuthenticated ? (['docx','pdf'] as const).map((format) => <button key={format} onClick={() => void downloadCatalogArtifactWithFeedback({resourceId: id, title: data.title, format})}>{en ? 'Download' : '下载'} {format.toUpperCase()}</button>) : <Link to="/login" search={{redirect: location.href}}>{en ? 'Sign in to download' : '登录下载'}</Link>)}
                {data.has_original && isAuthenticated && (
                  <button onClick={() => void downloadCatalogArtifactWithFeedback({ resourceId: id, title: data.title, format: 'original' })}>
                    {en ? 'Download author original' : '下载作者原件'}
                  </button>
                )}
                <button onClick={() => { setSheet(null); setShareOpen(true) }}>{en ? 'Share' : '分享'}</button>
                {data.external_url && safeHref(data.external_url) && <a href={safeHref(data.external_url)!} target="_blank" rel="noopener noreferrer">{en ? 'External link' : '外部链接'}</a>}
                {data.has_file && !isAuthenticated ? <Link to="/login" search={{redirect: location.href}}>{en ? 'Sign in to open PDF' : '登录后看 PDF'}</Link> : null}
              </div>
            </details>
            <details className="paper-more-group">
              <summary>{en ? 'Record & reference' : '记录与引用'}</summary>
              <div className="paper-more-group-body">
                <button onClick={() => setSheet('reference')}>{en ? 'Copy site reference' : '复制站内标注'}</button>
                {researchLinks}
                {recordLinks}
              </div>
            </details>
            {(data.revision_submission_id || data.staff_edit_submission_id || (isAuthenticated && (claimStatus.data?.claimable || claimStatus.data?.owner?.user_id === user?.id || (claimStatus.data?.state === 'pending_review' && claimStatus.data.mine)))) && (
              <details className="paper-more-group">
                <summary>{en ? 'This record' : '这条记录'}</summary>
                <div className="paper-more-group-body">
                  {data.revision_submission_id ? (
                    <Link to="/submissions/revise" search={{ id: data.revision_submission_id }} onClick={() => setSheet(null)}>
                      {en ? 'Revise this article' : '修订这篇文章'}
                    </Link>
                  ) : null}
                  {data.staff_edit_submission_id ? (
                    <Link to="/submissions/revise" search={{ id: data.staff_edit_submission_id }} onClick={() => setSheet(null)}>
                      {en ? 'Edit article' : '编辑文章'}
                    </Link>
                  ) : null}
                  {isAuthenticated && claimStatus.data?.claimable ? (
                    <button type="button" onClick={() => { setSheet(null); setClaimOpen(true) }}>
                      {claimStatus.data.state === 'coauthor_open' ? '共同作者申领' : '认领这篇记录'}
                    </button>
                  ) : null}
                  {isAuthenticated && claimStatus.data?.owner?.user_id === user?.id ? (
                    <button type="button" onClick={() => { setSheet(null); setAppealOpen(true) }}>
                      {en ? 'Correction / appeal' : '更正 / 申诉'}
                    </button>
                  ) : null}
                  {isAuthenticated && claimStatus.data?.state === 'pending_review' && claimStatus.data.mine ? <span className="px-2 py-2 text-[12px] text-muted-foreground">认领核对中</span> : null}
                </div>
              </details>
            )}
            {isAdmin && (
              <details className="paper-more-group">
                <summary>{en ? 'Admin' : '管理员操作'}</summary>
                <div className="paper-more-group-body">
                  <button onClick={() => { setSheet(null); setEditOpen(true) }}>{en ? 'Update record' : '更新记录'}</button>
                  <button onClick={() => { setSheet(null); setEventOpen(true) }}>{en ? 'Correct / withdraw' : '更正 / 撤回'}</button>
                  {data.publication_status === 'draft' && <button disabled={updateMut.isPending} onClick={() => updateMut.mutate({ id, body: { publication_status: 'published' } })}>{en ? 'Publish' : '公开'}</button>}
                  <button className="text-destructive" onClick={() => { setSheet(null); setDeleteOpen(true) }}>{en ? 'Delete' : '删除资源'}</button>
                </div>
              </details>
            )}
          </div>
        )}
        {records.find((item) => item.key === sheet)?.content}
      </ReadingSheet>
      <Dialog open={pdfPreviewOpen} onOpenChange={setPdfPreviewOpen}>
            <DialogContent mobileFullscreen mobilePadding={0} className="flex h-[82dvh] max-h-none w-auto max-w-none flex-col overflow-hidden rounded-2xl p-0 sm:h-[86dvh] sm:max-h-[86dvh] sm:w-full sm:max-w-5xl sm:rounded-lg">
              <DialogHeader className="border-b px-4 py-3">
                <DialogTitle className="text-sm">PDF 版式预览 · 与下载件同源</DialogTitle>
              </DialogHeader>
              <div className="min-h-0 flex-1 p-2">
                {pdfPreviewOpen && (
                  <PdfImagePreview resourceId={id} />
                )}
              </div>
            </DialogContent>
          </Dialog>

      <ShareDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        title={data.title}
        description={data.abstract}
        url={window.location.href}
        image={data.cover_image}
      />

      {editOpen && data && (
        <EditDialog
          open={editOpen}
          onOpenChange={setEditOpen}
          initial={data}
          onSubmit={async (body, authors) => {
            try {
              await saveResourceEdit(body, authors)
              toast.success('已更新')
              setEditOpen(false)
            } catch (err) {
              toast.error(extractError(err, '更新失败'))
            }
          }}
        />
      )}

      {isAdmin && eventOpen && (
        <PublicEventDialog
          open={eventOpen}
          onOpenChange={setEventOpen}
          resourceId={id}
          onCreated={() => void historyQ.refetch()}
        />
      )}

      {isAuthenticated && (
        <AddToListDialog resourceId={id} open={listOpen} onOpenChange={setListOpen} />
      )}

      {isAuthenticated && claimOpen && (
        <ClaimDialog
          open={claimOpen}
          onOpenChange={setClaimOpen}
          resourceId={id}
          authors={data.authors_detail ?? null}
          mode={claimStatus.data?.mode}
          positions={claimStatus.data?.author_positions ?? null}
        />
      )}

      {isAuthenticated && appealOpen ? (
        <AppealDialog
          resourceId={id}
          open={appealOpen}
          onOpenChange={setAppealOpen}
        />
      ) : null}

      <ConfirmDialog
        open={deleteOpen}
        title="删除资源"
        description="确认删除该资源？此操作不可撤销。"
        confirmText="删除"
        destructive
        onOpenChange={setDeleteOpen}
        onConfirm={onDelete}
      />
    </div>
  )
}

// 管理员登记公开变更：事件只追加，读者能在记录页看到完整记录。
function PublicEventDialog({
  open,
  onOpenChange,
  resourceId,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  resourceId: number
  onCreated: () => void
}) {
  const [eventType, setEventType] = useState('correction')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [pending, setPending] = useState(false)

  const submit = async () => {
    if (!title.trim() || !body.trim()) {
      validationError('标题与说明都必须填写')
      return
    }
    setPending(true)
    try {
      await api.post(`/catalog/${resourceId}/events`, {
        event_type: eventType,
        title: title.trim(),
        body: body.trim(),
      })
      toast.success('已记录并公开')
      setTitle('')
      setBody('')
      onCreated()
      onOpenChange(false)
    } catch (err) {
      toast.error(extractError(err, '记录失败'))
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>更正 / 撤回 / 署名变更</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>类型</Label>
            <Select value={eventType} onValueChange={setEventType}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="correction">更正</SelectItem>
                <SelectItem value="retraction">撤回</SelectItem>
                <SelectItem value="author_change">署名变更</SelectItem>
                <SelectItem value="expression_of_concern">关注声明</SelectItem>
                <SelectItem value="version">版本说明</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="public-event-title">标题</Label>
            <Input
              id="public-event-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：更正图 2 的样本量标注"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="public-event-body">公开说明</Label>
            <Textarea
              id="public-event-body"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="说明改了什么、为什么改、影响哪些结论。撤回请写清原因。"
              rows={5}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button onClick={submit} disabled={pending}>
            {pending ? '提交中…' : '公开记录'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// 扫描版 PDF 兜底卡：manuscript 409/needs_docx 时显示，禁止 pdf.js 回退。
// 公开的版本与变更记录：更正、撤回、署名变更、作者更新版本。
// 只展示真实存在的事件；没有记录就不渲染“已核验”之类的空壳。
const PUBLIC_EVENT_LABELS: Record<string, string> = {
  correction: '更正',
  retraction: '撤回',
  author_change: '署名变更',
  expression_of_concern: '关注声明',
  version: '版本说明',
}

function formatPublicDate(value: string | null): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })
}

function PublicHistoryCard({ history }: { history: ResourceHistory }) {
  if (history.events.length === 0 && history.versions.length === 0) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">版本与公开记录</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-xs">
        {history.events.map((event) => (
          <div key={event.id} className="space-y-1 border-l-2 border-primary/30 pl-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={event.event_type === 'retraction' ? 'destructive' : 'outline'}>
                {PUBLIC_EVENT_LABELS[event.event_type] ?? event.event_type}
              </Badge>
              <span className="font-medium">{event.title}</span>
              <span className="text-muted-foreground">
                {formatPublicDate(event.effective_at ?? event.created_at)}
              </span>
            </div>
            <p className="whitespace-pre-wrap leading-relaxed text-muted-foreground">{event.body}</p>
          </div>
        ))}
        {history.versions.map((version) => (
          <div key={version.version} className="flex flex-wrap gap-x-3 gap-y-1">
            <span className="font-medium">v{version.version}</span>
            <span className="text-muted-foreground">{formatPublicDate(version.created_at)}</span>
            <span className="w-full text-muted-foreground">
              {version.note?.trim() || (version.version === 1 ? '首次收录版本' : '作者更新版本')}
            </span>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

// 声明与许可：逐篇结构化字段，不再用全站默认许可覆盖每一篇。
// 只有真实存在字段时才渲染；没有声明就不假装“已声明”。
function DeclarationsCard({ data }: { data: ResourceResponse }) {
  const rows = [
    { label: '许可', value: data.license },
    { label: '作者贡献（CRediT）', value: data.author_contributions },
    { label: '基金与资助', value: data.funding },
    { label: '利益冲突', value: data.coi_statement },
    { label: '数据可用性', value: data.data_availability },
  ].filter((row): row is { label: string; value: string } => Boolean(row.value?.trim()))
  if (rows.length === 0) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">声明与许可</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-xs">
        {rows.map((row) => (
          <div key={row.label} className="space-y-1">
            <div className="font-medium text-muted-foreground">{row.label}</div>
            <p className="whitespace-pre-wrap leading-relaxed">{row.value}</p>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

// 编辑表单字段精简
interface EditFormState {
  title: string
  authors: string
  year: string
  discipline: string
  abstract: string
  tags: string
  preview: string
  publication_status: 'published' | 'in_review' | 'draft'
  license: string
  author_contributions: string
  funding: string
  coi_statement: string
  data_availability: string
}

function EditDialog({
  open,
  onOpenChange,
  initial,
  onSubmit,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  initial: {
    title: string
    authors: string[]
    authors_detail?: AuthorDetail[] | null
    year: number
    discipline: string
    abstract: string
    tags: string[]
    preview: string
    publication_status: 'published' | 'in_review' | 'draft'
    license?: string | null
    author_contributions?: string | null
    funding?: string | null
    coi_statement?: string | null
    data_availability?: string | null
  }
  onSubmit: (body: ResourceUpdate, authors: AuthorEditInput[]) => Promise<void>
}) {
  const [form, setForm] = useState<EditFormState>({
    title: initial.title,
    authors: initial.authors.join(', '),
    year: String(initial.year),
    discipline: initial.discipline,
    abstract: initial.abstract,
    tags: initial.tags.join(', '),
    preview: initial.preview,
    publication_status: initial.publication_status,
    license: initial.license ?? '',
    author_contributions: initial.author_contributions ?? '',
    funding: initial.funding ?? '',
    coi_statement: initial.coi_statement ?? '',
    data_availability: initial.data_availability ?? '',
  })

  const [authorRows, setAuthorRows] = useState<AuthorEditInput[]>(() => {
    const detail = initial.authors_detail
    if (detail && detail.length > 0) {
      return [...detail]
        .sort((a, b) => a.order - b.order)
        .map((a, i) => ({
          name: a.name,
          orcid: a.orcid ?? '',
          affiliation: a.affiliation ?? '',
          email: a.email ?? '',
          roles: [...a.roles],
          order: i + 1,
        }))
    }
    return initial.authors.map((name, i) => ({
      name,
      orcid: '',
      affiliation: '',
      email: '',
      roles: i === 0 ? (['first'] as AuthorEditInput['roles']) : [],
      order: i + 1,
    }))
  })

  const onSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault()
    const body: ResourceUpdate = {
      title: form.title,
      authors: authorRows.map((a) => a.name.trim()).filter(Boolean),
      year: Number(form.year),
      discipline: form.discipline,
      abstract: form.abstract,
      tags: parseListField(form.tags),
      preview: form.preview,
      publication_status: form.publication_status,
      license: form.license.trim() || null,
      author_contributions: form.author_contributions.trim() || null,
      funding: form.funding.trim() || null,
      coi_statement: form.coi_statement.trim() || null,
      data_availability: form.data_availability.trim() || null,
    }
    await onSubmit(body, authorRows)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>编辑资源</DialogTitle>
        </DialogHeader>
        <form onSubmit={onSubmitForm} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="edit-title">标题</Label>
            <Input
              id="edit-title"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              required
            />
          </div>
          <div className="space-y-2">
            <div>
              <Label>作者与署名</Label>
              <p className="text-xs text-muted-foreground">
                可补录 ORCID、单位与通讯作者；保存后详情页署名同步更新。
              </p>
            </div>
            <AuthorEditor value={authorRows} onChange={setAuthorRows} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="edit-year">年份</Label>
              <Input
                id="edit-year"
                type="number"
                value={form.year}
                onChange={(e) => setForm({ ...form, year: e.target.value })}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-discipline">话题</Label>
              <Input
                id="edit-discipline"
                value={form.discipline}
                onChange={(e) => setForm({ ...form, discipline: e.target.value })}
                required
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit-abstract">概要</Label>
            <Textarea
              id="edit-abstract"
              value={form.abstract}
              onChange={(e) => setForm({ ...form, abstract: e.target.value })}
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit-tags">标签（逗号分隔）</Label>
            <Input
              id="edit-tags"
              value={form.tags}
              onChange={(e) => setForm({ ...form, tags: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit-preview">预览</Label>
            <Textarea
              id="edit-preview"
              value={form.preview}
              onChange={(e) => setForm({ ...form, preview: e.target.value })}
            />
          </div>
          <div className="space-y-3 rounded-lg border p-3">
            <div>
              <div className="text-sm font-medium">声明与许可</div>
              <p className="text-xs text-muted-foreground">
                逐篇保存，不再只埋在 PDF 里；留空显示“未声明”。
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-license">许可</Label>
              <Input
                id="edit-license"
                value={form.license}
                onChange={(e) => setForm({ ...form, license: e.target.value })}
                placeholder="CC BY-NC 4.0"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-contributions">作者贡献（CRediT）</Label>
              <Textarea
                id="edit-contributions"
                value={form.author_contributions}
                onChange={(e) => setForm({ ...form, author_contributions: e.target.value })}
                placeholder="概念化、方法学、写作……"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-funding">基金与资助</Label>
              <Textarea
                id="edit-funding"
                value={form.funding}
                onChange={(e) => setForm({ ...form, funding: e.target.value })}
                placeholder="资助方、项目编号；无则写“无”"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-coi">利益冲突声明</Label>
              <Textarea
                id="edit-coi"
                value={form.coi_statement}
                onChange={(e) => setForm({ ...form, coi_statement: e.target.value })}
                placeholder="作者声明无利益冲突"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-data">数据可用性</Label>
              <Textarea
                id="edit-data"
                value={form.data_availability}
                onChange={(e) => setForm({ ...form, data_availability: e.target.value })}
                placeholder="数据位置、获取方式或受限说明"
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit-pubstatus">公开状态</Label>
            <Select
              value={form.publication_status}
              onValueChange={(v) =>
                setForm({ ...form, publication_status: v as EditFormState['publication_status'] })
              }
            >
              <SelectTrigger id="edit-pubstatus">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                  <SelectItem value="published">已公开（所有人可见）</SelectItem>
                  <SelectItem value="in_review">整理中（仅自己可见）</SelectItem>
                  <SelectItem value="draft">草稿（仅自己可见）</SelectItem>
                </SelectContent>
              </Select>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              取消
            </Button>
            <Button type="submit">保存</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// 概要卡：可折叠，默认展开；科普轨标题写“导语”，研究档案写“概要”。
function AbstractCard({ text, collapsible, label = '概要' }: { text: string; collapsible: boolean; label?: string }) {
  const body = normalizeAbstract(text)
  const [open, setOpen] = useState(!collapsible)
  const [overflowing, setOverflowing] = useState(false)
  const ref = useRef<HTMLParagraphElement>(null)

  useEffect(() => {
    if (ref.current) {
      setOverflowing(ref.current.scrollHeight > ref.current.clientHeight + 4)
    }
  }, [text])

  return (
    <section className="paper-summary">
      <p className="paper-summary-label">
        {label}
      </p>
      <p
        ref={ref}
        data-i18n-skip
        className={
          'locator-quote whitespace-pre-wrap' +
          (collapsible && !open ? ' line-clamp-4' : '')
        }
      >
        {body}
      </p>
      {collapsible && (overflowing || open) && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="mt-2 inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-primary/25 bg-primary/5 px-3.5 text-[13px] font-medium text-primary hover:bg-primary/10"
        >
          {open ? '收起' : '展开'}
          <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      )}
    </section>
  )
}

// 可折叠信息卡
function FoldCard({
  title,
  defaultOpen = true,
  children,
}: {
  title: string
  defaultOpen?: boolean
  children: ReactNode
}) {
  return (
    <details open={defaultOpen} className="fold-card group border-t">
      <summary className="flex min-h-[48px] cursor-pointer select-none items-center justify-between gap-2 py-3 text-sm font-semibold tracking-tight [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="pb-4">{children}</div>
    </details>
  )
}

// 作者行：v5 用 authors_detail 渲染。第一作者 †、通讯 ✉、已认领徽标；
// 未认领者邮箱/单位一律不展示（防 PDF 抓私人邮箱）。
function AuthorRow({ detail, fallbackNames, medals }: { medals?: Record<number, import('@/lib/types').DisplayMedal[]>; detail: AuthorDetail[] | null; fallbackNames: string[] }) {
  const [expanded, setExpanded] = useState(false)
  const en = useLang() === 'en'
  const count = detail?.length || fallbackNames.length
  const toggle = count > 5 && <button type="button" className="locator-authors-toggle" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
    {expanded ? (en ? 'Show less' : '收起') : en ? `and ${count - 5} more, show all` : `等 ${count} 人，展开`}
  </button>
  if (detail && detail.length > 0) {
    const sorted = [...detail].sort((a, b) => a.order - b.order)
    return (
      <div data-i18n-skip className="paper-byline flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
        {sorted.slice(0, expanded ? undefined : 5).map((a, i) => (
          <span key={i} className="inline-flex flex-wrap items-center gap-1">
            {a.claimed && a.username ? (
              <>
              <Link
                to="/u/$username"
                params={{ username: a.username }}
                className="min-w-0 break-words text-foreground underline-offset-2 hover:underline"
              >
                {displayAuthors([a.name]).join('、')}
              </Link>
              {a.user_id && medals?.[a.user_id]?.length ? <details className="text-xs">
                <summary className="cursor-pointer">{en ? 'Medals' : '精选勋章'}</summary>
                <FeaturedMedals medals={medals[a.user_id]} />
              </details> : null}
              </>
            ) : (
              <span className="min-w-0 break-words text-foreground">{displayAuthors([a.name]).join('、')}</span>
            )}
            {a.roles.includes('first') && <sup title="第一作者">†</sup>}
            {a.roles.includes('corresponding') && <sup title="通讯作者">✉</sup>}
            {a.claimed && (
              <Badge variant="secondary" className="ml-0.5 text-[10px]">已认领</Badge>
            )}
            {a.claimed && a.orcid && (
              <a
                href={`https://orcid.org/${a.orcid}`}
                target="_blank"
                rel="noreferrer noopener"
                title={`ORCID iD ${a.orcid}`}
                className="rounded-sm border border-[#A6CE39] px-1 text-[9px] font-semibold leading-4 text-[#5b7d18] hover:bg-[#A6CE39]/15"
              >
                iD
              </a>
            )}
            {i < sorted.length - 1 && <span className="ml-2 text-border">·</span>}
          </span>
        ))}{toggle}
      </div>
    )
  }
  // 兜底：无 authors_detail 时用 authors 数组（不显示邮箱）。
  // 数组顺序就是署名顺序：第一位补 †（第一作者），避免读者只看到一串
  // 名字、分不清谁是一作；后续作者用「·」分隔，与 detail 分支保持一致。
  return fallbackNames.length > 0 ? (
    <div data-i18n-skip className="paper-byline flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
      {fallbackNames.slice(0, expanded ? undefined : 5).map((name, i) => (
        <span key={`${name}-${i}`} className="inline-flex items-center gap-1">
          <span className="min-w-0 break-words text-foreground">{name}</span>
          {i === 0 && <sup title="第一作者">†</sup>}
          {i < fallbackNames.length - 1 && <span className="ml-1 text-border">·</span>}
        </span>
      ))}{toggle}
    </div>
  ) : null
}

