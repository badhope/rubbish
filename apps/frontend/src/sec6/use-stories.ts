import { useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEditorialPicks } from '@/hooks/api/use-modules'
import {
  fetchHeadlines, libraryCache, libraryQuery, recentTopicsQuery, useDepartmentLibrary, useLibraryKey,
  type DepartmentWork, type Headline,
} from '@/hooks/api/use-departments'
import { newer, rankStories, type Ranked } from './ranking'
import { markOf } from './kinds'
import { sectionOfWork, type StorySection } from './membership'
import { latestStories } from './story-index'
import type { Mark } from './local/declared'
import type { Summary } from './inquiry/types'

export type Story = DepartmentWork
interface Loaded { works: Story[]; isLoading: boolean; isError: boolean; refetch: () => void }

/**
 * Every list below reads the site's shared library: one request for all public works, one for recent topics,
 * kept for five minutes and shared with the archive and the topics. The first prototype asked for 18 works one by one.
 */
function useStories(section: StorySection | null, mark?: Mark): Loaded {
  const library = useDepartmentLibrary()
  const all = library.data?.works
  const works = useMemo(() => {
    if (!all) return []
    return section ? latestStories(all, section) : all.filter((work) => markOf(work) === mark).sort(newer)
  }, [all, section, mark])
  return { works, isLoading: library.isLoading, isError: library.isError, refetch: () => void library.refetch() }
}

/** Newest first, by publication time. Order never depends on clicks. */
export const useLatestStories = (section: StorySection) => useStories(section)

/** The works whose authors declare them fiction, satire or a thought experiment. */
export const useDeclared = (mark: Mark) => useStories(null, mark)

/**
 * Highest score first, over every public work of the section. `reads` is the number the site keeps: how often
 * signed-in readers opened the work, repeat visits included. Recommendations are the editors' picks.
 */
export function useRankedStories(section: StorySection): { ranked: Ranked<Story>[]; isLoading: boolean; isError: boolean; refetch: () => void } {
  const { works, isLoading, isError, refetch } = useLatestStories(section)
  const picks = useEditorialPicks(50)
  return {
    ranked: useMemo(() => rankStories(works, (picks.data?.data ?? []).map((work) => work.id)), [picks.data, works]),
    isLoading: isLoading || picks.isLoading,
    isError,
    refetch,
  }
}

export interface Topic {
  id: number
  title: string
  body: string
  kind?: string
  board_name?: string | null
  cover_image_url?: string | null
  is_pinned?: boolean
  is_fictional?: boolean
  reply_count: number
  answer_count?: number
  accepted_reply_id?: number | null
  view_count?: number
  created_at: string
  published_at?: string | null
  last_reply_at?: string | null
  anonymous?: boolean
  author?: { display_name?: string | null; username: string } | null
}

const publishedAt = (topic: Topic) => topic.published_at ?? topic.created_at

/**
 * The newest topics by publication time. The API sorts by last activity only, so this orders the 50 most recently
 * active; a `sort=created` option would make it exact on a busy forum.
 */
export function useLatestTopics() {
  const query = useQuery(recentTopicsQuery(useLibraryKey()))
  const all = query.data as Topic[] | undefined
  const topics = useMemo(() => [...(all ?? [])].sort((a, b) => Date.parse(publishedAt(b)) - Date.parse(publishedAt(a))), [all])
  return { topics, isLoading: query.isLoading, isError: query.isError, refetch: () => void query.refetch() }
}

export interface LatestItem {
  key: string
  kind: 'work' | 'topic' | 'concern'
  id: string
  title: string
  image: string | null
  at: string
}

export const workItem = (work: Headline): LatestItem => ({
  key: `work-${work.id}`, kind: 'work', id: String(work.id), title: work.short_title?.trim() || work.title, image: work.cover_image ?? null, at: work.created_at,
})

/** Input is newest first. A bounded response suffices only when all three shelves are full. */
export function groupHeadlines(rows: readonly Headline[]) {
  const groups: Record<StorySection, LatestItem[]> = { advances: [], perspectives: [], rubbish: [] }
  let left = 9
  for (const row of rows) {
    const shelf = groups[sectionOfWork(row)]
    if (shelf.length === 3) continue
    shelf.push(workItem(row))
    if (--left === 0) break
  }
  return { groups, complete: left === 0 }
}

// The lead and all three shelves observe the same, bounded headline query.
// The full archive and forum wait until the visitor approaches the shelves.
export function useHeadlinePage() {
  const key = useLibraryKey()
  const client = useQueryClient()
  return useQuery({
    ...libraryCache,
    retry: false,
    queryKey: [...key, 'headlines'],
    queryFn: async ({ signal }) => {
      const full = libraryQuery(client, key)
      const cached = client.getQueryState(full.queryKey)
      if (cached?.data && !cached.isInvalidated && Date.now() - cached.dataUpdatedAt < libraryCache.staleTime) {
        return { data: cached.data.works, has_more: false }
      }
      return fetchHeadlines(signal)
    },
  })
}

export function useHomeHeadlines() {
  const page = useHeadlinePage()
  const small = useMemo(() => groupHeadlines(page.data?.data ?? []), [page.data])
  const needsArchive = !small.complete && !!page.data?.has_more
  const full = useQuery({
    ...libraryQuery(useQueryClient(), useLibraryKey()),
    enabled: needsArchive,
  })
  const shelves = useMemo(() => full.data && needsArchive ? groupHeadlines(full.data.works).groups : small.groups,
    [full.data, needsArchive, small.groups])
  return {
    data: shelves,
    isLoading: page.isLoading || needsArchive && full.isLoading,
    isError: page.isError || needsArchive && full.isError,
    refetch: needsArchive && full.isError ? full.refetch : page.refetch,
  }
}
export const topicItem = (topic: Topic): LatestItem => ({
  key: `topic-${topic.id}`, kind: 'topic', id: String(topic.id), title: topic.title, image: topic.cover_image_url ?? null, at: publishedAt(topic),
})
export const concernItem = (concern: Summary): LatestItem => ({
  key: `concern-${concern.id}`, kind: 'concern', id: concern.id, title: concern.headline, image: null, at: concern.at,
})
