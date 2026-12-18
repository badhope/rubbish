import { afterEach, describe, expect, it, vi } from 'vitest'
import { getProductSessionId, trackProductEventOnce } from '../product-events'

describe('product events with unavailable storage', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('sessionStorage 抛错时仍返回内存会话 ID，且不中断一次事件去重', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('storage blocked', 'SecurityError')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('storage blocked', 'SecurityError')
    })
    const fetchMock = vi.fn(async () => new Response('{}', { status: 202 }))
    vi.stubGlobal('fetch', fetchMock)

    const first = getProductSessionId()
    const second = getProductSessionId()
    expect(first).toBeTruthy()
    expect(first).toBe(second)

    trackProductEventOnce('visit', 'storage-blocked-case', { path: '/toolbox' })
    trackProductEventOnce('visit', 'storage-blocked-case', { path: '/toolbox' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
