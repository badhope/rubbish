import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  Clock,
  ExternalLink,
  Link2,
  PenLine,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/common/page-header'
import { InlineLoading } from '@/components/common/state'
import { useAuth } from '@/hooks/use-auth'
import { usePublicReadAccess } from '@/hooks/use-public-access'
import { useLang } from '@/lib/i18n'
import { formatDay } from '@/sec6/format'
import { GuestGate } from '@/sec6/home/guest-gate'
import {
  httpStatus,
  perspectiveProblem,
  usePerspectiveArticle,
  usePerspectiveArticles,
  usePerspectiveIssue,
  usePerspectiveIssues,
} from './api'
import {
  formatIssueDate,
  itemHasContent,
  isSafeHttpUrl,
  parseArticleBody,
  readingStats,
  sourceHost,
  validIssueDate,
  type ArticleBlock,
  type PerspectiveItem,
  type PerspectivePost,
} from './types'

function stamp(iso: string | null | undefined, en: boolean): string {
  return formatDay(iso, en)
}

function usesReducedMotion(): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
}

function PublicGate({ children }: { children: React.ReactNode }) {
  const en = useLang() === 'en'
  const { canRead, wallKnown, capabilities } = usePublicReadAccess()
  if (canRead) return <>{children}</>
  if (!wallKnown && capabilities.isLoading) {
    return <div className="front-empty" role="status"><InlineLoading label={en ? 'Checking access…' : '正在确认阅读权限…'} /></div>
  }
  return <GuestGate />
}

function BackLink({ to, label }: { to: '/perspectives' | '/perspectives/daily' | '/perspectives/articles'; label: string }) {
  return (
    <Link to={to} className="masthead-back">
      <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
      {label}
    </Link>
  )
}

function ReadingProgress() {
  const en = useLang() === 'en'
  const [progress, setProgress] = useState(0)
  useEffect(() => {
    let frame = 0
    const update = () => {
      frame = 0
      const root = document.documentElement
      const max = root.scrollHeight - window.innerHeight
      setProgress(max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0)
    }
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [])
  const percent = Math.round(progress * 100)
  return (
    <div
      className="persp-progress"
      role="progressbar"
      aria-label={en ? 'Reading progress' : '阅读进度'}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
    >
      <span style={{ transform: `scaleX(${progress})` }} />
    </div>
  )
}

function ShareButton({ path, title }: { path: string; title?: string }) {
  const en = useLang() === 'en'
  const [copied, setCopied] = useState(false)
  const share = async () => {
    const url = typeof window === 'undefined' ? path : `${window.location.origin}${path}`
    const shareTitle = title?.trim() || (en ? 'Future Outlook' : '未来展望')
    if (typeof navigator !== 'undefined' && navigator.share && window.matchMedia?.('(pointer: coarse)').matches) {
      try {
        await navigator.share({ title: shareTitle, url })
        return
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return
      }
    }
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
      toast.success(en ? 'Link copied' : '链接已复制')
    } catch {
      toast.error(en ? 'Could not copy the link. Copy it from the address bar.' : '无法自动复制，请从地址栏复制链接。')
    }
  }
  return (
    <button type="button" className="persp-share-btn" onClick={() => void share()} aria-label={en ? 'Share this page' : '分享本页'}>
      {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Link2 className="h-4 w-4" aria-hidden="true" />}
      {copied ? (en ? 'Copied' : '已复制') : (en ? 'Share' : '分享')}
    </button>
  )
}

function SourceLink({ source, url }: { source: string; url?: string }) {
  const en = useLang() === 'en'
  if (!source) return null
  if (url && isSafeHttpUrl(url)) {
    const host = sourceHost(url)
    const showHost = Boolean(host) && !source.toLowerCase().includes(host.toLowerCase())
    return (
      <a className="persp-source-link" href={url} target="_blank" rel="noopener noreferrer">
        <span>{source}</span>
        {showHost && <small>{host}</small>}
        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="sr-only">{en ? ' (opens in a new tab)' : '（新窗口打开）'}</span>
      </a>
    )
  }
  return <span className="persp-source-plain">{source}</span>
}

function ReadingMeta({ text }: { text: string }) {
  const en = useLang() === 'en'
  const stats = readingStats(text)
  if (stats.chars === 0) return null
  return (
    <span className="persp-reading-meta">
      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
      {en ? `${stats.minutes} min read · ${stats.chars} chars` : `约 ${stats.minutes} 分钟读完 · ${stats.chars} 字`}
    </span>
  )
}

function ArticleBlocks({ blocks }: { blocks: ArticleBlock[] }) {
  return (
    <>
      {blocks.map((block, index) => {
        if (block.type === 'heading') return <h2 key={index} className="persp-prose-heading">{block.text}</h2>
        if (block.type === 'subheading') return <h3 key={index} className="persp-prose-subheading">{block.text}</h3>
        if (block.type === 'quote') return <blockquote key={index} className="persp-prose-quote">{block.text}</blockquote>
        return <p key={index}>{block.text}</p>
      })}
    </>
  )
}

/** The single rendering used by public pages, the front card and the editor preview. */
export function PerspectiveDailyView({
  issueDate,
  title,
  summary,
  body,
  items,
  publishedAt,
  preview = false,
  publicPath,
  adminEdit,
  status,
}: {
  issueDate: string | null
  title: string
  summary: string
  body?: string
  items: PerspectiveItem[]
  publishedAt?: string | null
  preview?: boolean
  publicPath?: string
  adminEdit?: string
  status?: 'draft' | 'published'
}) {
  const en = useLang() === 'en'
  const shown = useMemo(() => items.filter(itemHasContent), [items])
  const readingText = [summary, body ?? '', ...shown.flatMap((item) => [item.title, item.summary, item.comment ?? ''])].join(' ')
  const bodyBlocks = useMemo(() => parseArticleBody(body ?? ''), [body])
  return (
    <article className="persp-view persp-daily-view" data-preview={preview ? 'true' : undefined}>
      <header className="persp-view-head">
        <p className="persp-kicker"><CalendarDays className="h-4 w-4" aria-hidden="true" /> {formatIssueDate(issueDate, en) || (en ? 'Daily five' : '每日科研五条')}</p>
        <h1>{title || (en ? 'Daily Research Five' : '每日科研五条')}</h1>
        {summary && <p className="persp-view-summary">{summary}</p>}
        <div className="persp-view-meta">
          <span>{en ? 'Future Outlook · Daily five' : '未来展望 · 每日科研五条'}</span>
          {publishedAt && <span><time dateTime={publishedAt}>{formatDay(publishedAt, en)}</time></span>}
          <ReadingMeta text={readingText} />
          {status === 'draft' && <span className="persp-badge persp-badge-draft">{en ? 'Preview (draft)' : '预览（草稿）'}</span>}
          {status === 'published' && <span className="persp-badge persp-badge-live">{en ? 'Published' : '已发布'}</span>}
          <span className="persp-view-actions">
            {publicPath && !preview && <ShareButton path={publicPath} title={title} />}
            {adminEdit && !preview && (
              <Link to="/studio/perspectives" search={{ edit: adminEdit }} className="persp-edit-link">
                <PenLine className="h-4 w-4" aria-hidden="true" />{en ? 'Edit' : '编辑'}
              </Link>
            )}
          </span>
        </div>
      </header>

      {shown.length > 0 ? (
        <ol className="persp-daily-list">
          {shown.map((item, index) => (
            <li
              key={index}
              id={`persp-item-${index + 1}`}
              className="persp-daily-item"
              style={{ '--persp-i': Math.min(index, 8) } as CSSProperties}
            >
              <span className="persp-daily-no" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
              <div className="persp-daily-body">
                {item.title.trim() && <h2>{item.title.trim()}</h2>}
                {item.summary.trim() && <p className="persp-daily-summary">{item.summary.trim()}</p>}
                {item.source.trim() && (
                  <p className="persp-daily-source">
                    <span>{en ? 'Source' : '来源'}</span>
                    <SourceLink source={item.source.trim()} url={item.sourceUrl} />
                  </p>
                )}
                {item.comment?.trim() && (
                  <blockquote className="persp-daily-comment">
                    <span>{en ? 'Editor’s note' : '编者按'}</span>
                    {item.comment.trim()}
                  </blockquote>
                )}
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="persp-view-empty">{en ? 'No complete items yet.' : '还没有可展示的条目。'}</p>
      )}

      {bodyBlocks.length > 0 && (
        <div className="persp-view-body">
          <ArticleBlocks blocks={bodyBlocks} />
        </div>
      )}
    </article>
  )
}

/** Ordinary Future Outlook article, shared by public page and preview. */
export function PerspectiveArticleView({
  title,
  summary,
  body,
  publishedAt,
  preview = false,
  publicPath,
  adminEdit,
  status,
}: {
  title: string
  summary: string
  body: string
  publishedAt?: string | null
  preview?: boolean
  publicPath?: string
  adminEdit?: string
  status?: 'draft' | 'published'
}) {
  const en = useLang() === 'en'
  const blocks = useMemo(() => parseArticleBody(body), [body])
  const readingText = [title, summary, body].join(' ')
  return (
    <article className="persp-view persp-article-view" data-preview={preview ? 'true' : undefined}>
      <header className="persp-view-head">
        <p className="persp-kicker"><Sparkles className="h-4 w-4" aria-hidden="true" /> {en ? 'Future Outlook · Essay' : '未来展望 · 文章'}</p>
        <h1>{title || (en ? 'Untitled essay' : '未命名文章')}</h1>
        {summary && <p className="persp-view-summary">{summary}</p>}
        <div className="persp-view-meta">
          {publishedAt && <span><time dateTime={publishedAt}>{formatDay(publishedAt, en)}</time></span>}
          <ReadingMeta text={readingText} />
          {status === 'draft' && <span className="persp-badge persp-badge-draft">{en ? 'Preview (draft)' : '预览（草稿）'}</span>}
          {status === 'published' && <span className="persp-badge persp-badge-live">{en ? 'Published' : '已发布'}</span>}
          <span className="persp-view-actions">
            {publicPath && !preview && <ShareButton path={publicPath} title={title} />}
            {adminEdit && !preview && (
              <Link to="/studio/perspectives" search={{ edit: adminEdit }} className="persp-edit-link">
                <PenLine className="h-4 w-4" aria-hidden="true" />{en ? 'Edit' : '编辑'}
              </Link>
            )}
          </span>
        </div>
      </header>
      {blocks.length > 0 ? (
        <div className="persp-view-body persp-article-body">
          <ArticleBlocks blocks={blocks} />
        </div>
      ) : (
        <p className="persp-view-empty">{en ? 'This essay has no body yet.' : '这篇文章还没有正文。'}</p>
      )}
    </article>
  )
}

function EmptyIssuesPanel({ en, isAdmin, compact = false }: { en: boolean; isAdmin: boolean; compact?: boolean }) {
  return (
    <div className={compact ? 'persp-front-empty persp-empty-stage is-compact' : 'persp-front-empty persp-empty-stage'}>
      <div className="persp-empty-orbit" aria-hidden="true">
        <span className="persp-empty-orbit-label">FUTURE OUTLOOK</span>
        <div className="persp-empty-five">
          {[1, 2, 3, 4, 5].map((number) => <span key={number}>{String(number).padStart(2, '0')}</span>)}
        </div>
      </div>
      <h3>{en ? 'The first issue is being prepared' : '第一期正在准备中'}</h3>
      <p>{en
        ? 'Once the editorial desk publishes the first issue, five research notes a day will be archived here by date.'
        : '编辑部发布第一期后，每天五条科研短讯会在这里按日期归档。'}</p>
      <div className="persp-empty-pillars">
        <span><strong>{en ? 'Five notes' : '每日五条'}</strong>{en ? 'a day' : '科研短讯'}</span>
        <span><strong>{en ? 'Sources' : '来源可核'}</strong>{en ? 'linked out' : '原始出处'}</span>
        <span><strong>{en ? 'One URL' : '按日归档'}</strong>{en ? 'per date' : '固定链接'}</span>
      </div>
      {isAdmin && (
        <Link to="/studio/perspectives" search={{ edit: 'new', kind: 'daily' }} className="act-solid">
          <PenLine className="h-4 w-4" aria-hidden="true" />{en ? 'Write the first issue' : '写第一期'}
        </Link>
      )}
    </div>
  )
}

function monthLabel(value: string, en: boolean): string {
  const match = /^(\d{4})-(\d{2})$/.exec(value)
  if (!match) return value
  if (en) {
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1))
    return date.toLocaleDateString('en-GB', { timeZone: 'UTC', month: 'long', year: 'numeric' })
  }
  return `${match[1]} 年 ${Number(match[2])} 月`
}

function ArchiveSearch({ value, onChange, placeholder, label, clearLabel }: { value: string; onChange: (value: string) => void; placeholder: string; label: string; clearLabel: string }) {
  return (
    <label className="persp-search-field">
      <Search className="h-4 w-4" aria-hidden="true" />
      <span className="sr-only">{label}</span>
      <input type="search" value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} />
      {value && (
        <button type="button" onClick={() => onChange('')} aria-label={clearLabel}>×</button>
      )}
    </label>
  )
}

/** Latest daily issue and recent essays at the top of the Perspectives front page. */
export function PerspectiveFront() {
  const en = useLang() === 'en'
  const { canRead } = usePublicReadAccess()
  const { isAuthenticated, user } = useAuth()
  const isAdmin = Boolean(isAuthenticated && user?.is_admin)
  const issues = usePerspectiveIssues(50, 0, canRead)
  const articles = usePerspectiveArticles(3, 0, canRead)
  if (!canRead) return null
  const latest = issues.data?.items?.[0]
  const olderIssues = (issues.data?.items ?? []).slice(1, 4)
  const articleItems = articles.data?.items ?? []
  const loading = issues.isPending || articles.isPending
  const issuesUnavailable = issues.isError && !latest
  const articlesUnavailable = articles.isError && articleItems.length === 0
  const bothFailed = issuesUnavailable && articles.isError

  return (
    <section className="persp-front" aria-labelledby="persp-front-title">
      <div className="persp-front-head">
        <div>
          <p className="persp-kicker"><Sparkles className="h-4 w-4" aria-hidden="true" /> FUTURE OUTLOOK · DAILY FIVE</p>
          <h2 id="persp-front-title">{en ? 'Daily Research Five' : '每日科研五条'}</h2>
          <p>{en ? 'Five research notes a day, dated in Asia/Shanghai and archived by issue. Essays and ordinary articles live beside them.' : '每天五条科研短讯，按北京时间归档；普通展望文章与往期日刊并列发布。'}</p>
        </div>
        <Link to="/perspectives/daily" className="persp-front-archive">
          {en ? 'Issue archive' : '往期归档'} <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>

      {loading ? (
        <div className="persp-front-grid" aria-busy="true" aria-label={en ? 'Loading Future Outlook' : '正在加载未来展望'}>
          <div className="persp-card persp-skeleton-card"><span className="persp-sk persp-sk-sm" /><span className="persp-sk persp-sk-title" /><span className="persp-sk persp-sk-line" /><span className="persp-sk persp-sk-line short" /></div>
          <div className="persp-card persp-skeleton-card"><span className="persp-sk persp-sk-title" /><span className="persp-sk persp-sk-line" /><span className="persp-sk persp-sk-line short" /></div>
        </div>
      ) : bothFailed ? (
        <div className="persp-front-empty" role="alert">
          <p>{en ? 'Future Outlook could not be loaded.' : '未来展望暂时没有加载出来。'}</p>
          <button type="button" onClick={() => { void issues.refetch(); void articles.refetch() }}><RefreshCw className="h-4 w-4" aria-hidden="true" />{en ? 'Try again' : '重试'}</button>
        </div>
      ) : (
        <>
          {latest ? (
            <div className="persp-front-grid">
              <article className="persp-card persp-latest-card">
                <div className="persp-latest-top">
                  <span className="persp-date-chip"><CalendarDays className="h-4 w-4" aria-hidden="true" />{formatIssueDate(latest.issueDate, en)}</span>
                  <span className="persp-item-count">{en ? `${latest.itemCount} items` : `${latest.itemCount} 条`}</span>
                </div>
                <h3><Link to="/perspectives/daily/$date" params={{ date: latest.issueDate ?? '' }}>{latest.title}</Link></h3>
                {latest.summary && <p className="persp-latest-summary">{latest.summary}</p>}
                <LatestItems issueDate={latest.issueDate} />
                <div className="persp-card-foot">
                  <Link to="/perspectives/daily/$date" params={{ date: latest.issueDate ?? '' }} className="act-solid">
                    {en ? 'Read this issue' : '阅读本期'} <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </div>
              </article>
              <aside className="persp-side">
                <div className="persp-side-block">
                  <h3>{en ? 'Essays' : '展望文章'}</h3>
                  {articlesUnavailable ? (
                    <div className="persp-side-error" role="alert">
                      <p>{en ? 'Essays could not be loaded.' : '展望文章暂时没有加载出来。'}</p>
                      <button type="button" onClick={() => { void articles.refetch() }}>
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />{en ? 'Try again' : '重试'}
                      </button>
                    </div>
                  ) : articleItems.length > 0 ? (
                    <ul className="persp-article-list">
                      {articleItems.map((article) => (
                        <li key={article.id}>
                          <Link to="/perspectives/articles/$slug" params={{ slug: article.slug }}>
                            <span className="persp-article-date">{formatIssueDate(article.issueDate, en) || stamp(article.publishedAt, en)}</span>
                            <strong>{article.title}</strong>
                            {article.summary && <span className="persp-article-dek">{article.summary}</span>}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="persp-side-empty">{en ? 'No essays published yet.' : '还没有公开的展望文章。'}</p>
                  )}
                  <Link to="/perspectives/articles" className="persp-side-more">{en ? 'All essays' : '全部文章'} <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
                </div>
                {olderIssues.length > 0 && (
                  <div className="persp-side-block persp-side-issues">
                    <h3>{en ? 'Recent issues' : '近期日刊'}</h3>
                    <ol>
                      {olderIssues.map((issue) => (
                        <li key={issue.id}>
                          <Link to="/perspectives/daily/$date" params={{ date: issue.issueDate ?? '' }}>
                            <time dateTime={issue.issueDate ?? undefined}>{formatIssueDate(issue.issueDate, en)}</time>
                            <strong>{issue.title}</strong>
                          </Link>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </aside>
            </div>
          ) : issuesUnavailable ? (
            <div className="persp-front-empty" role="alert">
              <p>{en ? 'Daily issues could not be loaded.' : '每日科研五条暂时没有加载出来。'}</p>
              <button type="button" onClick={() => { void issues.refetch() }}><RefreshCw className="h-4 w-4" aria-hidden="true" />{en ? 'Try again' : '重试'}</button>
            </div>
          ) : (
            <EmptyIssuesPanel en={en} isAdmin={isAdmin} />
          )}

          {!latest && articlesUnavailable && !bothFailed && (
            <div className="persp-front-empty persp-front-error-secondary" role="alert">
              <p>{en ? 'Essays could not be loaded.' : '展望文章暂时没有加载出来。'}</p>
              <button type="button" onClick={() => { void articles.refetch() }}><RefreshCw className="h-4 w-4" aria-hidden="true" />{en ? 'Try again' : '重试'}</button>
            </div>
          )}

          {!latest && articleItems.length > 0 && (
            <div className="persp-front-essays">
              <div className="persp-front-head persp-front-head-small">
                <div><p className="persp-kicker"><Sparkles className="h-4 w-4" aria-hidden="true" /> ESSAYS</p><h2>{en ? 'Published essays' : '已公开的展望文章'}</h2></div>
                <Link to="/perspectives/articles" className="persp-front-archive">{en ? 'All essays' : '全部文章'} <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
              </div>
              <ul className="persp-essay-cards">
                {articleItems.map((article) => (
                  <li key={article.id}>
                    <Link to="/perspectives/articles/$slug" params={{ slug: article.slug }}>
                      <span className="persp-article-date">{formatDay(article.publishedAt, en)}</span>
                      <strong>{article.title}</strong>
                      {article.summary && <span>{article.summary}</span>}
                      <em>{en ? 'Read essay' : '阅读文章'} <ArrowRight className="h-4 w-4" aria-hidden="true" /></em>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  )
}

/** A read-only preview of the latest issue's items; each row links to its anchored item on the issue page. */
function LatestItems({ issueDate }: { issueDate: string | null }) {
  const en = useLang() === 'en'
  const issue = usePerspectiveIssue(issueDate ?? undefined, Boolean(issueDate))
  if (issue.isPending) return <div className="persp-latest-items" aria-busy="true"><span className="persp-sk persp-sk-line" /><span className="persp-sk persp-sk-line short" /></div>
  if (!issue.data) return null
  const items = issue.data.items.filter(itemHasContent).slice(0, 5)
  const total = issue.data.items.filter(itemHasContent).length
  return (
    <>
      <ol className="persp-latest-items">
        {items.map((item, index) => (
          <li key={index}>
            <Link to="/perspectives/daily/$date" params={{ date: issueDate ?? '' }} hash={`persp-item-${index + 1}`} className="persp-latest-item">
              <span className="persp-latest-no" aria-hidden="true">{index + 1}</span>
              <span className="persp-latest-copy">
                <strong>{item.title}</strong>
                {item.summary && <span className="persp-latest-dek">{item.summary}</span>}
                <small>{item.source}{item.sourceUrl && sourceHost(item.sourceUrl) ? ` · ${sourceHost(item.sourceUrl)}` : ''}</small>
              </span>
              <ArrowRight className="persp-latest-arrow h-4 w-4" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ol>
      {total > items.length && (
        <Link to="/perspectives/daily/$date" params={{ date: issueDate ?? '' }} className="persp-latest-more">
          {en ? `+${total - items.length} more in this issue` : `本期还有 ${total - items.length} 条`} <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      )}
    </>
  )
}

export function PerspectiveDailyArchivePage() {
  const en = useLang() === 'en'
  const { isAuthenticated, user } = useAuth()
  const isAdmin = Boolean(isAuthenticated && user?.is_admin)
  const query = usePerspectiveIssues(50, 0)
  const [search, setSearch] = useState('')
  const [month, setMonth] = useState('all')
  const all = useMemo(() => query.data?.items ?? [], [query.data?.items])
  const months = useMemo(() => Array.from(new Set(all.map((item) => (item.issueDate ?? '').slice(0, 7)).filter(Boolean))), [all])
  const needle = search.trim().toLowerCase()
  const filtered = useMemo(() => all.filter((issue) => {
    if (month !== 'all' && (issue.issueDate ?? '').slice(0, 7) !== month) return false
    if (!needle) return true
    return `${issue.title} ${issue.summary} ${issue.issueDate ?? ''}`.toLowerCase().includes(needle)
  }), [all, month, needle])
  const grouped = useMemo(() => {
    const map = new Map<string, typeof filtered>()
    for (const issue of filtered) {
      const key = (issue.issueDate ?? '').slice(0, 7) || 'unknown'
      map.set(key, [...(map.get(key) ?? []), issue])
    }
    return Array.from(map.entries())
  }, [filtered])
  const hasFilters = Boolean(needle) || month !== 'all'

  return (
    <PublicGate>
      <div className="persp-page" data-i18n-skip>
        <PageHeader
          title={en ? 'Daily Research Five · Archive' : '每日科研五条 · 往期归档'}
          description={en ? 'Every published issue has one canonical page by date (Asia/Shanghai).' : '每个日期只有一个正式日刊链接，按北京时间归档。'}
          back={<BackLink to="/perspectives" label={en ? 'Future Outlook' : '未来展望'} />}
          actions={<Link to="/perspectives/articles" className="persp-head-link">{en ? 'Essays' : '展望文章'} <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>}
        />
        {query.isPending ? (
          <div className="persp-loading" role="status"><InlineLoading label={en ? 'Loading issues…' : '正在读取往期…'} /></div>
        ) : query.isError ? (
          <div className="persp-front-empty" role="alert">
            <p>{perspectiveProblem(query.error, en)}</p>
            <button type="button" onClick={() => void query.refetch()}><RefreshCw className="h-4 w-4" aria-hidden="true" />{en ? 'Try again' : '重试'}</button>
          </div>
        ) : all.length === 0 ? (
          <EmptyIssuesPanel en={en} isAdmin={isAdmin} compact />
        ) : (
          <>
            <div className="persp-archive-tools">
              <ArchiveSearch value={search} onChange={(value) => { setSearch(value); setMonth('all') }} placeholder={en ? 'Search title or summary' : '搜索标题、导语或日期'} label={en ? 'Search issues' : '搜索往期'} clearLabel={en ? 'Clear search' : '清除搜索'} />
              <div className="persp-filter-chips" role="group" aria-label={en ? 'Filter by month' : '按月份筛选'}>
                <button type="button" aria-pressed={month === 'all'} onClick={() => setMonth('all')}>{en ? 'All' : '全部'}</button>
                {months.map((item) => (
                  <button key={item} type="button" aria-pressed={month === item} onClick={() => setMonth(item)}>{monthLabel(item, en)}</button>
                ))}
              </div>
              <span className="persp-archive-count" aria-live="polite">{hasFilters ? (en ? `${filtered.length} of ${all.length} issues` : `筛出 ${filtered.length} / 共 ${all.length} 期`) : (en ? `${all.length} issues` : `共 ${all.length} 期`)}</span>
            </div>
            {filtered.length === 0 ? (
              <div className="persp-front-empty persp-empty-stage is-compact">
                <h3>{en ? 'No issues match those filters' : '没有符合条件的往期'}</h3>
                <p>{en ? 'Try another keyword or clear the month filter.' : '换一个关键词，或清除月份筛选。'}</p>
                <button type="button" onClick={() => { setSearch(''); setMonth('all') }}>{en ? 'Clear filters' : '清除筛选'}</button>
              </div>
            ) : (
              <div className="persp-archive-groups">
                {grouped.map(([key, issues]) => (
                  <section key={key} className="persp-archive-group" aria-label={monthLabel(key, en)}>
                    <h2 className="persp-archive-month"><span>{monthLabel(key, en)}</span><em>{en ? `${issues.length} issues` : `${issues.length} 期`}</em></h2>
                    <ol className="persp-archive-list persp-grid-2">
                      {issues.map((issue) => (
                        <li key={issue.id}>
                          <Link to="/perspectives/daily/$date" params={{ date: issue.issueDate ?? '' }} className="persp-archive-card">
                            <span className="persp-date-chip"><CalendarDays className="h-4 w-4" aria-hidden="true" />{formatIssueDate(issue.issueDate, en)}</span>
                            <strong>{issue.title}</strong>
                            {issue.summary && <span className="persp-archive-dek">{issue.summary}</span>}
                            <span className="persp-archive-foot">
                              <span>{en ? `${issue.itemCount} items` : `${issue.itemCount} 条`}</span>
                              <span className="persp-archive-enter">{en ? 'Read issue' : '阅读本期'} <ArrowRight className="h-4 w-4" aria-hidden="true" /></span>
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ol>
                  </section>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </PublicGate>
  )
}

function IssueOutline({ items }: { items: PerspectiveItem[] }) {
  const en = useLang() === 'en'
  const [active, setActive] = useState('persp-item-1')
  const itemCount = items.length
  useEffect(() => {
    let frame = 0
    const update = () => {
      frame = 0
      if (itemCount === 0) return
      const root = document.documentElement
      const atBottom = window.innerHeight + window.scrollY >= root.scrollHeight - 8
      if (atBottom) {
        setActive(`persp-item-${itemCount}`)
        return
      }
      // The item whose heading has crossed the upper reading line is the one being read.
      const anchor = Math.min(160, window.innerHeight * 0.22)
      let current = 'persp-item-1'
      for (let index = 0; index < itemCount; index += 1) {
        const element = document.getElementById(`persp-item-${index + 1}`)
        if (element && element.getBoundingClientRect().top <= anchor) current = `persp-item-${index + 1}`
      }
      setActive(current)
    }
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [itemCount])

  const jump = (event: React.MouseEvent<HTMLAnchorElement>, id: string) => {
    event.preventDefault()
    const element = document.getElementById(id)
    if (!element) return
    element.scrollIntoView({ behavior: usesReducedMotion() ? 'auto' : 'smooth', block: 'start' })
    setActive(id)
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}#${id}`)
  }

  return (
    <nav className="persp-outline" aria-label={en ? 'Items in this issue' : '本期条目导航'}>
      <p className="persp-outline-title">{en ? 'In this issue' : '本期条目'}</p>
      <ol>
        {items.map((item, index) => {
          const id = `persp-item-${index + 1}`
          return (
            <li key={id}>
              <a href={`#${id}`} className={active === id ? 'is-active' : undefined} aria-current={active === id ? 'location' : undefined} onClick={(event) => jump(event, id)}>
                <span aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
                <strong>{item.title.trim() || item.summary.trim() || (en ? `Item ${index + 1}` : `第 ${index + 1} 条`)}</strong>
              </a>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

export function PerspectiveDailyPage({ date }: { date: string }) {
  const en = useLang() === 'en'
  const { isAuthenticated, user } = useAuth()
  const isAdmin = Boolean(isAuthenticated && user?.is_admin)
  const valid = validIssueDate(date)
  const query = usePerspectiveIssue(valid ? date : undefined, valid)
  const archive = usePerspectiveIssues(50, 0, valid && httpStatus(query.error) !== 404)
  const back = <BackLink to="/perspectives/daily" label={en ? 'Issue archive' : '往期归档'} />

  useEffect(() => {
    if (!query.data || typeof window === 'undefined') return
    const match = /^#persp-item-(\d+)$/.exec(window.location.hash)
    if (!match) return
    const timer = window.setTimeout(() => {
      const element = document.getElementById(`persp-item-${match[1]}`)
      element?.scrollIntoView({ behavior: usesReducedMotion() ? 'auto' : 'smooth', block: 'start' })
    }, 80)
    return () => window.clearTimeout(timer)
  }, [query.data])

  if (!valid || httpStatus(query.error) === 404) {
    return (
      <PublicGate>
        <div className="persp-page" data-i18n-skip>
          <PageHeader title={en ? 'This issue is not published' : '这一期没有公开'} back={back} />
          <div className="persp-front-empty">
            <div className="persp-empty-mark" aria-hidden="true"><CalendarDays className="h-6 w-6" /></div>
            <h3>{en ? 'Nothing is published for this date' : '这个日期没有已发布的日刊'}</h3>
            <p>{en ? 'It may be a draft, withdrawn, or the date format is not valid (YYYY-MM-DD).' : '它可能还是草稿、已经撤回，或者日期格式不是 YYYY-MM-DD。'}</p>
            <Link to="/perspectives/daily" className="act-solid">{en ? 'Back to archive' : '回到往期归档'}</Link>
          </div>
        </div>
      </PublicGate>
    )
  }
  const displayed = (query.data?.items ?? []).filter(itemHasContent)
  return (
    <PublicGate>
      <div className="persp-page" data-i18n-skip>
        <ReadingProgress />
        <div className="persp-detail-back">{back}</div>
        {query.isPending ? (
          <div className="persp-loading" role="status"><InlineLoading label={en ? 'Loading issue…' : '正在读取本期…'} /></div>
        ) : query.isError ? (
          <div className="persp-front-empty" role="alert">
            <p>{perspectiveProblem(query.error, en)}</p>
            <button type="button" onClick={() => void query.refetch()}><RefreshCw className="h-4 w-4" aria-hidden="true" />{en ? 'Try again' : '重试'}</button>
          </div>
        ) : query.data ? (
          <div className={displayed.length >= 3 ? 'persp-detail-layout has-outline' : 'persp-detail-layout'}>
            {displayed.length >= 3 && <IssueOutline items={displayed} />}
            <div className="persp-detail-content">
              <PerspectiveDailyView
                issueDate={query.data.issueDate}
                title={query.data.title}
                summary={query.data.summary}
                body={query.data.body}
                items={query.data.items}
                publishedAt={query.data.publishedAt}
                status="published"
                publicPath={`/perspectives/daily/${query.data.issueDate ?? date}`}
                adminEdit={isAdmin ? query.data.id : undefined}
              />
              <IssuePager date={date} issues={archive.data?.items ?? []} />
            </div>
          </div>
        ) : null}
      </div>
    </PublicGate>
  )
}

function IssuePager({ date, issues }: { date: string; issues: NonNullable<ReturnType<typeof usePerspectiveIssues>['data']>['items'] }) {
  const en = useLang() === 'en'
  const index = issues.findIndex((issue) => issue.issueDate === date)
  if (index < 0) return null
  const newer = index > 0 ? issues[index - 1] : undefined
  const older = index < issues.length - 1 ? issues[index + 1] : undefined
  return (
    <nav className="persp-pager" aria-label={en ? 'Adjacent issues' : '前后期'}>
      {newer ? <Link to="/perspectives/daily/$date" params={{ date: newer.issueDate ?? '' }}><small>{en ? 'Newer issue' : '更新一期'}</small><strong>{formatIssueDate(newer.issueDate, en)}</strong></Link> : <span />}
      {older ? <Link to="/perspectives/daily/$date" params={{ date: older.issueDate ?? '' }} className="persp-pager-next"><small>{en ? 'Older issue' : '更早一期'}</small><strong>{formatIssueDate(older.issueDate, en)}</strong></Link> : <span />}
    </nav>
  )
}

export function PerspectiveArticlesArchivePage() {
  const en = useLang() === 'en'
  const query = usePerspectiveArticles(50, 0)
  const [search, setSearch] = useState('')
  const all = useMemo(() => query.data?.items ?? [], [query.data?.items])
  const needle = search.trim().toLowerCase()
  const filtered = useMemo(() => all.filter((article) => !needle || `${article.title} ${article.summary}`.toLowerCase().includes(needle)), [all, needle])
  return (
    <PublicGate>
      <div className="persp-page" data-i18n-skip>
        <PageHeader
          title={en ? 'Future Outlook · Essays' : '未来展望 · 文章'}
          description={en ? 'Ordinary essays published by the editorial desk.' : '编辑部发布的展望文章，与每日科研五条分开归档。'}
          back={<BackLink to="/perspectives" label={en ? 'Future Outlook' : '未来展望'} />}
          actions={<Link to="/perspectives/daily" className="persp-head-link">{en ? 'Daily five' : '每日科研五条'} <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>}
        />
        {query.isPending ? (
          <div className="persp-loading" role="status"><InlineLoading label={en ? 'Loading essays…' : '正在读取文章…'} /></div>
        ) : query.isError ? (
          <div className="persp-front-empty" role="alert">
            <p>{perspectiveProblem(query.error, en)}</p>
            <button type="button" onClick={() => void query.refetch()}><RefreshCw className="h-4 w-4" aria-hidden="true" />{en ? 'Try again' : '重试'}</button>
          </div>
        ) : all.length === 0 ? (
          <div className="persp-front-empty">
            <div className="persp-empty-mark" aria-hidden="true"><Sparkles className="h-6 w-6" /></div>
            <h3>{en ? 'No essays published yet' : '还没有公开的展望文章'}</h3>
            <p>{en ? 'Published essays will be listed here.' : '公开发布的普通展望文章会列在这里。'}</p>
          </div>
        ) : (
          <>
            {all.length > 2 && (
              <div className="persp-archive-tools persp-archive-tools-simple">
                <ArchiveSearch value={search} onChange={setSearch} placeholder={en ? 'Search essays' : '搜索文章标题或摘要'} label={en ? 'Search essays' : '搜索文章'} clearLabel={en ? 'Clear search' : '清除搜索'} />
                <span className="persp-archive-count" aria-live="polite">{needle ? (en ? `${filtered.length} of ${all.length} essays` : `筛出 ${filtered.length} / 共 ${all.length} 篇`) : (en ? `${all.length} essays` : `共 ${all.length} 篇`)}</span>
              </div>
            )}
            {filtered.length === 0 ? (
              <div className="persp-front-empty persp-empty-stage is-compact">
                <h3>{en ? 'No essays match that search' : '没有符合条件的文章'}</h3>
                <button type="button" onClick={() => setSearch('')}>{en ? 'Clear search' : '清除搜索'}</button>
              </div>
            ) : (
              <ul className="persp-archive-list persp-grid-2 persp-essay-archive">
                {filtered.map((article) => (
                  <li key={article.id}>
                    <Link to="/perspectives/articles/$slug" params={{ slug: article.slug }} className="persp-archive-card">
                      <span className="persp-date-chip"><Sparkles className="h-4 w-4" aria-hidden="true" />{formatDay(article.publishedAt, en)}</span>
                      <strong>{article.title}</strong>
                      {article.summary && <span className="persp-archive-dek">{article.summary}</span>}
                      <span className="persp-archive-foot">
                        <span>{en ? 'Essay' : '展望文章'}</span>
                        <span className="persp-archive-enter">{en ? 'Read essay' : '阅读文章'} <ArrowRight className="h-4 w-4" aria-hidden="true" /></span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </PublicGate>
  )
}

function RelatedEssays({ currentSlug }: { currentSlug: string }) {
  const en = useLang() === 'en'
  const query = usePerspectiveArticles(4, 0)
  const items = (query.data?.items ?? []).filter((article) => article.slug !== currentSlug).slice(0, 3)
  if (items.length === 0) return null
  return (
    <section className="persp-related" aria-labelledby="persp-related-title">
      <div className="persp-related-head">
        <h2 id="persp-related-title">{en ? 'More essays' : '更多展望文章'}</h2>
        <Link to="/perspectives/articles" className="persp-side-more">{en ? 'All essays' : '全部文章'} <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
      </div>
      <ul className="persp-related-grid">
        {items.map((article) => (
          <li key={article.id}>
            <Link to="/perspectives/articles/$slug" params={{ slug: article.slug }}>
              <span>{formatDay(article.publishedAt, en)}</span>
              <strong>{article.title}</strong>
              {article.summary && <p>{article.summary}</p>}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function PerspectiveArticlePage({ slug }: { slug: string }) {
  const en = useLang() === 'en'
  const { isAuthenticated, user } = useAuth()
  const isAdmin = Boolean(isAuthenticated && user?.is_admin)
  const query = usePerspectiveArticle(slug)
  const back = <BackLink to="/perspectives/articles" label={en ? 'All essays' : '全部文章'} />
  if (httpStatus(query.error) === 404) {
    return (
      <PublicGate>
        <div className="persp-page" data-i18n-skip>
          <PageHeader title={en ? 'This essay is not published' : '这篇文章没有公开'} back={back} />
          <div className="persp-front-empty">
            <h3>{en ? 'Nothing is published at this address' : '这个地址没有已公开的文章'}</h3>
            <p>{en ? 'It may be a draft or withdrawn.' : '它可能还是草稿，或者已经撤回。'}</p>
            <Link to="/perspectives/articles" className="act-solid">{en ? 'Back to essays' : '回到全部文章'}</Link>
          </div>
        </div>
      </PublicGate>
    )
  }
  return (
    <PublicGate>
      <div className="persp-page" data-i18n-skip>
        <ReadingProgress />
        <div className="persp-detail-back">{back}</div>
        {query.isPending ? (
          <div className="persp-loading" role="status"><InlineLoading label={en ? 'Loading essay…' : '正在读取文章…'} /></div>
        ) : query.isError ? (
          <div className="persp-front-empty" role="alert">
            <p>{perspectiveProblem(query.error, en)}</p>
            <button type="button" onClick={() => void query.refetch()}><RefreshCw className="h-4 w-4" aria-hidden="true" />{en ? 'Try again' : '重试'}</button>
          </div>
        ) : query.data ? (
          <>
            <PerspectiveArticleView
              title={query.data.title}
              summary={query.data.summary}
              body={query.data.body}
              publishedAt={query.data.publishedAt}
              status="published"
              publicPath={`/perspectives/articles/${query.data.slug}`}
              adminEdit={isAdmin ? query.data.id : undefined}
            />
            <RelatedEssays currentSlug={query.data.slug} />
          </>
        ) : null}
      </div>
    </PublicGate>
  )
}

export type { PerspectivePost }
