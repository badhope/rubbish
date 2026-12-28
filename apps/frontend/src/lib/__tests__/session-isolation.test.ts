import { QueryClient } from '@tanstack/react-query'
import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, bootstrapSession } from '../api'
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
