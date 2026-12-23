import { refreshGrowth } from '@/hooks/api/refresh-growth'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useAuthStore } from '@/lib/auth'
import type { ContributionCounts } from '@/lib/contributions'
import { downloadBlob } from '@/lib/utils'
import { toast } from 'sonner'
import type {
  AdminAnalytics,
  AdminUserCreateResponse,
  Announcement,
  AssignableRole,
  AppealItem,
  AppealKind,
  AppealListResponse,
  AppealStatus,
  AuditLogEntry,
  AuthorFollowListResponse,
  DisciplineSubscriptionListResponse,
  ResourceFacets,
  EditorBrief,
  FetchRequest,
  FollowStatusResponse,
  GamificationProfile,
  IngestResource,
  LadderResponse,
  LevelSnapshot,
  MonthlyOpsReport,
  OpsPeriodKind,
  PeriodicOpsReport,
  NotificationListResponse,
  NotificationResponse,
  ParseRequest,
  ParseResponse,
  PublicReviewResponse,
  ReleaseIssueSummary,
  ReleaseManifest,
  QualityRubric,
  ReadingListCreate,
  ReadingListDetailResponse,
  ReadingListItemCreate,
  ReadingListListResponse,
  ReadingListUpdate,
  ReadingProgressResponse,
  ReadingProgressUpdate,
  SeriesSubscriptionStatus,
  ReadingHistoryListResponse,
  RecommendationListResponse,
  ResourceCreate,
  ResourceListParams,
  ResourceListResponse,
  ResourceResponse,
  ResourceStats,
  ResourceUpdate,
  ReviewMode,
  ReviewModeResponse,
  SiteSettingsCheckResponse,
  SiteSettingsResponse,
  SubscriptionStatusResponse,
  UnreadCountResponse,
  UserResponse,
  QualityForm,
  DimensionScoreInput,
  QualityScoreResult,
  AdminClaimDecideRequest,
  MessageResponse,
  AdminClaimListResponse,
  AssignOwnerRequest,
  AuthorEditInput,
  ClaimStatusResponse,
  ClaimSubmitRequest,
  ClaimSubmitResponse,
  SubmissionResponse,
} from '@/lib/types'
import { keys } from './query-keys'

export { keys } from './query-keys'
export * from './use-submissions'

// --- Catalog ---
export function useResources(params: ResourceListParams = {}, enabled = true, live = true) {
  return useQuery<ResourceListResponse>({
    queryKey: keys.catalog.list(params),
    queryFn: async () => (await api.get<ResourceListResponse>('/catalog', { params, inlineTransientErrors: true })).data,
    enabled,
    placeholderData: (prev) => prev,
    // 目录会随刊出变化：30 秒内视为新鲜，切回页面时自动刷新。
    staleTime: 30_000,
    // 公开目录里的阅读数、下载数、篇数都是库里的实时值；列表页停留时
    // 每分钟静默重取一次，避免数字停在打开页面那一刻。
    refetchInterval: live ? 60_000 : false,
  })
}

export function useResource(id: number) {
  return useQuery<ResourceResponse>({
    queryKey: keys.catalog.detail(id),
    queryFn: async () => (await api.get<ResourceResponse>(`/catalog/${id}`, { inlineTransientErrors: true })).data,
    enabled: id > 0,
    staleTime: 30_000,
    // 阅读/下载/收藏计数由服务端实时累计：文章页停留时每 60 秒轻量刷新，
    // 不要求用户手动刷新页面才能看到最新数字。
    refetchInterval: 60_000,
  })
}

export function usePublicReviews(id: number, enabled = true) {
  return useQuery<PublicReviewResponse>({
    queryKey: ['catalog', 'reviews', id],
    queryFn: async () => (await api.get<PublicReviewResponse>(`/catalog/${id}/reviews`)).data,
    enabled: id > 0 && enabled,
    staleTime: 60_000,
  })
}

export function useAdminAnalytics(days = 7) {
  return useQuery<AdminAnalytics>({
    queryKey: ['admin', 'analytics', days],
    queryFn: async () =>
      (await api.get<AdminAnalytics>('/admin/analytics/summary', { params: { days }, inlineTransientErrors: true })).data,
    staleTime: 60_000,
    refetchInterval: 60_000,
  })
}

export function useEditorBrief(days = 7) {
  return useQuery<EditorBrief>({
    queryKey: ['admin', 'editor-brief', days],
    queryFn: async () =>
      (await api.get<EditorBrief>('/admin/editor-brief', { params: { days }, inlineTransientErrors: true })).data,
    staleTime: 60_000,
    refetchInterval: 60_000,
  })
}

export function useCatalogStats(track?: 'paper' | 'essay', paperKind?: 'serious' | 'absurd') {
  return useQuery<ResourceStats>({
    queryKey: [...keys.catalog.stats(), track ?? 'all', paperKind ?? 'all'],
    queryFn: async () => (await api.get<ResourceStats>('/catalog/stats', { params: { track, paper_kind: paperKind }, inlineTransientErrors: true })).data,
    staleTime: 30_000,
    // 首页、/papers、/fun 的计数都从这个接口来；30 秒轮询保证不写死、
    // 也不会因为缓存把「刚刊出」的文章数压住。
    refetchInterval: 30_000,
  })
}

export function useEditorialPicks(limit = 10) {
  return useQuery<ResourceListResponse>({
    queryKey: ['catalog', 'editorial', limit] as const,
    queryFn: async () =>
      (await api.get<ResourceListResponse>('/catalog/editorial', { params: { limit } })).data,
    staleTime: 60_000,
  })
}

export function useCreateResource() {
  const qc = useQueryClient()
  return useMutation<ResourceResponse, Error, ResourceCreate>({
    mutationFn: async (body) => (await api.post<ResourceResponse>('/catalog', body)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['catalog'] })
    },
  })
}

export function useUpdateResource() {
  const qc = useQueryClient()
  return useMutation<
    ResourceResponse,
    Error,
    { id: number; body: ResourceUpdate }
  >({
    mutationFn: async ({ id, body }) =>
      (await api.patch<ResourceResponse>(`/catalog/${id}`, body)).data,
    onSuccess: (data, { id }) => {
      qc.setQueryData(keys.catalog.detail(id), data)
      void qc.invalidateQueries({ queryKey: ['catalog'] })
    },
  })
}

export function useDeleteResource() {
  const qc = useQueryClient()
  return useMutation<void, Error, number>({
    mutationFn: async (id) => {
      await api.delete(`/catalog/${id}`)
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['catalog'] })
    },
  })
}

export type CitationExportFormat = 'bibtex' | 'ris' | 'csv' | 'json' | 'jats'
export type DocumentExportFormat = 'pdf' | 'docx' | 'zip'
export type AnyExportFormat = CitationExportFormat | DocumentExportFormat

export interface ExportPreflightWarning {
  resource_id: number | string
  title: string
  code: 'missing_title' | 'missing_authors' | 'missing_year' | 'missing_doi' | string
  message: string
}

export interface ExportPreflightResponse {
  requested_count: number
  resolved_count: number
  missing_ids: number[]
  warnings: ExportPreflightWarning[]
  can_export: boolean
}

// 导出前先查字段完整性：缺标题/作者/年份/DOI 时由页面弹窗确认，
// 不静默生成空字段的引用文件。
export async function exportPreflight(ids: number[]): Promise<ExportPreflightResponse> {
  const res = await api.get<ExportPreflightResponse>('/export/preflight', { params: { ids } })
  return res.data
}

interface ExportJob {
  id: string
  status: 'queued' | 'running' | 'succeeded' | 'failed'
  error?: string | null
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

// 合集 PDF 是分钟级任务：提交后排队，轮询状态，完成再下载。
// 以前在请求里同步等 200 秒，浏览器先超时、服务端还在白烧 CPU。
export async function exportDocuments(ids: number[], format: DocumentExportFormat) {
  const submitted = (
    await api.post<ExportJob>('/export/documents/jobs', { ids, format })
  ).data
  const deadline = Date.now() + 6 * 60 * 1000
  while (Date.now() < deadline) {
    const job = (await api.get<ExportJob>(`/export/jobs/${submitted.id}`)).data
    if (job.status === 'succeeded') {
      const res = await api.get(`/export/jobs/${submitted.id}/download`, {
        responseType: 'blob',
        timeout: 60000,
      })
      downloadBlob(res.data, res.headers['content-disposition'] ?? '', `rubbish-collection.${format}`)
      return
    }
    if (job.status === 'failed') {
      throw new Error(job.error || '导出失败，请稍后重试')
    }
    await wait(1500)
  }
  throw new Error('导出任务超时，请稍后重试')
}

// Export 走 blob，触发浏览器下载
export async function exportResources(ids: number[], format: CitationExportFormat) {
  const res = await api.get('/export', {
    params: { ids, format },
    responseType: 'blob',
  })
  downloadBlob(res.data, res.headers['content-disposition'] ?? '', `export.${format}`)
}

// --- Reader ---
export function useReadingProgress(
  resourceId: number,
  options?: { enabled?: boolean },
) {
  return useQuery<ReadingProgressResponse | null>({
    queryKey: keys.reader.progress(resourceId),
    queryFn: async () => {
      try {
        return (await api.get<ReadingProgressResponse>(`/reader/history/${resourceId}/progress`))
          .data
      } catch (err) {
        // 404 = 这个用户还没读过这篇，是正常状态而不是错误。
        // 之前它会走重试并往控制台打红字，看起来像坏页面。
        const status = (err as { response?: { status?: number } }).response?.status
        if (status === 404) return null
        throw err
      }
    },
    // 访客不发请求：阅读进度接口需要登录，未登录时只会得到 401。
    enabled: resourceId > 0 && (options?.enabled ?? true),
  })
}

export function useRecordView() {
  const qc = useQueryClient()
  return useMutation<MessageResponse, Error, number>({
    mutationFn: async (resourceId) =>
      (await api.post<MessageResponse>(`/reader/history/${resourceId}`)).data,
    onSuccess: () => {
      refreshGrowth(qc)
      // Without this, the reading-history list never sees the new entry.
      void qc.invalidateQueries({ queryKey: ['reader'] })
    },
  })
}

// 阅读历史（继续阅读卡数据源）：带资源元信息，一次请求即可渲染。
export function useReadingHistory(page = 1, pageSize = 5, options?: { enabled?: boolean }) {
  return useQuery<ReadingHistoryListResponse>({
    queryKey: keys.reader.history(page, pageSize),
    queryFn: async () =>
      (await api.get<ReadingHistoryListResponse>('/reader/history', {
        params: { page, page_size: pageSize },
      })).data,
    staleTime: 30_000,
    enabled: options?.enabled ?? true,
  })
}

export function useUpdateProgress() {
  const qc = useQueryClient()
  return useMutation<
    ReadingProgressResponse,
    Error,
    { resourceId: number; body: ReadingProgressUpdate }
  >({
    mutationFn: async ({ resourceId, body }) =>
      (await api.put<ReadingProgressResponse>(`/reader/history/${resourceId}/progress`, body)).data,
    onSuccess: (data, { resourceId }) => {
      if (data.completed) refreshGrowth(qc)
      qc.setQueryData(keys.reader.progress(resourceId), data)
    },
  })
}

export function useRemoveFromHistory() {
  const qc = useQueryClient()
  return useMutation<MessageResponse, Error, number>({
    mutationFn: async (resourceId) =>
      (await api.delete<MessageResponse>(`/reader/history/${resourceId}`)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['reader'] })
    },
  })
}

// --- Library ---
export function useReadingLists(page = 1, pageSize = 20, enabled = true) {
  return useQuery<ReadingListListResponse>({
    enabled,
    queryKey: keys.library.list(page, pageSize),
    queryFn: async () =>
      (await api.get<ReadingListListResponse>('/reading-lists', {
        params: { page, page_size: pageSize },
      })).data,
  })
}

export function usePublicReadingLists(page = 1, pageSize = 12) {
  return useQuery<ReadingListListResponse>({
    queryKey: keys.library.public(page, pageSize),
    queryFn: async () =>
      (await api.get<ReadingListListResponse>('/reading-lists/public', {
        params: { page, page_size: pageSize },
      })).data,
  })
}

export function useReadingList(id: number) {
  return useQuery<ReadingListDetailResponse>({
    queryKey: keys.library.detail(id),
    queryFn: async () =>
      (await api.get<ReadingListDetailResponse>(`/reading-lists/${id}`)).data,
    enabled: id > 0,
  })
}

export function useSubscribedSeries(page = 1, pageSize = 12, enabled = true) {
  return useQuery<ReadingListListResponse>({
    enabled,
    queryKey: keys.library.subscribed(page, pageSize),
    queryFn: async () =>
      (await api.get<ReadingListListResponse>('/reading-lists/subscribed', {
        params: { page, page_size: pageSize },
      })).data,
  })
}

export function useSeriesSubscription(id: number, enabled = true) {
  return useQuery<SeriesSubscriptionStatus>({
    queryKey: keys.library.subscription(id),
    queryFn: async () =>
      (await api.get<SeriesSubscriptionStatus>(`/reading-lists/${id}/subscription`)).data,
    enabled: enabled && id > 0,
  })
}

export function useSubscribeSeries() {
  const qc = useQueryClient()
  return useMutation<SeriesSubscriptionStatus, Error, number>({
    mutationFn: async (id) =>
      (await api.post<SeriesSubscriptionStatus>(`/reading-lists/${id}/subscribe`)).data,
    onSuccess: (data, id) => {
      qc.setQueryData(keys.library.subscription(id), data)
      void qc.invalidateQueries({ queryKey: keys.library.detail(id) })
      void qc.invalidateQueries({ queryKey: ['library', 'list'] })
      void qc.invalidateQueries({ queryKey: ['library', 'subscribed'] })
    },
  })
}

export function useUnsubscribeSeries() {
  const qc = useQueryClient()
  return useMutation<SeriesSubscriptionStatus, Error, number>({
    mutationFn: async (id) =>
      (await api.delete<SeriesSubscriptionStatus>(`/reading-lists/${id}/subscribe`)).data,
    onSuccess: (data, id) => {
      qc.setQueryData(keys.library.subscription(id), data)
      void qc.invalidateQueries({ queryKey: keys.library.detail(id) })
      void qc.invalidateQueries({ queryKey: ['library', 'list'] })
      void qc.invalidateQueries({ queryKey: ['library', 'subscribed'] })
    },
  })
}

// 当前用户所有合集里出现过的作品 id 集合：详情页「已收藏」按钮态以服务端
// 收藏关系为准。合集列表接口只回 item_count，这里逐个取详情汇总作品 id。
export function useMyLibraryItemIds(enabled = true) {
  return useQuery<Set<number>>({
    queryKey: ['library', 'my-item-ids'],
    enabled,
    queryFn: async () => {
      // 一次拿齐当前用户所有合集里的作品 id；此前是 1 次列表 + N 次详情。
      const { data } = await api.get<{ resource_ids: number[] }>('/reading-lists/item-ids')
      return new Set(data.resource_ids)
    },
  })
}

export function useCreateReadingList() {
  const qc = useQueryClient()
  return useMutation<ReadingListDetailResponse, Error, ReadingListCreate>({
    mutationFn: async (body) =>
      (await api.post<ReadingListDetailResponse>('/reading-lists', body)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['library'] })
    },
  })
}

export function useUpdateReadingList() {
  const qc = useQueryClient()
  return useMutation<
    ReadingListDetailResponse,
    Error,
    { id: number; body: ReadingListUpdate }
  >({
    mutationFn: async ({ id, body }) =>
      (await api.patch<ReadingListDetailResponse>(`/reading-lists/${id}`, body)).data,
    onSuccess: (data, { id }) => {
      qc.setQueryData(keys.library.detail(id), data)
      void qc.invalidateQueries({ queryKey: ['library'] })
    },
  })
}

export function useDeleteReadingList() {
  const qc = useQueryClient()
  return useMutation<MessageResponse, Error, number>({
    mutationFn: async (id) => (await api.delete<MessageResponse>(`/reading-lists/${id}`)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['library'] })
    },
  })
}

type LibraryItemIdsSnapshot = { snapshot?: Set<number> }

export function useAddReadingListItem() {
  const qc = useQueryClient()
  return useMutation<
    ReadingListDetailResponse,
    Error,
    { listId: number; body: ReadingListItemCreate },
    LibraryItemIdsSnapshot
  >({
    mutationFn: async ({ listId, body }) =>
      (await api.post<ReadingListDetailResponse>(`/reading-lists/${listId}/items`, body)).data,
    // 乐观标记「已收藏」；失败时回滚到快照，按钮态不能停留在假的已收藏。
    onMutate: ({ body }) => {
      const snapshot = qc.getQueryData<Set<number>>(['library', 'my-item-ids'])
      if (snapshot) {
        const next = new Set(snapshot)
        next.add(body.resource_id)
        qc.setQueryData(['library', 'my-item-ids'], next)
      }
      return { snapshot }
    },
    onError: (_err, _vars, context) => {
      if (context?.snapshot) qc.setQueryData(['library', 'my-item-ids'], context.snapshot)
    },
    onSuccess: (data, { listId }) => {
      qc.setQueryData(keys.library.detail(listId), data)
      void qc.invalidateQueries({ queryKey: ['library'] })
    },
  })
}

export function useRemoveReadingListItem() {
  const qc = useQueryClient()
  return useMutation<
    void,
    Error,
    { listId: number; resourceId: number },
    LibraryItemIdsSnapshot
  >({
    mutationFn: async ({ listId, resourceId }) => {
      await api.delete(`/reading-lists/${listId}/items/${resourceId}`)
    },
    onMutate: ({ resourceId }) => {
      const snapshot = qc.getQueryData<Set<number>>(['library', 'my-item-ids'])
      if (snapshot) {
        const next = new Set(snapshot)
        next.delete(resourceId)
        qc.setQueryData(['library', 'my-item-ids'], next)
      }
      return { snapshot }
    },
    onError: (_err, _vars, context) => {
      if (context?.snapshot) qc.setQueryData(['library', 'my-item-ids'], context.snapshot)
    },
    onSuccess: (_, { listId }) => {
      void qc.invalidateQueries({ queryKey: keys.library.detail(listId) })
      void qc.invalidateQueries({ queryKey: ['library', 'my-item-ids'] })
    },
  })
}

// --- Notifications ---
export type NotificationCategory =
  | 'review'
  | 'mention'
  | 'submission'
  | 'claim'
  | 'feedback'
  | 'community'
  | 'system'

export function useNotifications(
  page = 1,
  pageSize = 20,
  category?: NotificationCategory,
  unreadOnly = false,
) {
  return useQuery<NotificationListResponse>({
    queryKey: [
      'notifications',
      'list',
      page,
      pageSize,
      category ?? 'all',
      unreadOnly ? 'unread' : 'all',
    ] as const,
    queryFn: async () =>
      (await api.get<NotificationListResponse>('/notifications', {
        inlineTransientErrors: true,
        params: {
          page,
          page_size: pageSize,
          ...(category ? { category } : {}),
          ...(unreadOnly ? { unread: true } : {}),
        },
      })).data,
    refetchInterval: 30_000,
  })
}

export function useUnreadCount(options?: { enabled?: boolean }) {
  const enabled = options?.enabled ?? true
  return useQuery<UnreadCountResponse>({
    queryKey: keys.notifications.unread(),
    queryFn: async () =>
      (await api.get<UnreadCountResponse>('/notifications/unread-count', { inlineTransientErrors: true })).data,
    // 访客不轮询：未登录时该接口只会返回 401，白白打请求。
    enabled,
    refetchInterval: enabled ? 30_000 : false,
  })
}

export function useMarkAllRead() {
  const qc = useQueryClient()
  return useMutation<{ updated: number }, Error, void>({
    mutationFn: async () => (await api.patch('/notifications/read-all')).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['notifications'] })
    },
  })
}

export function useMarkRead() {
  const qc = useQueryClient()
  return useMutation<NotificationResponse, Error, number>({
    mutationFn: async (id) =>
      (await api.patch<NotificationResponse>(`/notifications/${id}/read`)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['notifications'] })
    },
  })
}

export function useDeleteNotification() {
  const qc = useQueryClient()
  return useMutation<MessageResponse, Error, number>({
    mutationFn: async (id) =>
      (await api.delete<MessageResponse>(`/notifications/${id}`)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['notifications'] })
    },
  })
}

// --- Recommendations ---
export function useMyRecommendations(limit = 10) {
  return useQuery<RecommendationListResponse>({
    queryKey: keys.recommendations.me(limit),
    queryFn: async () =>
      (await api.get<RecommendationListResponse>('/recommendations/me', {
        params: { limit },
      })).data,
  })
}

// --- Follows ---
export function useAuthorFollowStatus(authorName: string) {
  return useQuery<FollowStatusResponse>({
    queryKey: keys.follows.author(authorName),
    queryFn: async () =>
      (await api.get<FollowStatusResponse>(`/authors/${encodeURIComponent(authorName)}/follow`)).data,
    enabled: !!authorName,
  })
}

export function useFollowAuthor() {
  const qc = useQueryClient()
  return useMutation<FollowStatusResponse, Error, string>({
    mutationFn: async (authorName) =>
      (await api.post<FollowStatusResponse>(`/authors/${encodeURIComponent(authorName)}/follow`)).data,
    onSuccess: (data, authorName) => {
      qc.setQueryData(keys.follows.author(authorName), data)
      void qc.invalidateQueries({ queryKey: ['follows', 'my-authors'] })
    },
  })
}

export function useUnfollowAuthor() {
  const qc = useQueryClient()
  return useMutation<FollowStatusResponse, Error, string>({
    mutationFn: async (authorName) =>
      (await api.delete<FollowStatusResponse>(`/authors/${encodeURIComponent(authorName)}/follow`)).data,
    onSuccess: (data, authorName) => {
      qc.setQueryData(keys.follows.author(authorName), data)
      void qc.invalidateQueries({ queryKey: ['follows', 'my-authors'] })
    },
  })
}

export function useMyFollowedAuthors(page = 1, pageSize = 20, enabled = true) {
  return useQuery<AuthorFollowListResponse>({
    enabled,
    queryKey: keys.follows.myAuthors(page, pageSize),
    queryFn: async () =>
      (await api.get<AuthorFollowListResponse>('/users/me/following/authors', {
        params: { page, page_size: pageSize },
      })).data,
  })
}

export function useDisciplineSubscriptionStatus(discipline: string) {
  return useQuery<SubscriptionStatusResponse>({
    queryKey: keys.follows.discipline(discipline),
    queryFn: async () =>
      (await api.get<SubscriptionStatusResponse>(`/disciplines/${encodeURIComponent(discipline)}/subscribe`)).data,
    enabled: !!discipline,
  })
}

export function useSubscribeDiscipline() {
  const qc = useQueryClient()
  return useMutation<SubscriptionStatusResponse, Error, string>({
    mutationFn: async (discipline) =>
      (await api.post<SubscriptionStatusResponse>(`/disciplines/${encodeURIComponent(discipline)}/subscribe`)).data,
    onSuccess: (data, discipline) => {
      qc.setQueryData(keys.follows.discipline(discipline), data)
      void qc.invalidateQueries({ queryKey: ['follows', 'my-disciplines'] })
    },
  })
}

export function useUnsubscribeDiscipline() {
  const qc = useQueryClient()
  return useMutation<SubscriptionStatusResponse, Error, string>({
    mutationFn: async (discipline) =>
      (await api.delete<SubscriptionStatusResponse>(`/disciplines/${encodeURIComponent(discipline)}/subscribe`)).data,
    onSuccess: (data, discipline) => {
      qc.setQueryData(keys.follows.discipline(discipline), data)
      void qc.invalidateQueries({ queryKey: ['follows', 'my-disciplines'] })
    },
  })
}

export function useMySubscribedDisciplines(enabled = true) {
  return useQuery<DisciplineSubscriptionListResponse>({
    enabled,
    queryKey: keys.follows.myDisciplines(),
    queryFn: async () =>
      (await api.get<DisciplineSubscriptionListResponse>('/users/me/subscriptions/disciplines')).data,
  })
}

// --- Ingest ---
export function useParseIngest() {
  return useMutation<ParseResponse, Error, ParseRequest>({
    mutationFn: async (body) => (await api.post<ParseResponse>('/ingest/parse', body)).data,
  })
}

export function useFetchIngest() {
  return useMutation<IngestResource, Error, FetchRequest>({
    mutationFn: async (body) => (await api.post<IngestResource>('/ingest/fetch', body)).data,
  })
}

// --- Admin ---
export function useAdminUsers(limit = 50, offset = 0, query = '') {
  return useQuery<UserResponse[]>({
    // query 进 key：搜索词变化要重新请求，而不是复用上一页的缓存
    queryKey: keys.admin.usersSearch(limit, offset, query),
    // 后台列表不跟随窗口焦点重拉：E2E / 多标签切换时回到窗口会触发
    // refetch，数据一换行就重渲染，正在展开的 Radix 下拉会被卸载，
    // 键盘焦点落空（admin-user-management 的 Space/Enter 用例因此抖动）。
    // 写操作本身已 invalidate 该 key，不靠 focus 刷新取新数据。
    refetchOnWindowFocus: false,
    queryFn: async () =>
      (
        await api.get<UserResponse[]>('/admin/users', {
          params: { limit, offset, ...(query ? { q: query } : {}) },
        })
      ).data,
  })
}

export function useCreateAdminUser() {
  const qc = useQueryClient()
  return useMutation<
    AdminUserCreateResponse,
    Error,
    { email: string; username: string; role?: AssignableRole; note?: string }
  >({
    mutationFn: async (body) =>
      (await api.post<AdminUserCreateResponse>('/admin/users', body)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] })
    },
  })
}

/** 管理员手动发放活跃值（XP）；用于编辑贡献、活动奖励，不是积分余额。 */
export function useGrantUserXp() {
  const qc = useQueryClient()
  return useMutation<{ points: number; note: string }, Error, { userId: number; points: number; note: string }>({
    mutationFn: async ({ userId, points, note }) =>
      (await api.post(`/gamification/admin/users/${userId}/grant`, { points, note })).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] })
    },
  })
}

export function useSetUserActive() {
  const qc = useQueryClient()
  return useMutation<UserResponse, Error, { userId: number; isActive: boolean }>({
    mutationFn: async ({ userId, isActive }) =>
      (await api.patch<UserResponse>(`/admin/users/${userId}/active`, null, {
        params: { is_active: isActive },
      })).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] })
    },
  })
}

// admin 给用户分配角色（同租户内幂等：已分配则后端返回 200）
export function useAssignRole() {
  const qc = useQueryClient()
  return useMutation<UserResponse, Error, { userId: number; role: AssignableRole }>({
    mutationFn: async ({ userId, role }) =>
      (await api.post<UserResponse>(`/admin/users/${userId}/roles`, { role })).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] })
    },
  })
}

// admin 撤销用户角色（不存在则后端 404）
export function useRevokeRole() {
  const qc = useQueryClient()
  return useMutation<UserResponse, Error, { userId: number; role: AssignableRole }>({
    mutationFn: async ({ userId, role }) =>
      (await api.delete<UserResponse>(`/admin/users/${userId}/roles/${role}`)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] })
    },
  })
}

/** 站务代改成员领域：科目领域、审稿领域与审稿标签。 */
export function useUpdateUserAreas() {
  const qc = useQueryClient()
  return useMutation<
    UserResponse,
    Error,
    {
      userId: number
      subject_disciplines: string[]
      reviewer_disciplines: string[]
      reviewer_tags: string[]
    }
  >({
    mutationFn: async ({ userId, ...body }) =>
      (await api.patch<UserResponse>(`/admin/users/${userId}/areas`, body)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] })
    },
  })
}

// --- 作者申诉（Appeal） -----------------------------------------------------

export function useMyAppeals() {
  return useQuery<AppealListResponse>({
    queryKey: ['catalog', 'appeals', 'mine'],
    queryFn: async () => (await api.get<AppealListResponse>('/catalog/appeals/mine')).data,
  })
}

export function useCreateAppeal(resourceId: number) {
  const qc = useQueryClient()
  return useMutation<AppealItem, Error, { kind: AppealKind; title?: string; reason: string }>({
    mutationFn: async (body) =>
      (await api.post<AppealItem>(`/catalog/${resourceId}/appeal`, body)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['catalog', 'appeals'] })
    },
  })
}

export function useAdminAppeals(
  status: AppealStatus | 'all',
  page = 1,
  pageSize = 20,
  appealId?: number,
) {
  return useQuery<AppealListResponse>({
    queryKey: ['catalog', 'appeals', 'admin', status, page, pageSize, appealId ?? 0],
    queryFn: async () =>
      (
        await api.get<AppealListResponse>('/catalog/admin/appeals', {
          params: {
            status,
            page,
            page_size: pageSize,
            ...(appealId ? { appeal_id: appealId } : {}),
          },
        })
      ).data,
  })
}

export function useDecideAppeal() {
  const qc = useQueryClient()
  return useMutation<
    AppealItem,
    Error,
    { appealId: number; status: 'accepted' | 'rejected'; editorNote: string }
  >({
    mutationFn: async ({ appealId, status, editorNote }) =>
      (
        await api.patch<AppealItem>(`/catalog/admin/appeals/${appealId}`, {
          status,
          editor_note: editorNote,
        })
      ).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['catalog', 'appeals'] })
      void qc.invalidateQueries({ queryKey: ['notifications'] })
    },
  })
}

// --- 作者认领（Author Claim, v5） -----------------------------------------

// 查询某篇文章当前可否被认领（登录后文章页据此显示认领入口）
export function useClaimStatus(resourceId: number | null, enabled = true) {
  return useQuery<ClaimStatusResponse>({
    queryKey: keys.claims.status(resourceId ?? 0),
    enabled: enabled && resourceId != null,
    queryFn: async () =>
      (await api.get<ClaimStatusResponse>(`/catalog/${resourceId}/claim-status`)).data,
  })
}

// 发起认领（登录用户对"无人认领"的存量文章）
export function useClaimResource() {
  const qc = useQueryClient()
  return useMutation<
    ClaimSubmitResponse,
    Error,
    { resourceId: number; body: ClaimSubmitRequest }
  >({
    mutationFn: async ({ resourceId, body }) =>
      (await api.post<ClaimSubmitResponse>(`/catalog/${resourceId}/claim`, body)).data,
    onSuccess: (_res, vars) => {
      void qc.invalidateQueries({ queryKey: keys.claims.status(vars.resourceId) })
    },
  })
}

// 编辑部：认领申请列表（?claim_status=pending|approved|rejected）
export function useAdminClaims(state: string) {
  return useQuery<AdminClaimListResponse>({
    queryKey: keys.admin.claims(state),
    queryFn: async () =>
      (await api.get<AdminClaimListResponse>('/admin/claims', { params: { claim_status: state } })).data,
  })
}

// 待认领数量徽标：轻量轮询，未登录时静默不请求
export function usePendingClaimsCount(enabled: boolean) {
  return useQuery<{ count: number }>({
    queryKey: ['admin', 'claims', 'pending', 'count'],
    queryFn: async () => {
      const rows = (
        await api.get<AdminClaimListResponse>('/admin/claims', {
          params: { claim_status: 'pending' },
          inlineTransientErrors: true,
        })
      ).data
      return { count: rows.length }
    },
    enabled,
    refetchInterval: 60_000,
    staleTime: 30_000,
  })
}

// 编辑部：通过 / 驳回认领（后端 POST /admin/claims/{id}/decision）
export function useDecideClaim() {
  const qc = useQueryClient()
  return useMutation<
    { id: number; status: string },
    Error,
    { claimId: number; body: AdminClaimDecideRequest }
  >({
    mutationFn: async ({ claimId, body }) =>
      (await api.post(`/admin/claims/${claimId}/decision`, {
        action: body.approve ? 'approve' : 'reject',
        note: body.note,
      })).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'claims'] })
    },
  })
}

// 编辑部：指定文章 owner（复议时一次指定多人，逐位调用）
export function useAssignOwner() {
  const qc = useQueryClient()
  return useMutation<
    unknown,
    Error,
    { resourceId: number; body: AssignOwnerRequest }
  >({
    mutationFn: async ({ resourceId, body }) =>
      (await api.post(`/admin/resources/${resourceId}/assign-owner`, body)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['catalog'] })
      void qc.invalidateQueries({ queryKey: ['admin', 'claims'] })
    },
  })
}

// 编辑部：PUT 作者列表（资源或稿件二选一，按路径调）
export function usePutAuthors() {
  const qc = useQueryClient()
  return useMutation<
    unknown,
    Error,
    { path: 'resource' | 'submission'; id: number; authors: AuthorEditInput[] }
  >({
    mutationFn: async ({ path, id, authors }) => {
      const url =
        path === 'resource'
          ? `/admin/resources/${id}/authors`
          : `/admin/submissions/${id}/authors`
      return (await api.put(url, { authors })).data
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['catalog'] })
      void qc.invalidateQueries({ queryKey: ['submissions'] })
    },
  })
}

export function useSiteSettings() {
  return useQuery<SiteSettingsResponse>({
    queryKey: keys.admin.siteSettings(),
    queryFn: async () =>
      (await api.get<SiteSettingsResponse>('/admin/settings/site')).data,
  })
}

export function useUpdateSiteSettings() {
  const qc = useQueryClient()
  return useMutation<SiteSettingsResponse, Error, Partial<SiteSettingsResponse>>({
    mutationFn: async (patch) =>
      (await api.patch<SiteSettingsResponse>('/admin/settings/site', patch)).data,
    onSuccess: (data) => {
      qc.setQueryData(keys.admin.siteSettings(), data)
      // 注册页与社区表单都读 /capabilities，切换后立即使旧缓存失效。
      void qc.invalidateQueries({ queryKey: ['capabilities'] })
    },
  })
}

export function useGenerateSiteInviteCode() {
  const qc = useQueryClient()
  return useMutation<SiteSettingsResponse, Error, void>({
    mutationFn: async () =>
      (await api.post<SiteSettingsResponse>('/admin/settings/invite-code')).data,
    onSuccess: (data) => {
      qc.setQueryData(keys.admin.siteSettings(), data)
      void qc.invalidateQueries({ queryKey: ['capabilities'] })
    },
  })
}

export function useCheckSiteSettings() {
  return useMutation<
    SiteSettingsCheckResponse,
    Error,
    Partial<SiteSettingsResponse>
  >({
    mutationFn: async (patch) =>
      (await api.post<SiteSettingsCheckResponse>('/admin/settings/site/check', patch)).data,
  })
}

export function useReviewMode(enabled = true) {
  return useQuery<ReviewModeResponse>({
    queryKey: keys.admin.reviewMode(),
    queryFn: async () => (await api.get<ReviewModeResponse>('/admin/settings/review-mode')).data,
    enabled,
    retry: false,
  })
}

export function useUpdateReviewMode() {
  const qc = useQueryClient()
  return useMutation<ReviewModeResponse, Error, ReviewMode>({
    mutationFn: async (reviewMode) =>
      (await api.patch<ReviewModeResponse>('/admin/settings/review-mode', {
        review_mode: reviewMode,
      })).data,
    onSuccess: (data) => {
      qc.setQueryData(keys.admin.reviewMode(), data)
      void qc.invalidateQueries({ queryKey: ['review'] })
    },
  })
}

export interface AdminAuditFilters {
  action?: string
  actorUserId?: number
  targetType?: string
  start?: string
  end?: string
}

function adminAuditParams(filters: AdminAuditFilters): Record<string, string | number> {
  const params: Record<string, string | number> = {}
  if (filters.action?.trim()) params.action = filters.action.trim()
  if (filters.actorUserId) params.actor_user_id = filters.actorUserId
  if (filters.targetType?.trim()) params.target_type = filters.targetType.trim()
  if (filters.start) params.start = filters.start
  if (filters.end) params.end = filters.end
  return params
}

export function useAdminAuditLogs(
  limit = 50,
  offset = 0,
  filters: AdminAuditFilters = {},
) {
  return useQuery<AuditLogEntry[]>({
    queryKey: [...keys.admin.audit(limit, offset), filters] as const,
    refetchOnWindowFocus: false,
    queryFn: async () =>
      (
        await api.get<AuditLogEntry[]>('/admin/audit-logs', {
          params: { limit, offset, ...adminAuditParams(filters) },
        })
      ).data,
  })
}

export function useAdminAuditCount(filters: AdminAuditFilters = {}) {
  return useQuery<{ total: number }>({
    queryKey: ['admin', 'audit-count', filters] as const,
    queryFn: async () =>
      (
        await api.get<{ total: number }>('/admin/audit-logs/count', {
          params: adminAuditParams(filters),
        })
      ).data,
  })
}

export async function exportAdminAuditLogs(
  filters: AdminAuditFilters = {},
): Promise<{ blob: Blob; disposition: string }> {
  const response = await api.get<Blob>('/admin/audit-logs/export', {
    params: adminAuditParams(filters),
    responseType: 'blob',
  })
  return {
    blob: response.data,
    disposition: String(response.headers['content-disposition'] ?? ''),
  }
}

export function useMonthlyOpsReport(month: string) {
  return useQuery<MonthlyOpsReport>({
    queryKey: ['admin', 'ops-monthly', month],
    queryFn: async () =>
      (await api.get<MonthlyOpsReport>('/admin/ops/monthly', { params: { month } })).data,
    staleTime: 60_000,
  })
}

export async function exportMonthlyOpsReport(month: string): Promise<{ blob: Blob; disposition: string }> {
  const response = await api.get<Blob>('/admin/ops/monthly/export', {
    params: { month },
    responseType: 'blob',
  })
  return {
    blob: response.data,
    disposition: String(response.headers['content-disposition'] ?? ''),
  }
}

export function usePeriodicOpsReport(kind: OpsPeriodKind, anchor: string) {
  return useQuery<PeriodicOpsReport>({
    queryKey: ['admin', 'ops-period', kind, anchor],
    queryFn: async () =>
      (
        await api.get<PeriodicOpsReport>('/admin/ops/period', {
          params: { kind, anchor },
        })
      ).data,
    staleTime: 60_000,
  })
}

export async function exportPeriodicOpsReport(
  kind: OpsPeriodKind,
  anchor: string,
): Promise<{ blob: Blob; disposition: string }> {
  const response = await api.get<Blob>('/admin/ops/period/export', {
    params: { kind, anchor },
    responseType: 'blob',
  })
  return {
    blob: response.data,
    disposition: String(response.headers['content-disposition'] ?? ''),
  }
}

// --- Gamification / 等级体系 ---
export function useGamificationProfile(options?: { enabled?: boolean; full?: boolean }) {
  const accountId = useAuthStore(state => state.user?.id)
  return useQuery<GamificationProfile>({
    queryKey: [...keys.gamification.profile(), accountId, options?.full ? 'full' : 'compact'],
    queryFn: async () =>
      (await api.get<GamificationProfile>('/gamification/me', { params: options?.full ? { full: 1 } : undefined })).data,
    enabled: options?.enabled ?? true,
    staleTime: 60_000,
  })
}

// --- /me：身份（权限轴）+ 全站活跃等级（经验轴） ---
export interface MeActivity {
  level: number
  max_level: number
  xp: number
  current_floor: number
  current_ceiling: number
  next_threshold: number | null
  to_next: number
  progress: number
}

export interface MePermissionGroup {
  key: 'member' | 'review' | 'admin'
  label: string
  rank: number
}

export interface MeWorkStats {
  total: number
  draft: number
  under_review: number
  revision: number
  published: number
}

export interface MeProfile {
  user_id: number
  username: string
  permission_role: 'user' | 'reviewer' | 'editor' | 'editor_in_chief'
  permission_label: string
  permission_group: MePermissionGroup
  permission_role_label?: string
  permissions: string[]
  activity: MeActivity
  rules_accepted: boolean
  contributions?: ContributionCounts
  work_stats?: MeWorkStats
}

export function useMeProfile({ inlineTransientErrors = false } = {}) {
  const userId = useAuthStore((state) => state.user?.id)
  return useQuery<MeProfile>({
    queryKey: ['me', 'profile', userId],
    // The workspace counts every outgoing profile GET within one query, including auth replays.
    ...(inlineTransientErrors && { retry: false }),
    queryFn: async ({ signal }) =>
      (await api.get<MeProfile>('/me/profile', {
        signal,
        inlineTransientErrors,
        ...(inlineTransientErrors && { readAttemptTimeouts: [20_000, 40_000, 60_000] }),
      })).data,
    staleTime: 60_000,
  })
}

export function useLadder() {
  return useQuery<LadderResponse>({
    queryKey: keys.gamification.ladder(),
    queryFn: async () => (await api.get<LadderResponse>('/gamification/ladder')).data,
    staleTime: 10 * 60_000,
  })
}

export function useAcknowledgeCommunity() {
  const qc = useQueryClient()
  return useMutation<{ level: LevelSnapshot }, unknown, void>({
    mutationFn: async () => (await api.post('/gamification/onboarding/community')).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.gamification.profile() })
      void qc.invalidateQueries({ queryKey: keys.forum.starter() })
      void qc.invalidateQueries({ queryKey: ['auth', 'me'] })
    },
  })
}

export interface ForumStarterTask {
  key: string
  label: string
  hint: string
  done: boolean
  action: 'ack_rules' | null
  to: string
}

export interface ForumStarter {
  tasks: ForumStarterTask[]
  completed: number
  total: number
  all_done: boolean
  claimed: boolean
  claimed_at: string | null
  reward_xp: number
  counts: { published_topics: number; replies: number }
}

export function useForumStarter(enabled = true) {
  return useQuery<ForumStarter>({
    queryKey: keys.forum.starter(),
    queryFn: async () => (await api.get<ForumStarter>('/forum/starter')).data,
    enabled,
    staleTime: 30_000,
  })
}

export function useClaimForumStarter() {
  const qc = useQueryClient()
  return useMutation<ForumStarter, unknown, void>({
    mutationFn: async () => (await api.post<ForumStarter>('/forum/starter/claim')).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.forum.starter() })
      void qc.invalidateQueries({ queryKey: keys.gamification.profile() })
      void qc.invalidateQueries({ queryKey: ['auth', 'me'] })
    },
  })
}

export interface ForumCreditRecord {
  kind: string
  label: string
  detail: string
  delta: number
  at: string
  ref_type: string
  ref_id: number
}

export interface ForumCredit {
  score: number
  max_score: number
  tier: string
  tier_label: string
  positive_points: number
  negative_points: number
  counts: {
    published_topics: number
    published_replies: number
    rejected_topics: number
    removed_contents: number
  }
  records: ForumCreditRecord[]
  scoring: string
}

export function useForumCredit(enabled = true) {
  return useQuery<ForumCredit>({
    queryKey: keys.forum.credit(),
    queryFn: async () => (await api.get<ForumCredit>('/forum/credit/me')).data,
    enabled,
    staleTime: 60_000,
  })
}

export function useAcceptAuthorRules() {
  const qc = useQueryClient()
  return useMutation<{ level: LevelSnapshot; rules_version: string }, unknown, void>({
    mutationFn: async () =>
      (await api.post('/gamification/onboarding/author', { accept_rules: true })).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.gamification.profile() })
      void qc.invalidateQueries({ queryKey: ['auth', 'me'] })
    },
  })
}

// --- Announcements ---
export function useActiveAnnouncement() {
  return useQuery<Announcement | null>({
    queryKey: keys.announcements.active(),
    queryFn: async () => {
      const res = await api.get<Announcement | null>('/announcements/active')
      return res.data
    },
    staleTime: 5 * 60_000,
  })
}

// --- Quality rubric ---
export function useQualityRubric() {
  return useQuery<QualityRubric>({
    queryKey: keys.quality.rubric(),
    queryFn: async () => (await api.get<QualityRubric>('/quality/rubric')).data,
    staleTime: 30 * 60_000,
  })
}

// --- 质量评分 v3.0（审稿表单 / 算分 / 改分 / 打回） ---

export function useQualityForm(track: 'academic' | 'absurd' = 'academic') {
  return useQuery<QualityForm>({
    queryKey: [...keys.quality.rubric(), 'form', track],
    queryFn: async () => (await api.get<QualityForm>('/quality/form', { params: { track } })).data,
    staleTime: 30 * 60_000,
  })
}

/** 按检查项答案折算建议分（无需登录，作者自查也能用）。 */
export function useSuggestScores() {
  return useMutation<
    { dimensions: Record<string, { label: string; suggested_score: number; items: unknown[] }> },
    Error,
    Record<string, string>
  >({
    mutationFn: async (answers) => (await api.post('/quality/suggest', { answers })).data,
  })
}

/** 服务端算分（审稿人）：返回总分、等级、逐维明细。 */
export function useComputeQualityScore() {
  return useMutation<
    QualityScoreResult,
    Error,
    { track: 'academic' | 'absurd'; article_type: string; dimensions: DimensionScoreInput[] }
  >({
    mutationFn: async (body) => (await api.post('/quality/score', body)).data,
  })
}

/** 管理员改分（必须写理由）。 */
export function useOverrideQualityScore() {
  const qc = useQueryClient()
  return useMutation<unknown, Error, { score: number; reason: string }>({
    mutationFn: async (body) => (await api.post('/quality/override', body)).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: keys.quality.rubric() }),
  })
}

/** D 级打回：通知审稿人补审 + 作者修改。 */
export function useRequestRework() {
  const qc = useQueryClient()
  return useMutation<
    SubmissionResponse,
    Error,
    { id: number; requirements: string[]; note?: string }
  >({
    mutationFn: async ({ id, ...body }) =>
      (await api.post<SubmissionResponse>(`/submissions/${id}/rework`, body)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['submissions'] })
      void qc.invalidateQueries({ queryKey: ['notifications'] })
    },
  })
}

/** 设置/取消平台管理员（提权）。后端拒绝改自己、拒绝降级最后一个管理员。 */
export function useSetUserAdmin() {
  const qc = useQueryClient()
  return useMutation<
    unknown,
    Error,
    { userId: number; isAdmin: boolean }
  >({
    mutationFn: async ({ userId, isAdmin }) =>
      (
        await api.patch(`/admin/users/${userId}/admin`, null, {
          params: { is_admin: isAdmin },
        })
      ).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] })
    },
  })
}

/** 作者上传封面图（PNG/JPEG/WebP ≤5MB）。 */
export function useUploadSubmissionCover() {
  const qc = useQueryClient()
  return useMutation<SubmissionResponse, Error, { id: number; file: File }>({
    mutationFn: async ({ id, file }) => {
      const fd = new FormData()
      fd.append('file', file)
      return (await api.post<SubmissionResponse>(`/submissions/${id}/cover`, fd)).data
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['submissions'] })
    },
  })
}

/** 作者从站内图库选封面/调图片不透明度；coverImage 传 null 恢复按学科自动配图。 */
export function useSelectSubmissionCover() {
  const qc = useQueryClient()
  return useMutation<
    SubmissionResponse,
    Error,
    { id: number; coverImage?: string | null; opacity?: number }
  >({
    mutationFn: async ({ id, coverImage, opacity }) => {
      const body: { cover_image?: string | null; opacity?: number } = {}
      if (coverImage !== undefined) body.cover_image = coverImage
      if (opacity !== undefined) body.opacity = opacity
      return (await api.put<SubmissionResponse>(`/submissions/${id}/cover`, body)).data
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['submissions'] })
    },
  })
}

// --- Workbench (审稿人 / 主编 两栏/四栏，独立接口) ---
export interface ReviewerWorkbenchRow {
  assignment_id: number
  submission_id: number
  title: string | null
  type: string | null
  reviewer_id: number
  reviewer_username: string | null
  status: string
  status_label?: string
  round?: number
  slot?: number
  invited_at: string
  due_date: string | null
  due_label: string | null
  is_overdue: boolean
  completed_at: string | null
  reminder_count: number
  recommendation?: string | null
  report_id?: number | null
  attachments?: import('@/lib/types').ReviewAttachment[]
}

export interface ReviewerWorkbenchResponse {
  pending: { count: number; items: ReviewerWorkbenchRow[] }
  completed: { count: number; items: ReviewerWorkbenchRow[] }
}

export type EditorAssignmentRow = ReviewerWorkbenchRow

export interface EditorColumnItem {
  submission_id: number
  title: string | null
  type: string | null
  discipline?: string | null
  submitted_by: number
  status: string
  submitted_at: string
  current_round?: number
  latest_version?: number
  editor_note?: string | null
  author_response?: string | null
  author_response_at?: string | null
  rework_due_at?: string | null
  interest_count?: number
  interesters?: string[]
  assignments?: EditorAssignmentRow[]
  active_count?: number
  completed_count?: number
  declined_count?: number
  needs_reassign?: boolean
  reassign_reason?: string | null
  is_overdue?: boolean
  recommendations?: {
    reviewer_id: number
    reviewer_username?: string | null
    recommendation: string | null
    report_id?: number | null
  }[]
}

export interface EmailDigestSummary {
  /** 运营开关 email_review_digest_enabled 是否打开 */
  enabled: boolean
  /** host/port/user/password 四项是否齐全（不看外发开关） */
  smtp_configured: boolean
  /** 最近一次投递结果；无记录时为 null */
  last_status:
    | 'sent'
    | 'failed'
    | 'skipped_no_smtp'
    | 'skipped_disabled'
    | 'skipped_user_pref'
    | null
  /** 近 30 天 skipped_no_smtp + skipped_disabled 条数 */
  skipped_count: number
  /** 近 30 天 failed 条数 */
  failed_count: number
  /** 最近一次尝试时间（ISO 字符串），无记录时为 null */
  last_attempt_at: string | null
}

export interface EmailDigestRecordRow {
  id: number
  event_type: string
  user_id: number
  recipient_email: string
  subject: string
  status:
    | 'sent'
    | 'failed'
    | 'skipped_no_smtp'
    | 'skipped_disabled'
    | 'skipped_user_pref'
  related_type: string | null
  related_id: string | null
  channel?: string | null
  attempts?: number
  last_error?: string | null
  next_retry_at?: string | null
  sent_at?: string | null
  created_at: string
}

export interface EditorWorkbenchResponse {
  columns: {
    to_assign: { count: number; items: EditorColumnItem[]; page_size?: number; has_more?: boolean }
    in_review: { count: number; items: EditorColumnItem[]; page_size?: number; has_more?: boolean }
    rework: { count: number; items: EditorColumnItem[]; page_size?: number; has_more?: boolean }
    to_decide: { count: number; items: EditorColumnItem[]; page_size?: number; has_more?: boolean }
    decided: { count: number; items: EditorColumnItem[]; page_size?: number; has_more?: boolean }
  }
  email_digest: EmailDigestSummary
}

export function useReviewerWorkbench(options?: { enabled?: boolean; pendingPreview?: number }) {
  return useQuery<ReviewerWorkbenchResponse>({
    queryKey: ['workbench', 'reviewer', options?.pendingPreview ?? 'all'] as const,
    queryFn: async () =>
      (await api.get<ReviewerWorkbenchResponse>('/review/workbench', {
        params: { pending_preview: options?.pendingPreview },
        inlineTransientErrors: true,
      })).data,
    refetchInterval: 30_000,
    enabled: options?.enabled ?? true,
  })
}

export function useEditorWorkbench(options?: { enabled?: boolean }) {
  return useQuery<EditorWorkbenchResponse>({
    queryKey: ['workbench', 'editor'] as const,
    queryFn: async () =>
      (await api.get<EditorWorkbenchResponse>('/editor/workbench', { inlineTransientErrors: true })).data,
    refetchInterval: 30_000,
    enabled: options?.enabled ?? true,
  })
}

/** 主编查看最近邮件摘要投递记录（排查"为什么没发到"）。默认不自动拉取。 */
export function useEditorEmailDigestRecords(opts: { enabled: boolean; status?: string }) {
  return useQuery<{ count: number; items: EmailDigestRecordRow[] }>({
    queryKey: ['workbench', 'editor', 'email-digest-records', opts.status ?? 'all'] as const,
    queryFn: async () => {
      const qs = opts.status ? `?status=${encodeURIComponent(opts.status)}&limit=50` : '?limit=50'
      return (await api.get<{ count: number; items: EmailDigestRecordRow[] }>(
        `/editor/workbench/email-digest/records${qs}`,
      )).data
    },
    enabled: opts.enabled,
  })
}

export function useRetryEmailDigestRecord() {
  const qc = useQueryClient()
  return useMutation<EmailDigestRecordRow, Error, { id: number }>({
    mutationFn: async ({ id }) =>
      (
        await api.post<EmailDigestRecordRow>(
          `/editor/workbench/email-digest/records/${id}/retry`,
        )
      ).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['workbench', 'editor', 'email-digest-records'] })
    },
  })
}

export interface BatchAssignCreated {
  submission_id: number
  reviewer_id: number
  assignment_id: number
  due_date: string
}

export interface BatchAssignSkipped {
  submission_id: number
  reviewer_id?: number
  reason: string
}

export function useBatchAssign() {
  const qc = useQueryClient()
  return useMutation<
    {
      created: BatchAssignCreated[]
      skipped: BatchAssignSkipped[]
      created_count: number
    },
    Error,
    {
      items: { submission_id: number; reviewer_ids: number[] }[]
      due_days: number
    }
  >({
    mutationFn: async (body) =>
      (await api.post('/editor/workbench/batch-assign', body)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['workbench'] })
      void qc.invalidateQueries({ queryKey: ['submissions'] })
      void qc.invalidateQueries({ queryKey: ['notifications'] })
    },
  })
}

export interface AutoAssignPlan {
  submission_id: number
  reviewer_id: number
  username?: string
  reason: string
  discipline_match: boolean
  active_assignments: number
  score: number
}

export interface AutoAssignResponse {
  created: BatchAssignCreated[]
  skipped: BatchAssignSkipped[]
  created_count: number
  plans: AutoAssignPlan[]
}

export function useAutoAssignReviews() {
  const qc = useQueryClient()
  return useMutation<
    AutoAssignResponse,
    Error,
    { submission_ids: number[]; reviewers_per_paper?: number; due_days?: number }
  >({
    mutationFn: async (body) =>
      (await api.post<AutoAssignResponse>('/editor/workbench/auto-assign', body)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['workbench'] })
      void qc.invalidateQueries({ queryKey: ['submissions'] })
      void qc.invalidateQueries({ queryKey: ['notifications'] })
    },
  })
}

export interface ConflictCandidate {
  reviewer_id: number
  username?: string
  exists: boolean
  is_submitter?: boolean
  name_matches_author?: boolean
  own_submission_count?: number
  warnings?: string[]
  warning: boolean
  default_selected?: boolean
}

export function useCheckConflicts() {
  return useMutation<
    { submission_id: number; candidates: ConflictCandidate[] },
    Error,
    { submission_id: number; reviewer_ids: number[] }
  >({
    mutationFn: async (body) =>
      (await api.post('/editor/workbench/conflicts', body)).data,
  })
}

export function useRemindReviewers() {
  const qc = useQueryClient()
  return useMutation<
    { reminded: { assignment_id: number; reviewer_id: number }[]; reminded_count: number },
    Error,
    { assignment_ids: number[] }
  >({
    mutationFn: async (body) =>
      (await api.post('/editor/workbench/remind', body)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['workbench'] })
      void qc.invalidateQueries({ queryKey: ['notifications'] })
    },
  })
}


export interface ReviewBoardItem {
  submission_id: number
  title: string
  type: string | null
  abstract: string
  track: string | null
  discipline: string | null
  subdiscipline: string | null
  submitted_at: string | null
  reviewer_count: number
  already_assigned: boolean
}

export interface ReviewBoardResponse {
  data: ReviewBoardItem[]
  can_apply: boolean
  total: number
}

export function useReviewBoard() {
  return useQuery<ReviewBoardResponse>({
    queryKey: ['review', 'board'],
    queryFn: async () => (await api.get<ReviewBoardResponse>('/review/board')).data,
    staleTime: 30_000,
  })
}

export function useExpressReviewInterest() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (submissionId: number) =>
      (await api.post(`/review/board/${submissionId}/interest`)).data,
    onSuccess: () => {
      toast.success('已记录互评意愿，内容整理组会在指派时看到')
      void qc.invalidateQueries({ queryKey: ['review', 'board'] })
    },
  })
}


// --- Release Gate / Manifest ---

export function useReleaseIssues(enabled = true) {
  return useQuery<{ items: ReleaseIssueSummary[] }>({
    queryKey: keys.admin.releaseIssues(),
    queryFn: async () =>
      (await api.get<{ items: ReleaseIssueSummary[] }>('/admin/releases/issues')).data,
    enabled,
    staleTime: 30_000,
  })
}

export function useReleaseManifests(volume: string, issue: string, enabled = true) {
  return useQuery<{ items: ReleaseManifest[] }>({
    queryKey: keys.admin.releaseManifests(volume, issue),
    queryFn: async () =>
      (
        await api.get<{ items: ReleaseManifest[] }>('/admin/releases/manifests', {
          params: { volume, issue },
        })
      ).data,
    enabled: enabled && Boolean(volume) && Boolean(issue),
    staleTime: 15_000,
  })
}

export function useCheckRelease() {
  const qc = useQueryClient()
  return useMutation<ReleaseManifest, unknown, { volume: string; issue: string }>({
    mutationFn: async ({ volume, issue }) =>
      (await api.post('/admin/releases/check', { volume, issue })).data,
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: keys.admin.releaseIssues() })
      void qc.invalidateQueries({
        queryKey: keys.admin.releaseManifests(vars.volume, vars.issue),
      })
    },
  })
}

export function usePublishRelease() {
  const qc = useQueryClient()
  return useMutation<
    ReleaseManifest,
    unknown,
    { volume: string; issue: string; manifestId: number; publishAt: string | null }
  >({
    mutationFn: async ({ volume, issue, manifestId, publishAt }) =>
      (
        await api.post('/admin/releases/publish', {
          volume,
          issue,
          manifest_id: manifestId,
          publish_at: publishAt,
        })
      ).data,
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ['catalog'] })
      void qc.invalidateQueries({ queryKey: keys.issuePlan() })
      void qc.invalidateQueries({ queryKey: keys.admin.releaseIssues() })
      void qc.invalidateQueries({
        queryKey: keys.admin.releaseManifests(vars.volume, vars.issue),
      })
    },
  })
}

export function useApproveRelease() {
  const qc = useQueryClient()
  return useMutation<
    ReleaseManifest,
    unknown,
    { volume: string; issue: string; manifestId: number; note?: string | null }
  >({
    mutationFn: async ({ manifestId, note }) =>
      (
        await api.post('/admin/releases/approve', {
          manifest_id: manifestId,
          note: note || null,
        })
      ).data,
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: keys.admin.releaseIssues() })
      void qc.invalidateQueries({
        queryKey: keys.admin.releaseManifests(vars.volume, vars.issue),
      })
    },
  })
}

export function useRollbackRelease() {
  const qc = useQueryClient()
  return useMutation<
    ReleaseManifest,
    unknown,
    { volume: string; issue: string; manifestId: number; reason: string }
  >({
    mutationFn: async ({ volume, issue, manifestId, reason }) =>
      (
        await api.post('/admin/releases/rollback', {
          volume,
          issue,
          manifest_id: manifestId,
          reason,
        })
      ).data,
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ['catalog'] })
      void qc.invalidateQueries({ queryKey: keys.issuePlan() })
      void qc.invalidateQueries({ queryKey: keys.admin.releaseIssues() })
      void qc.invalidateQueries({
        queryKey: keys.admin.releaseManifests(vars.volume, vars.issue),
      })
    },
  })
}

/** 全站共用一份 catalog facets 缓存：标签页、搜索框、首页快览、引导不再各发一次请求。 */
export function useCatalogFacets(options?: { enabled?: boolean; transient?: boolean; retry?: number }) {
  return useQuery<ResourceFacets>({
    queryKey: ['catalog', 'facets'],
    queryFn: async () =>
      (await api.get<ResourceFacets>('/catalog/facets', options?.transient ? { inlineTransientErrors: true } : undefined)).data,
    staleTime: 5 * 60_000,
    enabled: options?.enabled,
    ...(options?.retry !== undefined ? { retry: options.retry, retryDelay: 400 } : {}),
  })
}
