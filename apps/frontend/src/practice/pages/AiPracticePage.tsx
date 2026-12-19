import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import type { Question, QuestionType } from '../data/types'
import { useAppStore } from '../store/useAppStore'
import { getAiProviderPreset, normalizeTutorSettings } from '../lib/tutor'
import {
  AI_QUESTION_TYPES,
  emptyAnswer,
  gradeLabel,
  gradeLocally,
  isAnsweredValue,
  type AiAnswerValue,
  type AiDifficultyChoice,
  type AiGeneratedQuiz,
  type AiGrade,
  type AiQuizConfig,
} from '../lib/ai/quiz'
import { runAiGeneration, runAiGrading } from '../lib/ai/run'
import {
  addAiRecord,
  loadAiRecords,
  recordFromQuiz,
  removeAiRecord,
  summarizeAiQuiz,
  updateAiRecord,
  type AiPracticeRecord,
} from '../lib/ai/history'
import {
  deleteCloudRecord,
  fetchCloudRecord,
  listCloudRecords,
  uploadAiRecord,
  type CloudRecordDetail,
  type CloudRecordSummary,
} from '../lib/ai/rubbish-sync'
import { answerLabel, formatDuration, typeLabel } from '../lib/quiz'
import { Badge, ProgressBar } from '../components/ui/primitives'
import { PageHeader, SectionHeader } from '../components/ui/sections'
import {
  ArrowRight,
  CircleAlert,
  CircleCheck,
  CircleX,
  Clock,
  Play,
  RotateCcw,
  Settings,
  Sparkles,
  Trash2,
  Upload,
} from '../components/ui/icons'

const TOPIC_IDEAS = [
  '计算机网络 · TCP 拥塞控制',
  '考研英语 · 长难句分析',
  '行测 · 资料分析',
  '高等数学 · 极限与连续',
  '教育心理学 · 学习动机',
]

const ALL_TYPES: QuestionType[] = [...AI_QUESTION_TYPES]
const TYPE_LABELS: Record<QuestionType, string> = {
  single: '单选',
  multiple: '多选',
  judge: '判断',
  fill: '填空',
  short: '简答',
}

const DIFFICULTY_OPTIONS: { value: AiDifficultyChoice; label: string }[] = [
  { value: 'mixed', label: '混合' },
  { value: 1, label: '基础' },
  { value: 2, label: '进阶' },
  { value: 3, label: '挑战' },
]

const COUNT_OPTIONS = [3, 5, 8, 10]

interface SyncMessage {
  tone: 'ok' | 'error' | 'info'
  text: string
}

function difficultyLabel(value: AiDifficultyChoice): string {
  if (value === 'mixed') return '难度混合'
  return value === 1 ? '基础' : value === 2 ? '进阶' : '挑战'
}

function formatRecordTime(ms: number): string {
  try {
    return new Date(ms).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return ''
  }
}

function cloudDetailToRecord(detail: CloudRecordDetail): AiPracticeRecord | null {
  const questions = (Array.isArray(detail.payload.questions) ? detail.payload.questions : []) as Question[]
  if (questions.length === 0) return null
  const answers = (detail.payload.answers ?? {}) as Record<string, AiAnswerValue>
  const grades = (detail.payload.grades ?? {}) as Record<string, AiGrade>
  const computed =
    Object.keys(grades).length > 0
      ? summarizeAiQuiz(questions, answers, grades, detail.duration_sec)
      : null
  return {
    id: detail.client_id,
    createdAt: detail.finished_at_ms,
    finishedAt: detail.finished_at_ms,
    topic: detail.topic,
    title: detail.title || `${detail.topic} · AI 练习`,
    provider: detail.provider,
    model: detail.model,
    difficulty: 'mixed',
    questions,
    answers,
    grades,
    summary: computed ?? {
      total: detail.question_count,
      answered: detail.answered_count,
      correct: detail.correct_count,
      partial: 0,
      wrong: Math.max(0, detail.question_count - detail.correct_count),
      score: Math.round(detail.score),
      accuracy: Math.round(detail.accuracy),
      durationSec: detail.duration_sec,
    },
    uploadedAt: Date.parse(detail.updated_at) || Date.now(),
  }
}

interface ConfirmRequest {
  title: string
  body: string
  confirmLabel: string
  tone?: 'primary' | 'danger'
  onConfirm: () => void | Promise<void>
}

export function AiPracticePage() {
  const settings = useAppStore((state) => state.settings)
  const tutor = normalizeTutorSettings(settings.tutor)
  const providerLabel = getAiProviderPreset(tutor.provider)?.label ?? tutor.provider

  const [topic, setTopic] = useState('')
  const [difficulty, setDifficulty] = useState<AiDifficultyChoice>('mixed')
  const [types, setTypes] = useState<QuestionType[]>(ALL_TYPES)
  const [count, setCount] = useState(5)
  const [extra, setExtra] = useState('')

  const [generating, setGenerating] = useState(false)
  const [genError, setGenError] = useState('')
  const genRun = useRef(0)
  const genAbort = useRef<AbortController | null>(null)

  const [phase, setPhase] = useState<'idle' | 'paper' | 'result'>('idle')
  const [quiz, setQuiz] = useState<AiGeneratedQuiz | null>(null)
  const [answers, setAnswers] = useState<Record<string, AiAnswerValue>>({})
  const [startedAt, setStartedAt] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [notice, setNotice] = useState('')
  const [record, setRecord] = useState<AiPracticeRecord | null>(null)
  const [records, setRecords] = useState<AiPracticeRecord[]>(() => loadAiRecords())
  const [uploadingId, setUploadingId] = useState('')
  const [syncMessage, setSyncMessage] = useState<SyncMessage | null>(null)
  const [resultFilter, setResultFilter] = useState<'all' | 'review'>('all')
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null)
  const confirmCancelRef = useRef<HTMLButtonElement>(null)

  const [cloudOpen, setCloudOpen] = useState(false)
  const [cloudBusy, setCloudBusy] = useState(false)
  const [cloudItems, setCloudItems] = useState<CloudRecordSummary[] | null>(null)
  const [cloudError, setCloudError] = useState('')

  useEffect(() => {
    return () => genAbort.current?.abort()
  }, [])

  useEffect(() => {
    if (!confirm) return
    confirmCancelRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setConfirm(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [confirm])

  const answeredCount = useMemo(
    () => (quiz ? quiz.questions.filter((question) => isAnsweredValue(answers[question.id])).length : 0),
    [answers, quiz],
  )

  const reviewQuestions = useMemo(() => {
    if (!record) return []
    return record.questions
      .map((question, index) => ({ question, index }))
      .filter(({ question }) => {
        const grade = record.grades[question.id] ?? gradeLocally(question, record.answers[question.id])
        return grade.verdict !== 'correct'
      })
  }, [record])

  const scrollToQuestion = (questionId: string) => {
    const target = document.getElementById(`ai-q-${questionId}`)
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const resetPaper = () => {
    setPhase('idle')
    setQuiz(null)
    setRecord(null)
    setAnswers({})
    setGenError('')
    setSubmitError('')
    setNotice('')
    setSyncMessage(null)
    setResultFilter('all')
  }

  const toggleType = (type: QuestionType) => {
    setTypes((current) =>
      current.includes(type) ? current.filter((item) => item !== type) : [...current, type],
    )
  }

  const onGenerate = async (event?: FormEvent) => {
    event?.preventDefault()
    if (generating) return
    const trimmedTopic = topic.trim()
    if (!trimmedTopic) {
      setGenError('先写下想练的主题或知识点，例如「计算机网络 · TCP 拥塞控制」。')
      return
    }
    if (types.length === 0) {
      setGenError('至少选一种题型，否则模型不知道出什么。')
      return
    }
    const runId = ++genRun.current
    const controller = new AbortController()
    genAbort.current = controller
    setGenerating(true)
    setGenError('')
    setSubmitError('')
    setNotice('')
    setSyncMessage(null)
    const config: AiQuizConfig = {
      topic: trimmedTopic,
      count,
      difficulty,
      types,
      extra: extra.trim(),
    }
    const outcome = await runAiGeneration(settings.tutor, config, { signal: controller.signal })
    if (runId !== genRun.current) return
    genAbort.current = null
    setGenerating(false)
    if (!outcome.ok) {
      setGenError(outcome.error)
      return
    }
    const initial: Record<string, AiAnswerValue> = {}
    for (const question of outcome.data.questions) initial[question.id] = emptyAnswer()
    setQuiz(outcome.data)
    setAnswers(initial)
    setStartedAt(Date.now())
    setRecord(null)
    setNotice(outcome.notice ?? '')
    setResultFilter('all')
    setPhase('paper')
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  const cancelGenerate = () => {
    genRun.current += 1
    genAbort.current?.abort()
    genAbort.current = null
    setGenerating(false)
    setGenError('已取消这一轮出题。')
  }

  const updateSelection = (question: Question, optionIndex: number) => {
    if (phase !== 'paper' || submitting) return
    setSubmitError('')
    setAnswers((current) => {
      const previous = current[question.id] ?? emptyAnswer()
      const selection =
        question.type === 'multiple'
          ? previous.selection.includes(optionIndex)
            ? previous.selection.filter((index) => index !== optionIndex)
            : [...previous.selection, optionIndex].sort((a, b) => a - b)
          : [optionIndex]
      return { ...current, [question.id]: { ...previous, selection } }
    })
  }

  const updateText = (questionId: string, text: string) => {
    if (phase !== 'paper' || submitting) return
    setSubmitError('')
    setAnswers((current) => ({
      ...current,
      [questionId]: { ...(current[questionId] ?? emptyAnswer()), text },
    }))
  }

  const onSubmitPaper = async (skipUnansweredConfirm = false) => {
    if (!quiz || submitting) return
    const unanswered = quiz.questions.length - answeredCount
    if (answeredCount === 0) {
      setSubmitError('至少做完一题再交卷。')
      return
    }
    if (unanswered > 0 && !skipUnansweredConfirm) {
      setConfirm({
        title: `还有 ${unanswered} 题没有作答`,
        body: '现在交卷，未作答的题会按 0 分计入本套得分。可以先点答题卡回到空题补完，也可以直接交卷。',
        confirmLabel: '仍然交卷',
        onConfirm: () => onSubmitPaper(true),
      })
      return
    }
    setSubmitting(true)
    setSubmitError('')
    const grades: Record<string, AiGrade> = {}
    const shortAnswered: Question[] = []
    for (const question of quiz.questions) {
      if (question.type === 'short' && isAnsweredValue(answers[question.id])) {
        shortAnswered.push(question)
      } else {
        grades[question.id] = gradeLocally(question, answers[question.id])
      }
    }
    const notes: string[] = []
    if (shortAnswered.length > 0) {
      const outcome = await runAiGrading(settings.tutor, quiz.questions, answers)
      if (outcome.ok) {
        Object.assign(grades, outcome.data)
        if (outcome.notice) notes.push(outcome.notice)
      } else {
        for (const question of shortAnswered) {
          grades[question.id] = gradeLocally(question, answers[question.id])
        }
        notes.push(`AI 批改暂时不可用（${outcome.error}），简答题已按关键词本地判分。`)
      }
    }
    for (const question of quiz.questions) {
      if (!grades[question.id]) grades[question.id] = gradeLocally(question, answers[question.id])
    }
    const nextRecord = recordFromQuiz({
      quiz,
      topic: topic.trim() || quiz.title,
      difficulty,
      provider: tutor.provider ?? 'custom',
      model: tutor.model,
      answers,
      grades,
      startedAt: startedAt || Date.now(),
    })
    setRecord(nextRecord)
    setRecords(addAiRecord(nextRecord))
    setNotice(notes.join(' '))
    setSubmitting(false)
    setResultFilter('all')
    setPhase('result')
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  const openRecord = (target: AiPracticeRecord) => {
    setQuiz({ title: target.title, questions: target.questions })
    setAnswers(target.answers)
    setRecord(target)
    setNotice('')
    setSyncMessage(null)
    setSubmitError('')
    setResultFilter('all')
    setPhase('result')
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  const removeLocalRecord = (id: string) => {
    const target = records.find((item) => item.id === id)
    setConfirm({
      title: '删除这条本机记录？',
      body: `「${target?.title ?? '这套题'}」会从本机移除，已上传到云端的副本不会受影响。`,
      confirmLabel: '删除本机记录',
      tone: 'danger',
      onConfirm: () => {
        const next = removeAiRecord(id)
        setRecords(next)
        if (record?.id === id) resetPaper()
      },
    })
  }

  const uploadRecord = async (target: AiPracticeRecord) => {
    if (uploadingId) return
    setUploadingId(target.id)
    setSyncMessage(null)
    const result = await uploadAiRecord(target)
    setUploadingId('')
    if (result.ok) {
      setRecords(updateAiRecord(target.id, { uploadedAt: result.uploadedAt }))
      setRecord((current) =>
        current && current.id === target.id ? { ...current, uploadedAt: result.uploadedAt } : current,
      )
      setSyncMessage({ tone: 'ok', text: '已上传到 Rubbish。换设备登录后，可在「云端记录」里取回这一套。' })
    } else {
      setSyncMessage({ tone: 'error', text: result.error })
    }
  }

  const loadCloud = async () => {
    if (cloudBusy) return
    setCloudBusy(true)
    setCloudError('')
    const result = await listCloudRecords()
    setCloudBusy(false)
    if (result.ok) {
      setCloudItems(result.items)
      setCloudOpen(true)
    } else {
      setCloudError(result.error)
      setCloudItems([])
      setCloudOpen(true)
    }
  }

  const openCloudRecord = async (clientId: string) => {
    if (cloudBusy) return
    setCloudBusy(true)
    setCloudError('')
    const result = await fetchCloudRecord(clientId)
    setCloudBusy(false)
    if (!result.ok) {
      setCloudError(result.error)
      return
    }
    const converted = cloudDetailToRecord(result.record)
    if (!converted) {
      setCloudError('这条云端记录里没有题目数据，无法打开。')
      return
    }
    openRecord(converted)
  }

  const removeCloudRecord = (clientId: string) => {
    if (cloudBusy) return
    const target = cloudItems?.find((item) => item.client_id === clientId)
    setConfirm({
      title: '删除这条云端记录？',
      body: `云端会移除「${target?.title || target?.topic || '这套题'}」，本机保存的记录不受影响。`,
      confirmLabel: '删除云端记录',
      tone: 'danger',
      onConfirm: async () => {
        setCloudBusy(true)
        const result = await deleteCloudRecord(clientId)
        setCloudBusy(false)
        if (!result.ok) {
          setCloudError(result.error)
          return
        }
        setCloudItems((items) => (items ? items.filter((item) => item.client_id !== clientId) : []))
        setRecords(
          loadAiRecords().map((item) =>
            item.id === clientId ? { ...item, uploadedAt: undefined } : item,
          ),
        )
        if (record?.id === clientId) setRecord({ ...record, uploadedAt: undefined })
      },
    })
  }

  const renderQuestion = (question: Question, index: number, resultMode: boolean) => {
    const answer = answers[question.id] ?? emptyAnswer()
    const grade = resultMode ? (record?.grades[question.id] ?? gradeLocally(question, answer)) : null
    const isText = question.type === 'fill' || question.type === 'short'
    const pickedCorrect =
      grade?.verdict === 'correct' || (grade?.verdict === 'partial' && !isText)
    return (
      <article
        key={question.id}
        id={`ai-q-${question.id}`}
        className={`question-card ai-question${resultMode ? ' ai-question-graded' : ''}`}
      >
        <div className="question-meta">
          <Badge tone="accent">{typeLabel(question.type)}</Badge>
          <Badge tone="neutral">难度 {'●'.repeat(question.difficulty)}</Badge>
          <span className="question-id mono">Q{String(index + 1).padStart(2, '0')}</span>
          {question.tags.map((tag) => (
            <span key={tag} className="ai-question-tag">
              {tag}
            </span>
          ))}
        </div>
        <h2 className="question-stem">{question.stem}</h2>
        <p className="question-hint">
          {question.type === 'multiple'
            ? '多选题：选出全部正确选项'
            : question.type === 'fill'
              ? '填空题：填写答案，交卷后判分'
              : question.type === 'short'
                ? '简答题：写清要点，交卷后由 AI 对照参考答案与关键词批改'
                : '请选择一个答案'}
        </p>

        {isText ? (
          <div className="text-answer">
            {question.type === 'fill' ? (
              <input
                className="text-answer-input"
                type="text"
                value={answer.text}
                onChange={(event) => updateText(question.id, event.target.value)}
                placeholder="在这里填写答案"
                aria-label={`第 ${index + 1} 题填空答案`}
                disabled={resultMode || submitting}
                maxLength={400}
                autoComplete="off"
              />
            ) : (
              <textarea
                className="text-answer-area"
                value={answer.text}
                onChange={(event) => updateText(question.id, event.target.value)}
                rows={5}
                maxLength={1500}
                placeholder="写下你的答案，尽量写出关键步骤与结论"
                aria-label={`第 ${index + 1} 题简答答案`}
                disabled={resultMode || submitting}
              />
            )}
            {!resultMode ? (
              <div className="text-answer-foot">
                <span>{answer.text.length} 字</span>
                <span>作答只随这套记录保存</span>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="options" role="group" aria-label={`第 ${index + 1} 题选项`}>
            {question.options.map((option, optionIndex) => {
              const picked = answer.selection.includes(optionIndex)
              const correctOption = question.answer.includes(optionIndex)
              const state = resultMode
                ? correctOption
                  ? 'correct'
                  : picked
                    ? 'wrong'
                    : 'idle'
                : picked
                  ? 'picked'
                  : 'idle'
              return (
                <button
                  key={optionIndex}
                  type="button"
                  className={`option option-${state}`}
                  onClick={() => updateSelection(question, optionIndex)}
                  aria-pressed={picked}
                  disabled={resultMode || submitting}
                >
                  <span className="option-letter mono">{String.fromCharCode(65 + optionIndex)}</span>
                  <span className="option-text">{option}</span>
                  {resultMode && correctOption ? <CircleCheck className="option-mark" /> : null}
                  {resultMode && picked && !correctOption ? <CircleX className="option-mark" /> : null}
                </button>
              )
            })}
          </div>
        )}

        {resultMode && grade ? (
          <section className={`analysis open ai-grade ai-grade-${grade.verdict}`} aria-label="批改结果">
            <header className="analysis-head">
              <span
                className={
                  grade.verdict === 'correct'
                    ? 'ok'
                    : grade.verdict === 'partial'
                      ? 'ok'
                      : 'bad'
                }
              >
                {grade.verdict === 'correct' ? <CircleCheck /> : <CircleX />}
                {gradeLabel(grade.verdict)} · {grade.score} 分
              </span>
              <span className="analysis-answer">
                {isText ? '参考答案：' : '正确答案：'}
                <strong className="mono">{answerLabel(question)}</strong>
              </span>
              {!pickedCorrect && question.type === 'multiple' && answer.selection.length > 0 ? (
                <span className="ai-your-pick">你选了 {answer.selection.map((i) => String.fromCharCode(65 + i)).join('、')}</span>
              ) : null}
            </header>
            <div className="analysis-body">
              <p className="ai-grade-feedback">
                <strong>{question.type === 'short' ? 'AI 讲评' : '判定'}：</strong>
                {grade.feedback}
              </p>
              {question.type === 'short' && question.keywords?.length ? (
                <p className="analysis-keywords">得分点：{question.keywords.join('、')}</p>
              ) : null}
              {question.type === 'fill' && (question.answerText?.length ?? 0) > 1 ? (
                <p className="analysis-keywords">可接受答案：{question.answerText?.join(' / ')}</p>
              ) : null}
              <h3>解析</h3>
              <p>{question.explanation}</p>
              {question.tags.length > 0 ? (
                <div className="analysis-tags">
                  {question.tags.map((tag) => (
                    <span key={tag}>{tag}</span>
                  ))}
                </div>
              ) : null}
            </div>
          </section>
        ) : null}
      </article>
    )
  }

  return (
    <div className="ai-page">
      <PageHeader
        eyebrow={
          <>
            <Sparkles /> AI 出题
          </>
        }
        title="说出想练的，现场出一套"
        subtitle="用你自己的模型出题，在浏览器里作答与批改。题目和过程默认只留在本机；只有你点「上传记录」，结果才会进 Rubbish 后端。"
        actions={
          <div className={`ai-model-chip ${tutor.configured ? 'is-ready' : 'is-empty'}`}>
            <span className="ai-model-dot" aria-hidden="true" />
            <span>
              <strong>{tutor.configured ? providerLabel : '尚未配置模型'}</strong>
              <small>{tutor.configured ? tutor.model : '可接 Ollama 或任意 OpenAI 兼容接口'}</small>
            </span>
            <Link to="/settings" className="text-link">
              换模型 <ArrowRight />
            </Link>
          </div>
        }
      />

      {!tutor.configured && phase === 'idle' ? (
        <section className="ai-setup-card" aria-label="配置模型">
          <div className="ai-setup-icon">
            <Settings />
          </div>
          <div className="ai-setup-copy">
            <span className="eyebrow">开始前的一步</span>
            <h2 className="serif">先接上你自己的模型</h2>
            <p>
              Rubbish 刷题不内置云端模型，也不收你的 API Key。你可以选 DeepSeek、通义千问、智谱、Kimi、
              硅基流动，或填本机 Ollama / 任意 OpenAI 兼容接口；请求从浏览器直接发出，不经过 Rubbish。
            </p>
            <div className="ai-setup-steps">
              <span>1 · 选一个模型服务</span>
              <span>2 · 填接口地址与模型名</span>
              <span>3 · 有密钥就填 API Key，保存并测试连接</span>
            </div>
          </div>
          <Link to="/settings" className="button button-primary">
            <Settings /> 去配置模型
          </Link>
        </section>
      ) : null}

      {phase === 'idle' ? (
        <div className="ai-layout">
          <div className="ai-main-col">
            <form className="ai-form-card" onSubmit={(event) => void onGenerate(event)}>
              <div className="ai-form-head">
                <div>
                  <span className="eyebrow">出题条件</span>
                  <h2 className="serif">这套题想怎么练</h2>
                </div>
                <span className="ai-form-hint">模型只收到你填的出题条件，不会收到本站题库或历史记录</span>
              </div>

              <label className="ai-field ai-field-topic">
                <span>主题 / 知识点</span>
                <input
                  className="ai-input"
                  type="text"
                  value={topic}
                  onChange={(event) => setTopic(event.target.value)}
                  placeholder="例如：计算机网络 · TCP 拥塞控制"
                  maxLength={120}
                  autoComplete="off"
                  disabled={generating}
                />
              </label>
              <div className="ai-topic-ideas" aria-label="主题示例">
                {TOPIC_IDEAS.map((idea) => (
                  <button
                    key={idea}
                    type="button"
                    className="ai-chip ai-chip-idea"
                    onClick={() => setTopic(idea)}
                    disabled={generating}
                  >
                    {idea}
                  </button>
                ))}
              </div>

              <div className="ai-form-grid">
                <fieldset className="ai-fieldset">
                  <legend>难度</legend>
                  <div className="segmented ai-segmented">
                    {DIFFICULTY_OPTIONS.map((option) => (
                      <button
                        key={String(option.value)}
                        type="button"
                        className={difficulty === option.value ? 'active' : ''}
                        aria-pressed={difficulty === option.value}
                        onClick={() => setDifficulty(option.value)}
                        disabled={generating}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <fieldset className="ai-fieldset">
                  <legend>题量</legend>
                  <div className="segmented ai-segmented">
                    {COUNT_OPTIONS.map((value) => (
                      <button
                        key={value}
                        type="button"
                        className={count === value ? 'active' : ''}
                        aria-pressed={count === value}
                        onClick={() => setCount(value)}
                        disabled={generating}
                      >
                        {value} 题
                      </button>
                    ))}
                  </div>
                </fieldset>
              </div>

              <fieldset className="ai-fieldset">
                <legend>题型（可多选，至少一种）</legend>
                <div className="ai-type-grid">
                  {ALL_TYPES.map((type) => {
                    const active = types.includes(type)
                    return (
                      <button
                        key={type}
                        type="button"
                        className={`ai-type-chip${active ? ' active' : ''}`}
                        aria-pressed={active}
                        onClick={() => toggleType(type)}
                        disabled={generating}
                      >
                        <span className="ai-type-check">{active ? '✓' : ''}</span>
                        {TYPE_LABELS[type]}
                        <small>
                          {type === 'single'
                            ? '四项选一'
                            : type === 'multiple'
                              ? '多项正确'
                              : type === 'judge'
                                ? '对或错'
                                : type === 'fill'
                                  ? '填写答案'
                                  : 'AI 批改'}
                        </small>
                      </button>
                    )
                  })}
                </div>
              </fieldset>

              <label className="ai-field">
                <span>补充要求（可选）</span>
                <textarea
                  className="ai-textarea"
                  rows={3}
                  value={extra}
                  onChange={(event) => setExtra(event.target.value)}
                  placeholder="例如：偏计算与推导，贴近考研真题；不要考同一个知识点；每题给完整步骤"
                  maxLength={300}
                  disabled={generating}
                />
              </label>

              {generating ? (
                <div className="ai-thinking" role="status" aria-live="polite">
                  <span className="ai-thinking-orbit" aria-hidden="true">
                    <Sparkles />
                  </span>
                  <div className="ai-thinking-copy">
                    <strong className="serif">正在请 {providerLabel} 出题…</strong>
                    <span>模型正在按你选的条件写题与解析，通常需要 10–40 秒；取消不会留下残缺记录。</span>
                  </div>
                  <span className="ai-thinking-bars" aria-hidden="true">
                    <i /><i /><i />
                  </span>
                </div>
              ) : null}

              {genError ? (
                <div className="ai-alert ai-alert-error" role="alert">
                  <CircleAlert />
                  <span>{genError}</span>
                </div>
              ) : null}

              <div className="ai-form-actions">
                {generating ? (
                  <>
                    <button type="button" className="button button-primary" disabled>
                      <span className="ai-spinner" aria-hidden="true" /> 正在请模型出题…
                    </button>
                    <button type="button" className="button button-ghost" onClick={cancelGenerate}>
                      取消
                    </button>
                  </>
                ) : (
                  <button type="submit" className="button button-primary" disabled={!tutor.configured}>
                    <Sparkles /> 让 AI 出 {count} 道题
                  </button>
                )}
                <span className="ai-form-model">
                  使用 {tutor.configured ? `${providerLabel} · ${tutor.model}` : '未配置模型'}
                </span>
              </div>
            </form>

            {records.length > 0 ? (
              <section className="ai-history" aria-label="最近 AI 练习">
                <SectionHeader
                  eyebrow="本机记录"
                  title="最近出的卷子"
                  aside={<span className="ai-history-count">{records.length} 套 · 最多留 30 套</span>}
                />
                <div className="ai-history-list">
                  {records.map((item) => (
                    <div className={`ai-history-row${record?.id === item.id ? ' active' : ''}`} key={item.id}>
                      <button type="button" className="ai-history-main" onClick={() => openRecord(item)}>
                        <span className="ai-history-score mono">{item.summary.score}</span>
                        <span className="ai-history-copy">
                          <strong>{item.title}</strong>
                          <small>
                            {item.topic} · {formatRecordTime(item.finishedAt)} · {formatDuration(item.summary.durationSec)}
                          </small>
                        </span>
                        <span className="ai-history-meta">
                          {item.summary.correct}/{item.summary.total} 正确
                          {item.uploadedAt ? <span className="ai-uploaded-badge">已上传</span> : null}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="icon-button ai-history-delete"
                        onClick={() => removeLocalRecord(item.id)}
                        aria-label={`删除本机记录「${item.title}」`}
                      >
                        <Trash2 />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
          </div>

          <aside className="ai-aside">
            <section className="ai-side-card ai-side-boundary">
              <span className="eyebrow">数据边界</span>
              <h3 className="serif">哪些数据会离开浏览器</h3>
              <ul>
                <li>
                  <CircleCheck />
                  <span>
                    出题：只把你填的主题、难度、题型与补充要求发给<strong>你配置的模型</strong>。
                  </span>
                </li>
                <li>
                  <CircleCheck />
                  <span>
                    批改：只把简答题题干、参考答案、关键词与你的作答发给同一个模型；选择题和填空题在本机判。
                  </span>
                </li>
                <li>
                  <CircleCheck />
                  <span>
                    记录：整套题、作答与评分默认只保存在<strong>本机浏览器</strong>，最多 30 套。
                  </span>
                </li>
                <li>
                  <CircleCheck />
                  <span>
                    上传：只有你点「上传记录」才会写入 Rubbish 后端；模型 API Key 既不进记录，也不进备份。
                  </span>
                </li>
              </ul>
            </section>
            <section className="ai-side-card ai-side-cloud">
              <span className="eyebrow">可选同步</span>
              <h3 className="serif">云端记录</h3>
              <p>
                上传过的记录保存在你的 Rubbish 账号下，换设备登录后可以取回。
                不想上传也没关系，整套练习在本地就能完成。
              </p>
              <button
                type="button"
                className="button button-ghost button-sm"
                onClick={() => void loadCloud()}
                disabled={cloudBusy}
              >
                {cloudBusy ? '读取中…' : cloudOpen ? '刷新云端记录' : '查看云端记录'}
              </button>
              {cloudError ? (
                <div className="ai-alert ai-alert-error" role="alert">
                  <CircleAlert />
                  <span>{cloudError}</span>
                </div>
              ) : null}
              {cloudOpen && !cloudError ? (
                <div className="ai-cloud-list">
                  {cloudItems === null ? (
                    <p className="ai-cloud-empty">正在读取…</p>
                  ) : cloudItems.length === 0 ? (
                    <p className="ai-cloud-empty">云端还没有记录。做完一套后点「上传记录」，这里就会出现。</p>
                  ) : (
                    cloudItems.map((item) => (
                      <div className="ai-cloud-row" key={item.client_id}>
                        <button
                          type="button"
                          className="ai-cloud-main"
                          onClick={() => void openCloudRecord(item.client_id)}
                          disabled={cloudBusy}
                        >
                          <strong>{item.title || item.topic}</strong>
                          <small>
                            {formatRecordTime(item.finished_at_ms)} · {item.correct_count}/{item.question_count} 正确 · {Math.round(item.score)} 分
                          </small>
                        </button>
                        <button
                          type="button"
                          className="icon-button"
                          onClick={() => void removeCloudRecord(item.client_id)}
                          aria-label={`删除云端记录「${item.title || item.topic}」`}
                          disabled={cloudBusy}
                        >
                          <Trash2 />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              ) : null}
            </section>
          </aside>
        </div>
      ) : null}

      {phase === 'paper' && quiz ? (
        <div className="ai-paper">
          <header className="ai-paper-head">
            <div className="ai-paper-title">
              <span className="eyebrow">
                <Sparkles /> AI 出的卷子
              </span>
              <h2 className="serif">{quiz.title}</h2>
              <p>
                {topic.trim() || quiz.title} · {quiz.questions.length} 题 · {difficultyLabel(difficulty)} ·{' '}
                {providerLabel} · {tutor.model}
              </p>
            </div>
            <div className="ai-paper-progress">
              <div>
                <strong className="mono">{answeredCount}</strong>
                <span>/ {quiz.questions.length} 已作答</span>
              </div>
              <ProgressBar
                value={(answeredCount / Math.max(1, quiz.questions.length)) * 100}
                label="已作答进度"
              />
            </div>
          </header>
          {notice ? (
            <div className="ai-alert ai-alert-info" role="status">
              <CircleAlert />
              <span>{notice}</span>
            </div>
          ) : null}
          <nav className="ai-answer-sheet" aria-label="答题卡">
            <div className="ai-sheet-head">
              <span className="ai-sheet-title">答题卡</span>
              <span className="ai-sheet-progress mono">
                {answeredCount}/{quiz.questions.length}
              </span>
            </div>
            <div className="ai-sheet-chips">
              {quiz.questions.map((question, index) => {
                const done = isAnsweredValue(answers[question.id])
                return (
                  <button
                    key={question.id}
                    type="button"
                    className={`ai-sheet-chip${done ? ' done' : ''}`}
                    onClick={() => scrollToQuestion(question.id)}
                    aria-label={`第 ${index + 1} 题，${done ? '已作答' : '未作答'}`}
                  >
                    {index + 1}
                  </button>
                )
              })}
            </div>
            <button
              type="button"
              className="button button-primary button-sm ai-sheet-submit"
              onClick={() => void onSubmitPaper()}
              disabled={submitting || answeredCount === 0}
            >
              {submitting ? '批改中…' : '交卷'}
            </button>
          </nav>
          <div className="ai-question-list">
            {quiz.questions.map((question, index) => renderQuestion(question, index, false))}
          </div>
          {submitError ? (
            <div className="ai-alert ai-alert-error" role="alert">
              <CircleAlert />
              <span>{submitError}</span>
            </div>
          ) : null}
          <div className="ai-submit-bar">
            <div>
              <strong className="serif">做完就交卷，AI 来批改</strong>
              <span>
                选择题、填空题在本机判分；简答题由 {providerLabel} 对照关键词评分并写讲评。
              </span>
            </div>
            <div className="ai-submit-actions">
              <button type="button" className="button button-ghost" onClick={resetPaper} disabled={submitting}>
                先不做了
              </button>
              <button
                type="button"
                className="button button-primary"
                onClick={() => void onSubmitPaper()}
                disabled={submitting || answeredCount === 0}
              >
                {submitting ? (
                  <>
                    <span className="ai-spinner" aria-hidden="true" /> 正在批改…
                  </>
                ) : (
                  <>
                    <Play /> 交卷并批改
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {phase === 'result' && record ? (
        <div className="ai-result">
          <section className="ai-result-hero">
            <div className="ai-result-score">
              <span>本套得分</span>
              <strong className="mono">{record.summary.score}</strong>
              <small>/ 100</small>
            </div>
            <div className="ai-result-copy">
              <span className="eyebrow">批改完成 · 本机已保存</span>
              <h2 className="serif">{record.title}</h2>
              <p>
                {record.topic} · {getAiProviderPreset(record.provider)?.label ?? record.provider} ·{' '}
                {record.model || '模型'} · 用时 {formatDuration(record.summary.durationSec)}
              </p>
            </div>
            <div className="ai-result-stats">
              <div>
                <strong className="mono">{record.summary.correct}</strong>
                <span>正确</span>
              </div>
              <div>
                <strong className="mono">{record.summary.partial}</strong>
                <span>部分正确</span>
              </div>
              <div>
                <strong className="mono">{record.summary.wrong}</strong>
                <span>错误 / 未答</span>
              </div>
              <div>
                <strong className="mono">{record.summary.accuracy}%</strong>
                <span>正确率</span>
              </div>
            </div>
          </section>

          {notice ? (
            <div className="ai-alert ai-alert-info" role="status">
              <CircleAlert />
              <span>{notice}</span>
            </div>
          ) : null}
          {syncMessage ? (
            <div className={`ai-alert ai-alert-${syncMessage.tone === 'ok' ? 'ok' : 'error'}`} role="status">
              {syncMessage.tone === 'ok' ? <CircleCheck /> : <CircleAlert />}
              <span>{syncMessage.text}</span>
              {syncMessage.tone === 'error' && syncMessage.text.includes('登录') ? (
                <a href="/login" className="text-link">
                  去登录 <ArrowRight />
                </a>
              ) : null}
            </div>
          ) : null}

          <div className="ai-result-actions">
            <button
              type="button"
              className="button button-primary"
              onClick={() => void uploadRecord(record)}
              disabled={uploadingId === record.id}
            >
              <Upload />
              {uploadingId === record.id
                ? '上传中…'
                : record.uploadedAt
                  ? '已上传 · 重新同步'
                  : '上传记录到 Rubbish'}
            </button>
            <button type="button" className="button button-ghost" onClick={resetPaper}>
              <RotateCcw /> 再出一套
            </button>
            <span className="ai-result-meta">
              <Clock /> 本机记录 {records.length}/30
              {record.uploadedAt ? ' · 云端已保存' : ' · 仅保存在本机'}
            </span>
          </div>

          <div className="ai-result-tabs" role="tablist" aria-label="题目筛选">
            <button
              type="button"
              role="tab"
              aria-selected={resultFilter === 'all'}
              className={resultFilter === 'all' ? 'active' : ''}
              onClick={() => setResultFilter('all')}
            >
              全部题目 <span>{record.questions.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={resultFilter === 'review'}
              className={resultFilter === 'review' ? 'active' : ''}
              onClick={() => setResultFilter('review')}
            >
              只看需回看 <span>{reviewQuestions.length}</span>
            </button>
          </div>

          {resultFilter === 'review' && reviewQuestions.length === 0 ? (
            <div className="ai-review-empty">
              <CircleCheck />
              <div>
                <strong className="serif">这套题全部答对</strong>
                <p>没有部分正确、错误或未作答的题。可以点「再出一套」换个知识点继续练。</p>
              </div>
            </div>
          ) : (
            <div className="ai-question-list">
              {(resultFilter === 'all'
                ? record.questions.map((question, index) => ({ question, index }))
                : reviewQuestions
              ).map(({ question, index }) => renderQuestion(question, index, true))}
            </div>
          )}
        </div>
      ) : null}

      {confirm ? (
        <div className="ai-confirm-scrim">
          <button
            type="button"
            className="ai-confirm-backdrop"
            aria-label="关闭确认框"
            tabIndex={-1}
            onClick={() => setConfirm(null)}
          />
          <div
            className="ai-confirm-card"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="ai-confirm-title"
            aria-describedby="ai-confirm-body"
          >
            <span className={`ai-confirm-icon${confirm.tone === 'danger' ? ' danger' : ''}`}>
              {confirm.tone === 'danger' ? <Trash2 /> : <CircleAlert />}
            </span>
            <div className="ai-confirm-copy">
              <h3 id="ai-confirm-title" className="serif">
                {confirm.title}
              </h3>
              <p id="ai-confirm-body">{confirm.body}</p>
            </div>
            <div className="ai-confirm-actions">
              <button
                ref={confirmCancelRef}
                type="button"
                className="button button-ghost button-sm"
                onClick={() => setConfirm(null)}
              >
                先不
              </button>
              <button
                type="button"
                className={`button button-sm ${confirm.tone === 'danger' ? 'ai-button-danger' : 'button-primary'}`}
                onClick={() => {
                  const action = confirm.onConfirm
                  setConfirm(null)
                  void action()
                }}
              >
                {confirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
