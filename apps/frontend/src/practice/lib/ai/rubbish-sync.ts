import type { AiPracticeRecord } from './history'

/**
 * 与 SI6 站内后端同步练习记录（可选）。
 *
 * 只有用户点「上传记录」才会发请求；模型 API Key 不在记录里，也绝不会被上传。
 * 登录态与 SI6 主站共用：同一标签页时可读 sessionStorage 的 rubbish-auth，
 * 否则尝试用 httpOnly refresh cookie 换一个短期 access token。
 */

export interface CloudRecordSummary {
  id: number
  client_id: string
  topic: string
  title: string
  provider: string
  model: string
  question_count: number
  answered_count: number
  correct_count: number
  score: number
  accuracy: number
  duration_sec: number
  finished_at_ms: number
  created_at: string
  updated_at: string
}

export interface CloudRecordDetail extends CloudRecordSummary {
  payload: {
    questions?: unknown[]
    answers?: Record<string, unknown>
    grades?: Record<string, unknown>
    generator?: Record<string, unknown>
  }
}

type SyncFailure = { ok: false; error: string; needLogin?: boolean }
type SyncResult<T> = ({ ok: true } & T) | SyncFailure

function csrfHeaders(): Record<string, string> {
  if (typeof document === 'undefined') return {}
  const match = /(?:^|;\s*)csrf=([^;]+)/.exec(document.cookie)
  return match ? { 'X-CSRF-Token': decodeURIComponent(match[1]) } : {}
}

function storedSI6Token(): string | null {
  try {
    const raw = window.sessionStorage.getItem('rubbish-auth')
    if (!raw) return null
    const parsed = JSON.parse(raw) as { state?: { token?: unknown } }
    return typeof parsed.state?.token === 'string' && parsed.state.token ? parsed.state.token : null
  } catch {
    return null
  }
}

async function refreshToken(): Promise<string | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 120))
    try {
      const response = await fetch('/api/auth/refresh', {
        method: 'POST',
        credentials: 'include',
        // Re-read csrf every attempt: a 401 may mean another tab rotated the
        // shared refresh cookie, a 403 means the server re-issued csrf.
        headers: { 'Content-Type': 'application/json', ...csrfHeaders() },
        body: '{}',
      })
      if (response.status === 401 || response.status === 403) continue
      if (!response.ok) return null
      const data = (await response.json()) as { access_token?: unknown }
      return typeof data.access_token === 'string' && data.access_token ? data.access_token : null
    } catch {
      return null
    }
  }
  return null
}

async function authToken(): Promise<string | null> {
  return storedSI6Token() ?? (await refreshToken())
}

async function apiFetch(
  path: string,
  init: RequestInit,
  retry = true,
): Promise<Response | null> {
  const token = await authToken()
  if (!token) return null
  const response = await fetch(path, {
    ...init,
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.method && init.method !== 'GET' ? csrfHeaders() : {}),
      ...init.headers,
      Authorization: `Bearer ${token}`,
    },
  })
  if (response.status === 401 && retry) {
    const refreshed = await refreshToken()
    if (!refreshed) return response
    return fetch(path, {
      ...init,
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.method && init.method !== 'GET' ? csrfHeaders() : {}),
        ...init.headers,
        Authorization: `Bearer ${refreshed}`,
      },
    })
  }
  return response
}

async function errorFrom(response: Response): Promise<SyncResult<never>> {
  let detail = ''
  try {
    const data = (await response.json()) as { detail?: unknown }
    if (typeof data.detail === 'string') detail = data.detail
  } catch {
    // 非 JSON 错误只看状态码。
  }
  if (response.status === 401) {
    return {
      ok: false,
      needLogin: true,
      error: '请先登录科情六处再上传。记录仍保存在本机，登录后回到这里可以再传。',
    }
  }
  return {
    ok: false,
    error: detail || `上传失败（HTTP ${response.status}），记录仍保存在本机，可以稍后重试。`,
  }
}

/** 上传记录到后端；同一 ID 重复上传会更新同一条，不会产生副本。 */
export async function uploadAiRecord(
  record: AiPracticeRecord,
): Promise<SyncResult<{ uploadedAt: number }>> {
  if (typeof window === 'undefined' || !window.location.protocol.startsWith('http')) {
    return { ok: false, error: '当前不在科情六处站内，无法上传记录。' }
  }
  const body = {
    client_id: record.id,
    topic: record.topic.slice(0, 160),
    title: record.title.slice(0, 160),
    provider: record.provider.slice(0, 40),
    model: record.model.slice(0, 120),
    question_count: record.questions.length,
    answered_count: record.summary.answered,
    correct_count: record.summary.correct,
    score: record.summary.score,
    accuracy: record.summary.accuracy,
    duration_sec: record.summary.durationSec,
    finished_at_ms: record.finishedAt,
    questions: record.questions,
    answers: record.answers,
    grades: record.grades,
    generator: {
      preset: record.provider,
      source: 'browser',
      difficulty: record.difficulty,
    },
  }
  let response: Response | null
  try {
    response = await apiFetch('/api/ai-practice/records', {
      method: 'POST',
      body: JSON.stringify(body),
    })
  } catch {
    return { ok: false, error: '网络不通，没有上传成功。记录仍保存在本机，可以稍后重试。' }
  }
  if (!response) return { ok: false, needLogin: true, error: '请先登录科情六处再上传。记录仍保存在本机，登录后回到这里可以再传。' }
  if (!response.ok) return errorFrom(response)
  const data = (await response.json()) as { item?: { updated_at?: string } }
  const parsed = data.item?.updated_at ? Date.parse(data.item.updated_at) : NaN
  return { ok: true, uploadedAt: Number.isFinite(parsed) ? parsed : Date.now() }
}

export async function listCloudRecords(): Promise<SyncResult<{ items: CloudRecordSummary[] }>> {
  if (typeof window === 'undefined' || !window.location.protocol.startsWith('http')) {
    return { ok: false, error: '当前不在科情六处站内，无法查看云端记录。' }
  }
  let response: Response | null
  try {
    response = await apiFetch('/api/ai-practice/records?limit=20', { method: 'GET' })
  } catch {
    return { ok: false, error: '网络不通，云端记录没取到。' }
  }
  if (!response) return { ok: false, needLogin: true, error: '登录科情六处后才能查看上传到云端的记录。' }
  if (!response.ok) return errorFrom(response)
  const data = (await response.json()) as { items?: CloudRecordSummary[] }
  return { ok: true, items: Array.isArray(data.items) ? data.items : [] }
}

export async function fetchCloudRecord(
  clientId: string,
): Promise<SyncResult<{ record: CloudRecordDetail }>> {
  let response: Response | null
  try {
    response = await apiFetch(`/api/ai-practice/records/${encodeURIComponent(clientId)}`, {
      method: 'GET',
    })
  } catch {
    return { ok: false, error: '网络不通，云端记录没取到。' }
  }
  if (!response) return { ok: false, needLogin: true, error: '登录科情六处后才能查看云端记录。' }
  if (!response.ok) return errorFrom(response)
  return { ok: true, record: (await response.json()) as CloudRecordDetail }
}

export async function deleteCloudRecord(clientId: string): Promise<SyncResult<{ deleted: true }>> {
  let response: Response | null
  try {
    response = await apiFetch(`/api/ai-practice/records/${encodeURIComponent(clientId)}`, {
      method: 'DELETE',
    })
  } catch {
    return { ok: false, error: '网络不通，没能删除云端记录。' }
  }
  if (!response) return { ok: false, needLogin: true, error: '登录科情六处后才能删除云端记录。' }
  if (!response.ok) return errorFrom(response)
  return { ok: true, deleted: true }
}
