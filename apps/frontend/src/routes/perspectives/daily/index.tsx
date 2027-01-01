import { createFileRoute } from '@tanstack/react-router'
import { PerspectiveDailyArchivePage } from '@/sec6/perspectives/views'

export const Route = createFileRoute('/perspectives/daily/')({
  component: PerspectiveDailyArchivePage,
})
