import { Link } from '@tanstack/react-router'
import { useLayoutEffect, useRef, type CSSProperties } from 'react'
import { lastOpened, rememberOpened, takeReturnFocus } from '@/lib/first-lines'
import { Highlight } from '@/components/common/highlight'
import { authorSentence, containsTerm, displayAuthors, queryTerms, recordNumber, rowByline } from '@/lib/evidence'
import { translateText, useLang } from '@/lib/i18n'
import { workTypeLabel } from '@/lib/work-type'
import { WorkRing } from '@/components/layers/paper-ring'
import { ArticleCover } from '@/components/common/article-cover'
import { coverTheme } from '@/lib/cover-theme'
import type { WorkStructure } from '@/lib/layers'

interface RowProps {
  resource: RowRecord
  query?: string
  origin?: 'catalog' | 'search'
  total?: number
  structure?: WorkStructure
  ready?: boolean
  /** 结果序号：按从左上到右下的阅读顺序错峰入场。 */
  index?: number
  /** 首屏封面优先加载，不让列表先出灰块。 */
  priority?: boolean
}

interface RowRecord {
  id: number
  type: string
  title: string
  short_title?: string | null
  authors?: string[]
  abstract?: string | null
  venue?: string | null
  tags?: string[]
  discipline?: string | null
  cover_image?: string | null
  cover_opacity?: number | null
  cover_theme?: string | null
  year?: number | null
  content_category?: string | null
  content_track?: string | null
  track?: string | null
}

const ROW_STEP_MS = 45
const ROW_DELAY_CAP_MS = 360

function MatchWindow({ text, className, query, revealMatch }: { text: string; className: string; query?: string; revealMatch: boolean }) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const box = ref.current
    if (!box) return
    box.scrollTop = 0
    if (!revealMatch || !query) return
    const frame = () => {
      box.scrollTop = 0
      const hit = box.querySelector('mark')
      if (!hit) return
      const offset = hit.getBoundingClientRect().top - box.getBoundingClientRect().top
      if (offset + hit.getBoundingClientRect().height > box.clientHeight + 1) {
        const line = parseFloat(getComputedStyle(box).lineHeight)
        box.scrollTop = Math.max(0, Math.floor(offset / line) * line - line)
        if (hit.getBoundingClientRect().bottom > box.getBoundingClientRect().bottom) box.scrollTop += line
      }
    }
    frame()
    const observer = new ResizeObserver(frame)
    observer.observe(box)
    return () => observer.disconnect()
  }, [text, query, revealMatch])
  return <span ref={ref} className={className}><Highlight text={text} query={query} /></span>
}

export function CatalogIndexRow({ resource, query, origin, total = 0, structure, ready, index = 0, priority = false }: RowProps) {
  const link = useRef<HTMLAnchorElement>(null)
  const opened = origin ? lastOpened() : null
  const href = window.location.pathname + window.location.search
  const justRead = opened?.from === origin && opened?.id === resource.id && opened?.results?.href === href
  useLayoutEffect(() => {
    if (!justRead || !link.current) return
    const previous = lastOpened()
    if (!previous?.focus || !previous.results) return
    const position = previous.results
    const frame = requestAnimationFrame(() => {
      if (!link.current || takeReturnFocus() !== resource.id) return
      window.scrollTo({ top: position.windowY, behavior: 'instant' })
      link.current.closest('main')?.scrollTo({ top: position.innerY, behavior: 'instant' })
      link.current.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [justRead, resource.id])

  const lang = useLang()
  const terms = queryTerms(query)
  const short = resource.short_title?.trim()
  const title = short && (containsTerm(short, terms) || !containsTerm(resource.title, terms)) ? short : resource.title
  const sentence = authorSentence(resource.abstract, query)
  const byline = rowByline(displayAuthors(resource.authors ?? []), terms, lang)
  const typeLabel = workTypeLabel(resource, lang)
  const matchingFields = [resource.venue, ...(resource.tags ?? [])].filter((field): field is string => Boolean(field && containsTerm(field, terms) && field !== resource.discipline))
  // The reader's own word stays as they typed it, so the mark can find it.
  const topic = resource.discipline && !containsTerm(resource.discipline, terms) ? translateText(resource.discipline, lang) : resource.discipline
  const meta = [typeLabel, topic, resource.year, byline, ...matchingFields].filter(Boolean).join(' · ')
  return (
    <Link ref={link} to="/catalog/$resourceId" params={{ resourceId: String(resource.id) }} search={origin ? { from: origin } : {}}
      onClick={(event) => {
        if (!origin || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        rememberOpened(resource.id, origin, null, { href, query: query ?? '', total, windowY: window.scrollY, innerY: link.current?.closest('main')?.scrollTop ?? 0 })
      }}
      style={
        {
          '--motion-delay': `${Math.min(index * ROW_STEP_MS, ROW_DELAY_CAP_MS)}ms`,
          '--row-theme': coverTheme(resource.cover_image).base,
        } as CSSProperties
      }
      className="locator-row locator-row-work motion-reveal" data-reveal="up" data-record={resource.id} data-motion="work-row">
      <span className="locator-id"><span className="sr-only">{lang === 'en' ? 'Record ' : '编号 '}</span>{recordNumber(resource.id)}</span>
      <span className="locator-row-body" data-i18n-skip>
        <MatchWindow className="locator-row-title" text={title} query={query} revealMatch={containsTerm(title, terms)} />
        {sentence ? <span className="locator-quote"><MatchWindow className="locator-quote-window" text={sentence} query={query} revealMatch={!containsTerm(title, terms) && !containsTerm(meta, terms)} /></span> : <span className="locator-missing">{lang === 'en' ? 'No summary from the author' : '作者未提供概要'}</span>}
        <span className="locator-row-meta"><Highlight text={meta} query={query} />{justRead && <span className="locator-just-read">{lang === 'en' ? 'Just read' : '刚读过'}</span>}</span>
      </span>
      {resource.cover_image
        ? <ArticleCover resource={resource} priority={priority} aspect="aspect-[16/9]" showDiscipline={false} opacity={resource.cover_opacity ?? 0.9} sizes="(max-width: 767px) 100vw, (max-width: 1200px) 40vw, 380px" className="locator-row-cover" />
        : <WorkRing id={resource.id} structure={structure} ready={ready} />}
    </Link>
  )
}
