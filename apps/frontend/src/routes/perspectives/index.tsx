import { createFileRoute } from '@tanstack/react-router'
import { SectionFront } from '@/sec6/pages/section-front'
import { TopicPage } from '@/sec6/pages/section-topics'
import { readTopicSearch, topicBySlug } from '@/sec6/topics'

export const Route = createFileRoute('/perspectives/')({ validateSearch: readTopicSearch, component: Perspectives })

function Perspectives() {
  const search = Route.useSearch()
  const topic = topicBySlug(search.topic)
  return topic ? <TopicPage section="perspectives" topic={topic} page={search.page} /> : <SectionFront section="perspectives" />
}
