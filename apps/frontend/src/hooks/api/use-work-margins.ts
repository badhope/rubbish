import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { MarginTopic, Passage } from '@/lib/margins'

export interface WorkMargins {
  /** every thread this viewer can see on the work, newest activity first */
  topics: MarginTopic[]
  /** the server's count for this viewer (pending threads of their own included) */
  total: number
}

const PAGE_SIZE = 100
// A work with more than 2,000 visible threads still shows the right count; the
// list stops loading there and a "read it in context" link fetches its thread
// directly (see useMarginTopic).
const MAX_PAGES = 20

interface TopicPage {
  data: MarginTopic[]
  meta?: { total?: number; total_pages?: number }
}

async function topicPage(resourceId: number, page: number): Promise<TopicPage> {
  return (
    await api.get<TopicPage>('/forum/topics', {
      params: { paper_id: resourceId, page_size: PAGE_SIZE, page, sort: 'latest' },
    })
  ).data
}

/**
 * Every forum thread linked to one work. The key sits under ['forum', ...] so
 * the forum's own invalidations (replies, edits, deletes) refresh the margins.
 * Pages after the first load in parallel; duplicates from a thread that moved
 * between pages while loading are dropped.
 */
export function useWorkMargins(resourceId: number, enabled: boolean) {
  return useQuery<WorkMargins>({
    queryKey: ['forum', 'margins', resourceId],
    queryFn: async () => {
      const first = await topicPage(resourceId, 1)
      const pages = Math.min(Math.max(1, Number(first.meta?.total_pages ?? 1)), MAX_PAGES)
      const rest =
        pages > 1
          ? await Promise.all(
              Array.from({ length: pages - 1 }, (_, i) => topicPage(resourceId, i + 2)),
            )
          : []
      const seen = new Set<number>()
      const topics = [first, ...rest]
        .flatMap((page) => page.data ?? [])
        .filter((topic) => (seen.has(topic.id) ? false : (seen.add(topic.id), true)))
      return { topics, total: Number(first.meta?.total ?? topics.length) }
    },
    enabled: enabled && resourceId > 0,
    staleTime: 30_000,
  })
}

/** One thread by id: a deep link must resolve even if its thread is not in the list. */
export function useMarginTopic(topicId: number, enabled: boolean) {
  return useQuery<MarginTopic>({
    queryKey: ['forum', 'topic', topicId, 'margin'],
    queryFn: async () => (await api.get<MarginTopic>(`/forum/topics/${topicId}`)).data,
    enabled: enabled && topicId > 0,
    retry: 0,
    staleTime: 30_000,
  })
}

export interface MarginDraft {
  resourceId: number
  title: string
  body: string
  passage: Passage | null
}

/** Publish a margin note as an ordinary forum topic linked to the work. */
export function useCreateMarginTopic() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (draft: MarginDraft) => {
      const payload = {
        title: draft.title.trim(),
        body: draft.body.trim(),
        paper_id: draft.resourceId,
        passage: draft.passage,
        board_slug: 'study',
      }
      try {
        return (await api.post<MarginTopic>('/forum/topics', payload)).data
      } catch (err) {
        // A site that renamed or closed the writing board still accepts the
        // note: the forum then files it by content, as the main composer does.
        const status = (err as { response?: { status?: number } })?.response?.status
        if (status !== 404 && status !== 409) throw err
        const { board_slug: _ignored, ...rest } = payload
        return (await api.post<MarginTopic>('/forum/topics', rest)).data
      }
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['forum'] })
    },
  })
}
