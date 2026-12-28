import { useEffect, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import { percentLabel } from '@/components/catalog/resume-ticket'
import { useResumeEntry } from '@/components/home/home-resume'
import { useAuth } from '@/hooks/use-auth'
import { useLang } from '@/lib/i18n'
import { SECTIONS, type SectionKey } from '@/sec6/sections'
import { NameLockup, SiteName } from '@/sec6/site-name'
import { RingGlyph } from '@/sec6/sphere/ring-glyph'
import { Sphere } from '@/sec6/sphere/sphere'

/** A section is chosen by pointing at it, by focus, or by the finger that is about to open it. */
function useAim() {
  const [aim, setAim] = useState<SectionKey | null>(null)
  const on = (key: SectionKey) => ({
    onPointerEnter: () => setAim(key), onPointerDown: () => setAim(key), onFocus: () => setAim(key), onBlur: () => setAim(null),
  })
  return { aim, on, off: () => setAim(null) }
}

/** A member who left a work half-read is offered it here first. It lies over the drawing, so its arrival moves nothing. */
function Resume({ en }: { en: boolean }) {
  const { isAuthenticated } = useAuth()
  const entry = useResumeEntry(isAuthenticated)
  if (!entry) return null
  const percent = percentLabel(entry.progress_percent ?? 0)
  return (
    <Link to="/catalog/$resourceId" params={{ resourceId: String(entry.resource_id) }} search={{ resume: 1 } as never} className="opening-resume">
      <b>{en ? 'Continue reading' : '接着读'}</b>
      <span>{entry.title}</span>
      <em>{en ? `${percent}% read` : `读到 ${percent}%`}</em>
      <ArrowRight className="h-4 w-4" aria-hidden="true" />
    </Link>
  )
}

/**
 * The opening screen. The name is ordinary text and never waits for the drawing. Beside it stands the instrument
 * from the emblem, one ring for each section; under both, the six sections stand on its scale as ordinary links.
 * Pointing at one turns its ring to the reader, and opening it carries the same turn on to the section's page.
 */
export function Opening() {
  const en = useLang() === 'en'
  const area = useRef<HTMLElement>(null)
  const { aim, on, off } = useAim()

  // A first visit also has the cookie notice at the foot of the screen. The opening gives up that much height, so the
  // start of News is seen above the notice. It keeps its size until the next visit: answering moves nothing.
  const [asked] = useState(() => {
    try { return !window.localStorage.getItem('rubbish_cookie_consent') } catch { return false }
  })
  useEffect(() => { document.documentElement.toggleAttribute('data-opening-asked', asked); return () => document.documentElement.removeAttribute('data-opening-asked') }, [asked])

  return (
    <section ref={area} className="opening" aria-labelledby="site-name" data-asked={asked ? '' : undefined} data-i18n-skip>
      <Sphere focus={aim} palette="sections" idle eager lean={area} className="opening-sphere" />
      <Resume en={en} />
      <div className="opening-in">
        <div className="opening-words">
          <h1 id="site-name"><NameLockup en={en} /></h1>
          <p className="opening-other"><SiteName en={!en} /></p>
        </div>
        <nav className="opening-scale" aria-label={en ? 'Turn to a section' : '转到一个栏目'} onPointerLeave={off}>
          <ol>
            {SECTIONS.map((section) => (
              <li key={section.key} data-hue={section.key}>
                <Link to={section.to} data-aim={aim === section.key ? '' : undefined} {...on(section.key)}>
                  <RingGlyph section={section.key} />
                  <strong>{en ? section.en : section.zh}</strong>
                  <span>{en ? section.purposeEn : section.purposeZh}</span>
                </Link>
              </li>
            ))}
          </ol>
        </nav>
      </div>
    </section>
  )
}
