// 旧页面懒加载的 chunk 在新版本上线后被替换掉时，Vite 抛 vite:preloadError。
export const PRELOAD_GUARD_KEY = 'rubbish-preload-guard'
export const PRELOAD_WINDOW_MS = 60_000
export const PRELOAD_MAX_RETRIES = 2

export interface PreloadGuardState {
  n: number
  t: number
}

export interface PreloadDecision {
  reload: boolean
  next: PreloadGuardState
}

/**
 * 决定这次 preloadError 是否值得刷新页面。
 *
 * 首次遇到：刷新并记 1 次。
 * 60 秒窗口内再遇到：刷新并记 2 次。
 * 第三次：不再刷新，把错误留给错误边界——服务端真的坏了时，无限刷新比白屏更糟。
 * 距离上次超过 60 秒：视为新的一轮，计数重置。
 */
export function decidePreloadReload(raw: string | null, now: number): PreloadDecision {
  let state: PreloadGuardState = { n: 0, t: now }
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<PreloadGuardState>
      if (typeof parsed?.n === 'number' && typeof parsed?.t === 'number') {
        state = { n: parsed.n, t: parsed.t }
      }
    } catch {
      // 存储被写坏了：从头计数，不要因为脏数据卡死
      state = { n: 0, t: now }
    }
  }

  if (now - state.t > PRELOAD_WINDOW_MS) {
    return { reload: true, next: { n: 1, t: now } }
  }
  if (state.n >= PRELOAD_MAX_RETRIES) {
    return { reload: false, next: state }
  }
  return { reload: true, next: { n: state.n + 1, t: state.t } }
}

/**
 * Firefox 和 WebKit 离开文档时会取消仍在预取的脚本和样式。
 * 此时同步 reload 会抢走刚开始的登录、注册等整页导航。
 * 等浏览器提交导航，同一批失败只排一次，离页后不消耗重试次数。
 */
export function installPreloadRecovery(reload = () => window.location.reload()) {
  let pending: number | undefined
  let leaving = false
  const cancel = () => {
    window.clearTimeout(pending)
    pending = undefined
  }
  const onHide = () => {
    leaving = true
    cancel()
  }
  const onShow = () => {
    leaving = false
  }
  const onError = (event: Event) => {
    if (leaving || pending !== undefined) {
      event.preventDefault()
      return
    }
    let decision: PreloadDecision
    try {
      decision = decidePreloadReload(sessionStorage.getItem(PRELOAD_GUARD_KEY), Date.now())
    } catch {
      // 无法记录次数时交给错误边界，避免受限浏览器反复刷新。
      return
    }
    if (!decision.reload) return
    event.preventDefault()
    const href = window.location.href
    pending = window.setTimeout(() => {
      pending = undefined
      if (leaving || window.location.href !== href) return
      try {
        sessionStorage.setItem(PRELOAD_GUARD_KEY, JSON.stringify(decision.next))
      } catch {
        return
      }
      reload()
    }, 800)
  }
  window.addEventListener('pagehide', onHide)
  window.addEventListener('pageshow', onShow)
  window.addEventListener('vite:preloadError', onError)
  return () => {
    cancel()
    window.removeEventListener('pagehide', onHide)
    window.removeEventListener('pageshow', onShow)
    window.removeEventListener('vite:preloadError', onError)
  }
}
