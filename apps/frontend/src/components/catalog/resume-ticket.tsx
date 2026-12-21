import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { arrival } from '@/lib/arrival'
import { useQueryClient } from '@tanstack/react-query'
import { BookmarkCheck, BookmarkPlus, X } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/hooks/use-auth'
import { useReadingProgress, useUpdateProgress } from '@/hooks/api/use-modules'
import { useLang } from '@/lib/i18n'
import { numberedParagraphs } from '@/lib/locator'

/**
 * Strata · 接着读 — reads the reading history that already exists; it never writes on its own.
 *
 * Round 11 review: the first version autosaved the scroll position, so a visit to a cited paragraph
 * or a failed load could overwrite a reader's real place, and a percentage of page height is not the
 * same paragraph on a phone and on a desktop. Now:
 * - the place is a paragraph: progress_percent is read and written as "paragraph n of N", so the same
 *   number lands on the same paragraph in any layout (older percentages map to the nearest paragraph);
 * - nothing is written unless the reader asks (「记下读到这里」), the text has rendered and the history
 *   lookup succeeded; a failed save says so; the existing manual control in 更多 stays;
 * - a jump scheduled from the home ticket is cancelled by 从头读, by the reader scrolling, typing or
 *   touching, and by an address that already points somewhere.
 */

const PARAGRAPH_SCOPE = '#article'

function paragraphs(article?: HTMLElement | null) {
  const root = article ?? document.querySelector<HTMLElement>(PARAGRAPH_SCOPE)
  return root ? numberedParagraphs(root) : []
}

/**
 * Map a stored percentage to a paragraph, and a paragraph back to a percentage.
 *
 * progress_percent is already a float (0.0–100.0) in the backend. Whole numbers collapse paragraphs
 * once a text has more than 101 of them, so a save keeps three decimals: that tells paragraphs apart
 * for texts of up to 100,000 paragraphs. Older whole-number records still map to the nearest one.
 */
export function paragraphForPercent(total: number, percent: number): number {
  if (total <= 0) return 0
  return Math.min(total - 1, Math.max(0, Math.round((percent / 100) * (total - 1))))
}
export function percentForParagraph(total: number, index: number): number {
  if (total <= 1) return 0
  return Math.round((Math.min(total - 1, Math.max(0, index)) / (total - 1)) * 100_000) / 1000
}

/**
 * A saved place worth offering back: anything past the opening paragraph, up to the last one, unless
 * the work is marked finished. (The first version hid saves under 3 % and over 97 %, so a deliberate
 * save near either end was confirmed and then never offered.)
 */
export function isResumable(percent: number | null | undefined, completed?: boolean | null): boolean {
  return !completed && typeof percent === 'number' && percent > 0
}

/** Whole-number label that never reads 0 % for a real place, nor 100 % short of the end. */
export function percentLabel(percent: number): number {
  if (percent >= 100) return 100
  return Math.min(99, Math.max(1, Math.round(percent)))
}

function scrollParent(): { top: number; base: number; to: (y: number) => void } {
  const inner = document.querySelector<HTMLElement>('main[data-scroll-restoration-id]')
  if (inner) return { top: inner.scrollTop, base: inner.getBoundingClientRect().top, to: (y) => inner.scrollTo({ top: y, behavior: 'instant' }) }
  return { top: window.scrollY, base: 0, to: (y) => window.scrollTo({ top: y, behavior: 'instant' }) }
}

/**
 * Where reading starts on screen: just under whatever stays pinned at the top (the site bar, and on
 * a tablet the reader's own tool strip), so a paragraph hidden behind them never counts as read.
 */
export function readingLine(): number {
  let line = 0
  for (const el of document.querySelectorAll<HTMLElement>('header.site-bar, .paper-tools')) {
    const style = getComputedStyle(el)
    if (style.position !== 'sticky' && style.position !== 'fixed') continue
    const box = el.getBoundingClientRect()
    const pinned = parseFloat(style.top) || 0
    // Stuck at its place, or above it: the 更多 sheet locks the page's scroll, which lets a pinned strip
    // fall back to where it sits in the page, while the text the reader sees has not moved.
    if (box.top <= pinned + 1) line = Math.max(line, pinned + box.height)
  }
  return Math.max(line, 60) + 24
}

/** The paragraph a reader is looking at: the first numbered one whose bottom is below the reading line. */
function paragraphInView(article?: HTMLElement | null): { index: number; total: number } | null {
  const items = paragraphs(article)
  if (!items.length) return null
  const base = scrollParent().base
  const line = readingLine()
  const index = items.findIndex(({ element }) => element.getBoundingClientRect().bottom - base > line)
  return { index: index < 0 ? items.length - 1 : index, total: items.length }
}

function flag(node: HTMLElement, label: string) {
  document.querySelector('[data-resumed]')?.removeAttribute('data-resumed')
  node.setAttribute('data-resumed', label)
  node.setAttribute('tabindex', '-1')
  node.focus({ preventScroll: true })
  window.setTimeout(() => node.removeAttribute('data-resumed'), 6000)
}

export function ResumeTicket({ resourceId, progress, explicitTarget, ready, auto = false, article }: {
  resourceId: number
  /** live 0–100 of the page, only used to hide the ticket once the reader is past the saved place */
  progress: number
  /** the address already points at a place in the text */
  explicitTarget: boolean
  /** the text has rendered */
  ready: boolean
  /** arrived from a 接着读 link: jump without asking, unless the reader does something first */
  auto?: boolean
  article?: HTMLElement | null
}) {
  const en = useLang() === 'en'
  const { isAuthenticated } = useAuth()
  const saved = useReadingProgress(resourceId, { enabled: isAuthenticated && resourceId > 0 })
  const [dismissed, setDismissed] = useState(false)
  const cancelled = useRef(false)
  const timer = useRef<number | null>(null)
  const lookupOk = !saved.isPending && !saved.isError
  const percent = lookupOk ? saved.data?.progress_percent ?? 0 : 0
  const total = useMemo(() => (ready ? paragraphs(article).length : 0), [ready, article])
  const landing = paragraphForPercent(total, percent)
  // Offered when the place is a real one: past the first paragraph, and the work not marked finished.
  const offerable = lookupOk && total > 1 && isResumable(percent, saved.data?.completed) && landing >= 1

  const stop = useCallback(() => {
    cancelled.current = true
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = null
  }, [])

  const resume = useCallback(() => {
    const items = paragraphs(article)
    if (!items.length) return
    const target = items[paragraphForPercent(items.length, percent)].element
    const place = () => {
      const s = scrollParent()
      s.to(s.top + target.getBoundingClientRect().top - s.base - Math.max(readingLine() + 24, 140))
    }
    // The ticket above the text leaves first, so the jump is measured without it; images and
    // tables above can still settle, so correct once more a moment later.
    setDismissed(true)
    requestAnimationFrame(() => {
      place()
      flag(target, en ? `You stopped here · paragraph ${paragraphForPercent(items.length, percent) + 1}` : `你上次停在这里 · 第 ${paragraphForPercent(items.length, percent) + 1} 段`)
    })
    window.setTimeout(place, 450)
  }, [article, percent, en])

  // The home ticket's jump, on a link only: a reload, back or forward returns to the place the reader left
  // instead (lib/arrival.ts), so a bookmark never overrides where they had read on to. Any choice the
  // reader makes in the meantime wins.
  useEffect(() => {
    if (!auto || !ready || !offerable || explicitTarget || arrival() === 'history') return
    cancelled.current = false
    const onUser = () => stop()
    const events: (keyof DocumentEventMap)[] = ['wheel', 'touchstart', 'keydown', 'pointerdown']
    events.forEach((name) => document.addEventListener(name, onUser, { capture: true, passive: true, once: true }))
    timer.current = window.setTimeout(() => {
      timer.current = null
      if (!cancelled.current) resume()
    }, 1200)
    return () => {
      stop()
      events.forEach((name) => document.removeEventListener(name, onUser, { capture: true }))
    }
  }, [auto, ready, offerable, explicitTarget, resume, stop])

  const show =
    isAuthenticated && ready && offerable && !dismissed && !explicitTarget &&
    progress < Math.max(2, percent - 10)
  if (!show) return null

  return (
    <div className="resume-ticket" role="region" aria-label={en ? 'Continue reading' : '接着读'}>
      <BookmarkCheck className="h-5 w-5 shrink-0" aria-hidden="true" />
      <p>
        <strong>{en ? `You stopped at paragraph ${landing + 1}` : `上次读到第 ${landing + 1} 段`}</strong>
        <span>{en ? `About ${percentLabel(percent)}% in · from your reading history, on any device.` : `约 ${percentLabel(percent)}% · 来自你的阅读记录，换台设备也在。`}</span>
      </p>
      <button type="button" className="resume-go" onClick={resume}>{en ? 'Continue' : '接着读'}</button>
      <button
        type="button"
        className="resume-x"
        onClick={() => { stop(); setDismissed(true) }}
        aria-label={en ? 'Start from the top' : '从头读'}
        title={en ? 'Start from the top' : '从头读'}
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  )
}

/** 「记下读到这里」: the reader's own, explicit save of the paragraph in view. */
export function SavePlaceButton({ resourceId, ready, article }: { resourceId: number; ready: boolean; article?: HTMLElement | null }) {
  const en = useLang() === 'en'
  const { isAuthenticated } = useAuth()
  const saved = useReadingProgress(resourceId, { enabled: isAuthenticated && resourceId > 0 })
  const update = useUpdateProgress()
  const qc = useQueryClient()
  if (!isAuthenticated || !ready) return null
  const usable = !saved.isPending && !saved.isError
  const save = () => {
    const at = paragraphInView(article)
    if (!at) return
    const value = percentForParagraph(at.total, at.index)
    // Name the paragraph the stored value leads back to, never one it cannot identify.
    const lands = paragraphForPercent(at.total, value)
    update.mutate(
      { resourceId, body: { progress_percent: value } },
      {
        onSuccess: () => {
          // Home's 接着读 reads the history list; let it see the new place straight away.
          void qc.invalidateQueries({ queryKey: ['reader', 'history'] })
          if (lands === 0) {
            toast.success(en ? 'Saved: the beginning. The paper opens there anyway.' : '已记下：开头。下次打开本来就从这里开始。')
          } else {
            toast.success(en ? `Saved: paragraph ${lands + 1} of ${at.total}` : `已记下：第 ${lands + 1} 段（共 ${at.total} 段）`)
          }
        },
        onError: () => toast.error(en ? 'Not saved. Your earlier place is unchanged.' : '没记上，之前记下的位置没变。'),
      },
    )
  }
  return (
    <button type="button" onClick={save} disabled={!usable || update.isPending} className="save-place" title={en ? 'Saved to your reading history' : '记在你的阅读记录里'}>
      <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
      {en ? 'Save my place' : '记下读到这里'}
    </button>
  )
}
