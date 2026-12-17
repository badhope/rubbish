/** 统一判断减少动效；jsdom 里可能没有 matchMedia，不能直接调用。 */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function devicePrefersCoarsePointer(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches
  )
}

/**
 * 路由级 View Transition 只在桌面宽屏启用。
 *
 * 手机浏览器地址栏收起/展开、旋转屏幕时会改变视口尺寸，浏览器会直接中止
 * 正在进行的 View Transition，并把 `updateCallbackDone` 变成 rejected；
 * 路由层若没有接住，就会冒到全局 unhandledrejection，给用户弹「后台操作没有完成」。
 * 触屏设备与窄视口改走 `data-view-transition="false"` 对应的 CSS 入场，
 * 视觉节奏保留，但不再依赖会被视口变化打断的原生过渡。
 */
export function shouldUseRouteViewTransition(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false
  if (prefersReducedMotion()) return false
  if (typeof document.startViewTransition !== 'function') return false
  if (devicePrefersCoarsePointer()) return false
  if (typeof window.innerWidth === 'number' && window.innerWidth > 0 && window.innerWidth < 768) {
    return false
  }
  return true
}

/** 判断错误是否只是浏览器中止了 View Transition（视口变化、被 skip 等）。 */
export function isViewTransitionAbort(error: unknown): boolean {
  if (!error) return false
  const record = typeof error === 'object' ? (error as { name?: unknown; message?: unknown }) : null
  const name = record && typeof record.name === 'string' ? record.name : ''
  const message =
    record && typeof record.message === 'string'
      ? record.message
      : typeof error === 'string'
        ? error
        : ''
  return (
    name === 'AbortError' ||
    /Transition was aborted/i.test(message) ||
    /Viewport size changed/i.test(message)
  )
}

/**
 * 跑一次路由更新，并仅在支持且允许时套上浏览器 View Transition。
 *
 * 不依赖 `document.startViewTransition(...).updateCallbackDone` 来驱动导航：
 * - 浏览器因手机地址栏伸缩、拖窗口改变视口而中止过渡时，只丢弃视觉过渡，
 *   React 路由更新照常跑完，页面不会卡在原路由；
 * - 所有过渡 Promise 都挂上 catch，避免产生 unhandledrejection 弹窗；
 * - `startViewTransition` 在调用瞬间同步拍下旧页面快照，随后微任务才改 DOM，
 *   因此先启动导航、再交给浏览器做过渡是安全的。
 */
export function runRouteTransition(
  update: () => Promise<void> | void,
  enabled: boolean,
): Promise<void> {
  const navigation = Promise.resolve().then(update)
  if (!enabled || typeof document === 'undefined' || typeof document.startViewTransition !== 'function') {
    return navigation.then(() => undefined)
  }
  try {
    const transition = document.startViewTransition(() => navigation.then(() => undefined))
    void transition.finished.catch(() => {})
    void transition.ready.catch(() => {})
    void transition.updateCallbackDone.catch(() => {})
  } catch {
    // 浏览器拒绝启动过渡时导航仍然继续
  }
  return navigation.then(() => undefined)
}
