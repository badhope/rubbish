import { useSyncExternalStore } from 'react'

/**
 * Local examples for features the backend does not have yet (news, Inquiry). They live in this browser
 * only: nothing here is sent anywhere, and "reset" brings the examples back. Every screen that shows
 * them says so with <SampleNote>.
 */
export interface LocalStore<T> {
  get(): T
  /** Returns false when the browser has no room left (large covers); nothing is changed then. */
  set(next: T | ((current: T) => T)): boolean
  reset(): void
  use(): T
}

export function createLocalStore<T>(key: string, seed: () => T): LocalStore<T> {
  let cache: { raw: string | null; value: T } | undefined
  const listeners = new Set<() => void>()
  const read = (): string | null => {
    try {
      return window.localStorage.getItem(key)
    } catch {
      return null
    }
  }
  const get = (): T => {
    const raw = read()
    if (cache && cache.raw === raw) return cache.value
    let value: T
    try {
      value = raw === null ? seed() : (JSON.parse(raw) as T)
    } catch {
      value = seed()
    }
    cache = { raw, value }
    return value
  }
  const tell = () => listeners.forEach((listener) => listener())
  const onStorage = (event: StorageEvent) => {
    if (event.key === key || event.key === null) tell()
  }
  return {
    get,
    set(next) {
      const value = typeof next === 'function' ? (next as (current: T) => T)(get()) : next
      try {
        window.localStorage.setItem(key, JSON.stringify(value))
      } catch {
        return false
      }
      tell()
      return true
    },
    reset() {
      try {
        window.localStorage.removeItem(key)
      } catch {
        // Nothing was stored either.
      }
      cache = undefined
      tell()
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
