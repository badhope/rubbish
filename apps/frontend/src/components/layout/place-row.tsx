import { useEffect, useId, useState } from 'react'
import { Link, useLocation } from '@tanstack/react-router'
import { ChevronDown } from 'lucide-react'
import { useAuth } from '@/hooks/use-auth'
import { useLang } from '@/lib/i18n'
import { pageKey, pageLabel, pageOf, placeHome, placeLabel, placeOf, visiblePages } from '@/lib/places'

/**
 * Strata: the first line of every board says which stratum you are in and what else lives there.
 * The current page is marked; detail pages mark their parent, so the row doubles as the way back.
 *
 * Strata · web (Round 11, reply 3): on a phone the row is one short line, "02 社区 · 讨论 ▾", and the
 * other pages of the place open below it on request, as plain links that wrap. The sideways strip
 * of pills it replaces was the first of several rows of controls above every page. From 768 px the
 * pages are a line of text links, the current one underlined.
 *
 * Every link here asks the router for an exact match: by default TanStack Router marks any link
 * whose path is a prefix of the address as the current page, so 概览 (/studio) was "current" on
 * /studio/works next to 我的创作 (round 11 · Me review).
 */
export function PlaceRow() {
  const location = useLocation()
  const place = placeOf(location.pathname)
  const lang = useLang()
  const en = lang === 'en'
  const { isAuthenticated, isAdmin, user } = useAuth()
  const viewer = { isAuthenticated, isAdmin, roles: user?.roles ?? [] }
  const [open, setOpen] = useState(false)
  const listId = useId()
  useEffect(() => {
    setOpen(false)
  }, [location.pathname, location.searchStr])
  if (!place) return null
  const home = placeHome(place, viewer)
  const pages = visiblePages(place, viewer)
  const here = pageOf(place, location.pathname, location.search as Record<string, unknown>)
  const name = placeLabel(place, lang)
  const hereLabel = here ? pageLabel(here, viewer, lang) : en ? 'Pages' : '本区页面'
  return (
    <nav className="place-row" aria-label={en ? `${name}: pages` : `${name}里的页面`} data-place={place.key} data-open={open ? 'true' : undefined}>
      {home ? (
        <Link to={home} activeOptions={{ exact: true }} className="place-name" data-current={here?.to === home ? 'true' : undefined}>
          <span className="place-no" aria-hidden="true">{place.no}</span>
          <span>{name}</span>
        </Link>
      ) : (
        <span className="place-name">
          <span className="place-no" aria-hidden="true">{place.no}</span>
          <span>{name}</span>
        </span>
      )}
      {pages.length > 1 && (
        <>
          <button
            type="button"
            className="place-here"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpen((value) => !value)}
          >
            <span className="sr-only">{en ? `Other pages in ${name}; now: ` : `${name}的其他页面，现在在：`}</span>
            <span>{hereLabel}</span>
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          </button>
          <span className="place-pages" id={listId}>
            {pages.map((page) => {
              const active = here === page
              const label = pageLabel(page, viewer, lang)
              const props = {
                'data-active': active ? 'true' : 'false',
                'aria-current': active && location.pathname === page.to ? ('page' as const) : undefined,
              }
              return (
                <Link key={pageKey(page)} to={page.to} search={page.search as never} activeOptions={{ exact: true }} {...props}>
                  {label}
                </Link>
              )
            })}
          </span>
        </>
      )}
    </nav>
  )
}
