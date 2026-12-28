import type { CSSProperties } from 'react'
import { cn } from '@/lib/utils'
import type { SectionKey } from '@/sec6/sections'
import { RING_COLORS } from './look'

/**
 * One ring of the instrument for each section, drawn to be told apart at 20 px and without colour. The thin circle
 * is the sphere; the heavy line is the ring the section stands for (sphere/geometry.ts names all six).
 */
const RING: Record<SectionKey, React.ReactNode> = {
  // The equator, tilted as far as the pole is.
  advances: <ellipse cx="24" cy="24" rx="17" ry="6.6" transform="rotate(-50 24 24)" />,
  // The Sun's path, with the Sun on it.
  perspectives: <><ellipse cx="24" cy="24" rx="17" ry="8.4" transform="rotate(24 24 24)" /><circle cx="35.4" cy="21.5" r="4.6" fill="currentColor" stroke="none" /></>,
  // The horizon: level, and wider than the sphere.
  open: <ellipse cx="24" cy="24" rx="22" ry="6.4" />,
  // The Moon's path, with its half twist.
  rubbish: <path d="M24 24C17 14.5 7.5 15 7.5 24s9.5 9.5 16.5 0 16.5-9 16.5 0-9.5 9.5-16.5 0Z" transform="rotate(-18 24 24)" />,
  // The meridian, upright, and the line down its middle.
  inquiry: <><ellipse cx="24" cy="24" rx="7.6" ry="17" /><path d="M24 2.500v43" strokeWidth="2.2" /></>,
  // The sighting tube on its own small ring.
  ailab: <><circle cx="24" cy="24" r="8.6" strokeWidth="2.2" /><path d="M10.5 37.500l27-27" strokeWidth="5" /></>,
}

export function RingGlyph({ section, className }: { section: SectionKey; className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={cn('ring-glyph', className)} style={{ '--ring-color': RING_COLORS[section] } as CSSProperties}
      fill="none" stroke="currentColor" strokeWidth="3.4" aria-hidden="true" focusable="false">
      <circle cx="24" cy="24" r="17" strokeWidth="1.3" opacity=".6" />
      {RING[section]}
    </svg>
  )
}
