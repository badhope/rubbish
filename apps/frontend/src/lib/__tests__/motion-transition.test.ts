import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  isViewTransitionAbort,
  runRouteTransition,
  shouldUseRouteViewTransition,
} from '../motion'

function mockStartViewTransition(value: unknown) {
  Object.defineProperty(document, 'startViewTransition', {
    configurable: true,
    writable: true,
    value,
  })
}

function mockMatchMedia(matches: Record<string, boolean>) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: matches[query] ?? false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  }))
}

describe('route view transitions', () => {
  afterEach(() => {
    mockStartViewTransition(undefined)
    vi.unstubAllGlobals()
  })

  it('桌面宽屏且未要求减少动效时启用', () => {
    mockMatchMedia({})
    vi.stubGlobal('innerWidth', 1440)
    mockStartViewTransition(() => ({}))
    expect(shouldUseRouteViewTransition()).toBe(true)
  })

  it('手机触屏、窄视口、减少动效或浏览器不支持时关闭', () => {
    mockStartViewTransition(() => ({}))
    vi.stubGlobal('innerWidth', 1440)
    mockMatchMedia({ '(pointer: coarse)': true })
    expect(shouldUseRouteViewTransition()).toBe(false)

    mockMatchMedia({})
    vi.stubGlobal('innerWidth', 390)
    expect(shouldUseRouteViewTransition()).toBe(false)

    vi.stubGlobal('innerWidth', 1440)
    mockMatchMedia({ '(prefers-reduced-motion: reduce)': true })
    expect(shouldUseRouteViewTransition()).toBe(false)

    mockMatchMedia({})
    mockStartViewTransition(undefined)
    expect(shouldUseRouteViewTransition()).toBe(false)
  })

  it('识别浏览器中止 View Transition 的错误', () => {
    expect(isViewTransitionAbort(new Error('Transition was aborted because invalid state. Viewport size changed'))).toBe(true)
    const abort = new Error('aborted')
    abort.name = 'AbortError'
    expect(isViewTransitionAbort(abort)).toBe(true)
    expect(isViewTransitionAbort(new Error('network down'))).toBe(false)
    expect(isViewTransitionAbort(null)).toBe(false)
  })

  it('过渡被视口变化中止时，导航更新仍然完成且不产生未捕获拒绝', async () => {
    const abort = async () => {
      throw new Error('Transition was aborted because invalid state. Viewport size changed')
    }
    mockStartViewTransition(() => ({
      ready: abort(),
      finished: abort(),
      updateCallbackDone: abort(),
    }))
    const update = vi.fn(async () => {})
    const result = runRouteTransition(update, true)
    await expect(result).resolves.toBeUndefined()
    expect(update).toHaveBeenCalledTimes(1)
  })

  it('浏览器跳过 update 回调时也照常完成导航', async () => {
    mockStartViewTransition(() => ({
      ready: Promise.resolve(),
      finished: Promise.resolve(),
      updateCallbackDone: Promise.resolve(),
    }))
    const update = vi.fn(async () => {})
    await runRouteTransition(update, true)
    expect(update).toHaveBeenCalledTimes(1)
  })

  it('关闭过渡时直接更新路由；更新自身失败继续抛出', async () => {
    const update = vi.fn(async () => {
      throw new Error('chunk failed to load')
    })
    await expect(runRouteTransition(update, false)).rejects.toThrow('chunk failed to load')
    expect(update).toHaveBeenCalledTimes(1)
  })
})
