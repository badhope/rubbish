import type { Difficulty, Question, QuestionType } from '../../data/types'
import type { TutorApiMessage } from '../tutor/types'
import { answerLabel, isCorrect, LETTERS, normalizeAnswerText, typeLabel } from '../quiz'

export type AiDifficulty = Difficulty
export type AiDifficultyChoice = AiDifficulty | 'mixed'

export const AI_QUESTION_TYPES: readonly QuestionType[] = [
  'single',
  'multiple',
  'judge',
  'fill',
  'short',
]

export interface AiQuizConfig {
  topic: string
  count: number
  difficulty: AiDifficultyChoice
  types: QuestionType[]
  extra?: string
}

export interface AiGeneratedQuiz {
  title: string
  questions: Question[]
  /** 模型多给/少给了题、或有重复题时给用户的一句说明。 */
  notice?: string
}

export interface AiAnswerValue {
  selection: number[]
  text: string
}

export type AiGradeVerdict = 'correct' | 'partial' | 'wrong' | 'unanswered'

export interface AiGrade {
  verdict: AiGradeVerdict
  /** 0–100，便于汇总一套题的得分。 */
  score: number
  feedback: string
}

const MAX_STEM = 2000
const MAX_OPTION = 600
const MAX_EXPLANATION = 2400
const MAX_FEEDBACK = 500

const DIFFICULTY_RULES: Record<AiDifficultyChoice, string> = {
  mixed: '难度混合：基础、进阶与挑战各占一部分，由易到难排列。',
  1: '基础题：考概念辨析与直接应用，不设偏题怪题。',
  2: '进阶题：需要两步以上推理或对易混点作比较。',
  3: '挑战题：接近竞赛/大考压轴，考综合迁移与边界条件。',
}

const TYPE_RULES: Record<QuestionType, string> = {
  single: '单选题：options 给 4 个互斥选项，answer 是长度为 1 的 0 起始下标数组。',
  multiple: '多选题：options 给 4 个选项，answer 是长度为 2–4 的 0 起始下标数组（至少两个正确项）。',
  judge: '判断题：options 固定为 ["正确","错误"]，answer 为 [0] 或 [1]。',
  fill: '填空题：options 与 answer 为空数组，answerText 给 1–3 个可接受写法（含常见同义写法）。',
  short: '简答题：options 与 answer 为空数组，answerText 给参考答案，keywords 给 2–4 个必须答到的得分点。',
}

function clip(value: string, max: number): string {
  const text = value.trim()
  return text.length > max ? `${text.slice(0, max)}…` : text
}

function asText(value: unknown, max: number): string {
  return typeof value === 'string' ? clip(value, max) : ''
}

function asStringList(value: unknown, maxItems: number, maxLength: number): string[] {
  const list = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(/[\n、;；,，]/)
      : []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of list) {
    const text = asText(item, maxLength)
    if (!text || seen.has(text)) continue
    seen.add(text)
    out.push(text)
    if (out.length >= maxItems) break
  }
  return out
}

function asDifficulty(value: unknown, fallback: Difficulty): Difficulty {
  const numeric = typeof value === 'number' ? value : Number(value)
  if (numeric === 1 || numeric === 2 || numeric === 3) return numeric
  return fallback
}

/** 解析模型返回的 JSON：允许 ```json 围栏、前后说明文字与对象/数组两种形状。 */
export function extractAiJson(raw: string): unknown {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json|JSON)?\s*/u, '')
    .replace(/\s*```$/u, '')
    .trim()
  const tryParse = (value: string): unknown | null => {
    try {
      return JSON.parse(value)
    } catch {
      return null
    }
  }
  const direct = tryParse(cleaned)
  if (direct !== null) return direct

  const objectStart = cleaned.indexOf('{')
  const objectEnd = cleaned.lastIndexOf('}')
  if (objectStart >= 0 && objectEnd > objectStart) {
    const parsed = tryParse(cleaned.slice(objectStart, objectEnd + 1))
    if (parsed !== null) return parsed
  }
  const arrayStart = cleaned.indexOf('[')
  const arrayEnd = cleaned.lastIndexOf(']')
  if (arrayStart >= 0 && arrayEnd > arrayStart) {
    const parsed = tryParse(cleaned.slice(arrayStart, arrayEnd + 1))
    if (parsed !== null) return parsed
  }
  throw new Error('模型没有返回可解析的题目 JSON。换一个模型，或把要求写得更具体后再试。')
}

function normalizeAnswerIndices(
  raw: Record<string, unknown>,
  optionCount: number,
): number[] {
  const value = raw.answer ?? raw.answers ?? raw.correctAnswer ?? raw.correct_answer
  const items: unknown[] = Array.isArray(value) ? value : value === undefined ? [] : [value]
  const parsed: number[] = []
  for (const item of items) {
    if (typeof item === 'number' && Number.isInteger(item)) {
      parsed.push(item)
      continue
    }
    if (typeof item === 'string') {
      const text = item.trim()
      if (/^[A-Fa-f]$/.test(text)) {
        parsed.push(text.toUpperCase().charCodeAt(0) - 65)
        continue
      }
      if (/^\d+$/.test(text)) {
        parsed.push(Number(text))
        continue
      }
      // 判断题直接写「正确 / 错误」也接受。
      if (text === '正确' || text === '对' || text === 'true' || text === 'True') {
        parsed.push(0)
        continue
      }
      if (text === '错误' || text === '错' || text === 'false' || text === 'False') {
        parsed.push(1)
        continue
      }
    }
  }
  let indices = [...new Set(parsed)].sort((a, b) => a - b)
  // 部分模型不遵循 0 起始，把 1..N 当成下标；出现 N 时整体减一纠正。
  if (indices.some((index) => index === optionCount) && indices.every((index) => index >= 1)) {
    indices = indices.map((index) => index - 1)
  }
  return indices.filter((index) => Number.isInteger(index) && index >= 0 && index < optionCount)
}

function normalizeQuestion(
  raw: unknown,
  index: number,
  config: AiQuizConfig,
  baseId: string,
): Question | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const rawType = typeof record.type === 'string' ? record.type.trim().toLowerCase() : ''
  const typeMap: Record<string, QuestionType> = {
    single: 'single',
    single_choice: 'single',
    choice: 'single',
    '单选': 'single',
    '单选题': 'single',
    multiple: 'multiple',
    multiple_choice: 'multiple',
    '多选': 'multiple',
    '多选题': 'multiple',
    judge: 'judge',
    true_false: 'judge',
    '判断': 'judge',
    '判断题': 'judge',
    fill: 'fill',
    blank: 'fill',
    '填空': 'fill',
    '填空题': 'fill',
    short: 'short',
    essay: 'short',
    '简答': 'short',
    '简答题': 'short',
  }
  const type = typeMap[rawType] ?? typeMap[(record.type as string) ?? '']
  if (!type) return null

  const stem = asText(record.stem ?? record.question ?? record.title, MAX_STEM)
  if (!stem) return null

  let options: string[] = Array.isArray(record.options)
    ? record.options.map((option) => asText(option, MAX_OPTION)).filter(Boolean)
    : []
  let answer: number[] = []
  let answerText: string[] = []
  let keywords: string[] = []

  if (type === 'fill' || type === 'short') {
    answerText = asStringList(
      record.answerText ?? record.answer_text ?? record.referenceAnswer ?? record.answer,
      5,
      800,
    )
    keywords = asStringList(record.keywords ?? record.keyPoints ?? record.key_points, 6, 120)
    if (type === 'fill' && answerText.length === 0) return null
    if (type === 'short' && answerText.length === 0 && keywords.length === 0) return null
    if (type === 'short' && answerText.length === 0 && keywords.length > 0) {
      answerText = [keywords.join('；')]
    }
    options = []
  } else {
    if (type === 'judge' && options.length !== 2) options = ['正确', '错误']
    options = options.slice(0, 6)
    if (options.length < 2) return null
    answer = normalizeAnswerIndices(record, options.length)
    if (type === 'single' || type === 'judge') answer = answer.slice(0, 1)
    if (type === 'single' && answer.length !== 1) return null
    if (type === 'judge' && answer.length !== 1) return null
    if (type === 'multiple' && answer.length < 2) return null
  }

  const fallbackDifficulty: Difficulty =
    config.difficulty === 'mixed' ? 2 : (config.difficulty as Difficulty)
  const difficulty = asDifficulty(record.difficulty, fallbackDifficulty)
  const explanation =
    asText(record.explanation ?? record.analysis ?? record.rationale, MAX_EXPLANATION) ||
    '模型没有附解析，可以回到设置里换一个更稳定的模型，或追问它讲清楚这一步。'
  const tags = asStringList(record.tags, 4, 24)

  const question: Question = {
    id: `${baseId}-${index + 1}`,
    collectionId: 'ai',
    type,
    stem,
    options,
    answer,
    explanation,
    difficulty,
    tags,
  }
  if (type === 'fill' || type === 'short') {
    question.answerText = answerText
    if (type === 'short' && keywords.length > 0) question.keywords = keywords
  }
  return question
}

export function buildAiQuizMessages(config: AiQuizConfig): TutorApiMessage[] {
  const topic = clip(config.topic, 160)
  const count = Math.min(10, Math.max(1, Math.round(config.count)))
  const types: QuestionType[] =
    config.types.length > 0 ? config.types : ['single', 'multiple', 'judge', 'fill', 'short']
  const system = [
    '你是一位严谨、经验丰富的出题老师。请根据用户指定的主题现场出一套可自动批改的练习题。',
    '只输出一个合法 JSON 对象，不要 Markdown 代码围栏，不要任何解释性前后文；JSON 必须是中文内容。',
    'JSON 形状：{"title":"这套卷的标题","questions":[{...}]}。',
    '每道题字段：type、stem、options、answer、answerText、keywords、explanation、difficulty、tags。',
    'type 只能是 single、multiple、judge、fill、short 之一。',
    'answer 是 0 起始的选项下标数组（例如第一个选项是 0）；text 题 options 和 answer 都用空数组 []。',
    'answerText 与 keywords 对选择题一律用空数组 []；填空题 answerText 给可接受答案；简答题给参考答案和关键词。',
    'difficulty 只能是 1、2、3（1 基础、2 进阶、3 挑战）；tags 给 1–3 个短标签。',
    '每题必须有真正能讲清思路的 explanation（至少 30 字），不要写「略」或空泛套话。',
    '题目不要重复考同一个点，不要出现「以上都对」「都不对」这类模糊选项，不要依赖图片或外部资料。',
    '题干、选项和答案必须自洽；出完后在心里逐题核对一遍答案下标与解析是否一致。',
  ].join('\n')

  const typeLines = types.map((type) => `${type}：${TYPE_RULES[type]}`).join('\n')
  const user = [
    `主题 / 知识点：${topic}`,
    `出题数量：${count} 道`,
    `难度：${DIFFICULTY_RULES[config.difficulty] ?? DIFFICULTY_RULES[2]}`,
    `允许的题型（按这个范围分配，尽量覆盖多种题型）：\n${typeLines}`,
    config.extra?.trim() ? `补充要求：${clip(config.extra, 400)}` : '',
    `请严格输出 ${count} 道题，符合上面的 JSON 形状。`,
  ]
    .filter(Boolean)
    .join('\n\n')

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ]
}

/** 解析并净化模型返回的题目，丢掉坏题并保留可用的；一道都没留下时抛错。 */
export function parseAiQuiz(raw: string, config: AiQuizConfig): AiGeneratedQuiz {
  const data = extractAiJson(raw)
  let title = ''
  let list: unknown[] = []
  if (Array.isArray(data)) {
    list = data
  } else if (data && typeof data === 'object') {
    const record = data as Record<string, unknown>
    title = asText(record.title, 80)
    const candidate = record.questions ?? record.items ?? record.problems
    if (Array.isArray(candidate)) list = candidate
    else if (record.stem || record.question) list = [record]
  }
  const baseId = `ai-${Date.now().toString(36)}`
  const questions: Question[] = []
  const seen = new Set<string>()
  let skipped = 0
  let duplicates = 0
  for (const item of list) {
    const question = normalizeQuestion(item, questions.length, config, baseId)
    if (!question) {
      skipped += 1
      continue
    }
    const key = normalizeAnswerText(question.stem)
    if (seen.has(key)) {
      duplicates += 1
      continue
    }
    seen.add(key)
    question.id = `${baseId}-${questions.length + 1}`
    questions.push(question)
  }
  const requested = Math.min(10, Math.max(1, Math.round(config.count)))
  if (questions.length === 0) {
    throw new Error('模型返回的题目格式不合法，一道可用的题也没有解析出来。换一个模型或重试。')
  }
  const valid = questions.slice(0, requested)
  const notes: string[] = []
  if (valid.length < requested) notes.push(`要了 ${requested} 道，模型只给出 ${valid.length} 道可用题。`)
  if (skipped > 0) notes.push(`已丢弃 ${skipped} 道格式不完整的题。`)
  if (duplicates > 0) notes.push(`已去掉 ${duplicates} 道重复题。`)
  return {
    title: title || `${clip(config.topic, 30)} · AI 练习`,
    questions: valid,
    notice: notes.length > 0 ? notes.join(' ') : undefined,
  }
}

export function emptyAnswer(): AiAnswerValue {
  return { selection: [], text: '' }
}

export function isAnsweredValue(answer: AiAnswerValue | undefined): boolean {
  return Boolean(answer && (answer.selection.length > 0 || answer.text.trim().length > 0))
}

export function buildAiGradeMessages(
  questions: Question[],
  answers: Record<string, AiAnswerValue>,
): TutorApiMessage[] {
  const system = [
    '你是一位严格但公平的阅卷老师。请逐题对照参考答案与得分点，给学生作答评分。',
    '不要被字数或套话迷惑：答到关键点才给分，遗漏关键点要指出，自相矛盾或离题要降档。',
    '只输出一个合法 JSON 对象，不要 Markdown 围栏或额外解释：',
    '{"results":[{"id":"题目id","verdict":"correct|partial|wrong","score":0-100,"feedback":"指出得分点与遗漏，不超过 160 字"}]}',
    'verdict 规则：核心要点完整、无实质错误为 correct（80–100 分）；方向对但漏要点或不够准确为 partial（40–79 分）；空白、离题或结论错误为 wrong（0–39 分）。',
    '必须为每个列出的题目各返回一条结果，id 原样照抄；feedback 用简体中文。',
  ].join('\n')
  const items = questions.map((question) => ({
    id: question.id,
    type: typeLabel(question.type),
    stem: clip(question.stem, 1000),
    referenceAnswer: question.answerText ?? [],
    keywords: question.keywords ?? [],
    explanation: clip(question.explanation, 800),
    studentAnswer: clip(answers[question.id]?.text ?? '', 1200),
  }))
  return [
    { role: 'system', content: system },
    { role: 'user', content: JSON.stringify({ items }) },
  ]
}

function deriveVerdict(score: number): AiGradeVerdict {
  if (score >= 80) return 'correct'
  if (score >= 40) return 'partial'
  return 'wrong'
}

/** 解析阅卷 JSON；缺少的题或坏结果不补造，返回给调用方做本地兜底。 */
export function parseAiGradeResults(raw: string): Record<string, AiGrade> {
  const data = extractAiJson(raw)
  let list: unknown[] = []
  if (Array.isArray(data)) list = data
  else if (data && typeof data === 'object') {
    const record = data as Record<string, unknown>
    const candidate = record.results ?? record.grades ?? record.items
    if (Array.isArray(candidate)) list = candidate
  }
  const grades: Record<string, AiGrade> = {}
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const id = typeof record.id === 'string' ? record.id.trim() : ''
    if (!id) continue
    const rawScore = typeof record.score === 'number' ? record.score : Number(record.score)
    const score = Number.isFinite(rawScore) ? Math.max(0, Math.min(100, Math.round(rawScore))) : NaN
    const rawVerdict = typeof record.verdict === 'string' ? record.verdict.trim().toLowerCase() : ''
    const verdict: AiGradeVerdict | null =
      rawVerdict === 'correct' || rawVerdict === 'partial' || rawVerdict === 'wrong'
        ? rawVerdict
        : Number.isFinite(score)
          ? deriveVerdict(score)
          : null
    if (!verdict) continue
    const finalScore = Number.isFinite(score)
      ? score
      : verdict === 'correct'
        ? 100
        : verdict === 'partial'
          ? 60
          : 0
    const feedback =
      asText(record.feedback ?? record.comment ?? record.reason, MAX_FEEDBACK) ||
      (verdict === 'correct' ? '要点完整，判定正确。' : verdict === 'partial' ? '答到了部分要点，仍有遗漏。' : '与参考答案差距较大，建议回看解析。')
    grades[id] = { verdict, score: finalScore, feedback }
  }
  return grades
}

function keywordHits(question: Question, submitted: string): { hit: string[]; missing: string[] } {
  const normalized = normalizeAnswerText(submitted)
  const keywords = question.keywords ?? []
  const hit = keywords.filter((keyword) => normalized.includes(normalizeAnswerText(keyword)))
  const missing = keywords.filter((keyword) => !normalized.includes(normalizeAnswerText(keyword)))
  return { hit, missing }
}

/** 不依赖模型也能给出的兜底判分，用于填空/选择与批改请求失败时的简答题。 */
export function gradeLocally(question: Question, answer: AiAnswerValue | undefined): AiGrade {
  const value = answer ?? emptyAnswer()
  if (!isAnsweredValue(value)) {
    return { verdict: 'unanswered', score: 0, feedback: '这道题没有作答。' }
  }
  const correct = isCorrect(question, value.selection, value.text)
  if (question.type === 'short') {
    if (correct) {
      return { verdict: 'correct', score: 100, feedback: '答到了全部得分点，判定正确。' }
    }
    const { hit, missing } = keywordHits(question, value.text)
    if (hit.length > 0) {
      const ratio = hit.length / Math.max(1, hit.length + missing.length)
      return {
        verdict: 'partial',
        score: Math.max(40, Math.min(79, Math.round(ratio * 100))),
        feedback: `答到了「${hit.join('、')}」，还缺「${missing.join('、')}」。`,
      }
    }
    return {
      verdict: 'wrong',
      score: 0,
      feedback: question.keywords?.length
        ? `没有答到关键词：${question.keywords.join('、')}。参考：${answerLabel(question)}`
        : `与参考答案不一致。参考：${answerLabel(question)}`,
    }
  }
  if (correct) return { verdict: 'correct', score: 100, feedback: '回答正确。' }
  if (question.type === 'fill') {
    return {
      verdict: 'wrong',
      score: 0,
      feedback: `填写错误。可接受答案：${(question.answerText ?? []).join(' / ') || answerLabel(question)}`,
    }
  }
  return {
    verdict: 'wrong',
    score: 0,
    feedback: `回答错误。正确答案：${answerLabel(question)}`,
  }
}

export function gradeLabel(verdict: AiGradeVerdict): string {
  switch (verdict) {
    case 'correct':
      return '正确'
    case 'partial':
      return '部分正确'
    case 'wrong':
      return '错误'
    case 'unanswered':
      return '未作答'
  }
}

export function letterFor(index: number): string {
  return LETTERS[index] ?? String(index + 1)
}
