import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  ExternalLink,
  Link2,
  PenLine,
  RefreshCw,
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
  isSafeHttpUrl,
  sourceHost,
  validIssueDate,
  type PerspectiveItem,
  type PerspectivePost,
} from './types'

function stamp(iso: string | null | undefined, en: boolean): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString(en ? 'en-GB' : 'zh-CN', {
    year: 'numeric', month: en ? 'short' : '2-digit', day: 'numeric',
  })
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

function ShareButton({ path }: { path: string }) {
  const en = useLang() === 'en'
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    const url = typeof window === 'undefined' ? path : `${window.location.origin}${path}`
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
    <button type="button" className="persp-share-btn" onClick={() => void copy()} aria-label={en ? 'Copy link to this page' : '复制本页链接'}>
      {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Link2 className="h-4 w-4" aria-hidden="true" />}
      {copied ? (en ? 'Copied' : '已复制') : (en ? 'Share link' : '分享链接')}
    </button>
  )
}

function SourceLink({ source, url }: { source: string; url?: string }) {
  const en = useLang() === 'en'
  if (!source) return null
  if (url && isSafeHttpUrl(url)) {
    return (
      <a className="persp-source-link" href={url} target="_blank" rel="noopener noreferrer">
        {source}
        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="sr-only">{en ? ' (opens in a new tab)' : '（新窗口打开）'}</span>
      </a>
    )
  }
  return <span className="persp-source-plain">{source}</span>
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
  const shown = items.filter((item) => item.title.trim() || item.summary.trim() || item.source.trim() || (item.comment ?? '').trim())
  return (
    <article className="persp-view persp-daily-view" data-preview={preview ? 'true' : undefined}>
      <header className="persp-view-head">
        <p className="persp-kicker"><CalendarDays className="h-4 w-4" aria-hidden="true" /> {formatIssueDate(issueDate, en) || (en ? 'Daily five' : '每日科研五条')}</p>
        <h1>{title || (en ? 'Daily Research Five' : '每日科研五条')}</h1>
        {summary && <p className="persp-view-summary">{summary}</p>}
        <div className="persp-view-meta">
          <span>{en ? 'Future Outlook · Daily five' : '未来展望 · 每日科研五条'}</span>
          {publishedAt && <span><time dateTime={publishedAt}>{formatDay(publishedAt, en)}</time></span>}
          {status === 'draft' && <span className="persp-badge persp-badge-draft">{en ? 'Preview (draft)' : '预览（草稿）'}</span>}
          {status === 'published' && <span className="persp-badge persp-badge-live">{en ? 'Published' : '已发布'}</span>}
          <span className="persp-view-actions">
            {publicPath && !preview && <ShareButton path={publicPath} />}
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
            <li key={index} className="persp-daily-item">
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

      {body?.trim() && (
        <div className="persp-view-body">
          {body.trim().split(/\n{2,}/).map((paragraph, index) => <p key={index}>{paragraph}</p>)}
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
  const paragraphs = body.trim() ? body.trim().split(/\n{2,}/) : []
  return (
    <article className="persp-view persp-article-view" data-preview={preview ? 'true' : undefined}>
      <header className="persp-view-head">
        <p className="persp-kicker"><Sparkles className="h-4 w-4" aria-hidden="true" /> {en ? 'Future Outlook · Essay' : '未来展望 · 文章'}</p>
        <h1>{title || (en ? 'Untitled essay' : '未命名文章')}</h1>
        {summary && <p className="persp-view-summary">{summary}</p>}
        <div className="persp-view-meta">
          {publishedAt && <span><time dateTime={publishedAt}>{formatDay(publishedAt, en)}</time></span>}
          {status === 'draft' && <span className="persp-badge persp-badge-draft">{en ? 'Preview (draft)' : '预览（草稿）'}</span>}
          {status === 'published' && <span className="persp-badge persp-badge-live">{en ? 'Published' : '已发布'}</span>}
          <span className="persp-view-actions">
            {publicPath && !preview && <ShareButton path={publicPath} />}
            {adminEdit && !preview && (
              <Link to="/studio/perspectives" search={{ edit: adminEdit }} className="persp-edit-link">
                <PenLine className="h-4 w-4" aria-hidden="true" />{en ? 'Edit' : '编辑'}
              </Link>
            )}
          </span>
        </div>
      </header>
      {paragraphs.length > 0 ? (
        <div className="persp-view-body persp-article-body">
          {paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
        </div>
      ) : (
        <p className="persp-view-empty">{en ? 'This essay has no body yet.' : '这篇文章还没有正文。'}</p>
      )}
    </article>
  )
}

/** Latest daily issue and recent essays at the top of the Perspectives front page. */
export function PerspectiveFront() {
  const en = useLang() === 'en'
  const { canRead } = usePublicReadAccess()
  const { isAuthenticated, user } = useAuth()
  const isAdmin = Boolean(isAuthenticated && user?.is_admin)
  const issues = usePerspectiveIssues(1, 0, canRead)
  const articles = usePerspectiveArticles(3, 0, canRead)
  if (!canRead) return null
  const latest = issues.data?.items?.[0]
  const articleItems = articles.data?.items ?? []
  const loading = issues.isPending || articles.isPending
  const failed = issues.isError && articles.isError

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
      ) : failed ? (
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
                <h3>{en ? 'Essays' : '展望文章'}</h3>
                {articleItems.length > 0 ? (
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
              </aside>
            </div>
          ) : (
            <div className="persp-front-empty">
              <div className="persp-empty-mark" aria-hidden="true"><CalendarDays className="h-6 w-6" /></div>
              <h3>{en ? 'The first issue is being prepared' : '第一期正在准备中'}</h3>
              <p>{en ? 'Published daily issues will appear here once the editorial desk publishes the first one.' : '编辑部发布第一期后，每日科研五条会在这里按日期展示。'}</p>
              {isAdmin && (
                <Link to="/studio/perspectives" search={{ edit: 'new', kind: 'daily' }} className="act-solid">
                  <PenLine className="h-4 w-4" aria-hidden="true" />{en ? 'Write the first issue' : '写第一期'}
                </Link>
              )}
            </div>
          )}

          {latest && articleItems.length === 0 && (
            <p className="persp-front-note">{en ? 'Ordinary essays will appear here once published.' : '公开的普通展望文章会显示在上方「展望文章」里。'}</p>
          )}
          {!latest && articleItems.length > 0 && (
            <p className="persp-front-note">{en ? 'Daily issues have not started yet; essays are available above.' : '每日科研五条尚未发布，可先阅读已公开的展望文章。'}</p>
          )}
        </>
      )}
    </section>
  )
}

/** A small read-only preview of the latest issue's items inside the front card. */
function LatestItems({ issueDate }: { issueDate: string | null }) {
  const issue = usePerspectiveIssue(issueDate ?? undefined, Boolean(issueDate))
  if (issue.isPending) return <div className="persp-latest-items" aria-busy="true"><span className="persp-sk persp-sk-line" /><span className="persp-sk persp-sk-line short" /></div>
  if (!issue.data) return null
  const items = issue.data.items.slice(0, 5)
  return (
    <ol className="persp-latest-items">
      {items.map((item, index) => (
        <li key={index}>
          <span aria-hidden="true">{index + 1}</span>
          <div>
            <strong>{item.title}</strong>
            <small>{item.source}{item.sourceUrl && sourceHost(item.sourceUrl) ? ` · ${sourceHost(item.sourceUrl)}` : ''}</small>
          </div>
        </li>
      ))}
    </ol>
  )
}

export function PerspectiveDailyArchivePage() {
  const en = useLang() === 'en'
  const { isAuthenticated, user } = useAuth()
  const isAdmin = Boolean(isAuthenticated && user?.is_admin)
  const query = usePerspectiveIssues(50, 0)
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
        ) : (query.data?.items?.length ?? 0) === 0 ? (
          <div className="persp-front-empty">
            <div className="persp-empty-mark" aria-hidden="true"><CalendarDays className="h-6 w-6" /></div>
            <h3>{en ? 'The first issue is being prepared' : '第一期正在准备中'}</h3>
            <p>{en ? 'No daily issue has been published yet.' : '还没有已发布的每日科研五条。'}</p>
            {isAdmin && <Link to="/studio/perspectives" search={{ edit: 'new', kind: 'daily' }} className="act-solid"><PenLine className="h-4 w-4" aria-hidden="true" />{en ? 'Write the first issue' : '写第一期'}</Link>}
          </div>
        ) : (
          <ul className="persp-archive-list">
            {query.data?.items.map((issue) => (
              <li key={issue.id}>
                <Link to="/perspectives/daily/$date" params={{ date: issue.issueDate ?? '' }} className="persp-archive-card">
                  <span className="persp-date-chip"><CalendarDays className="h-4 w-4" aria-hidden="true" />{formatIssueDate(issue.issueDate, en)}</span>
                  <strong>{issue.title}</strong>
                  {issue.summary && <span className="persp-archive-dek">{issue.summary}</span>}
                  <span className="persp-archive-foot">
                    <span>{en ? `${issue.itemCount} items` : `${issue.itemCount} 条`}</span>
                    <span>{issue.publishedAt ? formatDay(issue.publishedAt, en) : ''}</span>
                    <span className="persp-archive-enter">{en ? 'Read issue' : '阅读本期'} <ArrowRight className="h-4 w-4" aria-hidden="true" /></span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </PublicGate>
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
  return (
    <PublicGate>
      <div className="persp-page" data-i18n-skip>
        <div className="persp-detail-back">{back}</div>
        {query.isPending ? (
          <div className="persp-loading" role="status"><InlineLoading label={en ? 'Loading issue…' : '正在读取本期…'} /></div>
        ) : query.isError ? (
          <div className="persp-front-empty" role="alert">
            <p>{perspectiveProblem(query.error, en)}</p>
            <button type="button" onClick={() => void query.refetch()}><RefreshCw className="h-4 w-4" aria-hidden="true" />{en ? 'Try again' : '重试'}</button>
          </div>
        ) : query.data ? (
          <>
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
          </>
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
        ) : (query.data?.items?.length ?? 0) === 0 ? (
          <div className="persp-front-empty">
            <h3>{en ? 'No essays published yet' : '还没有公开的展望文章'}</h3>
            <p>{en ? 'Published essays will be listed here.' : '公开发布的普通展望文章会列在这里。'}</p>
          </div>
        ) : (
          <ul className="persp-archive-list">
            {query.data?.items.map((article) => (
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
      </div>
    </PublicGate>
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
        <div className="persp-detail-back">{back}</div>
        {query.isPending ? (
          <div className="persp-loading" role="status"><InlineLoading label={en ? 'Loading essay…' : '正在读取文章…'} /></div>
        ) : query.isError ? (
          <div className="persp-front-empty" role="alert">
            <p>{perspectiveProblem(query.error, en)}</p>
            <button type="button" onClick={() => void query.refetch()}><RefreshCw className="h-4 w-4" aria-hidden="true" />{en ? 'Try again' : '重试'}</button>
          </div>
        ) : query.data ? (
          <PerspectiveArticleView
            title={query.data.title}
            summary={query.data.summary}
            body={query.data.body}
            publishedAt={query.data.publishedAt}
            status="published"
            publicPath={`/perspectives/articles/${query.data.slug}`}
            adminEdit={isAdmin ? query.data.id : undefined}
          />
        ) : null}
      </div>
    </PublicGate>
  )
}

export type { PerspectivePost }
