import { extractCompletionText, normalizeTutorText, planTutorRequest } from './protocol'
import { normalizeTutorSettings } from './config'
import type {
  AskTutorInput,
  TutorCompletionRequest,
  TutorOutcome,
} from './types'

interface CompletionTransportResult {
  status: number
  data: unknown
}

export type TutorTransport = (
  request: TutorCompletionRequest,
) => Promise<CompletionTransportResult>

function isAbort(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (typeof error === 'object' &&
      error !== null &&
      'name' in error &&
      (error as { name?: unknown }).name === 'AbortError')
  )
}

function buildHeaders(request: TutorCompletionRequest): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const key = request.apiKey?.trim()
  if (key) headers.Authorization = `Bearer ${key}`
  return headers
}

function buildBody(request: TutorCompletionRequest): Record<string, unknown> {
  return {
    model: request.model,
    messages: request.messages,
    temperature: request.temperature ?? 0.2,
    max_tokens: request.maxTokens,
    stream: false,
  }
}

async function webTransport(
  request: TutorCompletionRequest,
): Promise<CompletionTransportResult> {
  const controller = new AbortController()
  const onAbort = () => controller.abort()
  request.signal?.addEventListener('abort', onAbort)
  const timer = globalThis.setTimeout(() => controller.abort(), request.timeoutMs)

  try {
    const response = await fetch(request.url, {
      method: 'POST',
      headers: buildHeaders(request),
      body: JSON.stringify(buildBody(request)),
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store',
      signal: controller.signal,
    })
    const raw = await response.text()
    let data: unknown = raw
    try {
      data = JSON.parse(raw)
    } catch {
      // 非 JSON 的 4xx/5xx 也保留原文，调用方只展示状态码，不展示题干。
    }
    return { status: response.status, data }
  } finally {
    globalThis.clearTimeout(timer)
    request.signal?.removeEventListener('abort', onAbort)
  }
}

function buildTransport(): TutorTransport {
  return webTransport
}

function failureFromException(error: unknown, timeoutMs = 45_000): TutorOutcome {
  if (isAbort(error)) {
    return {
      ok: false,
      code: 'timeout',
      error: `模型在 ${Math.round(timeoutMs / 1000)} 秒内没有返回。可以换一个更快的模型或先看题库解析。`,
    }
  }
  const detail = error instanceof Error ? error.message : String(error)
  return {
    ok: false,
    code: 'network',
    error: `连不上模型：${detail}。请检查接口地址、网络，以及服务是否允许浏览器跨域（CORS）。`,
  }
}

function httpError(status: number): TutorOutcome {
  const hint =
    status === 401 || status === 403
      ? 'API Key 不对、已过期或没有权限。'
      : status === 404
        ? '请检查接口地址是否以 /chat/completions 结尾。'
        : status === 429
          ? '请求太频繁或额度不足，稍后再试。'
          : '请检查模型名、端点路径与账号额度。'
  return {
    ok: false,
    code: 'http',
    error: `模型返回 HTTP ${status}。${hint}`,
  }
}

/**
 * 发一次 OpenAI 兼容的聊天补全请求。请求直接发往用户配置的端点，
 * 不经过 Rubbish 服务器；失败不抛异常，返回可展示的原因。
 */
export async function completeChat(
  request: TutorCompletionRequest,
  transport: TutorTransport = buildTransport(),
): Promise<TutorOutcome> {
  let result: CompletionTransportResult
  try {
    result = await transport(request)
  } catch (error) {
    return failureFromException(error, request.timeoutMs)
  }

  if (result.status < 200 || result.status >= 300) return httpError(result.status)

  const text = normalizeTutorText(extractCompletionText(result.data), request.maxResponseChars)
  if (!text) {
    return {
      ok: false,
      code: 'empty',
      error: '模型返回了空内容。可以换一个模型，或先看题库解析。',
    }
  }
  return { ok: true, text }
}

/**
 * 调用用户配置的模型讲解当前题。失败不抛给答题页，返回可展示的原因，
 * 题库自带解析始终是兜底，不会因为模型不可用而做不了题。
 */
export async function askTutor(
  input: AskTutorInput,
  transport: TutorTransport = buildTransport(),
): Promise<TutorOutcome> {
  const plan = planTutorRequest(input)
  if (!('request' in plan)) return plan
  return completeChat(plan.request, transport)
}

/** 设置页的「测试连接」只发一句固定探测文本，不发送任何题目。 */
export async function testTutorConnection(
  settings: AskTutorInput['settings'],
  transport: TutorTransport = buildTransport(),
): Promise<TutorOutcome> {
  const plan = planTutorRequest({
    settings: { ...normalizeTutorSettings(settings), enabled: true },
    // 探测不走题目上下文；这个临时题只用于复用端点与开关校验。
    question: {
      id: 'tutor-connection-check',
      collectionId: 'system',
      type: 'single',
      stem: '连接测试',
      options: ['OK'],
      answer: [0],
      explanation: '只发送这一句固定探测文本。',
      difficulty: 1,
      tags: [],
    },
    selection: [],
    mode: 'explain',
  })
  if (!('request' in plan)) return plan

  const probe: TutorCompletionRequest = {
    ...plan.request,
    messages: [
      { role: 'system', content: '只回复 OK，不要解释。' },
      { role: 'user', content: '连接测试' },
    ],
    maxTokens: 8,
    temperature: 0,
    timeoutMs: 20_000,
  }

  return completeChat(probe, transport)
}
