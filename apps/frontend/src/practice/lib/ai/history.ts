import type { Question } from '../../data/types'
import type { AiDifficultyChoice, AiAnswerValue, AiGeneratedQuiz, AiGrade } from './quiz'

export interface AiPracticeSummary {
  total: number
  answered: number
  correct: number
  partial: number
  wrong: number
  score: number
  accuracy: number
  durationSec: number
}

export interface AiPracticeRecord {
  id: string
  createdAt: number
  finishedAt: number
  topic: string
  title: string
  provider: string
  model: string
  difficulty: AiDifficultyChoice
  questions: Question[]
  answers: Record<string, AiAnswerValue>
  grades: Record<string, AiGrade>
  summary: AiPracticeSummary
  /** 上传到 Rubbish 后端成功的时间；未上传则不存在。 */
  uploadedAt?: number
}

// 沿用既有本地存储键，避免升级后丢失本机 AI 练习记录。
const STORAGE_KEY = 'tixing.ai.practice.v1'
const MAX_RECORDS = 30

function storage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null
    return window.localStorage
  } catch {
    return null
  }
}

/** 生成记录 ID：后端要求字母/数字/下划线/短横线，6–64 位。 */
export function makeAiRecordId(now = Date.now()): string {
  const random = Math.random().toString(36).slice(2, 8)
  return `ai_${now.toString(36)}_${random}`
}

export function loadAiRecords(): AiPracticeRecord[] {
  const raw = storage()?.getItem(STORAGE_KEY)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((item): item is AiPracticeRecord => {
        if (!item || typeof item !== 'object') return false
        const record = item as Partial<AiPracticeRecord>
        return (
          typeof record.id === 'string' &&
          Array.isArray(record.questions) &&
          typeof record.topic === 'string' &&
          typeof record.finishedAt === 'number'
        )
      })
      .slice(0, MAX_RECORDS)
  } catch {
    return []
  }
}

export function saveAiRecords(records: AiPracticeRecord[]): void {
  const next = records.slice(0, MAX_RECORDS)
  try {
    storage()?.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // 本地存储满或被浏览器禁用时不影响本次练习结果展示；记录只是没落盘。
  }
}

export function addAiRecord(record: AiPracticeRecord): AiPracticeRecord[] {
  const next = [record, ...loadAiRecords().filter((item) => item.id !== record.id)].slice(
    0,
    MAX_RECORDS,
  )
  saveAiRecords(next)
  return next
}

export function updateAiRecord(
  id: string,
  patch: Partial<Pick<AiPracticeRecord, 'uploadedAt'>>,
): AiPracticeRecord[] {
  const next = loadAiRecords().map((record) =>
    record.id === id ? { ...record, ...patch } : record,
  )
  saveAiRecords(next)
  return next
}

export function removeAiRecord(id: string): AiPracticeRecord[] {
  const next = loadAiRecords().filter((record) => record.id !== id)
  saveAiRecords(next)
  return next
}

export function summarizeAiQuiz(
  questions: Question[],
  answers: Record<string, AiAnswerValue>,
  grades: Record<string, AiGrade>,
  durationSec: number,
): AiPracticeSummary {
  let answered = 0
  let correct = 0
  let partial = 0
  let wrong = 0
  let totalScore = 0
  for (const question of questions) {
    const grade = grades[question.id]
    const answer = answers[question.id]
    if (answer && (answer.selection.length > 0 || answer.text.trim().length > 0)) answered += 1
    if (!grade || grade.verdict === 'unanswered') {
      wrong += 1
      continue
    }
    if (grade.verdict === 'correct') correct += 1
    else if (grade.verdict === 'partial') partial += 1
    else wrong += 1
    totalScore += Math.max(0, Math.min(100, grade.score))
  }
  const total = questions.length
  return {
    total,
    answered,
    correct,
    partial,
    wrong,
    score: total === 0 ? 0 : Math.round(totalScore / total),
    accuracy: answered === 0 ? 0 : Math.round((correct / answered) * 100),
    durationSec: Math.max(0, Math.round(durationSec)),
  }
}

export function recordFromQuiz(params: {
  quiz: AiGeneratedQuiz
  topic: string
  difficulty: AiDifficultyChoice
  provider: string
  model: string
  answers: Record<string, AiAnswerValue>
  grades: Record<string, AiGrade>
  startedAt: number
  finishedAt?: number
}): AiPracticeRecord {
  const finishedAt = params.finishedAt ?? Date.now()
  const durationSec = Math.max(1, Math.round((finishedAt - params.startedAt) / 1000))
  return {
    id: makeAiRecordId(finishedAt),
    createdAt: params.startedAt,
    finishedAt,
    topic: params.topic,
    title: params.quiz.title,
    provider: params.provider,
    model: params.model,
    difficulty: params.difficulty,
    questions: params.quiz.questions,
    answers: params.answers,
    grades: params.grades,
    summary: summarizeAiQuiz(params.quiz.questions, params.answers, params.grades, durationSec),
  }
}
