import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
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

async function fetchAllPublicWorks(): Promise<ResourceResponse[]> {
  const first = await api.get<ListEnvelope<ResourceResponse>>('/catalog', {
    params: { page: 1, page_size: 100, sort: 'created_at', order: 'desc' },
    inlineTransientErrors: true,
  })
  const totalPages = Math.max(1, Number(first.data.meta?.total_pages || 1))
  const rest = await Promise.all(
    Array.from({ length: totalPages - 1 }, (_, index) =>
      api
        .get<ListEnvelope<ResourceResponse>>('/catalog', {
          params: { page: index + 2, page_size: 100, sort: 'created_at', order: 'desc' },
          inlineTransientErrors: true,
        })
        .then((res) => res.data.data ?? []),
    ),
  )
  return [...(first.data.data ?? []), ...rest.flat()]
}

async function fetchLatestTopics(): Promise<Omit<DepartmentTopic, 'department' | 'unit'>[]> {
  // 论坛主题接口 page_size 上限 50；只取最近 50 条用于「正在发生」聚合，避免为聚合拖慢页面。
  const res = await api.get<ListEnvelope<Omit<DepartmentTopic, 'department' | 'unit'>>>('/forum/topics', {
    params: { page: 1, page_size: 50, sort: 'latest' },
    inlineTransientErrors: true,
  })
  return res.data.data ?? []
}

async function fetchPublicWorksIndex(): Promise<ResourceResponse[]> {
  // 新接口只回卡片需要的字段（约 1/8 体积）；线上发布前或接口异常时回退到分页拉取。
  try {
    const res = await api.get<{ data?: ResourceResponse[] }>('/catalog/department-index', { inlineTransientErrors: true, suppressProblemStatuses: [404, 422] })
    if (Array.isArray(res.data?.data) && res.data.data.length > 0) return res.data.data
  } catch {
    // fall through to paginated catalog fallback
  }
  return fetchAllPublicWorks()
}

export async function loadDepartmentLibrary(): Promise<DepartmentLibrary> {
  const [rawWorks, loadedTopics] = await Promise.all([fetchPublicWorksIndex(), fetchLatestTopics().catch(() => null)])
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

/**
 * 六部档案馆共用的内容索引：全站公开作品 + 最近讨论。
 * 查询结果缓存 5 分钟，作品库首页、六部总览和单个部门页共享同一份请求，
 * 避免每切一次页面就重新拉 4 页作品列表。
 */
export function useDepartmentLibrary() {
  return useQuery<DepartmentLibrary>({
    queryKey: ['departments', 'library'],
    queryFn: loadDepartmentLibrary,
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
    refetchOnWindowFocus: false,
  })
}
