import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PRELOAD_GUARD_KEY, PRELOAD_WINDOW_MS, decidePreloadReload, installPreloadRecovery } from '../preload-guard'

describe('decidePreloadReload', () => {
  it('第一次遇到就刷新，并记 1 次', () => {
    const d = decidePreloadReload(null, 1000)
    expect(d.reload).toBe(true)
    expect(d.next).toEqual({ n: 1, t: 1000 })
  })

  it('窗口内第二次仍然刷新（老页面换到新版本常见的连续两次懒加载）', () => {
    const d = decidePreloadReload(JSON.stringify({ n: 1, t: 1000 }), 1500)
    expect(d.reload).toBe(true)
    expect(d.next).toEqual({ n: 2, t: 1000 })
  })

  it('第三次不再刷新，交给错误边界', () => {
    const d = decidePreloadReload(JSON.stringify({ n: 2, t: 1000 }), 2000)
    expect(d.reload).toBe(false)
    expect(d.next).toEqual({ n: 2, t: 1000 })
  })

  it('超过 60 秒视为新一轮，计数重置', () => {
    const d = decidePreloadReload(JSON.stringify({ n: 2, t: 1000 }), 1000 + PRELOAD_WINDOW_MS + 1)
    expect(d.reload).toBe(true)
    expect(d.next).toEqual({ n: 1, t: 1000 + PRELOAD_WINDOW_MS + 1 })
  })

  it('存储被写坏时从头计数，不卡死', () => {
    const d = decidePreloadReload('{not-json', 5000)
    expect(d.reload).toBe(true)
    expect(d.next.n).toBe(1)
  })

  it('字段类型不对时也按新的一轮处理', () => {
    const d = decidePreloadReload(JSON.stringify({ n: '2', t: null }), 6000)
    expect(d.reload).toBe(true)
    expect(d.next.n).toBe(1)
  })
})

describe('installPreloadRecovery', () => {
  const reload = vi.fn()
  let dispose: () => void
  const fail = () => window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }))

  beforeEach(() => {
    vi.useFakeTimers()
    reload.mockClear()
    dispose = installPreloadRecovery(reload)
  })

  afterEach(() => {
    dispose()
    vi.useRealTimers()
    sessionStorage.removeItem(PRELOAD_GUARD_KEY)
  })

  it('leaves navigation alone when script or CSS requests get cancelled on exit', () => {
    fail()
    window.dispatchEvent(new Event('pagehide'))
    fail()
    vi.runOnlyPendingTimers()
    expect(reload).not.toHaveBeenCalled()
    expect(sessionStorage.getItem(PRELOAD_GUARD_KEY)).toBeNull()
    window.dispatchEvent(new Event('pageshow'))
    fail()
    vi.runOnlyPendingTimers()
    expect(reload).toHaveBeenCalledOnce()
  })

  it('counts one retry per burst and lets the error boundary handle exhaustion', () => {
    expect(fail()).toBe(false)
    fail()
    fail()
    vi.runOnlyPendingTimers()
    expect(reload).toHaveBeenCalledOnce()
    fail()
    vi.runOnlyPendingTimers()
    expect(fail()).toBe(true)
    vi.runOnlyPendingTimers()
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it('never refreshes a different route after a successful SPA navigation', () => {
    const previous = window.location.href
    try {
      fail()
      window.history.replaceState(null, '', '/catalog')
      vi.runOnlyPendingTimers()
      expect(reload).not.toHaveBeenCalled()
    } finally {
      window.history.replaceState(null, '', previous)
    }
  })
})
