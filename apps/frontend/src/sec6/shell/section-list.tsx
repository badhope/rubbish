import { Link } from '@tanstack/react-router'
import { useLang } from '@/lib/i18n'
import { SECTIONS, type SectionKey } from '@/sec6/sections'
import { RingGlyph } from '@/sec6/sphere/ring-glyph'
import { usePlaceHere } from './here'

/** A section's own picture on its own colour. The name beside it says which one it is. */
export function SectionTile({ section, lazy = true }: { section: SectionKey; lazy?: boolean }) {
  return (
    <span className="section-tile" data-hue={section} aria-hidden="true">
      <img src={`/sec6/${section}.webp`} alt="" width={1400} height={900} loading={lazy ? 'lazy' : 'eager'} decoding="async" />
    </span>
  )
}

/** The six sections by name and purpose, for the header's menu and the phone's. Every item is an ordinary link. */
export function SectionList({ onNavigate, onAim }: { onNavigate: () => void; onAim?: (key: SectionKey | null) => void }) {
  const en = useLang() === 'en'
  const hue = usePlaceHere()?.hue
  return (
    <nav className="section-list" aria-label={en ? 'Six sections' : '六个栏目'} data-i18n-skip>
      <ul onPointerLeave={() => onAim?.(null)}>
        {SECTIONS.map((section) => (
          <li key={section.key}>
            <Link
              to={section.to}
              activeOptions={{ exact: true, includeSearch: false }}
              className="section-item"
              data-hue={section.key}
              data-here={hue === section.key ? '' : undefined}
              onClick={onNavigate}
              onPointerEnter={() => onAim?.(section.key)}
              onFocus={() => onAim?.(section.key)}
            >
              <RingGlyph section={section.key} />
              <span className="section-words">
                <strong>{en ? section.en : section.zh}</strong>
                {!en && <small lang="en">{section.en}</small>}
                <span>{en ? section.purposeEn : section.purposeZh}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="section-end" lang="en">Every discovery begins with a question.</p>
    </nav>
  )
}
