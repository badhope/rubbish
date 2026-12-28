import { useEffect, useId, useRef, useState } from 'react'
import { useLocation } from '@tanstack/react-router'
import { ChevronDown } from 'lucide-react'
import { useLang } from '@/lib/i18n'
import type { SectionKey } from '@/sec6/sections'
import { Sphere } from '@/sec6/sphere/sphere'
import { usePlaceHere } from './here'
import { SectionList } from './section-list'

/** The six, and beside them the instrument, turned to the one being pointed at. */
function Panel({ onNavigate }: { onNavigate: () => void }) {
  const hue = usePlaceHere()?.hue
  const [aim, setAim] = useState<SectionKey | null>(null)
  return (
    <div className="section-panel-in">
      <SectionList onNavigate={onNavigate} onAim={setAim} />
      <Sphere focus={aim ?? (hue && hue !== 'ink' ? hue : null)} palette="sections" idle />
    </div>
  )
}

/**
 * The button beside the name on wide screens. Phones open the same list from their menu.
 *
 * A disclosure, not a dialog: the page stays readable and the links are ordinary links. Escape closes it and
 * gives focus back; tabbing or tapping outside closes it; the arrow keys move between sections.
 */
export function SectionMenu() {
  const en = useLang() === 'en'
  const pathname = useLocation({ select: (location) => location.pathname })
  const [openAt, setOpenAt] = useState<string | null>(null)
  // Open belongs to the address it was opened on, so any navigation closes it without an effect.
  const open = openAt === pathname
  const panel = useId()
  const box = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpenAt(null)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setOpenAt(null)
      trigger.current?.focus()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  const links = () => Array.from(box.current?.querySelectorAll<HTMLAnchorElement>('.section-item') ?? [])
  const move = (event: React.KeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const items = links()
    if (!open || items.length === 0) {
      if (event.key === 'ArrowDown' && document.activeElement === trigger.current) {
        event.preventDefault()
        setOpenAt(pathname)
        requestAnimationFrame(() => links()[0]?.focus())
      }
      return
    }
    event.preventDefault()
    const at = items.indexOf(document.activeElement as HTMLAnchorElement)
    const next = event.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length
    items[next].focus()
  }

  return (
    <div
      className="section-menu"
      ref={box}
      onKeyDown={move}
      onBlur={(event) => {
        if (open && event.relatedTarget && !box.current?.contains(event.relatedTarget as Node)) setOpenAt(null)
      }}
    >
      <button ref={trigger} type="button" className="section-trigger" aria-expanded={open} aria-controls={panel} onClick={() => setOpenAt(open ? null : pathname)}>
        {en ? 'Sections' : '栏目'}
        <ChevronDown className="h-4 w-4" aria-hidden="true" />
      </button>
      {/* Drawn only while open, so its pictures are never part of a page's first load. */}
      <div className="section-panel" id={panel} hidden={!open}>{open && <Panel onNavigate={() => setOpenAt(null)} />}</div>
      {open && <div className="section-veil" aria-hidden="true" />}
    </div>
  )
}
