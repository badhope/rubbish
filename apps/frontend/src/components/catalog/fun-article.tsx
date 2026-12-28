import { FeaturedMedals } from '@/components/growth/medal'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useCanGoBack, useLocation, useNavigate, useRouter, useSearch } from '@tanstack/react-router'
import axios from 'axios'
import {
  Bookmark,
  ChevronDown,
  ChevronLeft,
  FileDown,
  FilePenLine,
  FileText,
  LogIn,
  MessageSquareText,
  MoreHorizontal,
  Pencil,
  Share2,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import type { ResourceResponse } from '@/lib/types'
import { downloadCatalogArtifactWithFeedback } from '@/lib/catalog-download'
import { essayGenreLabel } from '@/lib/essay-genres'
import { cn, formatDateTime } from '@/lib/utils'
import {
  buildTextIndex,
  detectLang,
  findPassage,
  paragraphChoices,
  rangeFor,
  topicsByPassage,
  type MarginTopic,
  type ParagraphChoice,
  type Passage,
} from '@/lib/margins'
import { displayAuthors, recordNumber } from '@/lib/evidence'
import { lastOpened, minutesLabel, readingMinutes, readingOrigin } from '@/lib/first-lines'
import { useAuth } from '@/hooks/use-auth'
import { useMinWidth } from '@/hooks/use-min-width'
import { useMarginTopic, useWorkMargins } from '@/hooks/api/use-work-margins'
import { ManuscriptView, type TocEntry } from '@/components/common/manuscript-view'
import { Comments } from '@/components/common/comments'
import { ReadingBack } from '@/components/catalog/reading-back'
import { RingMark } from '@/components/layers/paper-ring'
import { useLang } from '@/lib/i18n'
import { jumpTo } from '@/lib/reading-jump'
import { PaperBoard, usePaperLayers, useReadingPlace } from '@/components/layers/paper-board'
import { titlePhrases } from '@/lib/title'
import { MarginLayer } from '@/components/margins/margin-layer'
import { MarginComposer } from '@/components/margins/margin-composer'
import { MarginsSection, MarginThreadsSheet } from '@/components/margins/margins-section'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import PdfImagePreview from '@/components/pdf-image-preview'

// 自由创作详情页（v1.16）：和研究长文详情页不是同一套排版。
// 研究长文页是“看一份记录”：概要卡、分类、引用、PDF、整理信息、站内热度；
// 自由创作页是“看一篇作品”：大标题、作者、封面、正文、标签、回应。
// 这里刻意不渲染任何研究块，也不使用研究长文页的封面卡与侧栏。
//
// 1.21 页边：读者选中正文里的一句话就能提问。问题是一条普通的主题帖
// （论坛的核验、回应、关注、通知照旧），只是多带一段原文引文，
// 于是它能回到这句话旁边：桌面在右侧页边，手机在左侧小标记和文末列表。

function topicGroupKey(topic: MarginTopic): string | null {
  if (!topic.passage?.quote) return null
  return topicsByPassage([topic]).anchored[0]?.key ?? null
}

interface FunArticleProps {
  data: ResourceResponse
  progress: number
  isAdmin: boolean
  saved: boolean
  onEdit: () => void
  onDelete: () => void
  onSave: () => void
  /** 作者本人可见：进入已发表文章付费修订页的投稿编号 */
  revisionSubmissionId?: number | null
  /** 作者/编辑部/管理员的常驻管理操作栏（由详情页统一构建，桌面与手机都直接展示） */
  manageBar?: ReactNode
}

export function FunArticle({
  data,
  progress,
  isAdmin,
  saved,
  onEdit,
  onDelete,
  onSave,
  revisionSubmissionId,
  manageBar,
}: FunArticleProps) {
  const [fatal, setFatal] = useState<unknown>(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  const credits = [...(data.authors_detail ?? [])].sort((a, b) => a.order - b.order)
  const byline = displayAuthors(credits.length ? credits.map((author) => author.name) : data.authors).join('、') || '佚名'
  const affiliations = [...new Set(credits.map((author) => author.affiliation).filter(Boolean))].join('、')

  // —— 页边 ——
  const { isAuthenticated } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const search = useSearch({ strict: false }) as { passage?: number | string; from?: string }
  const router = useRouter()
  const canGoBack = useCanGoBack()
  const origin = readingOrigin(search.from)
  const wide = useMinWidth(1280)
  const marginsQ = useWorkMargins(data.id, true)
  // ?passage=<topicId>：讨论页“在原文里读”带过来。列表还没加载到这一条、或超出
  // 加载上限时，单独取这一条，保证回得到那句话。
  const deepTopic = Number(search.passage) || 0
  const listed = marginsQ.data?.topics
  const deepQ = useMarginTopic(
    deepTopic,
    deepTopic > 0 && !!listed && !listed.some((t) => t.id === deepTopic),
  )
  const marginTopics = useMemo(() => {
    const list = listed ?? []
    const extra = deepQ.data
    if (extra && extra.paper_id === data.id && !list.some((t) => t.id === extra.id)) return [...list, extra]
    return list
  }, [listed, deepQ.data, data.id])
  const grouped = useMemo(() => topicsByPassage(marginTopics), [marginTopics])
  const [articleEl, setArticleEl] = useState<HTMLElement | null>(null)
  const [toc, setToc] = useState<TocEntry[]>([])
  const { structure, ready: layersReady } = usePaperLayers(data.id)
  const place = useReadingPlace(toc, structure)
  const en = useLang() === 'en'
  const [wrapperEl, setWrapperEl] = useState<HTMLDivElement | null>(null)
  const [located, setLocated] = useState<string[]>([])
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const [sheetKey, setSheetKey] = useState<string | null>(null)
  const [composer, setComposer] = useState<{ open: boolean; passage: Passage | null; pick: boolean }>({
    open: false,
    passage: null,
    pick: false,
  })
  const [choices, setChoices] = useState<ParagraphChoice[]>([])
  const [draftPassage, setDraftPassage] = useState<Passage | null>(null)
  const bodyReady = articleEl !== null && !fatal
  const canWrite = isAuthenticated
  const showRail = wide && bodyReady && isAuthenticated
  const workLang = articleEl?.lang || detectLang(`${data.title} ${data.abstract ?? ''}`)
  // 游客读不到正文（海外匿名只开放元数据与论坛）：别说“打不开”，告诉他登录就能读。
  const guestBlocked =
    !!fatal &&
    axios.isAxiosError(fatal) &&
    (fatal.response?.status === 401 || fatal.response?.status === 403)
  // 数字以服务端为准：这个读者能看到的全部页边讨论（含自己待核验的），不受分页影响。
  const marginCount = marginsQ.data?.total ?? 0
  const [minutes, setMinutes] = useState<number | null>(null)
  useEffect(() => {
    setMinutes(articleEl ? readingMinutes(articleEl.textContent ?? '') : null)
  }, [articleEl])

  // 从首句索引进来：把读者选中的那句开篇在正文里标出来，读到它之后淡去。
  useEffect(() => {
    if (!origin || !articleEl) return
    const opened = lastOpened()
    if (!opened || opened.id !== data.id || !opened.opening) return
    const registry = (globalThis.CSS as unknown as {
      highlights?: { set: (n: string, h: unknown) => void; delete: (n: string) => void }
    })?.highlights
    const Ctor = (globalThis as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight
    if (!registry || !Ctor) return
    const index = buildTextIndex(articleEl)
    const hit = findPassage(index, { quote: opened.opening.replace(/…$/, ''), prefix: '', suffix: '' })
    const range = hit ? rangeFor(index, hit.start, hit.end) : null
    if (!range) return
    registry.set('first-line', new Ctor(range))
    // 标记一直留着，直到读者看过它（在屏上停留约 1.5 秒）并读过去——
    // “读过去”是这段滚到了屏幕上方；首屏排版晃一下把它挤到下面，不算。
    const block = range.startContainer.parentElement?.closest('p, li, blockquote')
    let timer: number | undefined
    let seen = false
    const io = block
      ? new IntersectionObserver(
          ([entry]) => {
            window.clearTimeout(timer)
            if (!entry) return
            if (entry.isIntersecting) {
              timer = window.setTimeout(() => {
                seen = true
              }, 1500)
            } else if (seen && entry.boundingClientRect.bottom <= (entry.rootBounds?.top ?? 0)) {
              registry.delete('first-line')
            }
          },
          { threshold: 0.6 },
        )
      : null
    if (block && io) io.observe(block)
    return () => {
      window.clearTimeout(timer)
      io?.disconnect()
      registry.delete('first-line')
    }
  }, [origin, articleEl, data.id])

  const openComposer = useCallback(
    (passage: Passage | null, options?: { pick?: boolean }) => {
      if (!isAuthenticated) {
        void navigate({ to: '/login', search: { redirect: location.pathname } })
        return
      }
      setSheetKey(null)
      setChoices(articleEl ? paragraphChoices(articleEl) : [])
      setComposer({ open: true, passage, pick: !!options?.pick })
    },
    [articleEl, isAuthenticated, location.pathname, navigate, setSheetKey, setComposer, setChoices],
  )

  const onLocated = useCallback((keys: string[]) => {
    setLocated((prev) =>
      prev.length === keys.length && keys.every((k, i) => prev[i] === k) ? prev : keys,
    )
  }, [])
  const clearFocus = useCallback(() => setFocusKey(null), [setFocusKey])
  const scrollToMargins = useCallback((topicId?: number) => {
    const row = topicId
      ? document.querySelector<HTMLElement>(`[data-margin-whole="${topicId}"]`)
      : null
    ;(row ?? document.getElementById('margins'))?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  // 落到那句话上。
  const [deepHandled, setDeepHandled] = useState(0)
  useEffect(() => {
    if (!deepTopic || deepHandled === deepTopic || !listed || !bodyReady) return
    const topic = marginTopics.find((t) => t.id === deepTopic)
    if (!topic) return
    const key = topicGroupKey(topic)
    if (key && located.includes(key)) {
      setFocusKey(key)
      setDeepHandled(deepTopic)
      return
    }
    // 整篇讨论，或作者改过原文：落到文末页边列表里那一条。
    const timer = window.setTimeout(() => {
      scrollToMargins(topic.id)
      setDeepHandled(deepTopic)
    }, 600)
    return () => window.clearTimeout(timer)
  }, [deepTopic, deepHandled, listed, marginTopics, bodyReady, located, scrollToMargins])

  return (
    <div className="fun-paper">
      <div className="fixed left-0 top-0 z-50 h-[2px] w-full bg-transparent">
        <div
          className="reading-progress h-full transition-[width] duration-150"
          style={{ width: `${progress}%` }}
        />
      </div>

      {/* 从首页或发现页的首句索引进来，就回到那里（走浏览器历史，滚动位置原样
          恢复）；直接打开的链接仍回内容库的自由创作。 */}
      <PaperBoard structure={structure} ready={layersReady} headings={toc} lit={place.lit} progress={progress} back={<div className="paper-back">{origin === 'catalog' || origin === 'search' ? <ReadingBack id={data.id} origin={origin} /> : origin && canGoBack ? (
            <button
              type="button"
              data-reading-back
              onClick={() => router.history.back()}
              className="inline-flex min-h-[36px] shrink-0 items-center whitespace-nowrap rounded-sm text-sm hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <ChevronLeft className="mr-1 h-4 w-4" />
              {origin === 'home' ? '首页' : '发现'}
            </button>
          ) : origin ? (
            <Link
              to={origin === 'home' ? '/' : '/explore'}
              className="inline-flex min-h-[36px] shrink-0 items-center whitespace-nowrap text-sm hover:underline"
            >
              <ChevronLeft className="mr-1 h-4 w-4" />
              {origin === 'home' ? '首页' : '发现'}
            </Link>
          ) : (
            <Link
              to="/catalog" search={{ track: 'essay' }}
              className="inline-flex min-h-[36px] shrink-0 items-center whitespace-nowrap text-sm hover:underline"
            >
              <ChevronLeft className="mr-1 h-4 w-4" />
              自由创作
            </Link>
          )}</div>}>
        <header className="paper-heading">
          <span className="paper-record-number locator-id">{recordNumber(data.id)}</span>
          <h1 lang={workLang} data-i18n-skip data-long={data.title.length > 34 || undefined}>{titlePhrases(data.title).map((part, i) => <span key={i}>{part}</span>)}</h1>
          <p className="paper-byline text-sm">
            <span data-i18n-skip className="break-words font-medium">{byline}</span>
            {affiliations ? <span data-i18n-skip> · {affiliations}</span> : null}
          </p>
          {credits.map(author => {
            const medals = author.claimed && author.user_id ? data.author_medals?.[author.user_id] : undefined
            return medals?.length ? <details key={author.order} className="mt-2 text-sm">
              <summary className="cursor-pointer">{author.name} · 精选勋章</summary>
              <FeaturedMedals medals={medals} />
            </details> : null
          })}
          <p className="paper-meta">
            <span>自由创作</span> · {data.content_genre && <><span>{essayGenreLabel(data.content_genre)}</span> · </>}<span>{data.year}</span>
            {data.is_special_issue ? <> · <span>长文</span></> : null}
            {data.reads != null ? <> · <span>阅读 {data.reads}</span></> : null}
            {minutes ? <> · <span>{minutesLabel(minutes)}</span></> : null}
            {data.author_revised_at ? <> · <span>作者修订于 {formatDateTime(data.author_revised_at)}</span></> : null}
          </p>
        </header>
      </PaperBoard>
      <div className="tool paper-tools">
          <div className="fun-tools flex min-w-0 items-center gap-0.5">
            <Button
              variant={saved ? 'secondary' : 'ghost'}
              size="sm"
              className="h-8 shrink-0 gap-1 px-2 text-muted-foreground"
              aria-label={saved ? '已收藏，管理收藏' : '收藏'}
              onClick={onSave}
            >
              <Bookmark className={`h-4 w-4 ${saved ? 'fill-current' : ''}`} />
              <span className="hidden sm:inline">{saved ? '已收藏' : '收藏'}</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 shrink-0 gap-1 px-2 text-muted-foreground"
              aria-label="分享"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(window.location.href)
                  toast.success('链接已复制')
                } catch {
                  toast.error('复制失败，手动复制地址栏吧')
                }
              }}
            >
              <Share2 className="h-4 w-4" />
              <span className="hidden sm:inline">分享</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 shrink-0 gap-1 px-2 "
              aria-label={marginCount ? `页边讨论 ${marginCount} 条` : '页边讨论'}
              onClick={() => scrollToMargins()}
            >
              <MessageSquareText className="h-3.5 w-3.5" aria-hidden />
              <span className="hidden sm:inline">页边</span>
              {marginCount ? <span className="tabular-nums">{marginCount}</span> : null}
            </Button>
            {data.has_markdown ? (
              <div className="hidden items-center gap-0.5 sm:flex">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 shrink-0 gap-1 px-2 text-muted-foreground"
                  aria-label="下载自由创作 PDF"
                  onClick={() => {
                    void downloadCatalogArtifactWithFeedback({
                      resourceId: data.id,
                      format: 'pdf',
                      title: data.title,
                    })
                  }}
                >
                  <FileDown className="h-4 w-4" />
                  PDF
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 shrink-0 gap-1 px-2 text-muted-foreground"
                  aria-label="下载自由创作 Word"
                  onClick={() => {
                    void downloadCatalogArtifactWithFeedback({
                      resourceId: data.id,
                      format: 'docx',
                      title: data.title,
                    })
                  }}
                >
                  <FileDown className="h-4 w-4" />
                  Word
                </Button>
                {data.has_original && isAuthenticated ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 shrink-0 gap-1 px-2 text-muted-foreground"
                    aria-label="下载作者上传原件"
                    onClick={() => {
                      void downloadCatalogArtifactWithFeedback({
                        resourceId: data.id,
                        format: 'original',
                        title: data.title,
                      })
                    }}
                  >
                    <FileDown className="h-4 w-4" />
                    原件
                  </Button>
                ) : null}
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 shrink-0 gap-1 px-2 text-muted-foreground"
                  aria-label="PDF 版式预览"
                  onClick={() => setPreviewOpen(true)}
                >
                  <FileText className="h-4 w-4" />
                  <span className="hidden sm:inline">预览</span>
                </Button>
              </div>
            ) : null}
            {revisionSubmissionId ? (
              <Button
                variant="ghost"
                size="sm"
                className="h-8 shrink-0 gap-1 px-2 text-muted-foreground"
                aria-label="修订这篇文章"
                onClick={() => void navigate({ to: '/submissions/revise', search: { id: revisionSubmissionId } })}
              >
                <FilePenLine className="h-4 w-4" />
                <span className="hidden sm:inline">修订</span>
              </Button>
            ) : null}
            {isAdmin ? (
              <div className="hidden items-center gap-0.5 sm:flex">
                <Button variant="ghost" size="sm" className="h-8 shrink-0 gap-1 px-2" aria-label="编辑" onClick={onEdit}>
                  <Pencil className="h-4 w-4" />
                  <span className="hidden sm:inline">编辑</span>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 shrink-0 gap-1 px-2 text-destructive"
                  aria-label="删除"
                  onClick={onDelete}
                >
                  <Trash2 className="h-4 w-4" />
                  <span className="hidden sm:inline">删除</span>
                </Button>
              </div>
            ) : null}
            {/* 手机上一行放不下六个按钮（360/390px 会把“PDF 版式预览”挤出屏幕）：
                下载、预览与管理收进“更多”，菜单可触摸也可键盘操作。 */}
            {data.has_markdown || (data.has_original && isAuthenticated) || isAdmin || revisionSubmissionId ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 shrink-0 text-muted-foreground sm:hidden"
                    aria-label="更多操作：下载与预览"
                  >
                    <MoreHorizontal className="h-5 w-5" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-48">
                  {data.has_markdown ? (
                    <>
                      <DropdownMenuItem
                        onSelect={() => {
                          void downloadCatalogArtifactWithFeedback({ resourceId: data.id, format: 'pdf', title: data.title })
                        }}
                      >
                        <FileDown className="h-4 w-4" />
                        下载 PDF
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() => {
                          void downloadCatalogArtifactWithFeedback({ resourceId: data.id, format: 'docx', title: data.title })
                        }}
                      >
                        <FileDown className="h-4 w-4" />
                        下载 Word
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setPreviewOpen(true)}>
                        <FileText className="h-4 w-4" />
                        PDF 版式预览
                      </DropdownMenuItem>
                    </>
                  ) : null}
                  {data.has_original && isAuthenticated ? (
                    <DropdownMenuItem
                      onSelect={() => {
                        void downloadCatalogArtifactWithFeedback({
                          resourceId: data.id,
                          format: 'original',
                          title: data.title,
                        })
                      }}
                    >
                      <FileDown className="h-4 w-4" />
                      下载作者原件
                    </DropdownMenuItem>
                  ) : null}
                  {revisionSubmissionId ? (
                    <>
                      {data.has_markdown ? <DropdownMenuSeparator /> : null}
                      <DropdownMenuItem
                        onSelect={() => {
                          void navigate({ to: '/submissions/revise', search: { id: revisionSubmissionId } })
                        }}
                      >
                        <FilePenLine className="h-4 w-4" />
                        修订这篇文章
                      </DropdownMenuItem>
                    </>
                  ) : null}
                  {isAdmin ? (
                    <>
                      {data.has_markdown ? <DropdownMenuSeparator /> : null}
                      <DropdownMenuItem onSelect={onEdit}>
                        <Pencil className="h-4 w-4" />
                        编辑
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={onDelete} className="text-destructive focus:text-destructive">
                        <Trash2 className="h-4 w-4" />
                        删除
                      </DropdownMenuItem>
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            {showRail && toc.length > 2 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" className="tools-place" data-i18n-skip>
                    {structure && <RingMark structure={structure} lit={place.lit} progress={progress} />}
                    <span className="sr-only">{en ? 'Contents:' : '目录：'}</span>
                    <span>{toc.find((item) => item.id === place.current)?.text ?? (en ? 'Contents' : '目录')}</span>
                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="tools-contents" data-i18n-skip>
                  {toc.map((item) => (
                    <DropdownMenuItem key={item.id} data-lit={item.id === place.current || undefined} aria-current={item.id === place.current ? 'true' : undefined}
                      onSelect={() => { window.setTimeout(() => jumpTo(document.getElementById(item.id)), 60) }}>{item.text}</DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
      </div>

      <div className={cn(!showRail && 'fun-layout')}>
      <div className={cn('fun-body', showRail && 'fun-body-rail')}>
        {manageBar}
        <article id="article">
          {fatal ? (
            guestBlocked ? (
              <Card className="border-margin-ink-soft bg-margin-paper">
                <CardContent className="space-y-3 py-8 text-center">
                  <p className="text-sm text-muted-foreground">登录后可以读全文，也能在页边提问。</p>
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button asChild size="sm">
                      <Link to="/login" search={{ redirect: location.pathname }}>
                        <LogIn className="h-4 w-4" />
                        登录
                      </Link>
                    </Button>
                    <Button asChild size="sm" variant="outline">
                      <Link to="/register">注册</Link>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ) : (
              <Card>
                <CardContent className="py-8 text-center text-sm text-muted-foreground">
                  这篇的正文暂时打不开。可以稍后刷新，或者去讨论问答催更。
                </CardContent>
              </Card>
            )
          ) : (
            <div ref={setWrapperEl} className="relative">
              <ManuscriptView
                resourceId={data.id}
                initialPercent={progress}
                onProgress={() => {}}
                hideTocNav
                useWindowScroll
                contentCategory={data.content_category}
                contentTrack={data.content_track}
                abstract={data.abstract}
                title={data.title}
                onFatalError={setFatal}
                onTocReady={setToc}
                onArticleElement={setArticleEl}
              />
              {bodyReady ? (
                <MarginLayer
                  wrapper={wrapperEl}
                  article={articleEl}
                  groups={grouped.anchored}
                  activeKey={activeKey}
                  onActivate={setActiveKey}
                  onOpenGroup={setSheetKey}
                  onCompose={openComposer}
                  draftPassage={draftPassage}
                  canWrite={canWrite}
                  showRail={showRail}
                  workLang={workLang}
                  focusKey={focusKey}
                  onFocused={clearFocus}
                  onLocated={onLocated}
                />
              ) : null}
            </div>
          )}
        </article>
      </div>
      {/* The same place as on a research paper. Signed-in readers have the margin notes there, and the contents in the toolbar above. */}
      {!showRail && toc.length > 2 && <aside className="paper-rail" data-i18n-skip>
        {structure && <RingMark structure={structure} lit={place.lit} progress={progress} />}
        <nav aria-label={en ? 'Contents' : '目录'}><h2>{en ? 'Contents' : '目录'}</h2>
          {toc.map((item) => <button key={item.id} data-lit={item.id === place.current || undefined} aria-current={item.id === place.current ? 'true' : undefined} onClick={() => jumpTo(document.getElementById(item.id))}>{item.text}</button>)}</nav>
      </aside>}
      </div>

      <div className="tool tool-between fun-end">
        {(data.tags?.length ?? 0) > 0 ? (
          <div className="flex flex-wrap gap-2">
            {data.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-full border px-3 py-1 text-xs"
              >
                #{tag}
              </span>
            ))}
          </div>
        ) : null}

        <MarginsSection
          groups={grouped.anchored}
          whole={grouped.whole}
          hidden={grouped.hidden}
          located={located}
          railShowsAnchored={showRail}
          canWrite={canWrite && bodyReady}
          isAuthenticated={isAuthenticated}
          loading={marginsQ.isLoading}
          workLang={workLang}
          loginRedirect={location.pathname}
          onCompose={openComposer}
          onShowPassage={setFocusKey}
          focusTopicId={deepTopic || null}
        />

        <p className="mt-8 border-t pt-4 text-[11px] leading-5 text-muted-foreground">
          自由创作：不计分、不进站内热度、不走互评；内容只代表作者本人，不代表社区立场。虚构、夸张或整活请在正文里说清楚，别让读者当真。
        </p>

        <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
          <DialogContent mobileFullscreen mobilePadding={0} className="flex h-[82dvh] max-h-none w-auto max-w-none flex-col overflow-hidden rounded-2xl p-0 shadow-2xl sm:h-[86dvh] sm:max-h-[86dvh] sm:w-full sm:max-w-5xl sm:rounded-lg">
            <DialogHeader className="border-b px-4 py-3">
              <DialogTitle className="text-sm">PDF 版式预览 · 与下载件同源</DialogTitle>
            </DialogHeader>
            <div className="min-h-0 flex-1 p-2">
              {previewOpen && <PdfImagePreview resourceId={data.id} version="21" />}
            </div>
          </DialogContent>
        </Dialog>

      </div>
      <div data-article-end aria-hidden="true" className="h-px" />
      <section className="sheet fun-end">
        <h2>回应</h2>
        <Comments resourceId={data.id} title={data.title} />
      </section>
      <div>

        <MarginComposer
          open={composer.open}
          onOpenChange={(open) => setComposer((prev) => ({ ...prev, open }))}
          resourceId={data.id}
          workTitle={data.title}
          workLang={workLang}
          initialPassage={composer.passage}
          startPicking={composer.pick}
          choices={choices}
          onPassageChange={setDraftPassage}
          onPublished={(topic) => {
            const key = topicGroupKey(topic)
            if (key) {
              setActiveKey(key)
              window.setTimeout(() => setFocusKey(key), 350)
            } else {
              window.setTimeout(() => scrollToMargins(topic.id), 350)
            }
          }}
        />
        <MarginThreadsSheet
          group={grouped.anchored.find((g) => g.key === sheetKey) ?? null}
          open={sheetKey !== null}
          onOpenChange={(open) => {
            if (!open) setSheetKey(null)
          }}
          canWrite={canWrite}
          workLang={workLang}
          onCompose={(passage) => openComposer(passage)}
        />
      </div>
    </div>
  )
}
