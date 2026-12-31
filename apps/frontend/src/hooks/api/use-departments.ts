import { queryOptions, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { api } from '@/lib/api'
import { publicReadTimeouts } from '@/lib/public-read'
import { useAuthStore } from '@/lib/auth'
import {
  departmentOfTopic,
  departmentOfWork,
  unitOfWork,
  unitOfTopic,
  type DepartmentSlug,
  type ClassifiableTopic,
} from '@/lib/departments'
import type { ResourceResponse } from '@/lib/types'

export interface DepartmentWork extends ResourceResponse {
  department: DepartmentSlug
  unit: string
}

export interface DepartmentTopic extends ClassifiableTopic {
  reply_count: number
  last_reply_at?: string | null
  created_at?: string
  author?: { display_name?: string | null; username?: string } | null
  department: DepartmentSlug
  unit: string
}

export interface DepartmentBucket {
  works: DepartmentWork[]
  topics: DepartmentTopic[]
}

export interface DepartmentLibrary {
  works: DepartmentWork[]
  topics: DepartmentTopic[]
  /** The works loaded and the topics did not: a list of topics can then say so and offer to try again. */
  topicsFailed: boolean
  byDepartment: Record<DepartmentSlug, DepartmentBucket>
}

type ListEnvelope<T> = { data: T[]; meta: { total: number; page: number; page_size: number; total_pages: number } }

function emptyBuckets(): Record<DepartmentSlug, DepartmentBucket> {
  return {
    frontier: { works: [], topics: [] },
    strategy: { works: [], topics: [] },
    field: { works: [], topics: [] },
    paranormal: { works: [], topics: [] },
    special: { works: [], topics: [] },
    machines: { works: [], topics: [] },
  }
}

async function fetchAllPublicWorks(signal?: AbortSignal): Promise<ResourceResponse[]> {
  const fetchPage = (page: number) => api.get<ListEnvelope<ResourceResponse>>('/catalog', {
    params: { page, page_size: 100, sort: 'created_at', order: 'desc' },
    inlineTransientErrors: true,
    signal,
  })
  const first = await fetchPage(1)
  const totalPages = first.data.meta?.total_pages ?? 1
  if (!Number.isSafeInteger(totalPages) || totalPages < 0) throw new Error('Invalid catalogue page count')
  const works = [...first.data.data]
  // Legacy servers only. Bound outstanding requests and preserve server order.
  const batch = 3
  for (let page = 2; page <= totalPages; page += batch) {
    signal?.throwIfAborted()
    const pages = await Promise.all(Array.from({ length: Math.min(batch, totalPages - page + 1) }, (_, i) => fetchPage(page + i)))
    for (const response of pages) works.push(...response.data.data)
  }
  return works
}

async function fetchLatestTopics(signal?: AbortSignal): Promise<Omit<DepartmentTopic, 'department' | 'unit'>[]> {
  // 论坛主题接口 page_size 上限 50；只取最近 50 条用于「正在发生」聚合，避免为聚合拖慢页面。
  const res = await api.get<ListEnvelope<Omit<DepartmentTopic, 'department' | 'unit'>>>('/forum/topics', {
    params: { page: 1, page_size: 50, sort: 'latest' },
    inlineTransientErrors: true,
    signal,
  })
  return res.data.data ?? []
}

export type Headline = Pick<ResourceResponse,
  'id' | 'title' | 'short_title' | 'discipline' | 'tags' | 'track' |
  'content_track' | 'content_genre' | 'cover_image' | 'created_at'
>

async function fetchPublicWorksIndex(signal?: AbortSignal, limit?: number) {
  try {
    const res = await api.get<{ data: ResourceResponse[]; has_more?: boolean }>('/catalog/department-index', {
      params: limit ? { latest_limit: limit } : undefined,
      ...(limit && { readAttemptTimeouts: publicReadTimeouts }),
      inlineTransientErrors: true, suppressProblemStatuses: [404, 422], signal,
    })
    if (!Array.isArray(res.data?.data)) throw new Error('Invalid catalogue index')
    return res.data
  } catch (error) {
    // Only a missing route or its old numeric-id matcher means a legacy backend.
    const status = isAxiosError(error) ? error.response?.status : undefined
    if (status !== 404 && status !== 422) throw error
    // Older backends must not turn the home lead into a full-library crawl.
    if (limit) {
      const page = await api.get<ListEnvelope<ResourceResponse>>('/catalog', {
        params: { page: 1, page_size: limit, sort: 'created_at', order: 'desc' },
        readAttemptTimeouts: publicReadTimeouts,
        inlineTransientErrors: true, signal,
      })
      return { data: page.data.data, has_more: page.data.meta?.total_pages > 1 }
    }
    return { data: await fetchAllPublicWorks(signal) }
  }
}

export function fetchHeadlines(signal?: AbortSignal): Promise<{ data: Headline[]; has_more?: boolean }> {
  return fetchPublicWorksIndex(signal, 24)
}

export async function loadDepartmentLibrary(
  signal?: AbortSignal,
  topicsRequest?: ReturnType<typeof fetchLatestTopics>,
): Promise<DepartmentLibrary> {
  const [{ data: rawWorks }, loadedTopics] = await Promise.all([
    fetchPublicWorksIndex(signal),
    (topicsRequest ?? fetchLatestTopics(signal)).catch(() => null),
  ])
  signal?.throwIfAborted()
  const rawTopics = loadedTopics ?? []
  const byDepartment = emptyBuckets()
  const works: DepartmentWork[] = rawWorks.map((work) => {
    const department = departmentOfWork(work)
    const normalized: DepartmentWork = { ...work, department, unit: unitOfWork(work, department) }
    byDepartment[department].works.push(normalized)
    return normalized
  })
  const topics: DepartmentTopic[] = rawTopics.map((topic) => {
    const department = departmentOfTopic(topic)
    const normalized: DepartmentTopic = { ...topic, department, unit: unitOfTopic(topic, department) }
    byDepartment[department].topics.push(normalized)
    return normalized
  })
  return { works, topics, topicsFailed: loadedTopics === null, byDepartment }
}

// Administrators can see unpublished works. Keep each viewer's index separate,
// and let the existing catalogue invalidations refresh it on publication.
export function useLibraryKey() {
  const viewer = useAuthStore((s) => s.token ? s.user?.id ?? 'restoring' : 'guest')
  const admin = useAuthStore((s) => Boolean(s.token && s.user?.is_admin))
  return ['catalog', 'department-index', viewer, admin] as const
}

type LibraryKey = ReturnType<typeof useLibraryKey>
export const libraryCache = {
  staleTime: 5 * 60_000,
  gcTime: 30 * 60_000,
  refetchOnWindowFocus: false,
}

export function recentTopicsQuery(key: LibraryKey) {
  return queryOptions({
    ...libraryCache,
    queryKey: [...key, 'topics'],
    queryFn: ({ signal }) => fetchLatestTopics(signal),
  })
}

export function libraryQuery(client: QueryClient, key: LibraryKey) {
  return queryOptions({
    ...libraryCache,
    queryKey: key,
    queryFn: ({ signal }) => loadDepartmentLibrary(signal, client.fetchQuery(recentTopicsQuery(key))),
  })
}

/** The archive and sections share the complete index. Home previews never populate this cache. */
export function useDepartmentLibrary() {
  return useQuery(libraryQuery(useQueryClient(), useLibraryKey()))
}
