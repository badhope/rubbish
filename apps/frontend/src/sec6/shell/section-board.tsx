import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { Masthead } from '@/components/layout/masthead'
import { useLang } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { inscribed } from '@/sec6/inscription'
import { SECTIONS, sectionName, sectionOf, type SectionKey } from '@/sec6/sections'
import { RingGlyph } from '@/sec6/sphere/ring-glyph'
import { Sphere } from '@/sec6/sphere/sphere'

/**
 * The six names on the instrument's scale, a mark at the one you are in. Pointing at another turns the instrument toward
 * it; opening it finishes the turn. On a phone the row scrolls sideways and starts at the place you are.
 */
function SectionScale({ here, onAim }: { here: SectionKey; onAim: (key: SectionKey | null) => void }) {
  const en = useLang() === 'en'
  const row = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const strip = row.current
    if (!strip) return
    const place = () => {
      const now = strip.querySelector<HTMLElement>('[data-here]')
      if (!now) return
      const [a, b] = [strip.getBoundingClientRect(), now.getBoundingClientRect()]
      strip.scrollLeft += b.left + b.width / 2 - (a.left + a.width / 2)
    }
    // A page is laid out hidden first, and the router then puts back the last page's sideways position. The observer
    // reports once the strip has its size, after both and before it is painted.
    const sized = new ResizeObserver(place)
    sized.observe(strip)
    return () => sized.disconnect()
  }, [here, en])
  return (
    <nav ref={row} className="section-scale" onPointerLeave={() => onAim(null)} aria-label={en ? 'Move between sections' : '在栏目之间走动'} data-i18n-skip>
      <ol>
        {SECTIONS.map((section) => (
          <li key={section.key}>
            <Link to={section.to} activeOptions={{ exact: true, includeSearch: false }} data-here={section.key === here ? '' : undefined}
              onPointerEnter={() => onAim(section.key)} onFocus={() => onAim(section.key)} onBlur={() => onAim(null)}><RingGlyph section={section.key} />{sectionName(section, en)}</Link>
          </li>
        ))}
      </ol>
    </nav>
  )
}

/**
 * The title area of a section's front: the scale, the name, one sentence and the instrument turned to the section's ring.
 * A topic inside the section puts its own name and sentence there, with a way back above them.
 */
export function SectionBoard({ section: key, title, lead, back, actions, children }: {
  section: SectionKey; title?: string; lead?: string; back?: ReactNode; actions?: ReactNode; children?: ReactNode
}) {
  const en = useLang() === 'en'
  const section = sectionOf(key)
  const [aim, setAim] = useState<SectionKey | null>(null)
  return (
    <Masthead className="section-board" placeRow={false} cover={<Sphere focus={aim ?? key} idle eager />}>
      <SectionScale here={key} onAim={setAim} />
      <div className="section-title" data-i18n-skip>
        {back && <div className="section-back">{back}</div>}
        {title ? <h1 className={cn('is-topic', inscribed(title) && 'inscribed')}>{title}</h1> : (
          <h1 className="inscribed">
            <span lang={en ? 'en' : 'zh-CN'}>{en ? section.en : section.zh}</span>
            {!en && <small lang="en">{section.en}</small>}
          </h1>
        )}
        <p>{lead ?? (en ? section.leadEn : section.leadZh)}</p>
        {actions && <div className="section-actions">{actions}</div>}
      </div>
      {children}
    </Masthead>
  )
}
