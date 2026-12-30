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
    queryFn: async ({ signal }) => (await api.get<ResourceResponse>(`/catalog/${id}`, {
      signal, _sessionVersion: version, inlineTransientErrors: true,
    })).data,
    staleTime: 30_000,
  })
}
