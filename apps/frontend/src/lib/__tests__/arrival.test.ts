import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { arrival, pinnedEdge, placeOnArrival, registerAnchors, resetArrival, trackArrivals } from '@/lib/arrival'

type Listener = (event: { action: { type: string } }) => void

function fakeHistory() {
  const listeners = new Set<Listener>()
  return {
    subscribe: (cb: Listener) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    go: (type: string) => listeners.forEach((cb) => cb({ action: { type } })),
  }
}

/** A paragraph whose top moves when the page "scrolls": jsdom has no layout, so the test plays it. */
function passage(top: () => number, margin = 70) {
  const el = document.createElement('p')
  el.style.scrollMarginTop = `${margin}px`
  el.getBoundingClientRect = () => ({ top: top(), bottom: top() + 40, left: 0, right: 300, width: 300, height: 40, x: 0, y: top(), toJSON: () => ({}) }) as DOMRect
  document.body.append(el)
  return el
}

describe('arrival', () => {
  let frames: FrameRequestCallback[] = []
  beforeEach(() => {
    frames = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.push(cb); return frames.length })
    vi.stubGlobal('cancelAnimationFrame', () => {})
    Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: 20000 })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
    resetArrival('link')
  })
  const flush = (n = 1) => { for (let i = 0; i < n; i++) { const now = frames; frames = []; now.forEach((cb) => cb(performance.now())) } }

  it('tells links from history steps', () => {
    const history = fakeHistory()
    const stop = trackArrivals(history)
    history.go('PUSH')
    expect(arrival()).toBe('link')
    history.go('BACK')
    expect(arrival()).toBe('history')
    history.go('FORWARD')
    expect(arrival()).toBe('history')
    history.go('REPLACE')
    expect(arrival()).toBe('link')
    stop()
  })

  it('places a linked passage below the pinned bars and holds it while the page above grows', () => {
    resetArrival('link')
    let shift = 5000
    const el = passage(() => shift)
    el.scrollIntoView = vi.fn(() => { shift = 70 })
    placeOnArrival(el)
    expect(el.scrollIntoView).toHaveBeenCalledTimes(1)
    shift = 300 // an image above it loaded
    flush()
    expect(el.scrollIntoView).toHaveBeenCalledTimes(2)
    expect(shift).toBe(70)
  })

  it('never moves the page on a step back or forward', () => {
    resetArrival('history')
    const el = passage(() => 5000)
    el.scrollIntoView = vi.fn()
    placeOnArrival(el)
    flush(3)
    expect(el.scrollIntoView).not.toHaveBeenCalled()
  })

  it('lets go once the reader touches, and does not move the page again on a remount', () => {
    resetArrival('link')
    let shift = 5000
    const el = passage(() => shift)
    el.scrollIntoView = vi.fn(() => { shift = 70 })
    placeOnArrival(el)
    window.dispatchEvent(new Event('touchstart'))
    shift = 900
    flush()
    window.dispatchEvent(new Event('resize'))
    flush()
    expect(el.scrollIntoView).toHaveBeenCalledTimes(1)
    const again = passage(() => 900)
    again.scrollIntoView = vi.fn()
    placeOnArrival(again)
    expect(again.scrollIntoView).not.toHaveBeenCalled()
  })

  it('a cleanup before the reader acts leaves the arrival open for the remount (React StrictMode, a shell swap)', () => {
    resetArrival('link')
    const first = passage(() => 5000)
    first.scrollIntoView = vi.fn()
    const letGo = placeOnArrival(first)
    letGo()
    const second = passage(() => 5000)
    second.scrollIntoView = vi.fn()
    placeOnArrival(second)
    expect(second.scrollIntoView).toHaveBeenCalledTimes(1)
  })

  it('brings the passage back after the screen turns, until the reader acts', () => {
    resetArrival('link')
    let shift = 70
    const el = passage(() => shift)
    el.scrollIntoView = vi.fn(() => { shift = 70 })
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 4000 })
    placeOnArrival(el, 0)
    flush()
    shift = -400 // the text above re-flowed
    window.dispatchEvent(new Event('resize'))
    flush()
    expect(el.scrollIntoView).toHaveBeenCalledTimes(1)
    expect(shift).toBe(70)
  })

  it('measures the pinned edge from the bars that stay on screen', () => {
    const bar = document.createElement('header')
    bar.className = 'site-bar'
    bar.style.position = 'sticky'
    bar.style.top = '0px'
    bar.getBoundingClientRect = () => ({ height: 60 }) as DOMRect
    const strip = document.createElement('div')
    strip.className = 'paper-tools'
    strip.style.position = 'sticky'
    strip.style.top = '60px'
    strip.getBoundingClientRect = () => ({ height: 92 }) as DOMRect // wrapped to two lines
    const loose = document.createElement('div')
    loose.className = 'paper-tools'
    loose.getBoundingClientRect = () => ({ height: 400 }) as DOMRect // not pinned: a phone's strip scrolls away
    document.body.append(bar, strip, loose)
    expect(pinnedEdge()).toBe(152)
  })
})

describe('the place left, on reload, back and forward', () => {
  let frames: FrameRequestCallback[] = []
  let height = 1500
  let y = 0
  const scrollTo = vi.fn((opts: ScrollToOptions) => { y = Math.min(Number(opts.top), height - 800) })
  beforeEach(() => {
    frames = []
    height = 1500
    y = 0
    scrollTo.mockClear()
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.push(cb); return frames.length })
    vi.stubGlobal('cancelAnimationFrame', () => {})
    Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, get: () => height })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
    Object.defineProperty(window, 'scrollY', { configurable: true, get: () => y })
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    resetArrival('link')
  })
  const flush = (n = 1) => { for (let i = 0; i < n; i++) { const now = frames; frames = []; now.forEach((cb) => cb(performance.now())) } }
  /** Read on to `at` on entry `key`, the way a reader scrolls. */
  function readTo(key: string, at: number) {
    window.history.replaceState({ __TSR_key: key }, '')
    height = 20000
    y = at
    window.dispatchEvent(new Event('scroll'))
    flush()
  }

  it('waits for the text instead of scrolling a short page, then brings the place back', () => {
    const history = fakeHistory()
    const stop = trackArrivals(history)
    readTo('entry-a', 6000)
    height = 1500 // a fresh document: only the masthead so far
    y = 0
    history.go('BACK')
    flush(3)
    expect(scrollTo).not.toHaveBeenCalled()
    height = 18000 // the article rendered
    flush()
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 6000, behavior: 'instant' })
    expect(y).toBe(6000)
    stop()
  })

  it('on a paper, brings back the passage it named rather than the raw position', () => {
    const history = fakeHistory()
    const stop = trackArrivals(history)
    const off = registerAnchors({ current: () => ({ n: 16, off: 71 }), resolve: ({ n, off: o }) => (n === 16 ? 6400 - o : null) })
    readTo('entry-b', 6241)
    off()
    y = 0
    height = 1500
    history.go('BACK')
    flush(2)
    expect(scrollTo).not.toHaveBeenCalled()
    // The paper rendered and the text above paragraph 16 came out a little taller than before.
    height = 20000
    const again = registerAnchors({ current: () => null, resolve: ({ n, off: o }) => (n === 16 ? 6400 - o : null) })
    flush()
    expect(y).toBe(6329)
    again()
    stop()
  })

  it('lets the reader take over while the page is still loading', () => {
    const history = fakeHistory()
    const stop = trackArrivals(history)
    readTo('entry-c', 5000)
    height = 1500
    y = 0
    history.go('FORWARD')
    flush()
    window.dispatchEvent(new Event('touchstart'))
    height = 20000
    flush(3)
    expect(scrollTo).not.toHaveBeenCalled()
    stop()
  })

  it('a link never brings back an old place', () => {
    const history = fakeHistory()
    const stop = trackArrivals(history)
    readTo('entry-d', 5000)
    y = 0
    history.go('PUSH')
    flush(3)
    expect(scrollTo).not.toHaveBeenCalled()
    expect(arrival()).toBe('link')
    stop()
  })
})
