import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearLocalSession, useAuthStore } from '@/lib/auth'
import { loadDepartmentLibrary, useLibraryKey } from '../use-departments'

const get = vi.hoisted(() => vi.fn())
vi.mock('@/lib/api', () => ({ api: { get } }))

const empty = { data: { data: [] } }
const failure = (status: number) => ({ isAxiosError: true, response: { status } })

afterEach(() => {
  get.mockReset()
  clearLocalSession()
})

describe('shared department index', () => {
  it('accepts an empty index without refetching the catalogue', async () => {
    get.mockResolvedValue(empty)
    expect(await loadDepartmentLibrary()).toMatchObject({ works: [], topics: [], topicsFailed: false })
    expect(get.mock.calls.map(([url]) => url)).toEqual(['/catalog/department-index', '/forum/topics'])
  })

  it.each([401, 403, 429, 500, 503])('does not fall back on a %s response', async (status) => {
    get.mockRejectedValueOnce(failure(status)).mockResolvedValue(empty)
    await expect(loadDepartmentLibrary()).rejects.toMatchObject({ response: { status } })
    expect(get).toHaveBeenCalledTimes(2)
  })

  it('keeps working cards when the forum is down and reports an invalid index separately', async () => {
    get.mockResolvedValueOnce({ data: { data: [{ id: 1, title: '测试' }] } }).mockRejectedValueOnce(failure(503))
    const library = await loadDepartmentLibrary()
    expect(library.topicsFailed).toBe(true)
    expect(library.works.map((work) => work.id)).toEqual([1])
    get.mockResolvedValueOnce({ data: {} }).mockResolvedValue(empty)
    await expect(loadDepartmentLibrary()).rejects.toThrow('Invalid catalogue index')
    expect(get).toHaveBeenCalledTimes(4)
  })

  it.each([404, 422])('preserves order and limits legacy pagination on %s', async (status) => {
    let active = 0
    let peak = 0
    get.mockImplementation(async (url, options) => {
      if (url === '/forum/topics') return empty
      if (url === '/catalog/department-index') throw failure(status)
      const id = options.params.page
      peak = Math.max(peak, ++active)
      await new Promise((resolve) => setTimeout(resolve, 10 - id))
      active--
      return { data: { data: [{ id, title: String(id) }], meta: { total_pages: 9 } } }
    })
    const library = await loadDepartmentLibrary()
    expect(library.works.map(({ id }) => id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(peak).toBe(3)
  })

  it('uses distinct cache keys for guests, accounts and elevated visibility, never the credential', () => {
    const { result, unmount } = renderHook(useLibraryKey)
    const keys = [result.current]
    for (const [id, is_admin] of [[1, false], [1, true], [2, false]] as const) {
      act(() => useAuthStore.getState().setAuth('secret-value', { id, is_admin, username: 'viewer' }))
      keys.push(result.current)
    }
    expect(new Set(keys.map((key) => JSON.stringify(key))).size).toBe(4)
    expect(JSON.stringify(keys)).not.toContain('secret-value')
    unmount()
  })
})
