import { createFileRoute } from '@tanstack/react-router'
import { PerspectiveArticlePage } from '@/sec6/perspectives/views'

export const Route = createFileRoute('/perspectives/articles/$slug')({
  component: ArticleRoute,
})

function ArticleRoute() {
  const { slug } = Route.useParams()
  return <PerspectiveArticlePage slug={slug} />
}
