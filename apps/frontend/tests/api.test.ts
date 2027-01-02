import { beforeEach, describe, expect, it } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import axios, { AxiosError, AxiosHeaders } from 'axios'
import type { InternalAxiosRequestConfig, AxiosResponse } from 'axios'
import { api, bootstrapSession } from '@/lib/api'
import { useAuthStore } from '@/lib/auth'
import { subscribeProblems } from '@/lib/problem'
import { useMeProfile } from '@/hooks/api/use-modules'

/**
 * 用「替换 adapter」而非 mock axios 的方式测试：
 * 拦截器是 api.ts 真正的业务逻辑，只有让它在真实 axios 管道里跑，
 * 才能覆盖到「并发 401 共用一次刷新」这类竞态。
 *
 * - `api.defaults.adapter`       → 业务请求
 * - `axios.defaults.adapter`     → /auth/refresh（刷新走的是全局 axios 实例）
 * 两者互不干扰：api 实例在模块加载时就已经拷贝过 axios.defaults。
 */

function makeResponse<T>(
  config: InternalAxiosRequestConfig,
  data: T,
  status = 200,
): AxiosResponse<T> {
  return {
    data,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    headers: new AxiosHeaders(),
    config,
  }
}

function makeError(
  status: number,
  config: InternalAxiosRequestConfig,
  headers: Record<string, string> = {},
  detail = 'nope',
) {
  return new AxiosError(
    `Request failed with status code ${status}`,
    status === 401 ? AxiosError.ERR_BAD_REQUEST : AxiosError.ERR_BAD_RESPONSE,
    config,
    undefined,
    {
      data: { detail },
      status,
      statusText: status === 401 ? 'Unauthorized' : 'Server Error',
      headers: new AxiosHeaders(headers),
      config,
    },
  )
}

/**
 * 让每个响应都跨一个宏任务，确保并发请求真的重叠（而不是串行跑完再断言）。
 * 必须传工厂函数而不是现成的 promise：`Promise.reject(x)` 一旦被求值，
 * 在 setTimeout 回调接管它之前就处于「无处理者」状态，Node 会报 unhandledRejection。
 */
function later<T>(factory: () => T | Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      try {
        resolve(factory())
      } catch (err) {
        reject(err)
      }
    }, 0)
  })
}

let business: (config: InternalAxiosRequestConfig) => Promise<AxiosResponse<unknown>>
let refreshImpl: (config: InternalAxiosRequestConfig) => Promise<AxiosResponse<unknown>>
let refreshCalls = 0
let refreshUrls: string[] = []

beforeEach(() => {
  useAuthStore.setState(useAuthStore.getInitialState())
  refreshCalls = 0
  refreshUrls = []

  business = async (config) => later(() => makeResponse(config, { ok: true }))
  refreshImpl = async (config) => {
    refreshCalls += 1
    refreshUrls.push(config.url ?? '')
    return later(() =>
      makeResponse(config, {
        access_token: 'new-token',
        user_id: 7,
        username: 'alice',
        is_admin: false,
        roles: ['reviewer'],
      }),
    )
  }

  api.defaults.adapter = (config) => business(config)
  axios.defaults.adapter = (config) => refreshImpl(config)
})

it('receives a logout broadcast from another tab of the same simulated browser', async () => {
  useAuthStore.getState().setAuth('test-session', { id: 1, username: 'reader', is_admin: false })
  const peer = new BroadcastChannel('rubbish-auth')
  try {
    peer.postMessage({ type: 'logout' })
    await waitFor(() => expect(useAuthStore.getState().token).toBeNull())
  } finally {
    peer.close()
  }
})

it('returns a stale registration agreement to the form without covering the reader', async () => {
  business = async config => { throw makeError(428, config) }
  const notices: string[] = []
  const unsubscribe = subscribeProblems(problem => notices.push(problem.title))
  try {
    await expect(api.post('/auth/register', { accepted_agreement_version: 'old' }))
      .rejects.toMatchObject({ response: { status: 428 } })
    expect(notices).toEqual([])
  } finally {
    unsubscribe()
  }
})

describe('个人页资料的逐次请求时限', () => {
  function openProfile() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: 1 } } })
    return renderHook(() => useMeProfile({ inlineTransientErrors: true }), {
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(QueryClientProvider, { client }, children),
    })
  }

  it('首次立即请求，三次超时后停止，手动重试重新从 20 秒开始', async () => {
    const timeouts: Array<number | undefined> = []
    let available = false
    business = async (config) => {
      timeouts.push(config.timeout)
      if (!available) throw new AxiosError('timeout', 'ECONNABORTED', config)
      return makeResponse(config, { username: 'alice' })
    }
    const { result } = openProfile()
    await waitFor(() => expect(result.current.isError).toBe(true), { timeout: 8000 })
    expect(timeouts).toEqual([20_000, 40_000, 60_000])
    available = true
    await act(async () => { await result.current.refetch() })
    expect(timeouts).toEqual([20_000, 40_000, 60_000, 20_000])
    await waitFor(() => expect(result.current.data?.username).toBe('alice'))
  })

  it('限流和续期后的重发也计入同一轮三次上限', async () => {
    useAuthStore.getState().setAuth('old-token', { id: 7, username: 'alice', is_admin: false })
    const timeouts: Array<number | undefined> = []
    business = async (config) => {
      timeouts.push(config.timeout)
      if (timeouts.length === 1) throw makeError(429, config, { 'retry-after': '1' })
      if (timeouts.length === 2) throw makeError(401, config)
      throw makeError(503, config)
    }
    const { result } = openProfile()
    await waitFor(() => expect(refreshCalls).toBe(1), { timeout: 8000 })
    await waitFor(() => expect(result.current.isError).toBe(true), { timeout: 8000 })
    expect(refreshCalls).toBe(1)
    expect(timeouts).toEqual([20_000, 40_000, 60_000])
  })

  it('在下一次重试前离开个人页会取消该轮请求', async () => {
    const timeouts: Array<number | undefined> = []
    const completed = new Promise<void>((resolve) => {
      business = async (config) => {
        timeouts.push(config.timeout)
        config.signal?.addEventListener?.('abort', () => resolve(), { once: true })
        throw makeError(503, config)
      }
    })
    const { unmount } = openProfile()
    await waitFor(() => expect(timeouts).toEqual([20_000]))
    unmount()
    await completed
    await new Promise((resolve) => setTimeout(resolve, 1050))
    expect(timeouts).toEqual([20_000])
  })
})

it('leaves a temporary manuscript outage to the inline retry', async () => {
  business = async (config) => { throw makeError(503, config) }
  const notifications: string[] = []
  const unsubscribe = subscribeProblems((problem) => notifications.push(problem.message))
  try {
    await expect(api.get('/catalog/115/manuscript')).rejects.toMatchObject({ response: { status: 503 } })
    expect(notifications).toHaveLength(0)
    await expect(api.get('/catalog/115/history')).rejects.toMatchObject({ response: { status: 503 } })
    expect(notifications).toHaveLength(1)
  } finally {
    unsubscribe()
  }
})

describe('api 请求拦截器', () => {
  it('未登录时不注入 Authorization 头', async () => {
    let seen: InternalAxiosRequestConfig | undefined
    business = async (config) => {
      seen = config
      return makeResponse(config, {})
    }

    await api.get('/catalog')

    expect(seen?.headers.Authorization).toBeUndefined()
  })

  it('已登录时注入 Bearer access_token', async () => {
    useAuthStore.setState({
      token: 'tok-1',
      user: { id: 7, username: 'alice', is_admin: false },
    })

    let seen: InternalAxiosRequestConfig | undefined
    business = async (config) => {
      seen = config
      return makeResponse(config, {})
    }

    await api.get('/catalog')

    expect(seen?.headers.Authorization).toBe('Bearer tok-1')
  })

  it('paramsSerializer 用重复参数风格（FastAPI list[int] 契约）', () => {
    // 默认 axios 会序列化成 discipline_ids[]=1&discipline_ids[]=2，后端解析不到
    const uri = api.getUri({ url: '/catalog', params: { discipline_ids: [1, 2] } })

    expect(uri).toBe('/api/catalog?discipline_ids=1&discipline_ids=2')
  })
})

describe('api 401 刷新拦截器', () => {
  it('401 时刷新一次并重试原请求', async () => {
    useAuthStore.setState({
      token: 'old-token',
      user: { id: 7, username: 'alice', is_admin: false },
    })

    // 重试时 axios 会 mergeConfig 出一个新 config 对象，唯一可靠的「这是第几次」标记是 _retried
    business = async (config) => {
      if ((config as { _retried?: boolean })._retried) {
        return later(() => makeResponse(config, { ok: 'retried' }))
      }
      return later(() => Promise.reject<AxiosResponse>(makeError(401, config)))
    }

    const res = await api.get('/library')

    expect(refreshCalls).toBe(1)
    expect(refreshUrls).toEqual(['/api/auth/refresh'])
    expect(res.data).toEqual({ ok: 'retried' })
    // A renewal updates Alice's token and fills in her roles. Switching owners
    // during a retry is covered separately in session-isolation.test.ts.
    expect(useAuthStore.getState().token).toBe('new-token')
    expect(useAuthStore.getState().user).toEqual({
      id: 7,
      username: 'alice',
      is_admin: false,
      roles: ['reviewer'],
    })
  })

  it('冷启动没有 access token 时用 refresh cookie 恢复会话和角色', async () => {
    // 模拟标签页被回收：sessionStorage 里的 token 没了，user 也没了。
    useAuthStore.setState({ token: null, user: null })

    await expect(bootstrapSession()).resolves.toBe(true)

    expect(refreshCalls).toBe(1)
    expect(refreshUrls).toEqual(['/api/auth/refresh'])
    expect(useAuthStore.getState().token).toBe('new-token')
    expect(useAuthStore.getState().user).toEqual({
      id: 7,
      username: 'alice',
      is_admin: false,
      roles: ['reviewer'],
    })
  })

  it('并发 401 共用同一次刷新，不会打出多个 /auth/refresh', async () => {
    useAuthStore.setState({
      token: 'old-token',
      user: { id: 7, username: 'alice', is_admin: false },
    })

    business = async (config) => {
      if ((config as { _retried?: boolean })._retried) {
        return later(() => makeResponse(config, { ok: true }))
      }
      return later(() => Promise.reject<AxiosResponse>(makeError(401, config)))
    }

    await Promise.all([api.get('/a'), api.get('/b'), api.get('/c')])

    // 三个请求同时 401，若每人各刷一次会互相把对方的 refresh cookie 顶掉
    expect(refreshCalls).toBe(1)
  })

  it('刷新成功但重试仍 401 时不再重试，直接抛出', async () => {
    useAuthStore.setState({
      token: 'old-token',
      user: { id: 7, username: 'alice', is_admin: false },
    })
    business = async (config) =>
      later(() => Promise.reject<AxiosResponse>(makeError(401, config)))

    await expect(api.get('/library')).rejects.toMatchObject({ response: { status: 401 } })
    expect(refreshCalls).toBe(1)
  })

  it('刷新接口自身 401 时清空登录态且不重试', async () => {
    useAuthStore.setState({
      token: 'old-token',
      user: { id: 7, username: 'alice', is_admin: false },
    })
    business = async (config) =>
      later(() => Promise.reject<AxiosResponse>(makeError(401, config)))

    await expect(api.post('/auth/refresh', {})).rejects.toMatchObject({
      response: { status: 401 },
    })

    // refresh_token 也死了 → 不能再拿它去换 token，直接登出由路由守卫弹回 /login
    expect(refreshCalls).toBe(0)
    expect(useAuthStore.getState().token).toBeNull()
    expect(useAuthStore.getState().user).toBeNull()
  })

  it.each(['network', 'timeout', 403, 429, 503] as const)('续期临时失败 (%s) 后可再次续期', async (failure) => {
    useAuthStore.setState({
      token: 'old-token',
      user: { id: 7, username: 'alice', is_admin: false },
    })
    const recover = refreshImpl
    business = async (config) =>
      config.headers.Authorization === 'Bearer new-token'
        ? makeResponse(config, { ok: true })
        : Promise.reject(makeError(401, config))
    refreshImpl = async (config) => {
      if (typeof failure === 'number') throw makeError(failure, config)
      throw new AxiosError(failure, failure === 'timeout' ? 'ECONNABORTED' : 'ERR_NETWORK', config)
    }

    await expect(api.get('/library')).rejects.toThrow()
    expect(useAuthStore.getState().token).toBe('old-token')
    expect(useAuthStore.getState().user?.username).toBe('alice')
    refreshImpl = recover
    expect((await api.get('/library')).data).toEqual({ ok: true })
    expect(useAuthStore.getState().token).toBe('new-token')
  })

  it('续期遇到短 Retry-After 的 429 会退避后重试并成功', async () => {
    useAuthStore.setState({
      token: 'old-token',
      user: { id: 7, username: 'alice', is_admin: false },
    })
    let refreshAttempts = 0
    business = async (config) =>
      config.headers.Authorization === 'Bearer new-token'
        ? makeResponse(config, { ok: true })
        : Promise.reject(makeError(401, config))
    refreshImpl = async (config) => {
      refreshAttempts += 1
      if (refreshAttempts === 1) throw makeError(429, config, { 'retry-after': '1' })
      return makeResponse(config, {
        access_token: 'new-token',
        user_id: 7,
        username: 'alice',
        is_admin: false,
        roles: [],
      })
    }

    const res = await api.get('/library')

    expect(res.data).toEqual({ ok: true })
    expect(refreshAttempts).toBe(2)
    expect(useAuthStore.getState().token).toBe('new-token')
  })

  it('续期凭证确实被拒绝时退出登录', async () => {
    useAuthStore.setState({ token: 'old-token', user: { id: 7, username: 'alice', is_admin: false } })
    business = async (config) => Promise.reject(makeError(401, config))
    refreshImpl = async (config) => Promise.reject(makeError(401, config))
    await expect(api.get('/library')).rejects.toMatchObject({ response: { status: 401 } })
    expect(useAuthStore.getState().token).toBeNull()
    expect(useAuthStore.getState().user).toBeNull()
  })

  it('非 401 错误直接透传，不触发刷新', async () => {
    business = async (config) =>
      later(() => Promise.reject<AxiosResponse>(makeError(500, config)))

    await expect(api.get('/library')).rejects.toMatchObject({ response: { status: 500 } })
    expect(refreshCalls).toBe(0)
  })

  it('429 GET 在短 Retry-After 内自动重试一次', async () => {
    let calls = 0
    business = async (config) => {
      calls += 1
      if (calls === 1) {
        throw makeError(429, config, { 'retry-after': '1' })
      }
      return makeResponse(config, { ok: true })
    }
    const notifications: string[] = []
    const unsubscribe = subscribeProblems((problem) => notifications.push(problem.message))
    try {
      await expect(api.get('/library')).resolves.toMatchObject({ data: { ok: true } })
      expect(calls).toBe(2)
      expect(notifications).toHaveLength(0)
    } finally {
      unsubscribe()
    }
  })

  it('429 GET 等待超过 10 秒时不自动重试，并给中文限流提示', async () => {
    let calls = 0
    business = async (config) => {
      calls += 1
      throw makeError(429, config, { 'retry-after': '60' }, 'Too many requests. Please slow down.')
    }
    const notifications: string[] = []
    const unsubscribe = subscribeProblems((problem) => notifications.push(problem.message))
    try {
      await expect(api.get('/library')).rejects.toMatchObject({ response: { status: 429 } })
      expect(calls).toBe(1)
      expect(notifications.some((message) => message.includes('操作太频繁'))).toBe(true)
    } finally {
      unsubscribe()
    }
  })

  it('429 写请求不自动重试', async () => {
    let calls = 0
    business = async (config) => {
      calls += 1
      throw makeError(429, config, { 'retry-after': '1' })
    }
    await expect(api.post('/comments', {})).rejects.toMatchObject({ response: { status: 429 } })
    expect(calls).toBe(1)
  })
})

describe('CSRF double-submit 回显', () => {
  it('有 csrf cookie 时业务请求带 X-CSRF-Token', async () => {
    document.cookie = 'csrf=nonce-123; path=/'
    let seen: InternalAxiosRequestConfig | undefined
    business = async (config) => {
      seen = config
      return makeResponse(config, {})
    }

    await api.post('/auth/logout')

    expect(seen?.headers['X-CSRF-Token']).toBe('nonce-123')
    document.cookie = 'csrf=; path=/; max-age=0'
  })

  it('无 csrf cookie 时不带 X-CSRF-Token', async () => {
    document.cookie = 'csrf=; path=/; max-age=0'
    let seen: InternalAxiosRequestConfig | undefined
    business = async (config) => {
      seen = config
      return makeResponse(config, {})
    }

    await api.post('/auth/logout')

    expect(seen?.headers['X-CSRF-Token']).toBeUndefined()
  })

  it('refresh 走全局 axios 也回显 X-CSRF-Token', async () => {
    document.cookie = 'csrf=nonce-456; path=/'
    useAuthStore.setState({
      token: 'old-token',
      user: { id: 7, username: 'alice', is_admin: false },
    })
    let refreshConfig: InternalAxiosRequestConfig | undefined
    refreshImpl = async (config) => {
      refreshConfig = config
      return later(() =>
        makeResponse(config, {
          access_token: 'new-token',
          user_id: 7,
          username: 'alice',
          is_admin: false,
        }),
      )
    }
    business = async (config) =>
      later(() => Promise.reject<AxiosResponse>(makeError(401, config)))

    await expect(api.get('/library')).rejects.toMatchObject({ response: { status: 401 } })

    expect(refreshConfig?.headers?.['X-CSRF-Token']).toBe('nonce-456')
    document.cookie = 'csrf=; path=/; max-age=0'
  })
})

describe('cold-start recovery', () => {
  it('shares the retry after a timeout across concurrent route guards', async () => {
    const succeed = refreshImpl
    let attempts = 0
    refreshImpl = (config) => {
      if (++attempts === 1) return Promise.reject(new AxiosError('timeout', 'ECONNABORTED'))
      return succeed(config)
    }
    expect(await Promise.all([bootstrapSession(), bootstrapSession()])).toEqual([true, true])
    expect(attempts).toBe(2)
  })

  it('shares one bounded 401 retry sequence and remembers the final refusal', async () => {
    let attempts = 0
    refreshImpl = async (config) => {
      attempts++
      throw new AxiosError('denied', 'ERR_BAD_REQUEST', config, undefined, {
        ...makeResponse(config, {}), status: 401,
      })
    }
    // A 401 may come from a rotated cookie. Concurrent guards share the
    // initial exchange and its two retries. A later guard must not start over.
    expect(await Promise.all([bootstrapSession(), bootstrapSession()])).toEqual([false, false])
    expect(attempts).toBe(3)
    expect(await bootstrapSession()).toBe(false)
    expect(attempts).toBe(3)
  })
})
