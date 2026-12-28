import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation } from '@tanstack/react-router'
import { Board } from './layer-stack'
import { PaperRing, RingMark, RingNote } from './paper-ring'
import { Masthead } from '@/components/layout/masthead'
import { useStructures } from '@/hooks/api/use-structures'
import { useIsMobile } from '@/hooks/use-is-mobile'
import { headingFor, layers, layersSummary, stackBox, VIEW, type WorkStructure } from '@/lib/layers'
import { useLang } from '@/lib/i18n'
import { headingInView, jumpTo } from '@/lib/reading-jump'

interface Heading { id: string; text: string; level: number }

/** Where the reader is: the last heading above the middle of the screen, and the board it belongs to. */
export function useReadingPlace(headings: Heading[], structure?: WorkStructure) {
  const [current, setCurrent] = useState<string | null>(null)
  useEffect(() => {
    if (!headings.length) return
    let frame = 0
    const look = () => {
      frame = 0
      setCurrent(headingInView(headings.map((heading) => heading.id)))
    }
    // Phones scroll an inner element, so listen on the way down.
    const onScroll = () => { frame ||= requestAnimationFrame(look) }
    onScroll()
    document.addEventListener('scroll', onScroll, { capture: true, passive: true })
    return () => { cancelAnimationFrame(frame); document.removeEventListener('scroll', onScroll, { capture: true }) }
  }, [headings])
  const lit = useMemo(() => {
    if (!structure || !current) return undefined
    const at = headings.findIndex((heading) => heading.id === current)
    for (let index = at; index >= 0; index -= 1) {
      const board = structure.sections.findIndex((section) => headingFor(section, [headings[index]]))
      if (board >= 0) return board
    }
    return undefined
  }, [structure, current, headings])
  return { current, lit }
}

/** The element a board stands for: the summary, a heading of the text, or the references. */
function placeOf(structure: WorkStructure, index: number, headings: Heading[]) {
  const section = structure.sections[index]
  if (!section) return null
  const heading = headingFor(section, headings)
  if (heading) return document.getElementById(heading.id)
  const text = document.querySelector('#article .markdown-body')
  if (section.role === 'front') return document.querySelector('.paper-summary') ?? text
  if (section.role === 'back') return document.getElementById('refs') ?? text?.lastElementChild ?? null
  return text
}

export function usePaperLayers(id: number) {
  const { shapes, ready } = useStructures(id > 0 ? [id] : [])
  return { structure: shapes[id] as WorkStructure | undefined, ready }
}

/** One board breaking the hero/paper seam: the same geometry in both themes, a different material. */
export function EdgeBoard({ structure, small, className }: { structure: WorkStructure; small: boolean; className?: string }) {
  const stack = useMemo(() => layers(structure, 34), [structure])
  const edge = useMemo(() => (stack.length ? stack.reduce((a, b) => (a.depth > b.depth ? a : b)) : undefined), [stack])
  const view = useMemo(() => ({ ...VIEW, gap: 0, scale: small ? 0.40 : 0.62 }), [small])
  const box = useMemo(() => (edge ? stackBox([edge], view) : null), [edge, view])
  if (!edge || !box) return null
  return (
    <div className={`paper-edge-board ${className ?? ''}`.trim()} aria-hidden="true" data-small={small || undefined}>
      <svg viewBox={`${box.left} ${box.top} ${box.width} ${box.height}`} preserveAspectRatio="xMaxYMax meet" focusable="false">
        <Board layer={edge} index={0} view={view} />
      </svg>
    </div>
  )
}

/** Opens a work: its title, and the work on its ring. An arc's name takes the reader to that section. */
export function PaperBoard({ structure, ready, headings, lit, progress, back, children }: {
  structure?: WorkStructure
  /** False while the drawing may still arrive; its room is held until then. */
  ready: boolean
  headings: Heading[]
  lit?: number
  progress?: number
  back: ReactNode
  children: ReactNode
}) {
  const en = useLang() === 'en'
  const small = useIsMobile()
  const [open, setOpen] = useState(false)
  const hash = useLocation({ select: (state) => state.hash })
  const landed = useRef('')
  // The ring is drawn before the text arrives. A name pressed that early is remembered, and followed once there is a place to go.
  const [early, setEarly] = useState<number | null>(null)
  const go = (index: number) => {
    if (!structure) return
    if (!headings.length) { setEarly(index); return }
    jumpTo(placeOf(structure, index, headings))
  }
  useEffect(() => {
    if (early === null || !structure || !headings.length) return
    const timer = window.setTimeout(() => { setEarly(null); jumpTo(placeOf(structure, early, headings)) }, 80)
    return () => window.clearTimeout(timer)
  }, [early, structure, headings])

  // A board on the home page links to its section here; wait until the text is on the page.
  useEffect(() => {
    const wanted = /^layer-(\d+)$/.exec(hash)?.[1]
    if (!wanted || !structure || !headings.length || landed.current === hash) return
    landed.current = hash
    const timer = window.setTimeout(() => jumpTo(placeOf(structure, Number(wanted), headings)), 80)
    return () => window.clearTimeout(timer)
  }, [hash, structure, headings])

  const ring = structure && <PaperRing structure={structure} lit={lit} progress={progress}
    label={(index, content) => <button type="button" onClick={() => go(index)}>{content}</button>} />
  const note = structure && <p className="layers-note"><RingNote structure={structure} /></p>

  return (
    <Masthead className="paper-board">
      {back}
      {children}
      {!structure && !ready && <div className="paper-layers-wait" aria-hidden="true" />}
      {structure && (small ? <div>
        <button type="button" className="paper-closed" aria-expanded={open} onClick={() => setOpen((value) => !value)} data-i18n-skip>
          <RingMark structure={structure} />
          <span><b>{open ? (en ? 'Fold it up' : '收起') : (en ? 'See the sections' : '看全文结构')}</b>{layersSummary(structure, en)}</span>
        </button>
        {open && <div className="paper-ring-box">{ring}{note}</div>}
      </div> : <div className="paper-ring-box">{ring}{note}</div>)}
    </Masthead>
  )
}
