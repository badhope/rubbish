import { queryOptions } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useAuthStore } from '@/lib/auth'
import type { ResourceResponse } from '@/lib/types'
import { keys } from './query-keys'

// The route and its component join one request. A viewer change clears the
// cache, aborts the request and prevents a late response entering the next session.
export function resourceQuery(id: number) {
  const version = useAuthStore.getState().sessionVersion
  return queryOptions({
    queryKey: keys.catalog.detail(id),
    // A transient last-observer unsubscribe (e.g. a StrictMode remount)
    // must not cancel the route's already started request. Tie cancellation
    // to the viewer instead. The API also rejects late replies from old sessions.
    queryFn: async () => {
      const controller = new AbortController()
      const unsubscribe = useAuthStore.subscribe((state) => {
        if (state.sessionVersion !== version) controller.abort()
      })
      try {
        return (await api.get<ResourceResponse>(`/catalog/${id}`, {
          signal: controller.signal, _sessionVersion: version, inlineTransientErrors: true,
        })).data
      } finally {
        unsubscribe()
      }
    },
    staleTime: 30_000,
  })
}
