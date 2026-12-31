import { useState } from 'react'
import { useAuthStore } from '@/lib/auth'
import { submissionAttempt } from '@/lib/submission-attempt'
import { refreshGrowth } from '@/hooks/api/refresh-growth'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError, isCancel } from 'axios'
import { api, isTransientStatus } from '@/lib/api'
import { downloadBlob, extractError, translateBackendError } from '@/lib/utils'
import { trackProductEvent } from '@/lib/product-events'
import { toast } from 'sonner'
import type {
  AssignmentCreate,
  AssignmentListResponse,
  AssignmentResponse,
  AuthorWorkbenchResponse,
  DisciplineOption,
  EditorReportSearchResponse,
  MessageResponse,
  PublicExpertiseResponse,
  ResourceAnalytics,
  ReviewDraftResponse,
  ReviewMatrixResponse,
  ReviewReportResponse,
  ReviewSubmit,
  SubmissionBatchCreate,
  SubmissionBatchResponse,
  SubmissionCreate,
  SubmissionDecision,
  SubmissionListResponse,
  SubmissionOverview,
  SubmissionResponse,
  SubmissionTimelineResponse,
  SubmissionUpdate,
  SubmissionVersionDiff,
  SubmissionVersionListResponse,
  SubmissionVersionResponse,
} from '@/lib/types'
import { keys } from './query-keys'

// --- Submission ---
export interface SubmissionDraft {
  payload: Record<string, unknown>
  body: string
  updated_at: string
}

interface SubmissionDraftState {
  draft: SubmissionDraft | null
  days_left?: number | null
  expired?: boolean
  needs_renew?: boolean
}

export interface PublishedRevisionInput {
  title: string
  authors: string[]
  year: number
  venue?: string
  discipline: string
  subdiscipline?: string
  keywords: string[]
  tags: string[]
  abstract: string
  preview: string
  license?: string
  author_contributions?: string
  funding?: string
  coi_statement?: string
  data_availability?: string
  body_markdown: string
  change_note?: string
}

export interface PublishedRevisionResult {
  submission_id: number
  resource_id: number
  cost: number
  balance: number
  updated_at: string
}

// Refreshing lists and reviews must not refetch a draft being cleared after publication.
const submissionDraftKey = ['submission-draft'] as const

export function useSubmissionDraft(enabled = true) {
  return useQuery<SubmissionDraftState>({
    queryKey: submissionDraftKey,
    queryFn: async ({ signal }) =>
      (await api.get<SubmissionDraftState>('/submissions/draft', {
        signal,
        inlineTransientErrors: true,
      })).data,
    enabled,
  })
}

export function useSaveSubmissionDraft() {
  const qc = useQueryClient()
  return useMutation<
    SubmissionDraftState,
    Error,
    { payload: Record<string, unknown>; body: string }
  >({
    // 自动保存是后台增强，不弹全站诊断卡阻断写作；下次输入会自然重试。
    mutationFn: async (body) =>
      (await api.put<SubmissionDraftState>('/submissions/draft', body, {
        inlineTransientErrors: true,
      })).data,
    onSuccess: (data) => {
      qc.setQueryData(submissionDraftKey, data)
    },
  })
}

export function useRefreshSubmissionDraft() {
  const qc = useQueryClient()
  return useMutation<SubmissionDraftState, Error, void>({
    mutationFn: async () => (await api.post<SubmissionDraftState>('/submissions/draft/refresh')).data,
    onSuccess: (data) => qc.setQueryData(submissionDraftKey, data),
  })
}

export function useDeleteSubmissionDraft() {
  const qc = useQueryClient()
  return useMutation<MessageResponse, Error, void>({
    mutationFn: async () => {
      const { sessionVersion } = useAuthStore.getState()
      await qc.cancelQueries({ queryKey: submissionDraftKey })
      return (await api.delete<MessageResponse>('/submissions/draft', {
        _sessionVersion: sessionVersion,
        inlineTransientErrors: true,
      })).data
    },
    onError: error => {
      if (!isCancel(error) && isAxiosError(error) && isTransientStatus(error.response?.status)) {
        void qc.invalidateQueries({ queryKey: submissionDraftKey, refetchType: 'none' })
        toast.info('投稿已成功，云端草稿清理未确认，无需重复提交。')
      }
    },
    onSuccess: () => {
      qc.setQueryData(submissionDraftKey, { draft: null })
      void qc.invalidateQueries({ queryKey: ['me', 'profile'] })
    },
  })
}

export function useCreateSubmission() {
  const qc = useQueryClient()
  const [attempt] = useState(submissionAttempt)
  return useMutation<SubmissionResponse, Error, SubmissionCreate>({
    retry: false,
    mutationFn: async (body) => {
      const { user, sessionVersion } = useAuthStore.getState()
      if (!user) throw new Error('请先登录后再提交')
      const receipt = await attempt(user.id, body)
      const response = await api.post<SubmissionResponse>('/submissions', body, {
        _sessionVersion: sessionVersion,
        timeout: 120_000,
        handleErrorInForm: true,
        headers: { 'Idempotency-Key': receipt.key },
      })
      receipt.confirm()
      return response.data
    },
    onSuccess: (data, body) => {
      refreshGrowth(qc)
      trackProductEvent('submit_success', {
        path: '/write',
        detail: `${body.type}:${data.id}`,
      })
      void qc.invalidateQueries({ queryKey: ['submissions'] })
      void qc.invalidateQueries({ queryKey: ['author', 'workbench'] })
      void qc.invalidateQueries({ queryKey: ['me', 'profile'] })
    },
  })
}

export function useCreateSubmissionsBatch() {
  const qc = useQueryClient()
  return useMutation<SubmissionBatchResponse, Error, SubmissionBatchCreate>({
    mutationFn: async (body) =>
      (await api.post<SubmissionBatchResponse>('/submissions/batch', body)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['submissions'] })
      void qc.invalidateQueries({ queryKey: ['author', 'workbench'] })
      void qc.invalidateQueries({ queryKey: ['me', 'profile'] })
    },
  })
}

export function useMySubmissions(
  status?: string,
  page = 1,
  pageSize = 20,
  options?: { enabled?: boolean },
) {
  return useQuery<SubmissionListResponse>({
    queryKey: keys.submission.mine(status, page, pageSize),
    queryFn: async () =>
      (await api.get<SubmissionListResponse>('/submissions/me', {
        params: { status, page, page_size: pageSize },
      })).data,
    enabled: options?.enabled ?? true,
  })
}

export function useAuthorWorkbench() {
  return useQuery<AuthorWorkbenchResponse>({
    queryKey: ['author', 'workbench'] as const,
    queryFn: async () => (await api.get<AuthorWorkbenchResponse>('/submissions/me/workbench')).data,
  })
}

export function useSubmissionOverview() {
  return useQuery<SubmissionOverview>({
    queryKey: ['submissions', 'overview'] as const,
    queryFn: async () => (await api.get<SubmissionOverview>('/submissions/overview')).data,
  })
}

export function useAllSubmissions(status?: string, page = 1, pageSize = 20) {
  return useQuery<SubmissionListResponse>({
    queryKey: keys.submission.all(status, page, pageSize),
    queryFn: async () =>
      (await api.get<SubmissionListResponse>('/submissions', {
        params: { status, page, page_size: pageSize },
      })).data,
  })
}

export interface ReviewerCandidate {
  id: number
  username: string
  email: string
  /** 可解释匹配分；未传 submissionId 时为 0。 */
  score?: number
  active_assignments?: number
  completed_reviews?: number
  matched_keywords?: string[]
  match_reasons?: string[]
  /** P1-7：审稿人自填能力标签。 */
  reviewer_tags?: string[]
  /** 受控学科标签（Discipline.slug 数组），与稿件学科精确匹配。 */
  reviewer_disciplines?: string[]
  /** P1-8：是否已提交当前年度利益冲突声明。 */
  coi_declared?: boolean
  coi_year?: number
  /** 声明命中作者姓名/通讯邮箱时为 true；分派接口会 409。 */
  conflict?: boolean
  conflict_reasons?: string[]
}

export interface CoiDeclaration {
  year: number
  declared: boolean
  conflicts: string[]
  notes?: string | null
  declared_at?: string | null
  updated_at?: string | null
}

export interface CoiDeclarationInput {
  conflicts: string[]
  notes?: string | null
}

export function useMyCoiDeclaration() {
  return useQuery<CoiDeclaration>({
    queryKey: ['review', 'coi', 'me'] as const,
    queryFn: async () => (await api.get<CoiDeclaration>('/review/conflicts/me')).data,
  })
}

export function useSaveMyCoiDeclaration() {
  const queryClient = useQueryClient()
  return useMutation<CoiDeclaration, Error, CoiDeclarationInput>({
    mutationFn: async (input) =>
      (await api.put<CoiDeclaration>('/review/conflicts/me', input)).data,
    onSuccess: (data) => {
      queryClient.setQueryData(['review', 'coi', 'me'], data)
      queryClient.invalidateQueries({ queryKey: ['submissions', 'reviewer-candidates'] })
      toast.success(`${data.year} 年度利益冲突声明已保存`)
    },
    onError: (error) => toast.error(extractError(error, '声明保存失败')),
  })
}

export function useReviewerCandidates(
  limit = 200,
  submissionId?: number,
  discipline?: string,
) {
  return useQuery<ReviewerCandidate[]>({
    queryKey: ['submissions', 'reviewer-candidates', limit, submissionId, discipline] as const,
    queryFn: async () =>
      (
        await api.get<{ data: ReviewerCandidate[] }>('/submissions/reviewer-candidates', {
          params: {
            limit,
            ...(submissionId ? { submission_id: submissionId } : {}),
            ...(discipline ? { discipline } : {}),
          },
        })
      ).data.data,
    staleTime: 60_000,
  })
}

/** 学科词表（公开）：审稿人自选学科标签 / 指派筛选用。 */
export function useDisciplines() {
  return useQuery<DisciplineOption[]>({
    queryKey: ['catalog', 'disciplines'] as const,
    queryFn: async () => (await api.get<DisciplineOption[]>('/catalog/disciplines')).data,
    staleTime: 5 * 60_000,
  })
}

/** 审稿团队匿名专长画像（公开，无身份信息）：投稿页展示。 */
export function usePublicExpertise() {
  return useQuery<PublicExpertiseResponse>({
    queryKey: ['review', 'public-expertise'] as const,
    queryFn: async () =>
      (await api.get<PublicExpertiseResponse>('/review/public-expertise')).data,
    staleTime: 5 * 60_000,
  })
}

export interface ReviewerWorkload {
  reviewer_id: number
  username: string
  active_count: number
  completed_count: number
  overdue_count: number
  total_count: number
}

export function useReviewerWorkload() {
  return useQuery<ReviewerWorkload[]>({
    queryKey: ['editor', 'reviewer-workload'] as const,
    queryFn: async () =>
      (
        await api.get<{ items: ReviewerWorkload[] }>('/editor/workbench/reviewers')
      ).data.items,
    staleTime: 60_000,
  })
}

export interface CalibrationReviewerRow {
  reviewer_id: number
  username: string
  completed_reviews: number
  avg_score: number | null
  avg_deviation: number | null
  avg_abs_deviation: number | null
  accept_rate: number | null
  flags: string[]
}

export interface CalibrationResponse {
  year: number
  quarter: number
  period_start: string
  period_end: string
  submission_count: number
  reviewers: CalibrationReviewerRow[]
  generated_at: string
}

export function useReviewerCalibration(year?: number, quarter?: number) {
  return useQuery<CalibrationResponse>({
    queryKey: ['review', 'calibration', year ?? 'current', quarter ?? 'current'] as const,
    queryFn: async () =>
      (
        await api.get<CalibrationResponse>('/review/calibration', {
          params: { ...(year ? { year } : {}), ...(quarter ? { quarter } : {}) },
        })
      ).data,
  })
}



export interface CalibrationSampleScore {
  label: string
  score: number
  recommendation: string
}

export interface CalibrationSample {
  id: number
  year: number
  quarter: number
  submission_id: number
  title: string
  abstract: string
  discipline: string
  reviewer_scores: CalibrationSampleScore[]
  consensus_score: number | null
  score_spread: number | null
  review_count: number
  created_at: string
}

export interface CalibrationSampleListResponse {
  year: number
  quarter: number
  period_start: string
  period_end: string
  samples: CalibrationSample[]
}

export function useCalibrationSamples(year?: number, quarter?: number) {
  return useQuery<CalibrationSampleListResponse>({
    queryKey: ['review', 'calibration-samples', year ?? 'current', quarter ?? 'current'] as const,
    queryFn: async () =>
      (
        await api.get<CalibrationSampleListResponse>('/review/calibration/samples', {
          params: { ...(year ? { year } : {}), ...(quarter ? { quarter } : {}) },
        })
      ).data,
  })
}

export function useCreateCalibrationSamples() {
  const qc = useQueryClient()
  return useMutation<CalibrationSampleListResponse, Error, { year: number; quarter: number }>({
    mutationFn: async ({ year, quarter }) =>
      (await api.post<CalibrationSampleListResponse>('/review/calibration/samples', { year, quarter })).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['review', 'calibration-samples'] })
    },
  })
}

export interface TriageDecisionInput {
  id: number
  decision: 'send_to_review' | 'return_for_revision' | 'desk_reject' | 'request_materials'
  note?: string
}

export function useTriageQueue(page = 1, pageSize = 20, options?: { enabled?: boolean }) {
  return useQuery<SubmissionListResponse>({
    queryKey: ['submissions', 'triage', page, pageSize] as const,
    queryFn: async () =>
      (await api.get<SubmissionListResponse>('/submissions/triage', {
        params: { page, page_size: pageSize },
      })).data,
    enabled: options?.enabled ?? true,
  })
}

export function useTriageSubmission() {
  const queryClient = useQueryClient()
  return useMutation<SubmissionResponse, Error, TriageDecisionInput>({
    mutationFn: async ({ id, decision, note }) =>
      (
        await api.post<SubmissionResponse>(`/submissions/${id}/triage`, {
          decision,
          note: note ?? '',
        })
      ).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['submissions'] })
    },
    onError: (error) => toast.error(extractError(error, '初筛失败')),
  })
}

export function usePendingSubmissions(
  page = 1,
  pageSize = 20,
  options?: { enabled?: boolean },
) {
  return useQuery<SubmissionListResponse>({
    queryKey: keys.submission.pending(page, pageSize),
    queryFn: async () =>
      (await api.get<SubmissionListResponse>('/submissions/pending', {
        params: { page, page_size: pageSize },
      })).data,
    // 待审队列是编辑接口（require_editor）：不校权就发请求，普通用户
    // 只会拿到 403 噪音，控制台和日志都不干净。
    enabled: options?.enabled ?? true,
  })
}

export function useDeleteSubmission() {
  const qc = useQueryClient()
  return useMutation<MessageResponse, Error, number>({
    mutationFn: async (id) => (await api.delete<MessageResponse>(`/submissions/${id}`)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['submissions'] })
      void qc.invalidateQueries({ queryKey: ['author', 'workbench'] })
      void qc.invalidateQueries({ queryKey: ['me', 'profile'] })
    },
  })
}

export function useSubmission(id: number) {
  return useQuery<SubmissionResponse>({
    queryKey: keys.submission.detail(id),
    queryFn: async () =>
      (await api.get<SubmissionResponse>(`/submissions/${id}`)).data,
    enabled: id > 0,
  })
}

// 编辑分配审稿人（单选旧端点，保留兼容）
export function useAssignReviewer() {
  const qc = useQueryClient()
  return useMutation<AssignmentResponse, Error, { id: number; body: AssignmentCreate }>({
    mutationFn: async ({ id, body }) =>
      (await api.post<AssignmentResponse>(`/submissions/${id}/assignments`, body)).data,
    onSuccess: (_, { id }) => {
      void qc.invalidateQueries({ queryKey: keys.submission.assignments(id) })
      void qc.invalidateQueries({ queryKey: ['submissions', id, 'matrix'] })
      void qc.invalidateQueries({ queryKey: ['submissions'] })
    },
  })
}

// 编辑批量指派审稿人（多选最多 5 人，slot 由后端动态顺延）
export function useAssignReviewersBulk() {
  const qc = useQueryClient()
  return useMutation<
    { assigned: number; submission_id: number },
    Error,
    {
      id: number
      body: {
        reviewer_ids: number[]
        due_days?: number
        is_external?: boolean
        external_affiliation?: string
      }
    }
  >({
    mutationFn: async ({ id, body }) =>
      (await api.post<{ assigned: number; submission_id: number }>(
        `/review/submissions/${id}/assign`,
        body,
      )).data,
    onSuccess: (_, { id }) => {
      void qc.invalidateQueries({ queryKey: keys.submission.assignments(id) })
      void qc.invalidateQueries({ queryKey: ['submissions', id, 'matrix'] })
      void qc.invalidateQueries({ queryKey: ['submissions'] })
    },
  })
}

export function useReviewMatrix(id: number) {
  return useQuery({
    queryKey: ['submissions', id, 'matrix'],
    queryFn: async () =>
      (await api.get<ReviewMatrixResponse>(`/review/submissions/${id}/matrix`)).data,
    enabled: id > 0,
  })
}

export function useAssignAdjudicator() {
  const qc = useQueryClient()
  return useMutation<
    { submission_id: number; assignment_id: number; reviewer_id: number },
    Error,
    { id: number; reviewer_id: number; due_days?: number; reason?: string }
  >({
    mutationFn: async ({ id, ...body }) =>
      (await api.post(`/review/submissions/${id}/adjudicate`, body)).data,
    onSuccess: (_d, v) => {
      void qc.invalidateQueries({ queryKey: ['submissions', v.id, 'matrix'] })
      void qc.invalidateQueries({ queryKey: ['submissions', v.id, 'assignments'] })
      void qc.invalidateQueries({ queryKey: ['review', 'my-assignments'] })
    },
  })
}

export function useSubmissionAssignments(id: number) {
  return useQuery<AssignmentListResponse>({
    queryKey: keys.submission.assignments(id),
    queryFn: async () =>
      (await api.get<AssignmentListResponse>(`/submissions/${id}/assignments`)).data,
    enabled: id > 0,
  })
}

export function useCancelAssignment() {
  const qc = useQueryClient()
  return useMutation<MessageResponse, Error, { submissionId: number; assignmentId: number }>({
    mutationFn: async ({ submissionId, assignmentId }) =>
      (await api.delete<MessageResponse>(
        `/submissions/${submissionId}/assignments/${assignmentId}`,
      )).data,
    onSuccess: (_, { submissionId }) => {
      void qc.invalidateQueries({ queryKey: keys.submission.assignments(submissionId) })
      // 主编工作台的「在审」栏也必须立刻刷新，否则取消后仍挂着旧审稿人。
      void qc.invalidateQueries({ queryKey: ['workbench'] })
    },
  })
}

// 免评审录用：desk accept 的前置声明，理由必填（≥10 字）
export function useWaiveReview() {
  const qc = useQueryClient()
  return useMutation<SubmissionResponse, Error, { id: number; reason: string }>({
    mutationFn: async ({ id, reason }) =>
      (await api.post<SubmissionResponse>(`/submissions/${id}/waive-review`, { reason })).data,
    onSuccess: (data, { id }) => {
      qc.setQueryData(keys.submission.detail(id), data)
      void qc.invalidateQueries({ queryKey: ['workbench'] })
      void qc.invalidateQueries({ queryKey: ['submissions'] })
    },
  })
}

// 编辑 4-元决定
export function useEditorDecision() {
  const qc = useQueryClient()
  return useMutation<SubmissionResponse, Error, { id: number; body: SubmissionDecision }>({
    mutationFn: async ({ id, body }) =>
      (await api.patch<SubmissionResponse>(`/submissions/${id}/decision`, body)).data,
    onSuccess: (_, { id }) => {
      qc.setQueryData(keys.submission.detail(id), _)
      void qc.invalidateQueries({ queryKey: ['submissions'] })
    },
  })
}

// 作者重投（note 可选：给编辑的修改说明，随新版本存档）
export function useResubmitSubmission() {
  const qc = useQueryClient()
  return useMutation<SubmissionResponse, Error, { id: number; note?: string; file?: File }>({
    mutationFn: async ({ id, note, file }) => {
      if (file) {
        const form = new FormData()
        form.append('file', file)
        if (note) form.append('note', note)
        return (await api.post<SubmissionResponse>(`/submissions/${id}/resubmit-with-file`, form, manuscriptUploadOptions)).data
      }
      return (await api.post<SubmissionResponse>(`/submissions/${id}/resubmit`, note ? { note } : {}, { handleErrorInForm: true })).data
    },
    onSuccess: (data, { id }) => {
      qc.setQueryData(keys.submission.detail(id), data)
      void qc.invalidateQueries({ queryKey: ['submissions'] })
      void qc.invalidateQueries({ queryKey: ['author', 'workbench'] })
      void qc.invalidateQueries({ queryKey: ['me', 'profile'] })
      // 后端把重投快照成新版本，版本历史必须跟着失效，否则详情弹窗
      // 里的「版本历史」永远停在重投前。
      void qc.invalidateQueries({ queryKey: keys.submission.versions(id) })
    },
  })
}

// 作者修改稿件内容（pending / major_revision / minor_revision 状态限定）
export function useUpdateSubmission() {
  const qc = useQueryClient()
  return useMutation<SubmissionResponse, Error, { id: number; body: SubmissionUpdate }>({
    mutationFn: async ({ id, body }) =>
      (await api.patch<SubmissionResponse>(`/submissions/${id}`, body)).data,
    onSuccess: (data, { id }) => {
      qc.setQueryData(keys.submission.detail(id), data)
      void qc.invalidateQueries({ queryKey: ['submissions'] })
      void qc.invalidateQueries({ queryKey: ['author', 'workbench'] })
    },
  })
}

// 已发表作品修订：一次保存扣一次积分，成功后公开页与用户主页一起失效。
export function useRevisePublishedSubmission() {
  const qc = useQueryClient()
  return useMutation<
    PublishedRevisionResult,
    Error,
    { id: number; body: PublishedRevisionInput }
  >({
    mutationFn: async ({ id, body }) =>
      (
        await api.put<PublishedRevisionResult>(
          `/submissions/${id}/published-revision`,
          body,
          { handleErrorInForm: true },
        )
      ).data,
    onSuccess: (_data, { id }) => {
      void qc.invalidateQueries({ queryKey: keys.submission.detail(id) })
      void qc.invalidateQueries({ queryKey: ['submissions'] })
      void qc.invalidateQueries({ queryKey: ['author', 'workbench'] })
      void qc.invalidateQueries({ queryKey: ['catalog'] })
      void qc.invalidateQueries({ queryKey: ['public-profile'] })
      void qc.invalidateQueries({ queryKey: ['me', 'profile'] })
      void qc.invalidateQueries({ queryKey: ['gamification', 'wallet'] })
    },
  })
}

// 编辑设置 / 清除双盲匿名稿外链（传 null 清除，仅编辑可写）
export function useSetAnonymizedFile() {
  const qc = useQueryClient()
  return useMutation<SubmissionResponse, Error, { id: number; url: string | null }>({
    mutationFn: async ({ id, url }) =>
      (
        await api.put<SubmissionResponse>(`/submissions/${id}/anonymized-file`, {
          anonymized_file_url: url,
        })
      ).data,
    onSuccess: (data, { id }) => {
      qc.setQueryData(keys.submission.detail(id), data)
      void qc.invalidateQueries({ queryKey: ['submissions'] })
    },
  })
}

// 稿件版本历史（作者 + 编辑可见）
export function useSubmissionVersions(id: number, enabled = true) {
  return useQuery<SubmissionVersionResponse[]>({
    queryKey: keys.submission.versions(id),
    queryFn: async () =>
      (
        await api.get<SubmissionVersionListResponse>(
          `/submissions/${id}/versions`,
        )
      ).data.data,
    enabled: enabled && id > 0,
  })
}

// 作者本人单篇阅读趋势（聚合，不含访客身份）
export function useResourceAnalytics(resourceId: number, enabled = true) {
  return useQuery<ResourceAnalytics>({
    queryKey: ['me', 'resources', resourceId, 'analytics'],
    queryFn: async () =>
      (await api.get<ResourceAnalytics>(`/me/resources/${resourceId}/analytics`)).data,
    enabled: enabled && resourceId > 0,
  })
}

// 指定版本与上一版的正文/题录 diff
export function useSubmissionVersionDiff(id: number, version: number, enabled = true) {
  return useQuery<SubmissionVersionDiff>({
    queryKey: ['submissions', 'version-diff', id, version],
    queryFn: async () =>
      (
        await api.get<SubmissionVersionDiff>(
          `/submissions/${id}/versions/${version}/diff`,
        )
      ).data,
    enabled: enabled && id > 0 && version > 0,
  })
}

export function useSaveReworkResponse() {
  const qc = useQueryClient()
  return useMutation<
    SubmissionResponse,
    Error,
    { id: number; items: Array<{ requirement_id: string; status: string; note: string }> }
  >({
    mutationFn: async ({ id, items }) =>
      (await api.put<SubmissionResponse>(`/submissions/${id}/rework-response`, { items })).data,
    onSuccess: (data, { id }) => {
      qc.setQueryData(keys.submission.detail(id), data)
      void qc.invalidateQueries({ queryKey: ['submissions'] })
    },
  })
}

export function useWithdrawSubmission() {
  const qc = useQueryClient()
  return useMutation<SubmissionResponse, Error, { id: number; reason: string }>({
    mutationFn: async ({ id, reason }) =>
      (await api.post<SubmissionResponse>(`/submissions/${id}/withdraw`, { reason })).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['submissions'] })
      void qc.invalidateQueries({ queryKey: ['author', 'workbench'] })
      void qc.invalidateQueries({ queryKey: ['me', 'profile'] })
      void qc.invalidateQueries({ queryKey: ['notifications'] })
    },
  })
}

// 在线正文（2.0）：读取/保存在线 Markdown 正文（作者可编辑状态 / 编辑部）
export function useSubmissionMarkdown(id: number, enabled: boolean) {
  return useQuery<{ content: string }>({
    queryKey: ['submissions', 'markdown', id],
    queryFn: async () =>
      (await api.get<{ content: string }>(`/submissions/${id}/markdown`)).data,
    enabled: enabled && id > 0,
  })
}

export function useSaveSubmissionMarkdown() {
  const qc = useQueryClient()
  return useMutation<SubmissionResponse, Error, { id: number; content: string }>({
    mutationFn: async ({ id, content }) =>
      (
        await api.put<SubmissionResponse>(`/submissions/${id}/markdown`, { content })
      ).data,
    onSuccess: (data, { id }) => {
      qc.setQueryData(keys.submission.detail(id), data)
      void qc.invalidateQueries({ queryKey: ['submissions'] })
      void qc.invalidateQueries({ queryKey: ['submissions', 'markdown', id] })
    },
  })
}

// 作者上传稿件文件
const manuscriptUploadOptions = {
  headers: { 'Content-Type': 'multipart/form-data' },
  timeout: 120_000,
  handleErrorInForm: true,
}

export function useUploadSubmissionFile() {
  const qc = useQueryClient()
  return useMutation<SubmissionResponse, Error, { id: number; file: File; version?: number }>({
    mutationFn: async ({ id, file, version }) => {
      const form = new FormData()
      form.append('file', file)
      if (version !== undefined) {
        return (await api.put<SubmissionResponse>(`/submissions/${id}/versions/${version}/file`, form, manuscriptUploadOptions)).data
      }
      return (await api.post<SubmissionResponse>(`/submissions/${id}/files`, form, manuscriptUploadOptions)).data
    },
    onSuccess: (data, { id, version }) => {
      qc.setQueryData(keys.submission.detail(id), data)
      void qc.invalidateQueries({ queryKey: ['submissions'] })
      if (version !== undefined) void qc.invalidateQueries({ queryKey: keys.submission.versions(id) })
    },
  })
}

export interface ConvertSubmissionPreviewResult {
  markdown: string
  warnings: string[]
  actual_format: string
  extension_mismatch: boolean
  needs_docx: boolean
  reason: string | null
}

// 提交前识别 Word/PDF：选文件当下就返回 Markdown，填进编辑器。
export function useConvertSubmissionPreview() {
  return useMutation<ConvertSubmissionPreviewResult, Error, File>({
    mutationFn: async (file) => {
      const form = new FormData()
      form.append('file', file)
      const { data } = await api.post<ConvertSubmissionPreviewResult>(
        '/submissions/convert-preview',
        form,
        {
          headers: { 'Content-Type': 'multipart/form-data' },
          // 大 PDF/Word 的正文转换走 CPU 队列，10 秒全局超时会在正常转换中途
          // 把请求掐断，用户看到的就是“文件太大，上传不了”。与后端 120 秒
          // 转换租约对齐，留出排队余量。
          timeout: 180_000,
        },
      )
      return data
    },
  })
}

// 原件预览：后端把原件按页渲染成 PNG，前端逐页加载，不再引入 pdf.js。
export async function previewUploadedSource(file: File): Promise<Blob> {
  const form = new FormData()
  form.append('file', file)
  const { data } = await api.post<Blob>('/submissions/source-preview', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    responseType: 'blob',
    timeout: 180_000,
  })
  return data
}

// 原件预览（分页 PNG）：后端落一份 PDF 并返回 token/页数，图片按页取。
export async function previewUploadedSourcePages(
  file: File,
): Promise<{ token: string; pages: number }> {
  const form = new FormData()
  form.append('file', file)
  const { data } = await api.post<{ token: string; pages: number }>(
    '/submissions/source-preview/pages',
    form,
    {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 180_000,
    },
  )
  return data
}

// 下载稿件文件（作者/编辑/被指派审稿人）。用 blob + programmatic <a>
// 而不是裸 <a href>：请求必须带 Authorization 头，纯链接带不上。
/** 提前换好的短时直链：移动端用原生 <a> 同步跳转，避免 WebView
 *  拦截“await 完再 location.assign”的异步导航。 */
export function useSubmissionDownloadTicket(
  id: number,
  format: 'docx' | 'pdf',
  enabled = true,
) {
  return useQuery<string>({
    queryKey: ['submission', id, 'download-ticket', format],
    queryFn: async () => {
      const { data } = await api.post<{ url: string }>(
        `/submissions/${id}/download-ticket`,
        null,
        { params: { format, inline: true } },
      )
      return data.url
    },
    enabled: enabled && id > 0,
    staleTime: 4 * 60_000,
    gcTime: 10 * 60_000,
    refetchInterval: 6 * 60_000,
    refetchOnWindowFocus: false,
  })
}

/** 下载请求用的是 blob，错误体也是 Blob；先读回 JSON，才能显示“Word 还在”这类可执行提示。 */
async function downloadErrorMessage(err: unknown, fallback: string): Promise<string> {
  const data = (err as { response?: { data?: unknown } } | null)?.response?.data
  if (typeof Blob !== 'undefined' && data instanceof Blob) {
    try {
      const payload = JSON.parse(await data.text()) as {
        detail?: string | { message?: string }
      }
      if (typeof payload.detail === 'string') return translateBackendError(payload.detail)
      if (payload.detail && typeof payload.detail.message === 'string') {
        return payload.detail.message
      }
    } catch {
      /* 不是 JSON 就退回通用错误 */
    }
  }
  return extractError(err, fallback)
}

export async function downloadSubmissionFile(
  id: number,
  format: 'docx' | 'pdf' | 'original' = 'docx',
): Promise<void> {
  const labels: Record<typeof format, string> = {
    docx: '规范 Word',
    pdf: '排版 PDF',
    original: '上传原件',
  }
  const toastId = `submission-download-${id}-${format}`
  toast.loading(`正在准备${labels[format]}…`, { id: toastId })
  const isMobile = /Android|iPhone|iPad|iPod|HarmonyOS|Mobile/i.test(
    navigator.userAgent,
  )
  try {
    // 移动端（含微信内置浏览器）不靠 XHR + blob：系统下载器拿不到
    // Authorization 头，blob URL 也常被 WebView 拦截。改为换取 10 分钟
    // 有效的签名直链，交给系统浏览器/阅读器直接打开或保存。
    if (isMobile) {
      const { data } = await api.post<{ url: string }>(
        `/submissions/${id}/download-ticket`,
        null,
        { params: { format, inline: true } },
      )
      // 用带 download 的临时链接触发保存，而不是 location.assign：
      // 后者会把 PDF 当页面打开，手机浏览器不落盘；异步等待后
      // location 跳转也容易被部分浏览器拦掉。
      const a = document.createElement('a')
      a.href = new URL(data.url, window.location.origin).toString()
      a.download = ''
      a.rel = 'noopener'
      document.body.appendChild(a)
      a.click()
      a.remove()
      toast.success(`${labels[format]}已开始下载`, { id: toastId })
      return
    }
    const { data, headers } = await api.get<Blob>(`/submissions/${id}/files`, {
      params: { format },
      responseType: 'blob',
      timeout: 180_000,
    })
    downloadBlob(
      data,
      (headers['content-disposition'] as string | undefined) ?? '',
      format === 'original' ? `submission-${id}` : `submission-${id}.${format}`,
    )
    toast.success(`${labels[format]}已开始下载`, { id: toastId })
  } catch (err) {
    // 移动端失败时过去是静默 unhandled rejection，用户只看到“点了没反应”。
    toast.error(await downloadErrorMessage(err, '下载失败，请检查网络后重试'), { id: toastId })
  }
}


/** 下载某一历史版本的原件（v1 = 初次提交，之后为重投版本）。 */
export async function downloadSubmissionVersion(
  id: number,
  version: number,
): Promise<void> {
  try {
    const { data, headers } = await api.get<Blob>(
      `/submissions/${id}/versions/${version}/file`,
      { responseType: 'blob', timeout: 120_000 },
    )
    downloadBlob(
      data,
      (headers['content-disposition'] as string | undefined) ?? '',
      `submission-${id}-v${version}`,
    )
  } catch (err) {
    toast.error(await downloadErrorMessage(err, '版本下载失败，请检查网络后重试'))
  }
}

// 审稿报告列表（作者只看 comments_to_author + 审稿人署名选择）
export function useSubmissionReports(id: number) {
  return useQuery<ReviewReportResponse[]>({
    queryKey: keys.submission.reports(id),
    queryFn: async () =>
      (await api.get<ReviewReportResponse[]>(`/submissions/${id}/reports`)).data,
    enabled: id > 0,
  })
}

// 审稿意见草稿（服务端持久化，跨设备可续写）
export function useReviewDraft(assignmentId: number) {
  return useQuery<ReviewDraftResponse>({
    queryKey: ['review', 'draft', assignmentId],
    queryFn: async () =>
      (await api.get<ReviewDraftResponse>(`/review/assignments/${assignmentId}/draft`)).data,
    enabled: assignmentId > 0,
  })
}

export function useSaveReviewDraft() {
  const qc = useQueryClient()
  return useMutation<ReviewDraftResponse, Error, { id: number; payload: Record<string, unknown> }>({
    mutationFn: async ({ id, payload }) =>
      (await api.put<ReviewDraftResponse>(`/review/assignments/${id}/draft`, { payload })).data,
    onSuccess: (_, { id }) => {
      void qc.invalidateQueries({ queryKey: ['review', 'draft', id] })
    },
  })
}

export function useDeleteReviewDraft() {
  const qc = useQueryClient()
  return useMutation<MessageResponse, Error, number>({
    mutationFn: async (id) =>
      (await api.delete<MessageResponse>(`/review/assignments/${id}/draft`)).data,
    onSuccess: (_, id) => {
      void qc.invalidateQueries({ queryKey: ['review', 'draft', id] })
    },
  })
}

// 论文全流程时间线（编辑/作者）
export function useSubmissionTimeline(id: number, enabled = true) {
  return useQuery<SubmissionTimelineResponse>({
    queryKey: ['submission', 'timeline', id],
    queryFn: async () =>
      (await api.get<SubmissionTimelineResponse>(`/submissions/${id}/timeline`)).data,
    enabled: id > 0 && enabled,
  })
}

// 作者逐条回复审稿人
export function useSaveAuthorResponse() {
  const qc = useQueryClient()
  return useMutation<SubmissionResponse, Error, { id: number; response: string }>({
    mutationFn: async ({ id, response }) =>
      (await api.put<SubmissionResponse>(`/submissions/${id}/response`, { response })).data,
    onSuccess: (data, { id }) => {
      qc.setQueryData(keys.submission.detail(id), data)
      void qc.invalidateQueries({ queryKey: ['submissions'] })
    },
  })
}

// 主编检索所有已完成审稿意见
export function useEditorReportSearch(q: string) {
  return useQuery<EditorReportSearchResponse>({
    queryKey: ['editor', 'workbench', 'reports', q],
    queryFn: async () =>
      (await api.get<EditorReportSearchResponse>('/editor/workbench/reports', {
        params: { q, limit: 80 },
      })).data,
    enabled: true,
  })
}

// --- Reviewer side ---
export function useMyReviewAssignments(
  status?: string,
  page = 1,
  pageSize = 20,
  overdue = false,
  options: { enabled?: boolean } = {},
) {
  return useQuery<AssignmentListResponse>({
    queryKey: keys.review.myAssignments(status, page, pageSize, overdue),
    queryFn: async () =>
      (await api.get<AssignmentListResponse>('/review/assignments/me', {
        params: { status, page, page_size: pageSize, overdue: overdue || undefined },
      })).data,
    enabled: options.enabled ?? true,
  })
}

export function useReviewAssignment(id: number) {
  return useQuery<AssignmentResponse>({
    queryKey: keys.review.assignment(id),
    queryFn: async () =>
      (await api.get<AssignmentResponse>(`/review/assignments/${id}`)).data,
    enabled: id > 0,
  })
}

// 审稿人查看分配稿件的完整内容（abstract / file_path / keywords / jel_codes 等）
// 单盲剥离仅作用于作者侧的 review reports，审稿人需要看完整稿件
export function useReviewSubmissionDetail(assignmentId: number) {
  return useQuery<SubmissionResponse>({
    queryKey: keys.review.submission(assignmentId),
    queryFn: async () =>
      (await api.get<SubmissionResponse>(
        `/review/assignments/${assignmentId}/submission`,
        // 审稿稿件的 Markdown 正文可能超过 3MB，默认 10s 超时会误报
        // “加载稿件失败”；该端点单独放宽到 30s。
        { timeout: 30_000 },
      )).data,
    enabled: assignmentId > 0,
  })
}

export function useAcceptAssignment() {
  const qc = useQueryClient()
  return useMutation<AssignmentResponse, Error, number>({
    mutationFn: async (id) =>
      (await api.post<AssignmentResponse>(`/review/assignments/${id}/accept`)).data,
    onSuccess: (data, id) => {
      qc.setQueryData(keys.review.assignment(id), data)
      void qc.invalidateQueries({ queryKey: ['review', 'my-assignments'] })
    },
  })
}

export function useDeclineAssignment() {
  const qc = useQueryClient()
  return useMutation<AssignmentResponse, Error, number>({
    mutationFn: async (id) =>
      (await api.post<AssignmentResponse>(`/review/assignments/${id}/decline`)).data,
    onSuccess: (data, id) => {
      qc.setQueryData(keys.review.assignment(id), data)
      void qc.invalidateQueries({ queryKey: ['review', 'my-assignments'] })
    },
  })
}

export function useUploadReviewAttachment() {
  const qc = useQueryClient()
  return useMutation<ReviewReportResponse, Error, { reportId: number; file: File }>({
    mutationFn: async ({ reportId, file }) => {
      const form = new FormData()
      form.append('file', file)
      return (
        await api.post<ReviewReportResponse>(
          `/review/reports/${reportId}/attachments`,
          form,
          { timeout: 120_000 },
        )
      ).data
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['submission', 'reports'] })
    },
  })
}

export function useSubmitReview() {
  const qc = useQueryClient()
  return useMutation<ReviewReportResponse, Error, { id: number; body: ReviewSubmit }>({
    mutationFn: async ({ id, body }) =>
      (await api.post<ReviewReportResponse>(`/review/assignments/${id}/submit`, body)).data,
    onSuccess: (_, { id }) => {
      refreshGrowth(qc)
      void qc.invalidateQueries({ queryKey: keys.review.assignment(id) })
      void qc.invalidateQueries({ queryKey: ['review', 'my-assignments'] })
    },
  })
}
