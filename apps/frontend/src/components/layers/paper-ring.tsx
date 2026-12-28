import { memo, useId, useMemo, useState, type ReactNode } from 'react'
import { useLang } from '@/lib/i18n'
import { layerName, layersSummary, type WorkStructure } from '@/lib/layers'
import { arcPath, paperRing, type RingPart } from '@/lib/paper-ring'
import { recordNumber } from '@/lib/evidence'
import { cn } from '@/lib/utils'

function Part({ part, index, lit, fine = true }: { part: RingPart; index: number; lit?: boolean; fine?: boolean }) {
  return (
    <g className="ring-part" data-part={index} data-lit={lit || undefined}>
      <path className="ring-arc" d={part.arc} />
      {fine && part.marks && <path className="ring-marks" d={part.marks} />}
      {fine && part.things.map((thing, k) => thing.kind === 'image'
        ? <circle key={k} className="ring-thing" cx={thing.x} cy={thing.y} r="3.6" />
        : <rect key={k} className="ring-thing" data-kind={thing.kind} x={thing.x - 3} y={thing.y - 3} width="6" height="6" />)}
    </g>
  )
}

/**
 * A paper on its ring, and its sections by name. Pointing at either lights the other; choosing a section goes there.
 * `progress` (0–100) draws how far the reader is, on the inside of the ring.
 */
export function PaperRing({ structure, lit, progress = 0, label }: {
  structure: WorkStructure
  lit?: number
  progress?: number
  /** Renders a section's name as a link or button; `index` is the section it belongs to. */
  label: (index: number, content: ReactNode) => ReactNode
}) {
  const en = useLang() === 'en'
  const parts = useMemo(() => paperRing(structure), [structure])
  const [hover, setHover] = useState<number | null>(null)
  const active = hover ?? lit
  return (
    <div className="paper-ring" data-many={parts.length > 9 || undefined}>
      <svg viewBox="-120 -120 240 240" role="img" aria-label={layersSummary(structure, en)}
        onPointerOver={(event) => { const found = (event.target as Element).closest<SVGGElement>('[data-part]'); setHover(found ? Number(found.dataset.part) : null) }}
        onPointerLeave={() => setHover(null)}>
        {parts.map((part, index) => <Part key={index} part={part} index={index} lit={index === active} />)}
        {progress > 0.5 && <path className="ring-read" d={arcPath(0, progress / 100, 68)} />}
        <g className="ring-centre" data-i18n-skip aria-hidden="true">
          <text y="2">{structure.minutes}</text>
          <text className="ring-unit" y="22">{en ? (structure.minutes === 1 ? 'minute' : 'minutes') : '分钟'}</text>
        </g>
      </svg>
      <ol>
        {structure.sections.map((section, index) => (
          <li key={index} data-lit={index === active || undefined} onPointerEnter={() => setHover(index)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(index)} onBlur={() => setHover(null)}>
            {label(index, <><span className="ring-name" data-i18n-skip>{layerName(section, en)}</span>{parts[index].share >= 0.005 && <span className="ring-share fig-n">{Math.round(parts[index].share * 100)}%</span>}</>)}
          </li>
        ))}
      </ol>
    </div>
  )
}

/** Says what the drawing is, so it is never taken for a figure in the paper. */
export function RingNote({ structure }: { structure: WorkStructure }) {
  const en = useLang() === 'en'
  return (
    <span data-i18n-skip>
      {layersSummary(structure, en)}{en ? '. ' : '。'}
      {en ? 'Drawn by the site from the manuscript: once round is the whole text, an arc is a section, a mark is one sentence, to scale. Not a figure from the paper.'
        : '站内按正文自动绘制：一圈是全文，一段弧是一节，一道刻线是一句话，长短按字数。不是论文里的图。'}
    </span>
  )
}

/** The ring as a small sign of where the reader is: the arcs, one of them lit, and how far the text has been read. */
export function RingMark({ structure, lit, progress = 0, className }: { structure: WorkStructure; lit?: number; progress?: number; className?: string }) {
  const parts = useMemo(() => paperRing(structure), [structure])
  return (
    <svg className={cn('ring-mark', className)} viewBox="-92 -92 184 184" aria-hidden="true" focusable="false">
      {parts.map((part, index) => <Part key={index} part={part} index={index} lit={index === lit} fine={false} />)}
      {progress > 0.5 && <path className="ring-read" d={arcPath(0, progress / 100, 56)} />}
    </svg>
  )
}

/**
 * A work in a list: its own ring, at one size for every work, so the outlines can be compared. Without a manuscript
 * to measure, a plain ring carries the number.
 */
export const WorkRing = memo(function WorkRing({ id, structure, ready = true, className }: { id: number; structure?: WorkStructure; ready?: boolean; className?: string }) {
  const parts = useMemo(() => (structure ? paperRing(structure) : []), [structure])
  const label = useId()
  if (!ready) return <span className={cn('work-ring', className)} aria-hidden="true" />
  return (
    <svg className={cn('work-ring', className)} viewBox="-116 -116 232 232" data-closed={!structure || undefined} aria-hidden="true" focusable="false">
      {parts.length ? parts.map((part, index) => <Part key={index} part={part} index={index} />) : <><circle className="ring-arc" r="78" id={label} /><text y="12">{recordNumber(id)}</text></>}
    </svg>
  )
})
