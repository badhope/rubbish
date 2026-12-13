import type { ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { EdgeBoard } from './paper-board'
import { ExplodedWork, LayersNote } from './exploded-work'
import { WorkLayers } from './layer-stack'
import { Masthead } from '@/components/layout/masthead'
import { useIsMobile } from '@/hooks/use-is-mobile'
import { recordNumber } from '@/lib/evidence'
import { useLang } from '@/lib/i18n'
import type { WorkStructure } from '@/lib/layers'

/** The entry: a search field, and one work taken apart. Every board is a link to that section. */
export function HomeBoard({ work, structure, ready, notice, picks = [], workError = false, onRetryWork, questionBar, children }: {
  work?: { id: number; title: string }
  structure?: WorkStructure
  ready: boolean
  notice?: ReactNode
  picks?: Array<{ id: number; title: string }>
  workError?: boolean
  onRetryWork?: () => void
  questionBar?: ReactNode
  children: ReactNode
}) {
  const en = useLang() === 'en'
  const small = useIsMobile()
  const params = { resourceId: String(work?.id ?? '') }
  return (
    <Masthead className="home-board">
      <h1 className={en ? 'home-en' : undefined} data-i18n-skip>
        {en ? <>Start with <span>one word</span></> : <><span>从一个词</span><span>找起</span></>}
      </h1>
      <p className="home-deck">
        {en ? 'Long pieces become works; short thoughts stay in the Forum; collections hold them together.' : '长文写成作品，短话留在论坛，合集把作品连起来。'}
      </p>
      <div className="home-search">
        {children}
        <div className="home-pinned" aria-label={en ? 'Start here and editorial pick' : '上手入口与编辑精选'}>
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
      </div>
      {questionBar}
      {notice && <div className="home-notice">{notice}</div>}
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
            <Link to="/catalog/$resourceId" params={params} className="home-work-title">
              <span className="fig-n">{recordNumber(work.id)}</span><span data-i18n-skip>{work.title}</span>
            </Link>
            {structure && <p className="layers-note"><LayersNote structure={structure} /></p>}
          </div>
          {structure ? <ExplodedWork key={work.id} structure={structure} maxHeight={small ? 200 : 450}
            label={(index, content) => <Link to="/catalog/$resourceId" params={params} hash={`layer-${index}`}>{content}</Link>} />
            : ready ? <WorkLayers id={work.id} className="max-w-[320px]" />
            // 数据没到之前这块是纯空白：hero 的其余元素都已就位，中间要空 2–3 秒，
            // 首屏看上去就是一片深绿。给等高占位，避免无反馈与布局跳动。
            : (
              <div className="home-work-placeholder" aria-hidden="true">
                <span /><span /><span />
              </div>
            )}
        </>}
      </div>
      {structure && <EdgeBoard structure={structure} small={small} className="home-edge-board" />}
    </Masthead>
  )
}
