import { PendingLinks } from '@/sec6/pending-links'
import { useFeed } from '@/sec6/inquiry/api'
import { Queue } from '@/sec6/inquiry/queue'
import { STANDINGS, keys as KEYS, numeric, pageNumber, type InquirySearch, type Standing } from '@/sec6/inquiry/types'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowRight, FileSearch, Search } from 'lucide-react'
import { useAuth } from '@/hooks/use-auth'
import { useLang } from '@/lib/i18n'
import { count, formatDay } from '@/sec6/format'
import { SectionBoard } from '@/sec6/shell/section-board'

export const Route = createFileRoute('/inquiry/')({
  validateSearch: (search: Record<string, unknown>): InquirySearch => {
    // The router decodes numeric keywords such as a publication year as numbers.
    const q = typeof search.q === 'string' || typeof search.q === 'number' ? String(search.q).trim().slice(0, 200) : ''
    return {
      q: q || undefined, standing: KEYS.includes(search.standing as Standing) ? search.standing as Standing : undefined,
      view: search.view === 'mine' || search.view === 'queue' ? search.view : undefined,
      panel: search.panel === 'entries' ? 'entries' : undefined,
      page: pageNumber(search.page), resource: numeric(search.resource),
    }
  },
  component: InquiryPage,
})

function InquiryPage() {
  const en = useLang() === 'en'
  const { user, isAdmin } = useAuth()
  const search = Route.useSearch()
  const { q, standing, resource, page = 1 } = search
  const navigate = Route.useNavigate()
  const view = user && (search.view === 'mine' || (isAdmin && search.view === 'queue')) ? search.view : undefined
  const feed = useFeed(search, 20, !view)
  const shown = feed.data?.items ?? []
  const fresh = resource ? { resource } : {}

  return (
    <div className="inquiry-page" data-i18n-skip>
      <SectionBoard section="inquiry" actions={
        <Link to="/inquiry/new" search={fresh} className="act-solid"><FileSearch className="h-4 w-4" aria-hidden="true" />{en ? 'Raise a concern' : '提出质疑'}</Link>
      }>
        <form className="inquiry-search" role="search" key={q ?? ''} onSubmit={(event) => {
          event.preventDefault()
          const next = String(new FormData(event.currentTarget).get('q') ?? '').trim()
          void navigate({ search: { ...fresh, ...(next ? { q: next } : {}), ...(standing ? { standing } : {}) } })
        }}>
          <label htmlFor="inquiry-q">{en ? 'Find a paper' : '找一篇论文'}</label>
          <span>
            <Search className="h-5 w-5" aria-hidden="true" />
            <input id="inquiry-q" name="q" type="search" defaultValue={q} placeholder={en ? 'DOI, title, author or journal' : 'DOI、标题、作者或期刊'} autoComplete="off" />
            <button type="submit">{en ? 'Search' : '查找'}</button>
          </span>
        </form>
      </SectionBoard>

      {user && <nav className="inquiry-nav" aria-label={en ? 'Inquiry views' : '质疑记录'}>
        <Link to="/inquiry" search={{}} aria-current={!view ? 'page' : undefined}>{en ? 'Public' : '公开记录'}</Link>
        <Link to="/inquiry" search={{ view: 'mine' }} aria-current={view === 'mine' ? 'page' : undefined}>{en ? 'My submissions' : '我的记录'}</Link>
        {isAdmin && <Link to="/inquiry" search={{ view: 'queue' }} aria-current={view === 'queue' ? 'page' : undefined}>{en ? 'Review queue' : '审核队列'}</Link>}
      </nav>}
      {view ? <Queue key={view} view={view} panel={search.panel ?? 'inquiries'} page={page} /> :
      <div className="inquiry-grid">
        <section aria-labelledby="concerns-title">
          <header className="inquiry-head">
            <h2 id="concerns-title">{q ? (en ? `Results for “${q}”` : `“${q}”的结果`) : en ? 'Recent concerns' : '最近的质疑'}</h2>
            {(q || standing || resource) && <Link to="/inquiry" search={{}}>{en ? 'Show all' : '看全部'}</Link>}
          </header>
          {resource && <Link className="more-link" to="/catalog/$resourceId" params={{ resourceId: String(resource) }}>{en ? 'Open paper' : '查看对应论文'} · {resource}</Link>}
          {feed.isPending ? (
            <PendingLinks kind="concern" key={JSON.stringify(search)}>
              <p role="status">{en ? 'Loading…' : '正在读取记录…'}</p>
            </PendingLinks>
          )
            : feed.isError ? <div className="latest-note" role="alert"><p>{en ? 'Could not load inquiries.' : '暂时读不到质疑记录。'}</p><button type="button" onClick={() => void feed.refetch()}>{en ? 'Retry' : '重试'}</button></div>
            : shown.length === 0 ? (
            <div className="front-empty">
              <p>{en ? 'No concern is recorded for that. This says nothing about the paper, good or bad.' : '这里没有相关的质疑。这不说明论文是好是坏。'}</p>
              <Link to="/inquiry/new" search={fresh} className="more-link">{en ? 'Raise a concern' : '提出质疑'}<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
            </div>
          ) : (
            <ol className="concerns">
              {shown.map((concern) => {
                return (
                  <li key={concern.id}>
                    <Link to="/inquiry/$concernId" params={{ concernId: concern.id }}>
                      <span className="concern-paper">
                        <span className="concern-field">{concern.paper.field}</span>
                        <cite>{concern.paper.title}</cite>
                        <small>{concern.paper.journal}{concern.paper.year ? ` · ${concern.paper.year}` : ''}{concern.paper.doi && ' · ' + concern.paper.doi}</small>
                      </span>
                      <strong>{concern.headline}</strong>
                      <span className="concern-meta">
                        <span className="standing" data-standing={concern.standing}>{en ? STANDINGS[concern.standing].en : STANDINGS[concern.standing].zh}</span>
                        <span>{concern.origin === 'original' ? (en ? 'First-hand observation' : '原始观察') : en ? 'From an earlier report' : '转述已有报道'}</span>
                        {!!concern.checks && <span>{en ? count(concern.checks, 'reader checked', 'readers checked') : `${concern.checks} 位读者独立核对`}</span>}
                        {concern.corrected && <span className="corrected">{en ? 'Corrected' : '有更正'}</span>}
                        {concern.authorReplied && <span>{en ? 'Author replied' : '作者已回应'}</span>}
                        <time dateTime={concern.at}>{formatDay(concern.at, en)}</time>
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ol>
          )}
          <nav className="inquiry-nav" aria-label={en ? 'Result pages' : '结果分页'}>
            {page > 1 && <Link to="/inquiry" search={{ ...search, page: page - 1 }}>{en ? 'Previous' : '上一页'}</Link>}
            {page * 20 < (feed.data?.total ?? 0) && <Link to="/inquiry" search={{ ...search, page: page + 1 }}>{en ? 'Next' : '下一页'}</Link>}
          </nav>
        </section>

        <aside aria-labelledby="standings-title">
          <h2 id="standings-title">{en ? 'Five different things' : '五件不同的事'}</h2>
          <p>{en ? 'A concern is always filed under one of these. Reader checks never move it from one to another.' : '每条质疑都归在其中一类。读者的核实不会让它换类。'}</p>
          <ul>
            {KEYS.map((key) => {
              const total = feed.data?.counts[key] ?? 0
              return (
                <li key={key}>
                  <Link to="/inquiry" search={{ ...fresh, ...(q ? { q } : {}), standing: key }} activeOptions={{ exact: true }}>
                    <span className="standing" data-standing={key}>{en ? STANDINGS[key].en : STANDINGS[key].zh}</span><b>{total}</b>
                    <small>{en ? STANDINGS[key].enMeans : STANDINGS[key].zhMeans}</small>
                  </Link>
                </li>
              )
            })}
          </ul>
          <Link to="/guidelines" search={{ section: 'inquiry' }} hash="rules-inquiry" className="more-link">{en ? 'Rules for Inquiry' : '质疑交锋的规则'}<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
        </aside>
      </div>}
    </div>
  )
}
