import type { ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { EdgeBoard } from './paper-board'
import { ExplodedWork, LayersNote } from './exploded-work'
import { WorkLayers } from './layer-stack'
import { Masthead } from '@/components/layout/masthead'
import { useIsMobile } from '@/hooks/use-is-mobile'
import { recordNumber } from '@/lib/evidence'
import { scopes, scopeSearch } from '@/components/catalog/catalog-query'
import { useLang } from '@/lib/i18n'
import type { WorkStructure } from '@/lib/layers'

/** The entry: a search field, and one work taken apart. Every board is a link to that section. */
export function HomeBoard({ work, structure, ready, notice, picks = [], workError = false, onRetryWork, questionBar, resume, children, embedded = false }: {
  work?: { id: number; title: string }
  structure?: WorkStructure
  ready: boolean
  notice?: ReactNode
  picks?: Array<{ id: number; title: string }>
  workError?: boolean
  onRetryWork?: () => void
  questionBar?: ReactNode
  /** A signed-in reader's half-read work, first thing on the board. */
  resume?: ReactNode
  children: ReactNode
  /** Render as a normal section below the new homepage stage instead of portaling into the masthead slot. */
  embedded?: boolean
}) {
  const en = useLang() === 'en'
  const small = useIsMobile()
  const params = { resourceId: String(work?.id ?? '') }
  // Strata · web (reply 3): the board holds the title, the sentence and the search. On a phone,
  // today's work comes next on paper, as a figure with its caption, and the ways in follow as a
  // section of their own, so the first screen reads as a page rather than a control panel. From
  // 768 px the work keeps its column on the board; the ways in sit under the board on every width.
  const feature = (
    <div className="home-work" aria-busy={!work || !ready || undefined}>
      {workError && !work && (
        <div role="alert" className="home-work-failure">
          <p>{en ? 'Today’s work did not load.' : '今天的作品没加载出来。'}</p>
          <p>{en ? 'The rest of the page still works. Retry just this part.' : '页面其余部分不受影响，可以只重试这一块。'}</p>
          {onRetryWork && <button type="button" onClick={onRetryWork}>{en ? 'Retry' : '重试'}</button>}
        </div>
      )}
      {!work && !workError && <div className="home-work-placeholder" aria-hidden="true"><span /><span /><span /></div>}
      {work && <>
        <div>
          <span className="home-work-kicker">{en ? 'Today, taken apart' : '今天拆开的一篇'}</span>
          <Link to="/catalog/$resourceId" params={params} className="home-work-title">
            <span className="fig-n">{recordNumber(work.id)}</span><span data-i18n-skip>{work.title}</span>
          </Link>
          {structure && <p className="layers-note"><LayersNote structure={structure} /></p>}
        </div>
        {structure ? (
          <div className={small ? 'home-work-plate board' : 'home-work-figure'}>
            <ExplodedWork key={work.id} structure={structure} maxHeight={small ? 188 : 450}
              label={(index, content) => <Link to="/catalog/$resourceId" params={params} hash={`layer-${index}`}>{content}</Link>} />
          </div>
        )
          : ready ? <WorkLayers id={work.id} className="max-w-[320px]" />
          // 数据没到之前这块是纯空白：hero 的其余元素都已就位，中间要空 2–3 秒，
          // 首屏看上去就是一片深绿。给等高占位，避免无反馈与布局跳动。
          : (
            <div className="home-work-placeholder" aria-hidden="true">
              <span /><span /><span />
            </div>
          )}
        {small && <Link to="/catalog/$resourceId" params={params} className="home-work-read">{en ? 'Read it' : '读这一篇'} →</Link>}
      </>}
    </div>
  )
  const more = (
    <section className="home-more" aria-labelledby="home-more-head">
      <h2 id="home-more-head" className="home-section-head">{en ? 'Ways in' : '从这里进'}</h2>
      <div className="home-pinned">
        <Link to="/guide" search={{ tab: 'start' }} className="home-pinned-card home-pinned-start">
          <span className="home-pinned-kicker">{en ? 'Start here' : '先从这里开始'}</span>
          <span className="home-pinned-title">
            {en ? 'Read, write, talk in three steps' : '先看三步：怎么读、怎么写、怎么聊'}
            <span className="home-pinned-arrow" aria-hidden="true">→</span>
          </span>
        </Link>
        {picks[0] && (
          <Link to="/catalog/$resourceId" params={{ resourceId: String(picks[0].id) }} className="home-pinned-card home-pinned-pick">
            <span className="home-pinned-kicker">{en ? "Editor's pick" : '编辑精选'}</span>
            <span className="home-pinned-title" data-i18n-skip>
              <span className="fig-n">{recordNumber(picks[0].id)}</span>{picks[0].title}
            </span>
          </Link>
        )}
      </div>
      {/* On a phone the board's row of kinds moves here, with the same five ways in and the same name. */}
      <nav className="home-kinds" aria-label={en ? 'Search scope' : '检索范围'}>
        <span aria-hidden="true">{en ? 'By kind' : '按类别读'}</span>
        {scopes.map((item) => (
          <Link key={item.key} to="/catalog" search={scopeSearch(item.key)}>{item[en ? 'en' : 'zh']}</Link>
        ))}
        <Link to="/forum">{en ? 'Discussions' : '讨论'} →</Link>
      </nav>
      {questionBar}
      {notice && <div className="home-notice">{notice}</div>}
    </section>
  )

  const board = (
    <div className="masthead-in">
      <div className="home-lead">
        <h1 className={en ? 'home-en' : undefined} data-i18n-skip>
          {en ? <>Start with <span>one word</span></> : <><span>从一个词</span><span>找起</span></>}
        </h1>
        <p className="home-deck">
          {en ? 'Long pieces become works; short thoughts stay in the Forum; collections hold them together.' : '长文写成作品，短话留在论坛，合集把作品连起来。'}
        </p>
        {resume}
        <div className="home-search">
          {children}
        </div>
      </div>
      {!small && feature}
      {structure && !small && <EdgeBoard structure={structure} small={small} className="home-edge-board" />}
    </div>
  )

  if (embedded) {
    return (
      <>
        <section
          className="masthead board home-board home-board-embedded"
          data-tone="ink"
          data-section="home"
        >
          {board}
        </section>
        {small && <section className="home-today" aria-label={en ? 'Today, taken apart' : '今天拆开的一篇'}>{feature}</section>}
        {more}
      </>
    )
  }

  return (
    <>
      <Masthead className="home-board">
        {board}
      </Masthead>
      {small && <section className="home-today" aria-label={en ? 'Today, taken apart' : '今天拆开的一篇'}>{feature}</section>}
      {more}
    </>
  )
}
