import { useSyncExternalStore } from 'react'

/**
 * Local examples for features the backend does not have yet (news, Inquiry). They live in this browser
 * only: nothing here is sent anywhere, and "reset" brings the examples back. Every screen that shows
 * them says so with <SampleNote>.
 */
export interface LocalStore<T> {
  get(): T
  /** A failed read uses examples until an explicit reset. Never save over the original. */
  damaged(): boolean
  set(next: T | ((current: T) => T)): boolean
  reset(): boolean
  use(): T
}

export function saveProblem(store: Pick<LocalStore<unknown>, 'damaged'>, en: boolean): string {
  if (store.damaged()) return en
    ? 'The saved examples could not be read. They were left untouched. Back them up before resetting the examples.'
    : '原有示例数据无法读取，已保留原数据。请先备份，再点「恢复示例」。'
  return en ? 'Changes were not saved. Check browser storage and try again.' : '未保存，请检查浏览器存储空间和权限后重试。'
}

export function createLocalStore<T>(key: string, seed: () => T, valid: (data: unknown) => data is T): LocalStore<T> {
  let cache: { raw: string | null | undefined; value: T; damaged: boolean } | undefined
  const listeners = new Set<() => void>()
  // A failed read must never be confused with an empty store.
  const read = (): string | null | undefined => {
    try {
      return window.localStorage.getItem(key)
    } catch {
      return undefined
    }
  }
  const get = (): T => {
    const raw = read()
    if (cache && cache.raw === raw) return cache.value
    const fallback = seed()
    if (raw === undefined) {
      cache = { raw, value: fallback, damaged: true }
      return fallback
    }
    try {
      const data: unknown = raw === null ? fallback : JSON.parse(raw)
      cache = valid(data)
        ? { raw, value: data, damaged: false }
        : { raw, value: fallback, damaged: true }
    } catch {
      cache = { raw, value: fallback, damaged: true }
    }
    return cache.value
  }
  const tell = () => listeners.forEach((listener) => listener())
  const onStorage = (event: StorageEvent) => {
    if (event.key === key || event.key === null) tell()
  }
  return {
    get,
    damaged() {
      get()
      return Boolean(cache?.damaged)
    },
    set(next) {
      const current = get()
      if (cache?.damaged) return false
      const value = typeof next === 'function' ? (next as (current: T) => T)(current) : next
      if (!valid(value)) return false
      try {
        window.localStorage.setItem(key, JSON.stringify(value))
      } catch {
        return false
      }
      tell()
      return true
    },
    reset() {
      if (read() === undefined) return false
      try {
        window.localStorage.removeItem(key)
      } catch {
        return false
      }
      if (read() !== null) return false
      cache = undefined
      tell()
      return true
    },
    use() {
      // The store object is created once per module, so this is an ordinary hook call for its users.
      return useSyncExternalStore(
        (listener) => {
          if (listeners.size === 0) window.addEventListener('storage', onStorage)
          listeners.add(listener)
          return () => {
            listeners.delete(listener)
            if (listeners.size === 0) window.removeEventListener('storage', onStorage)
          }
        },
        get,
        get,
      )
    },
  }
}

export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
