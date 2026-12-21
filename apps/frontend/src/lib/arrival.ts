import { useLayoutEffect } from 'react'

/**
 * Where a page lands right after a navigation has one owner at a time.
 *
 * - A step back or forward, or a reload, returns to the place the reader left. Each history entry's place
 *   is kept for this tab (sessionStorage: temporary browser navigation, never a bookmark), and it is held
 *   once the page is tall enough to reach it, while the text renders and settles, until the reader acts.
 *   On a paper the place is a passage (its first visible paragraph and that paragraph's distance from the
 *   top of the screen), so the same text comes back even if what is above it settles a little differently.
 * - Any other arrival goes where the address points: a paragraph (?p=), a resume point, an anchor, or else
 *   the top. The page that owns the destination places the reader, once, and keeps the place while fonts
 *   and images settle, until the reader touches, scrolls or types.
 *
 * Round 11 review: the phone shell held the top of the page for a second after every navigation, so a
 * shared paragraph link scrolled to the passage and was pulled back to the title 24 ms later.
 * Reply 4 review: a reload restored the old scroll position once, before the text existed; the browser
 * clamped it to the short page and the reader came back at the footer (phone) or near the first paragraph.
 */
export type Arrival = 'link' | 'history'

let kind: Arrival = firstArrival()
let serial = 0
// The arrival the reader has taken over (touched, scrolled or typed): its page is theirs from then on.
let settled = -1

function firstArrival(): Arrival {
  if (typeof performance === 'undefined' || typeof performance.getEntriesByType !== 'function') return 'link'
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
  return nav && (nav.type === 'back_forward' || nav.type === 'reload') ? 'history' : 'link'
}

type HistoryLike = { subscribe: (cb: (event: { action: { type: string } }) => void) => () => void }
type Rendered = (cb: () => void) => () => void

let pendingRestore = kind === 'history'

/**
 * Call once with the router's history, and with a way to hear that a route has rendered (so a step back
 * never moves the page that is leaving). PUSH and REPLACE are links; BACK, FORWARD and GO are history steps.
 */
export function trackArrivals(history: HistoryLike, rendered?: Rendered) {
  rememberPlaces()
  // From a history step until its page has rendered, nothing is saved: a reload starts on a short page, and
  // an early clamped scroll must not overwrite the place being brought back.
  if (pendingRestore) awaitRender()
  const offHistory = history.subscribe(({ action }) => {
    kind = action.type === 'PUSH' || action.type === 'REPLACE' ? 'link' : 'history'
    serial += 1
    releaseHold?.()
    pendingRestore = kind === 'history'
    if (pendingRestore) awaitRender()
    else {
      restoring = false
      window.clearTimeout(renderTimer)
    }
    if (pendingRestore && !rendered) restoreTheNow()
  })
  const offRendered = rendered?.(() => {
    if (!pendingRestore) return
    pendingRestore = false
    restorePlace()
  })
  if (pendingRestore && !rendered) restoreTheNow()
  return () => {
    offHistory()
    offRendered?.()
  }
}

function restoreTheNow() {
  pendingRestore = false
  restorePlace()
}

let renderTimer = 0
function awaitRender() {
  restoring = true
  window.clearTimeout(renderTimer)
  // If the route never reports a render (an error page), saving resumes anyway.
  renderTimer = window.setTimeout(() => {
    if (pendingRestore) restoreTheNow()
  }, 5000)
}

/** How the reader reached the page now on screen. */
export function arrival(): Arrival {
  return kind
}

/** For tests. */
export function resetArrival(next: Arrival = 'link') {
  kind = next
  serial += 1
  releaseHold?.()
  restoring = false
  pendingRestore = false
}

// ── The place left on each history entry ───────────────────────────────────────────────────────────────
export type Anchor = { n: number; off: number }
type Place = { y: number; a?: Anchor }
const STORE = 'rubbish.place.v1'
const KEEP = 60
let places: Record<string, Place> = {}
let restoring = false
let releaseHold: (() => void) | null = null
let anchors: { path: string; current: () => Anchor | null; resolve: (a: Anchor) => number | null } | null = null
let listening = false
let writeTimer = 0

function readPlaces(): Record<string, Place> {
  try {
    const raw = JSON.parse(sessionStorage.getItem(STORE) || '{}')
    return raw && typeof raw === 'object' ? raw : {}
  } catch {
    return {}
  }
}

function writePlaces() {
  window.clearTimeout(writeTimer)
  try {
    const keys = Object.keys(places)
    for (const key of keys.slice(0, Math.max(0, keys.length - KEEP))) delete places[key]
    sessionStorage.setItem(STORE, JSON.stringify(places))
  } catch {
    // Private mode or a full store: the place is simply not kept.
  }
}

/** The history entry on screen: the router's own key for it, or the address. */
export function entryKey(): string {
  const state = window.history.state as { __TSR_key?: string; key?: string } | null
  return state?.__TSR_key || state?.key || window.location.pathname + window.location.search
}

function remember() {
  if (restoring) return
  const key = entryKey()
  const a = anchors && anchors.path === window.location.pathname ? anchors.current() : null
  delete places[key] // re-inserted last, so the newest entries are the ones kept
  places[key] = a ? { y: Math.round(window.scrollY), a } : { y: Math.round(window.scrollY) }
  window.clearTimeout(writeTimer)
  writeTimer = window.setTimeout(writePlaces, 250)
}

function rememberPlaces() {
  if (listening || typeof window === 'undefined') return
  listening = true
  places = readPlaces()
  let queued = false
  window.addEventListener('scroll', () => {
    if (queued) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      remember()
    })
  }, { passive: true })
  window.addEventListener('pagehide', () => {
    remember()
    writePlaces()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') writePlaces()
  })
}

/**
 * A page that can name its passage registers here: `current` names the first visible one, `resolve` turns
 * a named passage back into a scroll position (or null while the text is not there yet).
 */
export function registerAnchors(provider: { current: () => Anchor | null; resolve: (a: Anchor) => number | null }) {
  const mine = { path: window.location.pathname, ...provider }
  anchors = mine
  return () => {
    if (anchors === mine) anchors = null
  }
}

/**
 * Brings back the place left on this entry and keeps it until it has held still for a moment with the
 * page tall enough to reach it (and, on a paper, with the passage itself rendered), for at most 10 s, or
 * until the reader touches, scrolls or types. While the page is still too short, it waits instead of
 * scrolling a clamped position that the growing text would then carry away.
 */
function restorePlace() {
  releaseHold?.()
  window.clearTimeout(renderTimer)
  const key = entryKey()
  const place = places[key]
  if (!place) {
    restoring = false
    return
  }
  const mine = serial
  restoring = true
  let frame = 0
  let stopped = false
  let steadySince = 0
  const startedAt = performance.now()
  const stop = (keep: boolean) => {
    if (stopped) return
    stopped = true
    cancelAnimationFrame(frame)
    restoring = false
    releaseHold = null
    LET_GO.forEach((type) => window.removeEventListener(type, takeOver))
    if (keep) remember()
  }
  const takeOver = () => stop(true)
  const tick = () => {
    if (stopped) return
    if (serial !== mine) return stop(false)
    const now = performance.now()
    const anchored = place.a && anchors && anchors.path === window.location.pathname ? anchors.resolve(place.a) : null
    const target = Math.max(0, Math.round(anchored ?? place.y))
    const max = document.documentElement.scrollHeight - window.innerHeight
    if (max >= target - 1) {
      if (Math.abs(window.scrollY - target) > 1) {
        window.scrollTo({ top: target, behavior: 'instant' })
        steadySince = 0
      } else if (!steadySince) steadySince = now
    } else steadySince = 0
    const waitingForPassage = Boolean(place.a) && anchored === null
    if ((steadySince && now - steadySince > 900 && !waitingForPassage) || now - startedAt > 10000) return stop(true)
    frame = requestAnimationFrame(tick)
  }
  LET_GO.forEach((type) => window.addEventListener(type, takeOver, { passive: true }))
  releaseHold = () => stop(false)
  frame = requestAnimationFrame(tick)
}

const PINNED = 'header.site-bar, .paper-tools'

/**
 * The lowest edge of the bars that stay on screen while the page scrolls (the site bar, and the reader's
 * strip from 768 px). It is measured from the bars themselves, so a strip that wraps, a rotated phone and a
 * short landscape screen all give their real edge.
 */
export function pinnedEdge(): number {
  let edge = 0
  for (const el of document.querySelectorAll<HTMLElement>(PINNED)) {
    const style = getComputedStyle(el)
    if (style.position !== 'sticky' && style.position !== 'fixed') continue
    const height = el.getBoundingClientRect().height
    if (!height) continue
    edge = Math.max(edge, (parseFloat(style.top) || 0) + height)
  }
  return Math.round(edge)
}

/**
 * Keeps --pinned-edge on the root up to date while a page with pinned bars is open. The reader's
 * scroll-margin uses it, so a paragraph link, a heading in the contents and the browser's own anchor
 * jumps all stop below the bars instead of under them.
 */
export function usePinnedEdge(active: boolean, ...deps: unknown[]) {
  useLayoutEffect(() => {
    if (!active) return
    const root = document.documentElement
    const update = () => root.style.setProperty('--pinned-edge', `${pinnedEdge()}px`)
    update()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null
    document.querySelectorAll<HTMLElement>(PINNED).forEach((el) => observer?.observe(el))
    window.addEventListener('resize', update)
    window.addEventListener('orientationchange', update)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', update)
      window.removeEventListener('orientationchange', update)
      root.style.removeProperty('--pinned-edge')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, ...deps])
}

const LET_GO = ['touchstart', 'wheel', 'keydown', 'pointerdown'] as const

/**
 * On a link arrival, brings `element` to the top of the reading area (its scroll-margin sits below the
 * pinned bars) and keeps it there while the page above it still changes height, for `ms`. Until the reader
 * touches, scrolls or types, a turned or resized screen brings it back too (a rotated tablet re-flows the
 * text above the passage; a phone turned past 768 px swaps the whole shell and remounts the page). A
 * history step never moves the page: the place the reader left wins. Once the reader has taken over, a
 * re-render or remount does not move the page again. Returns a function that lets go (an effect cleanup);
 * letting go that way leaves the arrival open, so a remount before the reader acts places it again.
 */
export function placeOnArrival(element: HTMLElement | null | undefined, ms = 1600): () => void {
  if (!element || kind !== 'link' || settled === serial) return () => {}
  const mine = serial
  let stopped = false
  let frame = 0
  let until = performance.now() + ms
  const stop = (done: boolean) => {
    if (stopped) return
    stopped = true
    cancelAnimationFrame(frame)
    LET_GO.forEach((type) => window.removeEventListener(type, takeOver))
    window.removeEventListener('resize', turned)
    if (done && serial === mine) settled = mine
  }
  const takeOver = () => stop(true)
  const place = () => {
    if (!element.isConnected || serial !== mine) return stop(false)
    const margin = parseFloat(getComputedStyle(element).scrollMarginTop) || 0
    const off = element.getBoundingClientRect().top - margin
    const max = document.documentElement.scrollHeight - window.innerHeight
    const blocked = (off > 0 && window.scrollY >= max - 1) || (off < 0 && window.scrollY <= 0)
    if (Math.abs(off) > 1 && !blocked) element.scrollIntoView({ block: 'start', behavior: 'instant' })
  }
  const hold = () => {
    if (stopped) return
    place()
    if (stopped) return
    if (performance.now() < until) frame = requestAnimationFrame(hold)
  }
  const turned = () => {
    if (stopped) return
    cancelAnimationFrame(frame)
    until = performance.now() + 600
    frame = requestAnimationFrame(hold)
  }
  LET_GO.forEach((type) => window.addEventListener(type, takeOver, { passive: true }))
  window.addEventListener('resize', turned)
  hold()
  return () => stop(false)
}
