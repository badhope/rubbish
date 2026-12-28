import { createFileRoute } from '@tanstack/react-router'
import { KINDS, type Kind } from '@/sec6/kinds'
import { SectionFront } from '@/sec6/pages/section-front'
import { TopicPage } from '@/sec6/pages/section-topics'
import { readTopicSearch, topicBySlug, type TopicSearch } from '@/sec6/topics'

export const Route = createFileRoute('/rubbish')({
  validateSearch: (search: Record<string, unknown>): TopicSearch & { kind?: Kind } => {
    const topic = readTopicSearch(search)
    const kind = !topic.topic && typeof search.kind === 'string' && Object.hasOwn(KINDS, search.kind) ? search.kind as Kind : undefined
    return { ...topic, kind }
  },
  component: Rubbish,
})

function Rubbish() {
  const search = Route.useSearch()
  const topic = topicBySlug(search.topic)
  return topic ? <TopicPage section="rubbish" topic={topic} page={search.page} /> : <SectionFront section="rubbish" kind={search.kind} />
}
