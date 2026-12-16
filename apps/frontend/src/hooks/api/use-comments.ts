import { refreshGrowth } from '@/hooks/api/refresh-growth'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { PaginationMeta } from '@/lib/types'

export type CommentKind = 'note' | 'question' | 'supplement' | 'challenge'

export interface CommentItem {
  primary_badge?: import('@/lib/types').DisplayMedal | null
  xp_awarded?: number
  id: number
  resource_id: number
  user_id: number
  author_name: string
  author_avatar_url?: string | null
  // 官方认证蓝标（编辑部/管理员默认有）
  author_verified?: boolean
  body: string
  kind: CommentKind
  // 回复的目标（一层楼）：顶层评论为 null
  parent_id?: number | null
  author_response?: string | null
  author_responded_at?: string | null
  can_respond: boolean
  pinned?: boolean
  created_at: string
}

export interface CommentListResponse {
  data: CommentItem[]
  meta: PaginationMeta
}

// --- 后台审核（editor 及以上） ---
export type CommentModerationStatus = 'pending' | 'published' | 'rejected'

export interface AdminCommentRow {
  id: number
  resource_id: number
  resource_title: string | null
  user_id: number
  author_name: string
  body: string
  status: CommentModerationStatus
  moderation_note: string | null
  moderated_by: number | null
  moderated_by_name: string | null
  moderated_at: string | null
  created_at: string
}

export interface AdminCommentListResponse {
  data: AdminCommentRow[]
  meta: PaginationMeta
}

export interface AdminCommentStatusCounts {
  pending: number
  published: number
  rejected: number
}

const keys = {
  list: (resourceId: number, page: number) =>
    ['comments', 'list', resourceId, page] as const,
  adminList: (status: CommentModerationStatus | 'all', page: number) =>
    ['admin', 'comments', status, page] as const,
  adminCounts: () => ['admin', 'comments', 'counts'] as const,
}

export function useComments(resourceId: number, page = 1) {
  return useQuery({
    queryKey: keys.list(resourceId, page),
    queryFn: async () =>
      (
        await api.get<CommentListResponse>('/comments', {
          params: { resource_id: resourceId, page, page_size: 20 },
        })
      ).data,
    staleTime: 30_000,
  })
}

export function useCreateComment(resourceId: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({
      body,
      kind,
      parent_id,
    }: {
      body: string
      kind: CommentKind
      parent_id?: number
    }) =>
      (
        await api.post<CommentItem>('/comments', {
          resource_id: resourceId,
          body,
          kind,
          parent_id: parent_id ?? null,
        })
      ).data,
    onSuccess: () => {
      refreshGrowth(qc)
      void qc.invalidateQueries({ queryKey: ['comments', 'list', resourceId] })
    },
  })
}

export function useRespondComment(resourceId: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ commentId, body }: { commentId: number; body: string }) =>
      (await api.post<CommentItem>(`/comments/${commentId}/response`, { body })).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['comments', 'list', resourceId] })
      void qc.invalidateQueries({ queryKey: ['author', 'workbench'] })
    },
  })
}

export function useDeleteComment(resourceId: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (commentId: number) => {
      await api.delete(`/comments/${commentId}`)
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['comments', 'list', resourceId] })
    },
  })
}

// --- 后台审核 hooks ---

export function useAdminComments(
  status: CommentModerationStatus | 'all',
  page: number,
  enabled = true,
) {
  return useQuery({
    queryKey: keys.adminList(status, page),
    queryFn: async () =>
      (
        await api.get<AdminCommentListResponse>('/admin/comments', {
          params: status === 'all' ? { page, page_size: 20 } : { status, page, page_size: 20 },
        })
      ).data,
    enabled,
  })
}

export function useAdminCommentCounts(enabled = true) {
  return useQuery({
    queryKey: keys.adminCounts(),
    queryFn: async () =>
      (await api.get<AdminCommentStatusCounts>('/admin/comments/counts', { inlineTransientErrors: true })).data,
    enabled,
    refetchInterval: 60_000,
    staleTime: 30_000,
  })
}

export function useModerateComment() {
  const qc = useQueryClient()
  return useMutation<
    AdminCommentRow,
    Error,
    { commentId: number; action: 'approve' | 'reject'; note?: string }
  >({
    mutationFn: async ({ commentId, action, note }) =>
      (await api.post<AdminCommentRow>(`/admin/comments/${commentId}/moderate`, { action, note }))
        .data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'comments'] })
    },
  })
}
