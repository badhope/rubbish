import type { TutorSettings } from '../../data/records'
import type { Question } from '../../data/types'
import type { TutorApiMessage, TutorCompletionRequest } from '../tutor/types'
import { normalizeTutorSettings } from '../tutor/config'
import { validateTutorEndpoint } from '../tutor/protocol'
import { completeChat, type TutorTransport } from '../tutor/transport'
import {
  buildAiGradeMessages,
  buildAiQuizMessages,
  gradeLocally,
  parseAiGradeResults,
  parseAiQuiz,
  type AiAnswerValue,
  type AiGeneratedQuiz,
  type AiGrade,
  type AiQuizConfig,
} from './quiz'

export type AiRunOutcome<T> =
  | { ok: true; data: T; notice?: string }
  | { ok: false; error: string; needConfig?: boolean }

function planRequest(
  settings: TutorSettings | undefined,
  messages: TutorApiMessage[],
  maxTokens: number,
  timeoutMs: number,
  temperature: number,
): { ok: true; request: TutorCompletionRequest } | { ok: false; error: string; needConfig?: boolean } {
  const config = normalizeTutorSettings(settings)
  if (!config.configured) {
    return {
      ok: false,
      needConfig: true,
      error: '还没有配置 AI 模型。先到设置里填好接口地址和模型名，再回来出题。',
    }
  }
  const endpoint = validateTutorEndpoint(config.endpoint)
  if (!endpoint.ok || !endpoint.url) {
    return { ok: false, needConfig: true, error: endpoint.error ?? '模型接口地址不合法。' }
  }
  if (!config.model) {
    return { ok: false, needConfig: true, error: '还没有填写模型名。' }
  }
  return {
    ok: true,
    request: {
      url: endpoint.url.toString(),
      model: config.model,
      apiKey: config.apiKey?.trim() || undefined,
      messages,
      maxTokens,
      temperature,
      timeoutMs,
    },
  }
}

export async function runAiGeneration(
  settings: TutorSettings | undefined,
  config: AiQuizConfig,
  options: { signal?: AbortSignal; transport?: TutorTransport } = {},
): Promise<AiRunOutcome<AiGeneratedQuiz>> {
  const messages = buildAiQuizMessages(config)
  const plan = planRequest(settings, messages, 4096, 120_000, 0.55)
  if (!plan.ok) return plan
  const request = { ...plan.request, signal: options.signal, maxResponseChars: 24_000 }
  const outcome = await completeChat(request, options.transport)
  if (!outcome.ok) return { ok: false, error: outcome.error }
  try {
    const quiz = parseAiQuiz(outcome.text, config)
    return { ok: true, data: quiz, notice: quiz.notice }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

export async function runAiGrading(
  settings: TutorSettings | undefined,
  questions: Question[],
  answers: Record<string, AiAnswerValue>,
  options: { signal?: AbortSignal; transport?: TutorTransport } = {},
): Promise<AiRunOutcome<Record<string, AiGrade>>> {
  const shortQuestions = questions.filter(
    (question) =>
      question.type === 'short' && (answers[question.id]?.text.trim().length ?? 0) > 0,
  )
  if (shortQuestions.length === 0) return { ok: true, data: {} }

  const messages = buildAiGradeMessages(shortQuestions, answers)
  const plan = planRequest(settings, messages, 2048, 90_000, 0.1)
  if (!plan.ok) {
    // 批改兜底不需要模型配置：调用方会按本地关键词判分。
    return { ok: false, error: plan.error }
  }
  const outcome = await completeChat(
    { ...plan.request, signal: options.signal, maxResponseChars: 8_000 },
    options.transport,
  )
  if (!outcome.ok) return { ok: false, error: outcome.error }
  let parsed: Record<string, AiGrade>
  try {
    parsed = parseAiGradeResults(outcome.text)
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
  const grades: Record<string, AiGrade> = {}
  let fallbackCount = 0
  for (const question of shortQuestions) {
    const graded = parsed[question.id]
    if (graded) {
      grades[question.id] = graded
    } else {
      grades[question.id] = gradeLocally(question, answers[question.id])
      fallbackCount += 1
    }
  }
  return {
    ok: true,
    data: grades,
    notice: fallbackCount > 0 ? `有 ${fallbackCount} 道简答题模型没给出评分，已按关键词判分。` : undefined,
  }
}
