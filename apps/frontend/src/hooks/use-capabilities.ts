import { queryOptions, useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { publicReadTimeouts } from '@/lib/public-read'
import type { CapabilitiesResponse } from '@/lib/types'

/**
 * Which operator-level integrations are live (email delivery, SSO).
 *
 * Copy that promises an email must be gated on this: the default backend
 * writes messages to the server log, so "check your inbox" would be a lie.
 */
export const capabilitiesQuery = queryOptions({
  queryKey: ['capabilities'],
  // Shared with beforeLoad. A component unmounting must not cancel the route's check.
  queryFn: async () => (await api.get<CapabilitiesResponse>('/capabilities', {
    inlineTransientErrors: true, readAttemptTimeouts: publicReadTimeouts,
  })).data,
  retry: false,
  staleTime: 5 * 60_000,
})

export function useCapabilities() {
  return useQuery(capabilitiesQuery)
}
