import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { api } from '@/lib/api'
import { useAuthStore } from '@/lib/auth'
import { resourceQuery } from '../api/resource-query'

vi.mock('@/lib/api', () => ({ api: { get: vi.fn() } }))

afterEach(() => {
  vi.resetAllMocks()
  useAuthStore.setState({ sessionVersion: 0 })
})

it('keeps just one in-flight paper request across transient observer remounts', async () => {
  const client = new QueryClient()
  const options = resourceQuery(61)
  let resolve!: (value: { data: { id: number } }) => void
  vi.mocked(api.get).mockImplementation(() => new Promise((done) => { resolve = done }))
  const load = client.prefetchQuery(options)
  const observer = new QueryObserver(client, options)
  const detach = observer.subscribe(() => {})
  detach()
  const stop = observer.subscribe(() => {})
  try {
    expect(api.get).toHaveBeenCalledTimes(1)
    expect(vi.mocked(api.get).mock.calls[0][1]?.signal?.aborted).toBe(false)
    resolve({ data: { id: 61 } })
    await load
    expect(observer.getCurrentResult().data).toEqual({ id: 61 })
  } finally {
    stop()
    client.clear()
  }
})

it('still aborts a running paper request when the viewer changes', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const options = resourceQuery(62)
  const abort = vi.fn()
  vi.mocked(api.get).mockImplementation((_url, config) => new Promise((_, reject) => {
    config?.signal?.addEventListener?.('abort', () => {
      abort()
      reject(new Error('viewer changed'))
    })
  }))
  const load = client.prefetchQuery(options)
  useAuthStore.setState({ sessionVersion: 1 })
  await load
  expect(abort).toHaveBeenCalledOnce()
  expect(client.getQueryData(options.queryKey)).toBeUndefined()
  client.clear()
})
