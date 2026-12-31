import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { api } from '@/lib/api'
import { publicReadTimeouts } from '@/lib/public-read'
import { useAuthStore } from '@/lib/auth'
import { cleanDoi, type InquirySearch, type List } from './types'

const quiet = { handleErrorInForm: true, inlineTransientErrors: true, suppressProblemStatuses: [403, 404, 409, 422] }

export function useInquiry<T>(path: string, enabled = true) {
  const version = useAuthStore(s => s.sessionVersion)
  return useQuery({
    queryKey: ['inquiry', version, path],
    queryFn: async ({ signal }) => (await api.get<T>(path, {
      ...quiet, signal, _sessionVersion: version,
      ...((path.startsWith('/inquiries?') || path.startsWith('/inquiries/')) && { readAttemptTimeouts: publicReadTimeouts }),
    })).data,
    enabled, gcTime: 0, staleTime: 0, retry: false, refetchOnWindowFocus: true,
  })
}

export function useFeed({ q, standing, page = 1, resource }: InquirySearch, limit = 20, enabled = true) {
  const params = new URLSearchParams({ limit: String(limit), offset: String((page - 1) * limit) })
  if (q) params.set('q', cleanDoi(q) || q)
  if (standing) params.set('standing', standing)
  if (resource) params.set('resource_id', String(resource))
  return useInquiry<List>('/inquiries?' + params, enabled)
}

export function useInquiryWrite() {
  const cache = useQueryClient()
  const version = useAuthStore(s => s.sessionVersion)
  return useMutation({
    retry: false, gcTime: 0,
    mutationFn: async ({ path, data }: { path: string; data: object }) =>
      (await api.post<{ id: string; revision: number }>(path, data, { ...quiet, _sessionVersion: version })).data,
    onSettled: (_result, error) => {
      if (!error || (isAxiosError(error) && error.response?.status === 409)) {
        return cache.invalidateQueries({ queryKey: ['inquiry', version] })
      }
    },
  })
}

export function inquiryProblem(error: unknown, en: boolean) {
  const res = isAxiosError(error) ? error.response : undefined
  if (res?.status === 404) return en ? 'The record is no longer available.' : '这条记录已不可用。'
  if (res?.data?.detail === 'independent_check_required') return en ? 'Authors can reply, but cannot verify their own paper.' : '论文作者可以回应，不能核对自己的论文。'
  if (res?.data?.detail === 'independent_review_required') return en ? 'A different administrator must handle this report.' : '请交给未参与此事的管理员复核。'
  if (res?.status === 403) return en ? 'Your account cannot perform this action.' : '当前账号没有这项操作权限。'
  if (res?.data?.detail === 'signal_exists') return en ? 'You already have a check or report for this concern.' : '你已提交过核对或举报，请到「我的记录」查看。'
  if (res?.data?.detail === 'correction_pending') return en ? 'A correction is already in review.' : '已有一条更正待审核。'
  if (res?.status === 409) return en ? 'The record changed. Check the latest version before trying again.' : '记录已更新，请核对最新内容后再操作。'
  if (res?.status === 422) return en ? 'Check the required fields, length and evidence.' : '请检查必填项、字数和证据。'
  return en ? 'The request failed. Check your records before retrying.' : '请求未完成，请先查看记录，避免重复提交。'
}
