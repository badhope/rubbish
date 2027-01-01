import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { api } from '@/lib/api'
import { publicReadTimeouts } from '@/lib/public-read'
import { useAuthStore } from '@/lib/auth'
import {
  draftPayload,
  emptyDraft,
  type PerspectiveKind,
  type PerspectiveList,
  type PerspectivePost,
  type PerspectiveRevision,
  type WorkingDraft,
} from './types'

const quiet = { handleErrorInForm: true, inlineTransientErrors: true, suppressProblemStatuses: [403, 404, 409, 422] }
const desk = '/studio/perspectives'

export const httpStatus = (error: unknown): number | undefined =>
  isAxiosError(error) ? error.response?.status : undefined

export interface ConflictDetail {
  code?: string
  id?: string
  published?: boolean
  issueDate?: string
  revision?: number
}

export function conflictDetail(error: unknown): ConflictDetail | null {
  if (!isAxiosError(error) || error.response?.status !== 409) return null
  const detail = error.response.data?.detail
  if (detail && typeof detail === 'object') return detail as ConflictDetail
  if (typeof detail === 'string') return { code: detail }
  return { code: 'perspective_changed' }
}

export function perspectiveProblem(error: unknown, en: boolean): string {
  const status = httpStatus(error)
  if (status === 403) return en ? 'Your account cannot edit Future Outlook.' : '当前账号没有编辑未来展望的权限。'
  if (status === 404) return en ? 'This item is no longer available.' : '这条内容已不存在或尚未公开。'
  if (status === 409) {
    const code = conflictDetail(error)?.code
    if (code === 'perspective_date_exists') {
      return en ? 'That date already has an issue or draft. Open the existing one to edit it.' : '这个日期已经有草稿或已发布期次，请打开现有条目继续编辑。'
    }
    return en ? 'Another administrator changed this item. Reload the latest version or save your text as a new draft.' : '已有其他管理员保存了改动。请重新载入最新版本，或把当前内容另存为新草稿。'
  }
  if (status === 422) {
    const detail = isAxiosError(error) ? error.response?.data?.detail : undefined
    const messages: Record<string, { zh: string; en: string }> = {
      perspective_items_required: { zh: '至少完整填写一条，才能发布每日科研五条。', en: 'Add at least one complete item before publishing.' },
      perspective_item_incomplete: { zh: '每条已填写的条目都需要标题、摘要和来源；空条目可删除。', en: 'Every filled item needs a title, summary and source; remove empty rows.' },
      perspective_incomplete: { zh: '普通文章发布前需要标题和正文。', en: 'An article needs a title and body before publishing.' },
      perspective_date_required: { zh: '请先选择每日科研五条的日期。', en: 'Choose a date for the daily issue first.' },
      perspective_published_date_locked: { zh: '已发布期次不能直接改日期，请先撤回再改。', en: 'Withdraw the published issue before changing its date.' },
      invalid_perspective_date: { zh: '日期格式应为 YYYY-MM-DD。', en: 'Use a valid date (YYYY-MM-DD).' },
    }
    if (typeof detail === 'string' && messages[detail]) return messages[detail][en ? 'en' : 'zh']
    if (Array.isArray(detail)) {
      return en ? 'Check the date, field lengths and source links.' : '请检查日期、字段长度和来源链接（仅支持 http/https）。'
    }
    return en ? 'Check the fields and source links before trying again.' : '请检查必填项、字数和来源链接。'
  }
  return en ? 'The request could not be confirmed. Check the list before retrying.' : '暂时无法确认操作结果，请先核对列表再重试。'
}

// Public reads and the administrative desk use separate caches per sign-in.
export function usePerspectiveQuery<T>(path: string, enabled = true) {
  const version = useAuthStore((s) => s.sessionVersion)
  const isPublic = path.startsWith('/perspective-')
  return useQuery({
    queryKey: ['perspective', version, path],
    queryFn: async ({ signal }) => (await api.get<T>(path, {
      ...quiet,
      signal,
      _sessionVersion: version,
      ...(isPublic && { readAttemptTimeouts: publicReadTimeouts }),
    })).data,
    enabled,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: true,
  })
}

export function usePerspectiveIssues(limit = 20, offset = 0, enabled = true) {
  return usePerspectiveQuery<PerspectiveList>(`/perspective-issues?limit=${limit}&offset=${offset}`, enabled)
}

export function usePerspectiveIssue(date: string | undefined, enabled = true) {
  return usePerspectiveQuery<PerspectivePost>(`/perspective-issues/${date ?? ''}`, enabled && Boolean(date))
}

export function usePerspectiveArticles(limit = 20, offset = 0, enabled = true) {
  return usePerspectiveQuery<PerspectiveList>(`/perspective-articles?limit=${limit}&offset=${offset}`, enabled)
}

export function usePerspectiveArticle(slug: string | undefined, enabled = true) {
  return usePerspectiveQuery<PerspectivePost>(`/perspective-articles/${slug ?? ''}`, enabled && Boolean(slug))
}

export function useStudioPerspectives(kind: PerspectiveKind | 'all', enabled = true) {
  return usePerspectiveQuery<PerspectiveList>(
    kind === 'all' ? `${desk}?limit=100` : `${desk}?kind=${kind}&limit=100`,
    enabled,
  )
}

export function useStudioPerspective(id: string | undefined, enabled = true) {
  return usePerspectiveQuery<PerspectivePost>(`${desk}/${id ?? ''}`, enabled && Boolean(id))
}

export function usePerspectiveRevisions(id: string | undefined, enabled = true) {
  return usePerspectiveQuery<{ items: PerspectiveRevision[] }>(`${desk}/${id ?? ''}/revisions`, enabled && Boolean(id))
}

const writeConfig = () => ({
  ...quiet,
  _sessionVersion: useAuthStore.getState().sessionVersion,
  timeout: 30_000,
})

export async function createPerspective(kind: PerspectiveKind, draft: WorkingDraft): Promise<PerspectivePost> {
  return (await api.post<PerspectivePost>(
    desk,
    { kind, ...draftPayload(draft, kind) },
    writeConfig(),
  )).data
}

export async function updatePerspective(
  id: string,
  kind: PerspectiveKind,
  draft: WorkingDraft,
  revision: number,
): Promise<PerspectivePost> {
  return (await api.put<PerspectivePost>(
    `${desk}/${id}`,
    { revision, ...draftPayload(draft, kind) },
    writeConfig(),
  )).data
}

export async function publishPerspective(id: string, revision: number): Promise<PerspectivePost> {
  return (await api.post<PerspectivePost>(`${desk}/${id}/publish`, { revision }, writeConfig())).data
}

export async function withdrawPerspective(id: string, revision: number): Promise<PerspectivePost> {
  return (await api.post<PerspectivePost>(`${desk}/${id}/withdraw`, { revision }, writeConfig())).data
}

export async function restorePerspective(id: string, revisionId: string, revision: number): Promise<PerspectivePost> {
  return (await api.post<PerspectivePost>(
    `${desk}/${id}/revisions/${revisionId}/restore`,
    { revision },
    writeConfig(),
  )).data
}

export function useInvalidatePerspective() {
  const cache = useQueryClient()
  return () => cache.invalidateQueries({ queryKey: ['perspective'] })
}

export function usePerspectiveWrite() {
  const invalidate = useInvalidatePerspective()
  return useMutation({
    retry: false,
    gcTime: 0,
    mutationFn: async (cmd: { kind: PerspectiveKind; draft: WorkingDraft; id?: string; revision?: number; createArticleCopy?: boolean }) => {
      if (cmd.createArticleCopy) {
        const body = cmd.kind === 'daily'
          ? formatDailyAsArticleBody(cmd.draft)
          : cmd.draft.body
        return createPerspective('article', {
          ...emptyDraft('article'),
          title: cmd.kind === 'daily' ? `${cmd.draft.issueDate} 每日五条草稿副本` : cmd.draft.title,
          summary: cmd.draft.summary,
          body,
        })
      }
      if (!cmd.id) return createPerspective(cmd.kind, cmd.draft)
      return updatePerspective(cmd.id, cmd.kind, cmd.draft, cmd.revision ?? 1)
    },
    onSettled: () => invalidate(),
  })
}

export function formatDailyAsArticleBody(draft: WorkingDraft): string {
  const items = draft.items.filter((item) => !item.title.trim() && !item.summary.trim() && !item.source.trim() ? false : true)
  if (items.length === 0) return draft.body || draft.summary
  return items.map((item, index) => {
    const lines = [`${index + 1}. ${item.title.trim()}`]
    if (item.summary.trim()) lines.push(item.summary.trim())
    if (item.source.trim()) lines.push(`来源：${item.source.trim()}${item.sourceUrl?.trim() ? `（${item.sourceUrl.trim()}）` : ''}`)
    if (item.comment?.trim()) lines.push(`评论：${item.comment.trim()}`)
    return lines.join('\n')
  }).join('\n\n')
}
