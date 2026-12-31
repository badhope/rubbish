import { api, API_BASE_URL } from '@/lib/api'
import { useAuthStore } from '@/lib/auth'

export interface AgentSession {
  id: number
  thread_id: string
  title: string
  pinned?: number
  archived?: number
  created_at: string
  updated_at: string
}

export interface AgentStep {
  name: string
  args?: Record<string, unknown>
  summary?: string
  status?: string
  duration_ms?: number
}

export interface AgentSource {
  title?: string
  url?: string
  kind?: string
  snippet?: string
  filename?: string
}

export interface AgentRun {
  id: number
  thread_id: string
  question: string
  answer: string
  route?: string
  route_reason?: string
  tools?: string[]
  steps?: AgentStep[]
  sources?: AgentSource[]
  attachments?: { id: number; filename: string; kind: string }[]
  created_at: string
  error?: string
  streaming?: boolean
  steps_live?: AgentStep[]
  thinking?: string
  active_tool?: string | null
  feedback_rating?: number
  feedback_reason?: string
}

export interface AgentAttachment {
  id: number
  filename: string
  kind: string
  size?: number
  mime?: string
  indexed?: boolean
  created_at?: string
}

export interface AgentMemory {
  id: number
  content: string
  created_at?: string
  last_used_at?: string | null
  used_count?: number
}

export interface AgentSettings {
  ai_base_url?: string
  ai_api_key?: string
  ai_model?: string
  ai_enabled?: string
  [key: string]: string | undefined
}

const SILENT = {
  suppressProblemStatuses: [400, 401, 403, 404, 409, 413, 415, 422, 429] as const,
}

let cachedToken: { rubbishToken: string; token: string } | null = null
let pendingToken: { rubbishToken: string; promise: Promise<{ rubbishToken: string; token: string }> } | null = null

function rubbishToken(): string {
  const token = useAuthStore.getState().token
  if (!token) throw new Error('登录状态已失效，请重新登录')
  return token
}

export async function getAgentToken(force = false): Promise<string> {
  const rt = rubbishToken()
  if (!force && cachedToken?.rubbishToken === rt) return cachedToken.token
  if (!force && pendingToken?.rubbishToken === rt) return (await pendingToken.promise).token
  const request = api
    .post<{ token: string }>('/academic/agent-token', null, {
      suppressProblemStatuses: [400, 401, 403],
    })
    .then((res) => {
      const entry = { rubbishToken: rt, token: res.data.token }
      cachedToken = entry
      return entry
    })
    .finally(() => {
      if (pendingToken?.promise === request) pendingToken = null
    })
  pendingToken = { rubbishToken: rt, promise: request }
  return (await request).token
}

export function resetAgentTokenCache(): void {
  cachedToken = null
  pendingToken = null
}

async function agentRequest<T>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  data?: unknown,
  params?: Record<string, string | number | boolean | undefined>,
): Promise<T> {
  let token = await getAgentToken()
  const run = () =>
    api.request<T>({
      method,
      url: `/academic-agent${path}`,
      data,
      params,
      headers: { 'X-Academic-Token': token },
      timeout: 30_000,
      ...SILENT,
    })
  try {
    return (await run()).data
  } catch (err) {
    const status = (err as { response?: { status?: number } })?.response?.status
    if (status !== 401) throw err
    resetAgentTokenCache()
    token = await getAgentToken(true)
    return (await run()).data
  }
}

export function errorMessage(err: unknown, fallback = '操作没有完成，请稍后再试'): string {
  const e = err as {
    response?: { data?: { detail?: unknown; error?: unknown; message?: unknown } }
    message?: string
  }
  const data = e?.response?.data
  for (const value of [data?.detail, data?.error, data?.message]) {
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (value && typeof value === 'object' && typeof (value as { message?: string }).message === 'string') {
      return (value as { message: string }).message
    }
  }
  if (e?.message && !/^Request failed with status code/.test(e.message)) return e.message
  return fallback
}

export interface AgentHealth {
  ok?: boolean
  llm_configured?: boolean
  model?: string
}

export async function fetchAgentHealth(): Promise<AgentHealth> {
  return agentRequest<AgentHealth>('GET', '/api/health')
}

export async function fetchSessions(): Promise<AgentSession[]> {
  const data = await agentRequest<{ sessions: AgentSession[] }>('GET', '/api/sessions')
  return data.sessions ?? []
}

export async function renameSession(id: number, title: string): Promise<void> {
  await agentRequest('PATCH', `/api/sessions/${id}`, { title })
}

export async function setSessionPinned(id: number, pinned: boolean): Promise<void> {
  await agentRequest('PATCH', `/api/sessions/${id}`, { pinned })
}

export async function deleteSession(id: number): Promise<void> {
  await agentRequest('DELETE', `/api/sessions/${id}`)
}

export async function submitRunFeedback(
  runId: number,
  rating: -1 | 0 | 1,
  reason = '',
): Promise<{ ok: boolean; feedback_rating?: number }> {
  return agentRequest('POST', `/api/runs/${runId}/feedback`, { rating, reason })
}

export async function forkSession(
  sessionId: number,
  runId: number,
): Promise<{ ok: boolean; thread_id: string; copied: number }> {
  return agentRequest('POST', `/api/sessions/${sessionId}/fork`, { run_id: runId })
}


export interface ConversationShareResult {
  ok: boolean
  token: string
  expires_at: string
  days: number
  path: string
}

export interface SharedConversationRun {
  question: string
  answer: string
  created_at?: string
  sources?: AgentSource[]
}

export interface SharedConversation {
  title: string
  runs: SharedConversationRun[]
  created_at: string
  expires_at: string
}

export async function createConversationShare(
  sessionId: number,
  expiresDays: number,
): Promise<ConversationShareResult> {
  return agentRequest('POST', `/api/sessions/${sessionId}/share`, { expires_days: expiresDays })
}

export async function revokeConversationShare(token: string): Promise<void> {
  await agentRequest('DELETE', `/api/shares/${encodeURIComponent(token)}`)
}

export async function fetchPublicShare(token: string): Promise<SharedConversation> {
  const res = await fetch(
    `${API_BASE_URL}/academic-agent/api/public/shares/${encodeURIComponent(token)}`,
  )
  if (!res.ok) {
    let detail = '分享不存在或已失效'
    try {
      const data = (await res.json()) as { error?: string }
      if (data?.error) detail = data.error
    } catch {
      // ignore
    }
    throw new Error(detail)
  }
  return (await res.json()) as SharedConversation
}


export interface EvidenceTableResult {
  ok: boolean
  markdown: string
  rows: Array<{ claim: string; evidence: string; source: string; score?: number }>
  retrieval_mode: 'bm25' | 'hybrid'
  degraded: boolean
  error?: string
}

export async function fetchEvidenceTable(question: string): Promise<EvidenceTableResult> {
  return agentRequest('POST', '/api/evidence-table', { question })
}

export async function fetchHistory(threadId: string): Promise<AgentRun[]> {
  const data = await agentRequest<{ runs: AgentRun[] }>('GET', '/api/history', undefined, {
    thread_id: threadId,
    limit: 100,
  })
  return (data.runs ?? []).slice().reverse()
}

export async function fetchSettings(): Promise<AgentSettings> {
  const data = await agentRequest<{ settings: AgentSettings }>('GET', '/api/settings')
  return data.settings ?? {}
}

export async function saveSettings(updates: Record<string, string>): Promise<AgentSettings> {
  const data = await agentRequest<{ settings: AgentSettings; errors?: string[] }>(
    'PUT',
    '/api/settings',
    { settings: updates },
  )
  if (Array.isArray(data.errors) && data.errors.length > 0) {
    throw new Error(data.errors.join('；'))
  }
  return data.settings ?? {}
}

export interface ModelProbeResult {
  ok: boolean
  models: string[]
  error?: string
}

type RawProbeModel = string | { id?: string; name?: string }

export async function probeModels(baseUrl: string, apiKey: string): Promise<ModelProbeResult> {
  const raw = await agentRequest<Omit<ModelProbeResult, 'models'> & { models?: RawProbeModel[] }>(
    'POST',
    '/api/models/probe',
    {
      base_url: baseUrl.trim(),
      api_key: apiKey.trim(),
    },
  )
  const models = Array.from(
    new Set(
      (raw.models ?? [])
        .map((item) => (typeof item === 'string' ? item : item.id || item.name || ''))
        .map((name) => name.trim())
        .filter(Boolean),
    ),
  )
  return { ...raw, models }
}

export async function fetchMemory(): Promise<AgentMemory[]> {
  const data = await agentRequest<{ memory: AgentMemory[] }>('GET', '/api/memory')
  return data.memory ?? []
}

export async function addMemory(content: string): Promise<AgentMemory> {
  const data = await agentRequest<{ memory: AgentMemory } | AgentMemory>('POST', '/api/memory', {
    content,
  })
  return 'memory' in data && data.memory ? data.memory : (data as AgentMemory)
}

export async function deleteMemory(id: number): Promise<void> {
  await agentRequest('DELETE', `/api/memory/${id}`)
}

export interface MemorySuggestResult {
  ok: boolean
  suggestions: string[]
  error?: string
}

export async function suggestMemories(): Promise<MemorySuggestResult> {
  const data = await agentRequest<MemorySuggestResult>('POST', '/api/memory/suggest')
  return {
    ok: Boolean(data.ok),
    suggestions: Array.isArray(data.suggestions)
      ? data.suggestions.map((item) => String(item || '').trim()).filter(Boolean)
      : [],
    error: typeof data.error === 'string' ? data.error : undefined,
  }
}

export async function fetchAttachments(): Promise<AgentAttachment[]> {
  const data = await agentRequest<{ attachments: AgentAttachment[] }>('GET', '/api/attachments', undefined, {
    limit: 60,
  })
  return data.attachments ?? []
}

export async function uploadAttachment(file: File): Promise<AgentAttachment> {
  let token = await getAgentToken()
  const send = async () => {
    const form = new FormData()
    form.append('file', file)
    const res = await fetch(`${API_BASE_URL}/academic-agent/api/attachments`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${rubbishToken()}`,
        'X-Academic-Token': token,
      },
      body: form,
      credentials: 'include',
    })
    if (res.status === 401) return { retry: true as const }
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw new Error(
        typeof data?.detail === 'string'
          ? data.detail
          : typeof data?.error === 'string'
            ? data.error
            : '附件上传失败',
      )
    }
    return { retry: false as const, data: data as AgentAttachment }
  }
  let out = await send()
  if (out.retry) {
    resetAgentTokenCache()
    token = await getAgentToken(true)
    out = await send()
    if (out.retry) throw new Error('登录状态已失效，请重新登录')
  }
  return out.data
}

export async function deleteAttachment(id: number): Promise<void> {
  await agentRequest('DELETE', `/api/attachments/${id}`)
}

export interface AskPayload {
  question: string
  thread_id: string
  lang?: string
  web_search?: boolean
  deep_research?: boolean
  answer_mode?: 'concise' | 'standard' | 'detailed'
  regenerate?: boolean
  replace_last?: boolean
  replace_from_run_id?: number
  attachments?: { id: number; filename: string; kind: string }[]
}

export interface AskHandlers {
  onStart?: () => void
  onText?: (delta: string) => void
  onTool?: (event: {
    id?: string
    name?: string
    args?: Record<string, unknown>
    status?: string
    summary?: string
    duration_ms?: number
  }) => void
  onThinking?: (content: string) => void
  onFinal?: (payload: Record<string, unknown>) => void
  onError?: (message: string) => void
}

/** 调子应用 SSE /api/ask；返回完整 final（没有 final 时返回 null）。 */
export async function streamAsk(
  payload: AskPayload,
  handlers: AskHandlers,
  signal?: AbortSignal,
): Promise<Record<string, unknown> | null> {
  let token = await getAgentToken()
  const send = async () =>
    fetch(`${API_BASE_URL}/academic-agent/api/ask`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${rubbishToken()}`,
        'X-Academic-Token': token,
      },
      body: JSON.stringify({ lang: 'zh', ...payload }),
      signal,
      credentials: 'include',
    })

  let res = await send()
  if (res.status === 401) {
    resetAgentTokenCache()
    token = await getAgentToken(true)
    res = await send()
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error(
      typeof data?.detail === 'string'
        ? data.detail
        : typeof data?.error === 'string'
          ? data.error
          : `请求失败（${res.status}）`,
    )
  }
  if (!res.body) throw new Error('浏览器不支持流式响应')

  handlers.onStart?.()
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let finalPayload: Record<string, unknown> | null = null
  let sawToolEvent = false

  const handleEvent = (raw: string) => {
    const dataLines = raw
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
    if (!dataLines.length) return
    const text = dataLines.join('\n')
    let evt: Record<string, unknown>
    try {
      evt = JSON.parse(text)
    } catch {
      return
    }
    const type = String(evt.type ?? '')
    if (type === 'text' && typeof evt.delta === 'string') {
      handlers.onText?.(evt.delta)
    } else if (type === 'tool') {
      sawToolEvent = true
      const data = (evt.data ?? evt) as Record<string, unknown>
      handlers.onTool?.({
        id: typeof data.id === 'string' ? data.id : undefined,
        name: typeof data.name === 'string' ? data.name : undefined,
        args: (data.args as Record<string, unknown>) || undefined,
        status: typeof data.status === 'string' ? data.status : undefined,
        summary: typeof data.summary === 'string' ? data.summary : undefined,
        duration_ms: typeof data.duration_ms === 'number' ? data.duration_ms : undefined,
      })
    } else if (type === 'agent_step') {
      if (sawToolEvent) return
      handlers.onTool?.({
        name: typeof evt.name === 'string' ? evt.name : undefined,
        args: (evt.args as Record<string, unknown>) || undefined,
        summary: typeof evt.summary === 'string' ? evt.summary : undefined,
        status: 'done',
      })
    } else if (type === 'thinking') {
      const data = (evt.data ?? {}) as Record<string, unknown>
      if (typeof data.content === 'string') handlers.onThinking?.(data.content)
    } else if (type === 'final') {
      finalPayload = evt
      handlers.onFinal?.(evt)
    } else if (type === 'error') {
      handlers.onError?.(String(evt.message ?? '生成回答时出错，请稍后再试'))
    }
  }

  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    // sse-starlette 默认用 CRLF 分隔帧，统一成 LF 后再按空行切事件。
    buffer = buffer.replace(/\r\n/g, '\n')
    let idx = buffer.indexOf('\n\n')
    while (idx >= 0) {
      const chunk = buffer.slice(0, idx)
      buffer = buffer.slice(idx + 2)
      handleEvent(chunk)
      idx = buffer.indexOf('\n\n')
    }
  }
  if (buffer.trim()) handleEvent(buffer)
  return finalPayload
}

export interface ReferenceLookupResult {
  found: boolean
  source: string | null
  reference: {
    title: string
    authors: string
    venue: string
    year: number | null
    doi: string | null
    url: string | null
  } | null
  reason: string | null
}

export async function lookupReference(params: { doi?: string; title?: string }): Promise<ReferenceLookupResult> {
  return agentRequest<ReferenceLookupResult>('GET', '/api/references/lookup', undefined, {
    doi: params.doi,
    title: params.title,
  })
}
