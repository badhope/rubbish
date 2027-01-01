import { createFileRoute } from '@tanstack/react-router'
import { PerspectiveDailyPage } from '@/sec6/perspectives/views'

export const Route = createFileRoute('/perspectives/daily/$date')({
  component: DailyIssueRoute,
})

function DailyIssueRoute() {
  const { date } = Route.useParams()
  return <PerspectiveDailyPage date={date} />
}
