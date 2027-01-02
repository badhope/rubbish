import { QueryClient } from '@tanstack/react-query'
import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, bootstrapSession, csrfHeaders } from '../api'
import { capabilitiesQuery } from '@/hooks/use-capabilities'
import { clearLocalSession, onViewerExit, useAuthStore } from '../auth'

const alice = { id: 10, username: 'alice', is_admin: false, roles: ['reviewer', 'author'] }
const bob = { id: 11, username: 'bob', is_admin: false }
const auth = useAuthStore.getState
const adapter = api.defaults.adapter

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

function response(config: InternalAxiosRequestConfig, status: number) {
  return { config, status, statusText: String(status), data: {}, headers: {} }
}

async function unauthorized(config: InternalAxiosRequestConfig): Promise<never> {
  throw new AxiosError('Expired', 'ERR_BAD_REQUEST', config, undefined, response(config, 401))
}

beforeEach(() => { auth().setAuth('alice-1', alice) })
afterEach(() => {
  api.defaults.adapter = adapter
  clearLocalSession()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('session boundaries', () => {
  it('keeps public reads functional with an unreadable CSRF cookie', () => {
    vi.spyOn(document, 'cookie', 'get').mockReturnValue('csrf=%E0%')
    expect(csrfHeaders()).toEqual({})
  })

  it('shares one sequential timeout budget across repeated site settings reads', async () => {
    vi.useFakeTimers()
    clearLocalSession()
    const timeouts: number[] = []
    api.defaults.adapter = async config => {
      timeouts.push(config.timeout!)
      throw new AxiosError('Timeout', 'ECONNABORTED', config)
    }
    const client = new QueryClient({ defaultOptions: { queries: { retry: 1 } } })
    const results = Promise.allSettled([client.fetchQuery(capabilitiesQuery), client.fetchQuery(capabilitiesQuery)])
    await vi.advanceTimersByTimeAsync(950)
    expect(timeouts).toEqual([20_000])
    await vi.advanceTimersByTimeAsync(5000)
    expect(timeouts).toEqual([20_000, 40_000])
    expect((await results).map(r => r.status)).toEqual(['rejected', 'rejected'])
    client.clear()
  })

  it('does not retry a guest request with credentials after login', async () => {
    vi.useFakeTimers()
    clearLocalSession()
    const request = vi.fn(async (config: InternalAxiosRequestConfig) => {
      throw new AxiosError('Timeout', 'ECONNABORTED', config)
    })
    api.defaults.adapter = request
    const pending = api.get('/catalog/department-index', { readAttemptTimeouts: [1000, 2000] }).catch((error) => error)
    await vi.advanceTimersByTimeAsync(10)
    auth().setAuth('bob-1', bob)
    await vi.advanceTimersByTimeAsync(1500)
    expect(axios.isCancel(await pending)).toBe(true)
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('reuses the renewed token for late 401s from the same viewer', async () => {
    const started = deferred<void>()
    const complete = deferred<void>()
    const refresh = vi.spyOn(axios, 'post').mockResolvedValue({
      status: 200, data: { ...alice, user_id: alice.id, access_token: 'alice-2' },
    })
    api.defaults.adapter = async (config) => {
      if (config.headers.Authorization === 'Bearer alice-2') return response(config, 200)
      if (config.url === '/me/profile') {
        started.resolve()
        await complete.promise
      }
      return unauthorized(config)
    }
    const pending = api.get('/me/profile')
    await started.promise
    await api.get('/auth/me')
    complete.resolve()
    expect((await pending).status).toBe(200)
    expect(refresh).toHaveBeenCalledOnce()
  })

  it('does not reuse a failed renewal from the previous account', async () => {
    const started = deferred<void>()
    const complete = deferred<void>()
    const second = deferred<void>()
    const refresh = vi.spyOn(axios, 'post').mockImplementationOnce(async () => {
      started.resolve()
      await complete.promise
      throw Object.assign(new Error('Expired'), { isAxiosError: true, response: { status: 401 } })
    }).mockResolvedValueOnce({ status: 200, data: { ...bob, user_id: bob.id, access_token: 'bob-2' } })
    api.defaults.adapter = async (config) => {
      if (config.headers.Authorization === 'Bearer bob-2') return response(config, 200)
      if (config.headers.Authorization === 'Bearer bob-1') second.resolve()
      return unauthorized(config)
    }
    const oldRequest = api.get('/me/profile').catch((error) => error)
    await started.promise
    auth().setAuth('bob-1', bob)
    const newRequest = api.get('/auth/me')
    await second.promise
    await new Promise((resolve) => setTimeout(resolve, 0))
    complete.resolve()
    expect(axios.isCancel(await oldRequest)).toBe(true)
    expect((await newRequest).status).toBe(200)
    expect(auth().token).toBe('bob-2')
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  it('clears private cache on account, role and local-only logout, but keeps it for ordinary renewal', () => {
    const client = new QueryClient()
    const dispose = onViewerExit(() => client.clear())
    const key = ['auth', 'me']
    try {
      client.setQueryData(key, alice)
      auth().setAuth('alice-2', { ...alice, roles: ['author', 'reviewer'] })
      expect(client.getQueryData(key)).toEqual(alice)
      auth().setUser({ ...alice, roles: ['author'] })
      expect(client.getQueryData(key)).toBeUndefined()
      client.setQueryData(key, alice)
      auth().setAuth('bob-1', bob)
      expect(client.getQueryData(key)).toBeUndefined()
      client.setQueryData(key, bob)
      clearLocalSession()
      expect(client.getQueryData(key)).toBeUndefined()
      auth().setUser(alice)
      expect(auth().user).toBeNull()
    } finally {
      dispose()
      client.clear()
    }
  })

  it.each([200, 401])('discards a late %s without refreshing the next account', async (status) => {
    const started = deferred<void>()
    const complete = deferred<void>()
    const refresh = vi.spyOn(axios, 'post')
    api.defaults.adapter = async (config) => {
      started.resolve()
      await complete.promise
      if (status === 401) return unauthorized(config)
      return response(config, 200)
    }
    const pending = api.get('/me/profile').catch((error) => error)
    await started.promise
    auth().setAuth('bob-1', bob)
    complete.resolve()
    expect(axios.isCancel(await pending)).toBe(true)
    expect(refresh).not.toHaveBeenCalled()
    expect(auth().user).toEqual(bob)
  })

  it('never resumes a previous session when logout beats an in-flight refresh', async () => {
    const started = deferred<void>()
    const complete = deferred<void>()
    api.defaults.adapter = unauthorized
    vi.spyOn(axios, 'post').mockImplementation(async () => {
      started.resolve()
      await complete.promise
      return { status: 200, data: { ...alice, user_id: alice.id, access_token: 'late' } }
    })
    const pending = api.get('/me/profile').catch((error) => error)
    await started.promise
    clearLocalSession()
    complete.resolve()
    expect(axios.isCancel(await pending)).toBe(true)
    expect(auth().token).toBeNull()
    expect(await bootstrapSession()).toBe(false)
  })

  it('does not retry a write under a different cookie owner', async () => {
    const submit = vi.fn(unauthorized)
    api.defaults.adapter = submit
    vi.spyOn(axios, 'post').mockResolvedValue({ status: 200, data: { ...bob, user_id: bob.id, access_token: 'bob-1' } })
    const result = await api.post('/submissions', { title: 'local test' }).catch((error) => error)
    expect(axios.isCancel(result)).toBe(true)
    expect(submit).toHaveBeenCalledTimes(1)
    expect(auth().token).toBeNull()
    expect(auth().user).toBeNull()
  })

  it('does not issue a delayed GET under the next account', async () => {
    vi.useFakeTimers()
    const request = vi.fn(async (config: InternalAxiosRequestConfig) => {
      throw new AxiosError('Timeout', 'ECONNABORTED', config)
    })
    api.defaults.adapter = request
    const pending = api.get('/me/profile', { readAttemptTimeouts: [20_000, 40_000, 60_000] }).catch((error) => error)
    await vi.advanceTimersByTimeAsync(10)
    auth().setAuth('bob-1', bob)
    await vi.advanceTimersByTimeAsync(2000)
    expect(axios.isCancel(await pending)).toBe(true)
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('still shares a normal refresh and replays each same-account request once', async () => {
    const refresh = vi.spyOn(axios, 'post').mockResolvedValue({
      status: 200, data: { ...alice, user_id: alice.id, access_token: 'alice-2' },
    })
    const request = vi.fn(async (config: InternalAxiosRequestConfig) => {
      if (config.headers.Authorization === 'Bearer alice-1') return unauthorized(config)
      expect(config.headers.Authorization).toBe('Bearer alice-2')
      return response(config, 200)
    })
    api.defaults.adapter = request
    await Promise.all([api.get('/me/profile'), api.get('/auth/me')])
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledTimes(4)
  })
})

function failedResponse(status: number) {
  return new AxiosError(
    `HTTP ${status}`,
    'ERR_BAD_REQUEST',
    undefined,
    undefined,
    response({} as InternalAxiosRequestConfig, status),
  )
}

describe('refresh resilience', () => {
  it.each([401, 403, 429])('does not exchange cookies after a switch during a %i retry delay', async (status) => {
    vi.useFakeTimers()
    const failure = failedResponse(status)
    if (status === 429 && failure.response) failure.response.headers['retry-after'] = '1'
    const refresh = vi.spyOn(axios, 'post').mockRejectedValue(failure)
    api.defaults.adapter = unauthorized
    const oldRead = api.get('/me/profile').catch(error => error)
    await vi.advanceTimersByTimeAsync(50)
    expect(refresh).toHaveBeenCalledTimes(1)
    auth().setAuth('bob-1', bob)
    await vi.advanceTimersByTimeAsync(1500)
    expect(axios.isCancel(await oldRead)).toBe(true)
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(auth().token).toBe('bob-1')
  })

  it('cancels a queued exchange when the viewer signs out while waiting for the lock', async () => {
    const queued = deferred<void>()
    const release = deferred<void>()
    const request = async (_name: string, send: () => Promise<unknown>) => {
      queued.resolve()
      await release.promise
      return send()
    }
    const previous = Object.getOwnPropertyDescriptor(navigator, 'locks')
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } })
    try {
      const refresh = vi.spyOn(axios, 'post').mockRejectedValue(failedResponse(401))
      api.defaults.adapter = unauthorized
      const oldRead = api.get('/me/profile').catch(error => error)
      await queued.promise
      clearLocalSession()
      release.resolve()
      expect(axios.isCancel(await oldRead)).toBe(true)
      expect(refresh).not.toHaveBeenCalled()
      expect(auth().token).toBeNull()
    } finally {
      if (previous) Object.defineProperty(navigator, 'locks', previous)
      else Reflect.deleteProperty(navigator, 'locks')
    }
  })

  it('retries once when another tab rotated the refresh cookie first (401 -> 200)', async () => {
    const refresh = vi.spyOn(axios, 'post')
      .mockRejectedValueOnce(failedResponse(401))
      .mockResolvedValueOnce({
        status: 200,
        data: { ...alice, user_id: alice.id, access_token: 'alice-2' },
      })
    api.defaults.adapter = async (config) => {
      if (config.headers.Authorization === 'Bearer alice-2') return response(config, 200)
      return unauthorized(config)
    }

    const result = await api.get('/me/profile')
    expect(result.status).toBe(200)
    expect(refresh).toHaveBeenCalledTimes(2)
    expect(auth().token).toBe('alice-2')
    expect(auth().user?.id).toBe(alice.id)
  })

  it('heals a stale CSRF pair by retrying with the re-issued cookie (403 -> 200)', async () => {
    const refresh = vi.spyOn(axios, 'post')
      .mockRejectedValueOnce(failedResponse(403))
      .mockResolvedValueOnce({
        status: 200,
        data: { ...alice, user_id: alice.id, access_token: 'alice-2' },
      })
    api.defaults.adapter = async (config) => {
      if (config.headers.Authorization === 'Bearer alice-2') return response(config, 200)
      return unauthorized(config)
    }

    const result = await api.get('/me/profile')
    expect(result.status).toBe(200)
    expect(refresh).toHaveBeenCalledTimes(2)
    expect(auth().token).toBe('alice-2')
  })

  it('survives a three-tab rotation chain (401, 401, 200)', async () => {
    const refresh = vi.spyOn(axios, 'post')
      .mockRejectedValueOnce(failedResponse(401))
      .mockRejectedValueOnce(failedResponse(401))
      .mockResolvedValueOnce({
        status: 200,
        data: { ...alice, user_id: alice.id, access_token: 'alice-2' },
      })
    api.defaults.adapter = async (config) => {
      if (config.headers.Authorization === 'Bearer alice-2') return response(config, 200)
      return unauthorized(config)
    }

    const result = await api.get('/me/profile')
    expect(result.status).toBe(200)
    expect(refresh).toHaveBeenCalledTimes(3)
    expect(auth().token).toBe('alice-2')
  })

  it('logs out only after every bounded retry is rejected', async () => {
    const refresh = vi.spyOn(axios, 'post').mockRejectedValue(failedResponse(401))
    api.defaults.adapter = unauthorized

    const pending = api.get('/me/profile').catch((error) => error)
    const result = await pending
    expect(axios.isAxiosError(result)).toBe(true)
    expect(refresh).toHaveBeenCalledTimes(3)
    expect(auth().token).toBeNull()
    expect(auth().user).toBeNull()
  })

  it('keeps cold-start cookie recovery available after a transient CSRF 403', async () => {
    useAuthStore.setState({ token: null, user: null, sessionVersion: 0 })
    const refresh = vi.spyOn(axios, 'post')
      .mockRejectedValueOnce(failedResponse(403))
      .mockRejectedValueOnce(failedResponse(403))
      .mockRejectedValueOnce(failedResponse(403))
      .mockResolvedValueOnce({
        status: 200,
        data: { ...alice, user_id: alice.id, access_token: 'alice-cold' },
      })

    expect(await bootstrapSession()).toBe(false)
    expect(refresh).toHaveBeenCalledTimes(3)

    // A short cooldown is used instead of disabling cookie recovery forever.
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now + 5_100)
    expect(await bootstrapSession()).toBe(true)
    expect(auth().token).toBe('alice-cold')
    expect(refresh).toHaveBeenCalledTimes(4)
  })
})
