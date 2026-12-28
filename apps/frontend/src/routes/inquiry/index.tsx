import { useMemo } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowRight, FileSearch, Search } from 'lucide-react'
import { useAuth } from '@/hooks/use-auth'
import { useLang } from '@/lib/i18n'
import { count, formatDay } from '@/sec6/format'
import { cleanDoi, inquiryStore, say, STANDINGS, wordings, type Standing } from '@/sec6/local/inquiry'
import { SampleNote } from '@/sec6/shell/sample-note'
import { SectionBoard } from '@/sec6/shell/section-board'
import { useLatestConcerns } from '@/sec6/use-stories'

const KEYS = Object.keys(STANDINGS) as Standing[]
interface InquirySearch { q?: string; standing?: Standing }

export const Route = createFileRoute('/inquiry/')({
  validateSearch: (search: Record<string, unknown>): InquirySearch => {
    // The router decodes numeric keywords such as a publication year as numbers.
    const q = typeof search.q === 'string' || typeof search.q === 'number' ? String(search.q).trim().slice(0, 200) : ''
    return { q: q || undefined, standing: KEYS.includes(search.standing as Standing) ? search.standing as Standing : undefined }
  },
  component: InquiryPage,
})

function InquiryPage() {
  const en = useLang() === 'en'
  const { user } = useAuth()
  const { q, standing } = Route.useSearch()
  const navigate = Route.useNavigate()
  const all = useLatestConcerns()
  const found = useMemo(() => {
    const doi = q ? cleanDoi(q)?.toLowerCase() : undefined
    const words = (doi ?? q ?? '').toLowerCase().trim()
    if (!words) return all
    return all.filter(({ paper, headline, headlineEn }) =>
      [paper.doi, paper.title, paper.authors, paper.journal, paper.institution, paper.field, headline, headlineEn ?? ''].some((text) => wordings(text).toLowerCase().includes(words)))
  }, [all, q])
  const shown = standing ? found.filter((concern) => concern.standing === standing) : found

  return (
    <div className="inquiry-page" data-i18n-skip>
      <SectionBoard section="inquiry" actions={
        <Link to="/inquiry/new" className="act-solid"><FileSearch className="h-4 w-4" aria-hidden="true" />{en ? 'Raise a concern' : '提出质疑'}</Link>
      }>
        <form className="inquiry-search" role="search" key={q ?? ''} onSubmit={(event) => {
          event.preventDefault()
          const next = String(new FormData(event.currentTarget).get('q') ?? '').trim()
          void navigate({ search: { ...(next ? { q: next } : {}), ...(standing ? { standing } : {}) } })
        }}>
          <label htmlFor="inquiry-q">{en ? 'Find a paper' : '找一篇论文'}</label>
          <span>
            <Search className="h-5 w-5" aria-hidden="true" />
            <input id="inquiry-q" name="q" type="search" defaultValue={q} placeholder={en ? 'DOI, title, author or journal' : 'DOI、标题、作者或期刊'} autoComplete="off" />
            <button type="submit">{en ? 'Search' : '查找'}</button>
          </span>
        </form>
      </SectionBoard>

      <div className="inquiry-grid">
        <section aria-labelledby="concerns-title">
          <header className="inquiry-head">
            <h2 id="concerns-title">{q ? (en ? `Results for “${q}”` : `“${q}”的结果`) : en ? 'Recent concerns' : '最近的质疑'}</h2>
            {(q || standing) && <Link to="/inquiry" search={{}}>{en ? 'Show all' : '看全部'}</Link>}
          </header>
          {shown.length === 0 ? (
            <div className="front-empty">
              <p>{en ? 'No concern is recorded for that. This says nothing about the paper, good or bad.' : '这里没有相关的质疑。这不说明论文是好是坏。'}</p>
              <Link to="/inquiry/new" className="more-link">{en ? 'Raise a concern' : '提出质疑'}<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
            </div>
          ) : (
            <ol className="concerns">
              {shown.map((concern) => {
                const flagged = concern.falseReports.filter((report) => report.outcome === 'open').length
                return (
                  <li key={concern.id}>
                    <Link to="/inquiry/$concernId" params={{ concernId: concern.id }}>
                      <span className="concern-paper">
                        <span className="concern-field">{say(concern.paper.field, en)}</span>
                        <cite>{concern.paper.title}</cite>
                        <small>{say(concern.paper.journal, en)}{concern.paper.year ? ` · ${concern.paper.year}` : ''} · {concern.paper.doi}</small>
                      </span>
                      <strong>{(en && concern.headlineEn) || concern.headline}</strong>
                      <span className="concern-meta">
                        <span className="standing" data-standing={concern.standing}>{en ? STANDINGS[concern.standing].en : STANDINGS[concern.standing].zh}</span>
                        <span>{concern.origin === 'original' ? (en ? 'First-hand observation' : '原始观察') : en ? 'From an earlier report' : '转述已有报道'}</span>
                        {concern.checks.length > 0 && <span>{en ? count(concern.checks.length, 'reader verified', 'readers verified') : `${concern.checks.length} 位读者已核实`}</span>}
                        {flagged > 0 && <span>{en ? count(flagged, 'reader disputes it', 'readers dispute it') : `${flagged} 位读者认为不实`}</span>}
                        {concern.corrections.length > 0 && <span className="corrected">{en ? 'Corrected' : '有更正'}</span>}
                        {concern.responses.some((response) => response.role === 'author') && <span>{en ? 'Author replied' : '作者已回应'}</span>}
                        <time dateTime={concern.at}>{formatDay(concern.at, en)}</time>
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ol>
          )}
          <SampleNote
            zh="论文质疑还没有后端接口。这里的论文、人物和机构全是虚构，记录只存在这个浏览器里。"
            en="Concerns have no backend yet. Every paper, person and institution here is fictional, and records stay in this browser."
            onReset={user ? inquiryStore.reset : undefined}
          />
        </section>

        <aside aria-labelledby="standings-title">
          <h2 id="standings-title">{en ? 'Five different things' : '五件不同的事'}</h2>
          <p>{en ? 'A concern is always filed under one of these. Reader checks never move it from one to another.' : '每条质疑都归在其中一类。读者的核实不会让它换类。'}</p>
          <ul>
            {KEYS.map((key) => {
              const total = found.filter((concern) => concern.standing === key).length
              return (
                <li key={key}>
                  <Link to="/inquiry" search={{ ...(q ? { q } : {}), standing: key }} activeOptions={{ exact: true }}>
                    <span className="standing" data-standing={key}>{en ? STANDINGS[key].en : STANDINGS[key].zh}</span><b>{total}</b>
                    <small>{en ? STANDINGS[key].enMeans : STANDINGS[key].zhMeans}</small>
                  </Link>
                </li>
              )
            })}
          </ul>
          <Link to="/guidelines" search={{ section: 'inquiry' }} hash="rules-inquiry" className="more-link">{en ? 'Rules for Inquiry' : '质疑交锋的规则'}<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
        </aside>
      </div>
    </div>
  )
}
