import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { clearLocalSession, useAuthStore } from './auth'
import { describeHttpCause, emitProblem } from './problem'
import { translateBackendError } from './utils'

declare module 'axios' {
  interface AxiosRequestConfig {
    handleErrorInForm?: boolean
    inlineTransientErrors?: boolean
    /** 表单会自行展示这些状态；别再叠一张全站诊断卡。 */
    suppressProblemStatuses?: readonly number[]
    /** One timeout per GET sent, including rate-limit and session replays. */
    readAttemptTimeouts?: readonly number[]
    /** Reject delayed responses and retries once the initiating viewer has left. */
    _sessionVersion?: number
    /** Public startup data may finish during login, but a retry must not gain credentials. */
    _guestVersion?: number
  }
}

// In production, fall back to same-origin /api when VITE_API_URL is not
// injected (avoids shipping a hard-coded localhost URL in the bundle).
// A global timeout keeps a stalled refresh / /auth/me from piling up requests.
export const API_BASE_URL = import.meta.env.VITE_API_URL ?? '/api'
const baseURL = API_BASE_URL

export const api = axios.create({
  baseURL,
  withCredentials: true, // refresh_token lives in an httpOnly cookie; credentials are required
  headers: { 'Content-Type': 'application/json' },
  timeout: 10_000, // global guard against stalled requests piling up
  // 默认 axios 把数组参数序列化成 ids[]=1&ids[]=2（PHP/Rails 风格），
  // 但 FastAPI 的 list[int] = Query() 期望 ids=1&ids=2（重复参数风格）。
  // indexes:null 让 axios 用重复参数风格，与后端约定一致。
  paramsSerializer: { indexes: null },
})

// Inject access_token from the zustand store (read directly, no React coupling).
api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const { token, sessionVersion } = useAuthStore.getState()
  const requestedBy = config._sessionVersion ?? config._guestVersion
  if (requestedBy !== undefined && requestedBy !== sessionVersion) {
    throw new axios.CanceledError('Session changed')
  }
  if (config.method === 'get' && config.readAttemptTimeouts?.length) {
    const [timeout, ...remaining] = config.readAttemptTimeouts
    config.timeout = timeout
    config.readAttemptTimeouts = remaining
  }
  if (token) {
    config._sessionVersion = sessionVersion
    config.headers.Authorization = `Bearer ${token}`
  } else {
    config._guestVersion = sessionVersion
  }
  Object.assign(config.headers, csrfHeaders())
  return config
})

// Double-submit CSRF：后端中间件开启时，cookie 认证端点（refresh/logout/
// revoke-all）要求 X-CSRF-Token 与 csrf cookie 一致。cookie 非 httpOnly，
// 这里读出来回显；未下发 cookie 时返回空头，开发环境零影响。
export function csrfHeaders(): Record<string, string> {
  if (typeof document === 'undefined') return {}
  const match = /(?:^|;\s*)csrf=([^;]+)/.exec(document.cookie)
  if (!match) return {}
  try {
    return { 'X-CSRF-Token': decodeURIComponent(match[1]) }
  } catch {
    // A damaged cookie must not break public reads. The server still checks all protected writes.
    return {}
  }
}

let refreshing: { version: number; request: Promise<boolean> } | null = null

// A rate-limited GET is safe to retry once. Keep the wait bounded: if the
// server asks for a long cool-down (a freshly filled 60s bucket), retrying in
// the background would leave the page on a skeleton for a minute. In that
// case we surface the existing diagnostic card instead and let the reader
// decide when to try again.
const MAX_GET_RATE_LIMIT_RETRY_SECONDS = 10

function retryAfterSeconds(error: AxiosError): number | null {
  const raw = error.response?.headers?.['retry-after']
  if (raw === undefined || raw === null || raw === '') return null
  const seconds = Number(raw)
  if (!Number.isFinite(seconds) || seconds < 0) return null
  return Math.min(60, Math.max(1, Math.ceil(seconds)))
}

function waitForRetry(ms: number, signal?: InternalAxiosRequestConfig['signal']): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new axios.CanceledError())
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener?.('abort', cancel)
      resolve()
    }, ms)
    function cancel() {
      clearTimeout(timer)
      reject(new axios.CanceledError())
    }
    signal?.addEventListener?.('abort', cancel, { once: true })
  })
}

export function isTransientStatus(status: number | undefined): boolean {
  return status === undefined || status === 408 || status >= 500
}

function reportApiProblem(error: AxiosError, title?: string): void {
  if (axios.isCancel(error) || error.code === 'ERR_CANCELED') return
  const status = error.response?.status
  if (error.config?.handleErrorInForm && status !== 401 && status !== 403) return
  if (status !== undefined && error.config?.suppressProblemStatuses?.includes(status)) return
  if (error.config?.inlineTransientErrors && isTransientStatus(status)) return
  const rawUrl = error.config?.url ?? ''
  // The registration form clears stale consent and keeps the reader available.
  if (status === 428 && rawUrl === '/auth/register') return
  const data = error.response?.data as { detail?: unknown } | undefined
  // The route guard shows the guest cover for this response. A modal would block its links.
  if (
    rawUrl === '/auth/me' && status === 403 &&
    data?.detail === 'region_restricted' && !useAuthStore.getState().user
  ) return
  // The manuscript reader keeps its retry, summary and record controls
  // available during an outage. 429 is excluded: that is not "content is
  // gone", it is a rate-limit state the reader must be told about.
  if (error.config?.method === 'get' && /^\/catalog\/\d+\/manuscript(?:\?|$)/.test(rawUrl) &&
    (status === undefined || status >= 500)) return
  // Drawings are an addition to a page. Without them it shows blank boards
  // and works as usual — but a 429 still needs the unified rate-limit card.
  if (rawUrl === '/catalog/structure' && status !== 429) return
  // 文章页把 /manuscript 的 404/409 当作“没有在线正文”处理，会自己退化到
  // PDF/下载视图；正文 404 后，history / claim-status / 阅读记录也不该再
  // 弹全局诊断。这些请求失败属于“内容不在了”的正常退化，页面自己会说明。
  if (status === 404 && /\/catalog\/\d+(?:\?|$)/.test(rawUrl)) {
    return
  }
  if (
    status === 404 &&
    (/\/catalog\/[^/]+\/manuscript(?:\?|$)/.test(rawUrl) ||
      /\/catalog\/[^/]+\/claim-status(?:\?|$)/.test(rawUrl) ||
      /\/reader\/history\/[^/]+(?:\/progress)?(?:\?|$)/.test(rawUrl))
  ) {
    return
  }
  // Strata (round 11): a stale or mistyped link to a topic, question, list, tool, book or
  // profile already shows that page's own "not here" state with a way back. A second, global dialog on
  // top of it (1.81.13) told the reader the same thing as a failure, so these 404 reads stay quiet.
  if (
    status === 404 &&
    error.config?.method === 'get' &&
    (/^\/forum\/topics\/\d+(?:\/(?:replies|related))?(?:\?|$)/.test(rawUrl) ||
      /^\/reading-lists\/\d+(?:\?|$)/.test(rawUrl) ||
      /^\/toolbox\/[^/?]+(?:\?|$)/.test(rawUrl) ||
      /^\/books\/[^/?]+(?:\?|$)/.test(rawUrl) ||
      /^\/users\/[^/?]+\/public(?:\?|$)/.test(rawUrl))
  ) {
    return
  }
  if (
    status === 409 &&
    (/\/catalog\/[^/]+\/manuscript(?:\?|$)/.test(rawUrl) ||
      /\/submissions\/[^/]+\/download-ticket(?:\?|$)/.test(rawUrl))
  ) {
    return
  }
  let message = ''
  if (typeof data?.detail === 'string') message = translateBackendError(data.detail)
  else if (data?.detail && typeof data.detail === 'object') {
    const detail = data.detail as { message?: unknown }
    if (typeof detail.message === 'string') message = detail.message
  }
  if (!message) {
    if (error.code === 'ECONNABORTED') message = '请求超时，浏览器在等待时间内没有收到完整响应。'
    else if (!status) message = '无法连接到服务，请检查网络后重试。'
    else if (status >= 500) message = `服务端返回 ${status}，这次请求没有完成。`
    else message = `请求没有完成（HTTP ${status}）。`
  }
  const method = (error.config?.method ?? 'get').toUpperCase()
  const url = rawUrl.split('?')[0]
  const requestId =
    (error.response?.headers?.['x-request-id'] as string | undefined) ||
    (error.response?.headers?.['x-trace-id'] as string | undefined)
  emitProblem({
    source: 'api',
    tone: status && status < 500 ? 'warning' : 'error',
    title: title || '请求没有完成',
    message,
    cause: describeHttpCause(status),
    hint:
      status === 401
        ? '重新登录后再操作；如果刚改过密码，请用新密码登录。'
        : status === 429
          ? '请稍等片刻再试；不要连续点击提交。'
          : status === 422
            ? '按提示逐项修正字段后再提交。'
            : status && status >= 500
              ? '复制诊断信息发给站务，并附上操作时间。'
              : !status
                ? '检查网络；若其他页面正常，可到状态页确认服务是否在线。'
                : undefined,
    context: {
      method,
      path: url,
      status,
      request_id: requestId,
    },
  })
}

// Single-retry 401 handler: exchange the httpOnly refresh_token cookie for a
// new access_token. Concurrent 401s share the same refresh promise so we never
// fire multiple /auth/refresh calls in parallel (which would invalidate each
// other's cookies).
async function refreshOnce(): Promise<boolean> {
  const started = useAuthStore.getState()
  if (refreshing) {
    if (refreshing.version === started.sessionVersion) return refreshing.request
    // A previous tab identity must not sign this viewer out if its renewal fails.
    await refreshing.request.catch(() => false)
    const current = useAuthStore.getState()
    if (current.sessionVersion !== started.sessionVersion) throw new axios.CanceledError('Session changed')
    return current.token !== started.token ? Boolean(current.token) : refreshOnce()
  }
  const request = renewToken(started)
  refreshing = { version: started.sessionVersion, request }
  try {
    return await request
  } finally {
    refreshing = null
  }
}

// Cross-tab refresh mutex (Web Locks API). Every tab shares the same HttpOnly
// refresh cookie, and the server rotates it single-use: if two tabs call
// /auth/refresh at the same instant, the loser gets 401 and used to log out
// every tab. Serializing the call lets the second tab read the cookie the
// first one just rotated in. Browsers without Web Locks fall back to the
// bounded retry below.
function withRefreshLock<T>(task: () => Promise<T>): Promise<T> {
  if (typeof navigator === 'undefined') return task()
  const locks = (navigator as unknown as {
    locks?: { request?: (name: string, callback: () => Promise<T>) => Promise<T> }
  }).locks
  if (!locks || typeof locks.request !== 'function') return task()
  return locks.request('rubbish-auth-refresh', task)
}

// The first refresh attempt can still lose a race with an older bundle/tab or
// carry a stale CSRF pair. A 401 means another tab very likely rotated the
// cookie already; a 403 means the server just handed us a fresh csrf cookie.
// Re-read both cookies and retry a bounded number of times before declaring
// the session dead. A genuinely expired cookie fails all attempts quickly.
const REFRESH_RETRY_DELAYS_MS = [120, 300]

function currentRefreshSession(started: ReturnType<typeof useAuthStore.getState>) {
  const current = useAuthStore.getState()
  if (current.sessionVersion !== started.sessionVersion || current.token !== started.token) {
    throw new axios.CanceledError('Session changed')
  }
  return current
}

async function postRefreshWithRetry(started: ReturnType<typeof useAuthStore.getState>) {
  let lastError: unknown
  for (let attempt = 0; attempt <= REFRESH_RETRY_DELAYS_MS.length; attempt++) {
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, REFRESH_RETRY_DELAYS_MS[attempt - 1]))
    }
    // A sign-out or account switch may have happened while waiting for
    // the cross-tab lock or the retry timer. Check before using the cookie.
    currentRefreshSession(started)
    try {
      return await axios.post(
        `${baseURL}/auth/refresh`,
        {},
        { withCredentials: true, timeout: 5_000, headers: csrfHeaders() }, // shorter timeout for refresh
      )
    } catch (error) {
      lastError = error
      const status = axios.isAxiosError(error) ? error.response?.status : undefined
      currentRefreshSession(started)
      if (status === 429 && attempt < REFRESH_RETRY_DELAYS_MS.length) {
        // A short rate-limit window can hit a burst of expired tabs; honour
        // Retry-After once or twice before surfacing a problem card. The
        // next loop iteration re-checks that the viewer did not sign out or
        // switch accounts while we waited.
        const retryAfter = axios.isAxiosError(error) ? retryAfterSeconds(error) : null
        if (retryAfter !== null && retryAfter <= 2) {
          await new Promise((resolve) => setTimeout(resolve, retryAfter * 1000))
          continue
        }
      }
      if (status !== 401 && status !== 403) throw error
    }
  }
  throw lastError
}

async function renewToken(started: ReturnType<typeof useAuthStore.getState>): Promise<boolean> {
  const res = await withRefreshLock(() => postRefreshWithRetry(started))
  // 后端对「没有 refresh cookie」的匿名访客返回 204：这是「本来就没有会话」，
  // 不是错误，也不能把空 token 写进 store。
  const state = currentRefreshSession(started)
  if (res.status === 204 || !res.data?.access_token) return false
  const data = res.data
  const current = state.user
  if (current?.id && current.id !== data.user_id) {
    // Another tab can have a new refresh cookie. Never submit this tab's
    // pending operation as that account or copy the old profile into it.
    clearLocalSession()
    throw new axios.CanceledError('Session changed')
  }
  state.setAuth(data.access_token, {
    ...(current ?? {}),
    id: data.user_id,
    username: data.username,
    is_admin: data.is_admin,
    // TokenResponse 一直带 roles；旧代码把它丢了，刷新后依赖角色的
    // 导航（互评/编辑工作台）会突然消失，看起来像“身份掉了”。
    roles: data.roles ?? current?.roles ?? [],
  })
  return true
}

let bootstrapPending: Promise<boolean> | null = null
let nextBootstrapAt = 0

/** Share one cold-start recovery across route guards. A temporary outage leaves the cookie usable. */
export function bootstrapSession(): Promise<boolean> {
  if (useAuthStore.getState().token) {
    nextBootstrapAt = 0
    return Promise.resolve(true)
  }
  // Only a cold tab can recover from a cookie. A tab that signed out must
  // wait for an explicit login, including when another tab is now signed in.
  if (useAuthStore.getState().sessionVersion > 0) return Promise.resolve(false)
  if (bootstrapPending) return bootstrapPending
  if (Date.now() < nextBootstrapAt) return Promise.resolve(false)

  const version = useAuthStore.getState().sessionVersion
  bootstrapPending = (async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (version !== useAuthStore.getState().sessionVersion) return false
      try {
        const restored = await refreshOnce()
        if (!restored) {
          // 204 = 没有 refresh cookie（匿名访客）。短路后续每次冷启动，避免
          // 路由守卫反复探测同一个不存在的会话。
          nextBootstrapAt = Infinity
          return false
        }
        nextBootstrapAt = 0
        return Boolean(useAuthStore.getState().token)
      } catch (error) {
        if (axios.isCancel(error) || version !== useAuthStore.getState().sessionVersion) return false
        const status = axios.isAxiosError(error) ? error.response?.status : undefined
        if (status === 401) {
          // A rejected refresh cookie is a real end of session; stop probing.
          nextBootstrapAt = Infinity
          return false
        }
        if (status === 403) {
          // CSRF rejects can heal after the next csrf cookie is read (e.g. a
          // restricted browser), so cool down briefly instead of disabling
          // cookie recovery for the rest of this page's life.
          nextBootstrapAt = Date.now() + 5_000
          return false
        }
        const retryAfter = axios.isAxiosError(error) ? retryAfterSeconds(error) : null
        nextBootstrapAt = Date.now() + (retryAfter ?? 5) * 1000
        const canRetryRateLimit = status === 429 && retryAfter !== null && retryAfter <= 2
        if (attempt === 0 && (canRetryRateLimit || !status || status >= 500)) {
          await waitForRetry(canRetryRateLimit && retryAfter !== null ? retryAfter * 1000 : 500)
          continue
        }
        return false
      }
    }
    return false
  })().finally(() => { bootstrapPending = null })
  return bootstrapPending
}

function isStale(config?: InternalAxiosRequestConfig) {
  return config?._sessionVersion !== undefined && config._sessionVersion !== useAuthStore.getState().sessionVersion
}

api.interceptors.response.use(
  (response) => {
    if (isStale(response.config)) throw new axios.CanceledError('Session changed')
    return response
  },
  async (error: AxiosError) => {
    const original = error.config as (InternalAxiosRequestConfig & {
      _retried?: boolean
      _rateLimitRetried?: boolean
    }) | undefined
    const remaining = original?.readAttemptTimeouts
    const canReplay = remaining === undefined || remaining.length > 0
    const status = error.response?.status

    if (isStale(original)) throw new axios.CanceledError('Session changed')

    if (original?.method === 'get' && remaining?.length && isTransientStatus(status) &&
        !original.signal?.aborted && !axios.isCancel(error)) {
      await waitForRetry(1000, original.signal)
      return api(original)
    }

    // One bounded retry for idempotent GETs. The backend now returns an
    // exact Retry-After (time until the oldest hit expires), so the common
    // burst case recovers in a few seconds instead of a full minute.
    // Writes never auto-retry: a duplicate submission is worse than a 429.
    if (
      original &&
      canReplay &&
      status === 429 &&
      (original.method ?? 'get').toLowerCase() === 'get' &&
      !original._rateLimitRetried
    ) {
      const waitSeconds = retryAfterSeconds(error)
      if (waitSeconds !== null && waitSeconds <= MAX_GET_RATE_LIMIT_RETRY_SECONDS) {
        original._rateLimitRetried = true
        await waitForRetry(waitSeconds * 1000, original.signal)
        return api(original)
      }
    }

    // Non-401 or already retried: rethrow.
    if (status !== 401 || original?._retried) {
      reportApiProblem(error, original?._retried ? '登录后重试仍然失败' : undefined)
      return Promise.reject(error)
    }
    if (!original) {
      reportApiProblem(error)
      return Promise.reject(error)
    }

    // 公开认证端点的 401 含义是「这次提交的凭据不对」，不是「token 过期」：
    // 打 refresh 没有意义（白多一次请求），而且 refresh 失败会把错误对象
    // 换成 refresh 的 error —— 登录页就再也看不到后端的 "Invalid credentials"。
    const PUBLIC_AUTH = [
      '/auth/login',
      '/auth/login/2fa',
      '/auth/email-code/request',
      '/auth/email-code/verify',
      '/auth/register',
      '/auth/forgot-password',
      '/auth/reset-password',
      '/auth/verify-email',
    ]
    if (PUBLIC_AUTH.some((p) => original.url?.includes(p))) {
      reportApiProblem(error, '登录没有完成')
      return Promise.reject(error)
    }

    // If /auth/refresh itself returns 401, the refresh_token is also dead —
    // clear auth state so the route guard bounces to /login. 主动退出后仍可能有
    // 在途请求带着旧 token 回来，此时 token 已清空，不再把“已退出”报成故障。
    if (original.url?.includes('/auth/refresh')) {
      const hadSession = Boolean(useAuthStore.getState().token)
      useAuthStore.getState().logout()
      if (hadSession) reportApiProblem(error, '登录状态已失效')
      return Promise.reject(error)
    }

    // 已退出登录（或本来就没有会话）的页面不该为了后台请求再打一次 refresh，
    // 否则登录页会收到一条并不属于用户的“登录状态已失效”诊断。
    const sessionToken = useAuthStore.getState().token
    if (!sessionToken || original._sessionVersion === undefined) {
      return Promise.reject(error)
    }

    try {
      // Another request can finish renewal before this older 401 arrives.
      // The version check above guarantees we are still acting for the same viewer.
      const refreshed = original.headers.Authorization !== `Bearer ${sessionToken}` || await refreshOnce()
      if (!refreshed) {
        // 本地还留着 access token，但服务端已经没有可续期的 refresh cookie：
        // 这是真会话结束（不是匿名访客）。构造同形状的 401 交给下面统一处理。
        throw Object.assign(new Error('refresh session missing'), {
          isAxiosError: true,
          response: { status: 401 },
        })
      }
    } catch (refreshError) {
      if (axios.isCancel(refreshError) || isStale(original)) throw new axios.CanceledError('Session changed')
      // A timeout, rate limit or unavailable server leaves the cookie usable
      // for a later request. Only a rejected refresh proves the session is over.
      const refreshStatus = axios.isAxiosError(refreshError) ? refreshError.response?.status : undefined
      if (!axios.isAxiosError(refreshError) || refreshStatus !== 401) {
        reportApiProblem(
          refreshError as AxiosError,
          refreshStatus === 429 ? '请求过于频繁，请稍后再试' : '登录续期暂未完成，请稍后重试',
        )
        return Promise.reject(refreshError)
      }
      if (useAuthStore.getState().token !== sessionToken) return Promise.reject(refreshError)
      useAuthStore.getState().logout()
      reportApiProblem(
        refreshError as AxiosError,
        '登录状态已失效，需要重新登录',
      )
      // 会话过期后，页面本身通常还停在原地；仅清 store 会留下一个所有请求
      // 都 401 的死页面。把用户送回登录，并带上当前地址，登录后原地恢复。
      if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
        const next = `${window.location.pathname}${window.location.search}`
        window.location.assign(`/login?redirect=${encodeURIComponent(next)}`)
      }
      return Promise.reject(refreshError)
    }
    if (!canReplay) {
      reportApiProblem(error)
      return Promise.reject(error)
    }
    original._retried = true
    return api(original)
  },
)
