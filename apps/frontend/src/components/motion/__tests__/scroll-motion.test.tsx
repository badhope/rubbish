import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ScrollMotion } from '../scroll-motion'

class MockIntersectionObserver {
  static instances: MockIntersectionObserver[] = []
  callback: IntersectionObserverCallback
  observe = vi.fn()
  unobserve = vi.fn()
  disconnect = vi.fn()
  root = null
  rootMargin = ''
  thresholds = []

  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback
    MockIntersectionObserver.instances.push(this)
  }

  takeRecords(): IntersectionObserverEntry[] {
    return []
  }
}

describe('ScrollMotion', () => {
  const originalObserver = globalThis.IntersectionObserver
  const originalMatchMedia = window.matchMedia

  beforeEach(() => {
    MockIntersectionObserver.instances = []
    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver)
    window.matchMedia = vi.fn().mockReturnValue({ matches: false } as MediaQueryList)
  })

  afterEach(() => {
    vi.stubGlobal('IntersectionObserver', originalObserver)
    window.matchMedia = originalMatchMedia
  })

  it('进入视口时入场，离开视口后退场，回来时重新入场', () => {
    const { container } = render(
      <>
        <ScrollMotion />
        <div className="motion-reveal" data-reveal="left">
          左侧卡片
        </div>
      </>,
    )
    const item = container.querySelector('.motion-reveal') as HTMLElement
    const observer = MockIntersectionObserver.instances[0]
    expect(observer).toBeTruthy()
    expect(observer!.observe).toHaveBeenCalledWith(item)

    act(() => {
      observer!.callback([{ target: item, isIntersecting: true } as unknown as IntersectionObserverEntry], observer as unknown as IntersectionObserver)
    })
    expect(item).toHaveClass('is-visible')

    act(() => {
      observer!.callback([{ target: item, isIntersecting: false } as unknown as IntersectionObserverEntry], observer as unknown as IntersectionObserver)
    })
    expect(item).not.toHaveClass('is-visible')

    act(() => {
      observer!.callback([{ target: item, isIntersecting: true } as unknown as IntersectionObserverEntry], observer as unknown as IntersectionObserver)
    })
    expect(item).toHaveClass('is-visible')
  })
})