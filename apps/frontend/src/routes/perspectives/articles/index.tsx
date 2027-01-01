import { createFileRoute } from '@tanstack/react-router'
import { PerspectiveArticlesArchivePage } from '@/sec6/perspectives/views'

export const Route = createFileRoute('/perspectives/articles/')({
  component: PerspectiveArticlesArchivePage,
})
