import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { api } from '@/lib/api'
import { publicReadTimeouts } from '@/lib/public-read'
import { useAuthStore } from '@/lib/auth'
import { savePayload, validSlug, type NewsFields, type NewsStory, type NewsSummary } from './story'

const quiet = { handleErrorInForm: true, inlineTransientErrors: true, suppressProblemStatuses: [403, 404, 409, 422] }
const desk = '/studio/news'
export const PAGE_SIZE = 30
export const httpStatus = (error: unknown) => isAxiosError(error) ? error.response?.status : undefined
export const incomplete = (error: unknown) => isAxiosError(error) && error.response?.data?.detail === 'news_incomplete'

// Use a separate cache per sign-in. Do not retain withdrawn content or drafts after leaving the page.
export function useNewsQuery<T>(path: string, enabled = true) {
  const version = useAuthStore((s) => s.sessionVersion)
  return useQuery({
    queryKey: ['news', version, path],
    queryFn: async ({ signal }) => (await api.get<T>(path, {
      ...quiet, signal, _sessionVersion: version,
      ...((path === '/news' || path.startsWith('/news/')) && { readAttemptTimeouts: publicReadTimeouts }),
    })).data,
    enabled, staleTime: 0, gcTime: 0, retry: false, refetchOnWindowFocus: true,
  })
}

export function useHeadlines() {
  return useNewsQuery<NewsSummary[]>('/news')
}

export function useDesk(page: number) {
  return useNewsQuery<{ items: NewsSummary[]; total: number }>(`${desk}?limit=${PAGE_SIZE}&offset=${page * PAGE_SIZE}`)
}

export function useStory(id: string, studio: boolean, enabled = true) {
  return useNewsQuery<NewsStory>(`${studio ? desk : '/news'}/${validSlug(id) ? id : ''}`, enabled && validSlug(id))
}

type Command =
  | { action: 'move'; story: NewsSummary; direction: -1 | 1 }
  | { action: 'status'; story: NewsSummary; status: NewsSummary['status'] }
  | { action: 'save'; original?: NewsStory; draft: NewsFields; status: NewsSummary['status'] }

export function useNewsWrite() {
  const cache = useQueryClient()
  const version = useAuthStore((s) => s.sessionVersion)
  return useMutation({
    retry: false,
    gcTime: 0,
    mutationFn: async (cmd: Command) => {
      const config = { ...quiet, _sessionVersion: version, timeout: 30_000 }
      if (cmd.action === 'save') {
        const payload = savePayload(cmd.draft, cmd.status, cmd.original)
        return (cmd.original
          ? await api.put<NewsSummary>(`${desk}/${cmd.original.id}`, payload, config)
          : await api.post<NewsSummary>(desk, payload, config)).data
      }
      const { id, revision } = cmd.story
      const data = cmd.action === 'move' ? { direction: cmd.direction } : { status: cmd.status }
      return (await api.post<NewsSummary>(`${desk}/${id}/${cmd.action}`, { ...data, revision }, config)).data
    },
    onSettled: (_result, error) => {
      if (!error || httpStatus(error) === 409) return cache.invalidateQueries({ queryKey: ['news', version] })
    },
  })
}

export function editorProblem(error: unknown, en: boolean) {
  switch (httpStatus(error)) {
    case 403: return en ? 'You no longer have access to the news desk.' : '当前账号没有编辑新闻的权限。'
    case 409: return en ? 'Another administrator made a change. Review the latest version before saving.' : '已有其他管理员保存了改动，请先核对最新版本。'
    case 413: return en ? 'The cover is too large. Try a smaller file.' : '封面过大，请换一张图片。'
    case 422: return en ? 'Check the text lengths and choose a 16:9 cover.' : '请检查文字长度和封面格式，封面需要裁成 1600 × 900。'
    default: return en ? 'Save could not be confirmed. Check the news desk before retrying.' : '暂时无法确认是否保存成功，请先核对新闻列表再重试。'
  }
}
