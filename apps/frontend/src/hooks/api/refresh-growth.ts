import type { QueryClient } from '@tanstack/react-query'

// Refresh on the next visit. Reading and replying should never fetch the
// full medal collection in the background or slow down the original action.
export function refreshGrowth(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ['gamification', 'profile'], refetchType: 'none' })
  void qc.invalidateQueries({ queryKey: ['me', 'profile'], refetchType: 'none' })
}
