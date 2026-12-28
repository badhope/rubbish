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
import { inquiryStore, type Concern } from './local/inquiry'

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

export function useHomeHeadlines() {
  const key = useLibraryKey()
  const client = useQueryClient()
  return useQuery({
    ...libraryCache,
    queryKey: [...key, 'headlines'],
    queryFn: async ({ signal }) => {
      const full = libraryQuery(client, key)
      const cached = client.getQueryState(full.queryKey)
      if (cached?.data && !cached.isInvalidated && Date.now() - cached.dataUpdatedAt < libraryCache.staleTime) {
        return groupHeadlines(cached.data.works).groups
      }
      const page = await fetchHeadlines(signal)
      signal.throwIfAborted()
      const { groups, complete } = groupHeadlines(page.data)
      if (complete || !page.has_more) return groups
      // A rare section can have older material. Never report an empty shelf
      // just because the first few rows all belong to the same section.
      return groupHeadlines((await client.fetchQuery(full)).works).groups
    },
  })
}
export const topicItem = (topic: Topic): LatestItem => ({
  key: `topic-${topic.id}`, kind: 'topic', id: String(topic.id), title: topic.title, image: topic.cover_image_url ?? null, at: publishedAt(topic),
})
export const concernItem = (concern: Concern, en: boolean): LatestItem => ({
  key: `concern-${concern.id}`, kind: 'concern', id: concern.id, title: (en && concern.headlineEn) || concern.headline, image: null, at: concern.at,
})

/** Inquiry's newest concerns: examples kept in this browser, see local/inquiry.ts. */
export function useLatestConcerns(): Concern[] {
  const all = inquiryStore.use()
  return useMemo(() => [...all].sort((a, b) => b.at.localeCompare(a.at)), [all])
}
