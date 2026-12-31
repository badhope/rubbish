import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = { isAuthenticated: true, isAdmin: false, user: { roles: [] as string[] } }
let saved: { isPending: boolean; isError: boolean; data?: { progress_percent: number; completed?: boolean } }
const mutate = vi.fn()
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => auth }))
vi.mock('@/lib/i18n', () => ({ useLang: () => 'zh' }))
vi.mock('@/hooks/api/use-modules', () => ({
  useReadingProgress: () => saved,
  useUpdateProgress: () => ({ mutate, isPending: false }),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
const invalidateQueries = vi.fn()
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries }) }))

import { toast } from 'sonner'
import { isResumable } from '@/lib/reading-labels'
import { ResumeTicket, SavePlaceButton, paragraphForPercent, percentForParagraph } from '@/components/catalog/resume-ticket'

function article(n: number) {
  const el = document.createElement('div')
  el.id = 'article'
  for (let i = 0; i < n; i++) {
    const p = document.createElement('p')
    p.textContent = `第 ${i + 1} 段的文字。`
    p.getBoundingClientRect = () => ({ top: i * 100, bottom: i * 100 + 80, left: 0, right: 0, width: 0, height: 80, x: 0, y: 0, toJSON: () => ({}) })
    el.append(p)
  }
  document.body.append(el)
  return el
}

describe('接着读 reads the history and never writes on its own', () => {
  let scrollTo: ReturnType<typeof vi.fn>
  beforeEach(() => {
    vi.useFakeTimers()
    mutate.mockReset()
    saved = { isPending: false, isError: false, data: { progress_percent: 80 } }
    scrollTo = vi.fn()
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo
  })
  afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  it('maps a percentage to the same paragraph whatever the layout', () => {
    expect(paragraphForPercent(11, 46)).toBe(5)
    expect(percentForParagraph(11, 5)).toBe(50)
    expect(paragraphForPercent(11, percentForParagraph(11, 7))).toBe(7)
    expect(paragraphForPercent(0, 50)).toBe(0)
  })

  it('tells every paragraph apart in long texts, so a save leads back to the paragraph it named', () => {
    for (const total of [41, 101, 104, 250, 1200]) {
      for (let index = 0; index < total; index++) {
        expect(paragraphForPercent(total, percentForParagraph(total, index))).toBe(index)
      }
    }
    // Older whole-number records still land on the nearest paragraph.
    expect(paragraphForPercent(104, 1)).toBe(1)
    expect(percentForParagraph(104, 1)).toBeGreaterThan(0)
    expect(percentForParagraph(104, 103)).toBe(100)
  })

  it('offers every deliberate save back, near the start and the end too', () => {
    expect(isResumable(0)).toBe(false)
    expect(isResumable(0.971)).toBe(true)
    expect(isResumable(99.5)).toBe(true)
    expect(isResumable(100)).toBe(true)
    expect(isResumable(60, true)).toBe(false)
    expect(isResumable(null)).toBe(false)
    const el = article(104)
    for (const [value, para] of [[percentForParagraph(104, 1), 2], [percentForParagraph(104, 102), 103], [100, 104]] as const) {
      saved = { isPending: false, isError: false, data: { progress_percent: value } }
      const { unmount } = render(<ResumeTicket resourceId={338} article={el} progress={0} explicitTarget={false} ready />)
      expect(screen.getByRole('region', { name: '接着读' }).textContent).toContain(`第 ${para} 段`)
      unmount()
    }
    saved = { isPending: false, isError: false, data: { progress_percent: 60, completed: true } }
    render(<ResumeTicket resourceId={338} article={el} progress={0} explicitTarget={false} ready />)
    expect(screen.queryByRole('region', { name: '接着读' })).toBeNull()
  })

  it('writes nothing while reading, after a paragraph link, when the text failed or the lookup failed', () => {
    const el = article(10)
    for (const props of [
      { progress: 72, explicitTarget: false, ready: true },
      { progress: 12, explicitTarget: true, ready: true },
      { progress: 12, explicitTarget: false, ready: false },
    ]) {
      const { unmount } = render(<ResumeTicket resourceId={337} article={el} {...props} />)
      act(() => {
        Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
        document.dispatchEvent(new Event('visibilitychange'))
        vi.advanceTimersByTime(10_000)
      })
      unmount()
    }
    saved = { isPending: false, isError: true }
    render(<ResumeTicket resourceId={337} article={el} progress={12} explicitTarget={false} ready />)
    act(() => { vi.advanceTimersByTime(10_000) })
    expect(mutate).not.toHaveBeenCalled()
    expect(screen.queryByRole('region', { name: '接着读' })).toBeNull()
  })

  it('lets 从头读 cancel a pending jump from the home ticket', () => {
    const el = article(10)
    render(<ResumeTicket resourceId={337} article={el} progress={0} explicitTarget={false} ready auto />)
    fireEvent.click(screen.getByRole('button', { name: '从头读' }))
    act(() => { vi.advanceTimersByTime(5000) })
    expect(scrollTo).not.toHaveBeenCalled()
  })

  it('lets the reader’s own scroll cancel it, and still jumps when nothing happens', () => {
    const el = article(10)
    const first = render(<ResumeTicket resourceId={337} article={el} progress={0} explicitTarget={false} ready auto />)
    act(() => { document.dispatchEvent(new Event('wheel')); vi.advanceTimersByTime(5000) })
    expect(scrollTo).not.toHaveBeenCalled()
    first.unmount()
    render(<ResumeTicket resourceId={337} article={el} progress={0} explicitTarget={false} ready auto />)
    act(() => { vi.advanceTimersByTime(1300) })
    expect(scrollTo).toHaveBeenCalledTimes(1)
    expect(el.querySelectorAll('p')[paragraphForPercent(10, 80)].getAttribute('data-resumed')).toBe(`你上次停在这里 · 第 ${paragraphForPercent(10, 80) + 1} 段`)
  })

  it('never jumps when the address already points somewhere', () => {
    const el = article(10)
    render(<ResumeTicket resourceId={337} article={el} progress={0} explicitTarget ready auto />)
    act(() => { vi.advanceTimersByTime(5000) })
    expect(scrollTo).not.toHaveBeenCalled()
  })

  it('saves only when asked, as a paragraph', () => {
    const el = article(11)
    render(<SavePlaceButton resourceId={337} ready article={el} />)
    fireEvent.click(screen.getByRole('button', { name: /记下读到这里/ }))
    expect(mutate).toHaveBeenCalledTimes(1)
    expect(mutate.mock.calls[0][0]).toEqual({ resourceId: 337, body: { progress_percent: 10 } })
  })

  it('names, near the start of a long text, the paragraph the stored value leads back to', () => {
    const el = article(104)
    render(<SavePlaceButton resourceId={338} ready article={el} />)
    fireEvent.click(screen.getByRole('button', { name: /记下读到这里/ }))
    const body = mutate.mock.calls[0][0].body as { progress_percent: number }
    expect(body.progress_percent).toBeCloseTo(0.971, 3)
    expect(paragraphForPercent(104, body.progress_percent)).toBe(1)
    mutate.mock.calls[0][1].onSuccess()
    expect(toast.success).toHaveBeenLastCalledWith('已记下：第 2 段（共 104 段）')
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['reader', 'history'] })
  })
})
