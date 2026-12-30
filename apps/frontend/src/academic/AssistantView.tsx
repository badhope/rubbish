import { PaperDraftSource } from './PaperDraftSource'
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import {
  AlertCircle,
  ArrowRight,
  ArrowUp,
  BookOpenCheck,
  Check,
  ChevronDown,
  Copy,
  Download,
  FileText,
  GitBranch,
  Globe2,
  Loader2,
  MessageSquare,
  Mic,
  Microscope,
  PanelLeft,
  Paperclip,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  Share2,
  Sparkles,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react'
import { Link } from '@tanstack/react-router'
import { createPortal } from 'react-dom'
import { toast } from 'sonner'
import { validationError } from '@/lib/notify'
import { conversationToMarkdown, todayString } from './format'

import { MarkdownContent } from '@/components/common/markdown-content'
import { Button } from '@/components/ui/button'
import { useAuthStore } from '@/lib/auth'
import { cn } from '@/lib/utils'
import {
  deleteSession,
  errorMessage,
  createConversationShare,
  fetchEvidenceTable,
  fetchHistory,
  fetchSessions,
  fetchAgentHealth,
  fetchSettings,
  renameSession,
  setSessionPinned,
  streamAsk,
  forkSession,
  revokeConversationShare,
  submitRunFeedback,
  uploadAttachment,
  type AgentAttachment,
  type AgentRun,
  type AgentSession,
  type AgentStep,
} from './agentApi'

const TOOL_LABELS: Record<string, string> = {
  get_academic_overview: '查看学术总览',
  list_academic_projects: '查看研究项目',
  list_academic_tasks: '查看学术待办',
  list_academic_activities: '查看研究日志',
  list_academic_references: '查看文献库',
  create_academic_activity: '记录研究日志',
  create_academic_task: '新增学术待办',
  update_academic_task_status: '更新待办状态',
  create_academic_project: '新建研究项目',
  add_academic_reference: '保存文献题录',
  format_citation: '格式化引用',
  search_platform: '检索站内知识库',
  read_platform_item: '读取站内内容',
  list_my_submissions: '查看我的投稿',
  read_my_submission: '读取我的投稿',
  list_my_reading_lists: '查看我的收藏',
  list_my_topics: '查看我的论坛主题',
  list_my_practice_records: '查看刷题记录',
  get_now: '读取当前时间',
  web_search: '联网检索',
}

function toolLabel(name?: string): string {
  if (!name) return '调用工具'
  return TOOL_LABELS[name] ?? name
}

type SpeechRecognitionLike = {
  lang: string
  continuous: boolean
  interimResults: boolean
  start: () => void
  stop: () => void
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: (() => void) | null
  onend: (() => void) | null
}

const QUICK_TEMPLATES = [
  { label: '论文提纲', text: '请帮我拟一份论文提纲：先给 3–5 个递进式一级标题，再补每节要回答的核心问题与所需证据。' },
  { label: '文献综述', text: '请按“主题—共识—分歧—空白—研究问题”的结构，帮我梳理这一方向的文献综述框架。' },
  { label: '摘要润色', text: '请润色下面这段摘要，保持信息与数据不变，语气学术克制，并指出逻辑缺口：\n\n' },
  { label: '方法局限', text: '请从样本、测量、因果识别、外部效度四个角度，指出我的研究方法可能被质疑的地方，并给出改进建议。' },
  { label: '回复审稿', text: '请帮我把下面这条审稿意见整理成“审稿意见—修改说明—修改位置”的回复草稿：\n\n' },
]

const SUGGESTIONS = [
  { text: '帮我规划本周的论文写作', hint: '按项目与截止日期拆成可执行步骤' },
  { text: '我有哪些临近截止的待办？', hint: '读你的学术待办，给出优先级建议' },
  { text: '整理我的文献库，推荐下一步阅读', hint: '按阅读状态梳理文献与标签' },
  { text: '用 GB/T 7714 格式化一条参考文献', hint: '把题录直接变成规范引用' },
]

function timeText(iso?: string): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  const sameDay = date.toDateString() === now.toDateString()
  if (sameDay) {
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  }
  return `${date.getMonth() + 1}/${date.getDate()}`
}

function sessionBucket(iso: string): '今天' | '最近七天' | '更早' {
  const ts = new Date(iso).getTime()
  if (Number.isNaN(ts)) return '更早'
  const days = (Date.now() - ts) / 86400000
  if (days < 1) return '今天'
  if (days < 8) return '最近七天'
  return '更早'
}

function ProcessPanel({
  steps,
  thinking,
  streaming,
}: {
  steps: AgentStep[]
  thinking: string[]
  streaming?: boolean
}) {
  const [open, setOpen] = useState(Boolean(streaming))
  useEffect(() => {
    if (streaming) setOpen(true)
  }, [streaming])
  if (!steps.length && !thinking.length) return null
  const running = steps.some((step) => step.status === 'running')
  return (
    <div className="ac-process">
      <button
        type="button"
        className="ac-process-toggle"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
      >
        {running ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        <span>
          {running ? '正在思考与读取资料' : streaming ? '思考过程' : '回答过程'}
          {steps.length > 0 ? ` · ${steps.length} 步` : ''}
        </span>
        <ChevronDown
          className={cn('h-3.5 w-3.5 transition-transform', open && 'rotate-180')}
          aria-hidden="true"
        />
      </button>
      {open && (
        <div className="ac-process-body">
          {thinking.map((note, index) => (
            <p key={`think-${index}`} className="ac-process-note">
              {note}
            </p>
          ))}
          {steps.map((step, index) => (
            <div key={`${step.name}-${index}`} className="ac-step">
              <span className="ac-step-icon" aria-hidden="true">
                {step.status === 'running' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : step.status === 'error' ? (
                  <AlertCircle className="h-3.5 w-3.5" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div className="ac-step-name">
                  {toolLabel(step.name)}
                  {typeof step.duration_ms === 'number' && step.status !== 'running' && (
                    <span className="ac-step-time">{step.duration_ms}ms</span>
                  )}
                </div>
                {step.summary && <p className="ac-step-summary">{step.summary}</p>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function AnswerBlocks({
  run,
  onRegenerate,
  onContinue,
  onFork,
}: {
  run: AgentRun
  onRegenerate?: () => void
  onContinue?: () => void
  onFork?: () => void
}) {
  const [rating, setRating] = useState<number>(run.feedback_rating ?? 0)
  useEffect(() => {
    setRating(run.feedback_rating ?? 0)
  }, [run.id, run.feedback_rating])
  const sendFeedback = async (value: 1 | -1) => {
    if (run.id <= 0) return
    const next: -1 | 0 | 1 = rating === value ? 0 : value
    try {
      await submitRunFeedback(run.id, next)
      setRating(next)
      toast.success(next === 1 ? '感谢反馈：回答有帮助' : next === -1 ? '已记录：回答需要改进' : '已撤销反馈')
    } catch (err) {
      toast.error(errorMessage(err, '反馈提交失败'))
    }
  }
  const steps = run.steps_live ?? run.steps ?? []
  const sources = run.sources ?? []
  const copyAnswer = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
      await navigator.clipboard.writeText(run.answer)
      toast.success('已复制回答')
    } catch {
      toast.error('复制失败，请手动选择文本复制')
    }
  }
  if (!run.answer && !run.error && !run.streaming) return null
  return (
    <div className="ac-assistant-block">
      <ProcessPanel
        steps={steps}
        thinking={run.thinking ? [run.thinking] : []}
        streaming={run.streaming}
      />
      {run.answer && (
        <div className="ac-assistant-answer">
          <MarkdownContent text={run.answer} className="ac-assistant-markdown" />
          {run.streaming && <span className="ac-cursor" aria-hidden="true" />}
        </div>
      )}
      {!run.answer && run.streaming && (
        <div className="ac-thinking-line" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          {run.active_tool ? `正在${toolLabel(run.active_tool)}…` : '正在思考…'}
        </div>
      )}
      {run.error && (
        <div className="ac-run-error" role="alert">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{run.error}</span>
        </div>
      )}
      {run.answer && !run.streaming && (
        <div className="ac-answer-actions">
          <button type="button" className="ac-answer-action" onClick={() => void copyAnswer()}>
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            复制回答
          </button>
          <button
            type="button"
            className={cn('ac-answer-action', rating === 1 && 'is-up')}
            aria-label="回答有帮助"
            aria-pressed={rating === 1}
            onClick={() => void sendFeedback(1)}
          >
            <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
            有帮助
          </button>
          <button
            type="button"
            className={cn('ac-answer-action', rating === -1 && 'is-down')}
            aria-label="回答需要改进"
            aria-pressed={rating === -1}
            onClick={() => void sendFeedback(-1)}
          >
            <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
            需改进
          </button>
          {onRegenerate && (
            <button type="button" className="ac-answer-action" onClick={onRegenerate}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              重新生成
            </button>
          )}
          {onContinue && (
            <button type="button" className="ac-answer-action" onClick={onContinue}>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              继续生成
            </button>
          )}
          {onFork && (
            <button type="button" className="ac-answer-action" onClick={onFork}>
              <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
              从这轮分叉
            </button>
          )}
        </div>
      )}
      {sources.length > 0 && (
        <div className="ac-sources">
          <span className="ac-sources-label">参考来源</span>
          <ul>
            {sources.slice(0, 8).map((source, index) => (
              <li key={`${source.url ?? source.title ?? index}-${index}`}>
                {source.url ? (
                  <a href={source.url} target="_blank" rel="noreferrer noopener">
                    {source.title || source.filename || source.url}
                  </a>
                ) : (
                  <span>{source.title || source.filename || '本地资料'}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function useNarrowViewport(): boolean {
  const [narrow, setNarrow] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false
    return window.matchMedia('(max-width: 860px)').matches
  })
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mql = window.matchMedia('(max-width: 860px)')
    const sync = () => setNarrow(mql.matches)
    sync()
    mql.addEventListener('change', sync)
    return () => mql.removeEventListener('change', sync)
  }, [])
  return narrow
}

export function AssistantView({
  initialPaperId,
  onClearPaper,
  active = true,
  newChatSignal = 0,
  sidebarBrand,
  sidebarNav,
  sidebarFooter,
  onOpenSettings,
}: {
  initialPaperId?: number
  onClearPaper?: () => void
  active?: boolean
  newChatSignal?: number
  sidebarBrand?: ReactNode
  sidebarNav?: ReactNode
  sidebarFooter?: ReactNode
  onOpenSettings?: () => void
}) {
  const authToken = useAuthStore((s) => s.token)
  const user = useAuthStore((s) => s.user)
  const userId = user?.id
  const displayName = user?.display_name || user?.username || '我的账号'
  const displayInitial = Array.from(displayName.trim())[0]?.toUpperCase() || 'R'
  const [sessions, setSessions] = useState<AgentSession[]>([])
  const [sessionsLoading, setSessionsLoading] = useState(true)
  const paperId = initialPaperId
  const [activeThread, setActiveThread] = useState<string | null>(() => {
    if (initialPaperId || typeof window === 'undefined') return null
    return window.localStorage.getItem('rubbish.academic.thread')
  })
  const [runs, setRuns] = useState<AgentRun[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [draft, setDraft] = useState('')
  const [streaming, setStreaming] = useState(false)
  const [webSearch, setWebSearch] = useState(false)
  const [deepResearch, setDeepResearch] = useState(false)
  const [answerMode, setAnswerMode] = useState<'concise' | 'standard' | 'detailed'>('standard')
  const [selectedFiles, setSelectedFiles] = useState<AgentAttachment[]>([])
  const [uploading, setUploading] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)
  const [shareOpen, setShareOpen] = useState(false)
  const [shareDays, setShareDays] = useState(7)
  const [shareBusy, setShareBusy] = useState(false)
  const [shareLink, setShareLink] = useState('')
  const [shareToken, setShareToken] = useState('')
  const [shareExpires, setShareExpires] = useState('')
  const [evidenceOpen, setEvidenceOpen] = useState(false)
  const [evidenceBusy, setEvidenceBusy] = useState(false)
  const [evidenceText, setEvidenceText] = useState('')
  const [evidenceMode, setEvidenceMode] = useState('')
  const [templatesOpen, setTemplatesOpen] = useState(false)
  const [listening, setListening] = useState(false)
  const recognitionRef = useRef<{ stop: () => void } | null>(null)
  const [editingQuestionIndex, setEditingQuestionIndex] = useState<number | null>(null)
  const [editQuestion, setEditQuestion] = useState('')
  const [modelConfigured, setModelConfigured] = useState<boolean | null>(null)
  const [modelName, setModelName] = useState('')
  const [query, setQuery] = useState('')
  const [showJumpLatest, setShowJumpLatest] = useState(false)
  const narrow = useNarrowViewport()
  const isMac =
    typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

  const scrollRef = useRef<HTMLDivElement | null>(null)
  const composerRef = useRef<HTMLTextAreaElement | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const stickToBottomRef = useRef(true)
  const abortRef = useRef<AbortController | null>(null)
  const streamingThreadRef = useRef<string | null>(null)
  const activeThreadRef = useRef<string | null>(activeThread)

  useEffect(() => {
    activeThreadRef.current = activeThread
  }, [activeThread])

  const visibleSessions = useMemo(() => sessions.filter((item) => !item.archived), [sessions])
  const refreshModelState = useCallback(async () => {
    try {
      const [health, settings] = await Promise.all([fetchAgentHealth(), fetchSettings()])
      setModelConfigured(Boolean(health.llm_configured))
      setModelName(health.model || settings.ai_model || '')
    } catch {
      setModelConfigured(null)
    }
  }, [])

  const loadHistory = useCallback(async (threadId: string, silent = false) => {
    if (!silent) setHistoryLoading(true)
    try {
      const data = await fetchHistory(threadId)
      if (activeThreadRef.current === threadId) setRuns(data)
    } catch (err) {
      if (!silent) toast.error(errorMessage(err, '历史记录加载失败'))
    } finally {
      if (!silent) setHistoryLoading(false)
    }
  }, [])

  const refreshSessions = useCallback(
    async (preferThread?: string) => {
      try {
        const data = await fetchSessions()
        setSessions(data)
        const current = preferThread ?? activeThreadRef.current
        if (current && data.some((item) => item.thread_id === current)) {
          // 保持当前会话
        } else if (preferThread) {
          setActiveThread(preferThread)
        } else if (current && !streamingThreadRef.current) {
          const exists = data.some((item) => item.thread_id === current)
          if (!exists) setActiveThread(null)
        }
      } catch (err) {
        toast.error(errorMessage(err, '会话列表加载失败'))
      } finally {
        setSessionsLoading(false)
      }
    },
    [],
  )

  useEffect(() => {
    if (!authToken) return
    void refreshSessions()
    void refreshModelState()
  }, [authToken, userId, refreshSessions, refreshModelState])

  useEffect(() => {
    if (!activeThread) {
      if (!streamingThreadRef.current) setRuns([])
      return
    }
    if (streamingThreadRef.current === activeThread) return
    void loadHistory(activeThread)
  }, [activeThread, loadHistory])

  useEffect(() => {
    if (typeof window === 'undefined') return
    if (paperId) return
    if (activeThread) window.localStorage.setItem('rubbish.academic.thread', activeThread)
    else window.localStorage.removeItem('rubbish.academic.thread')
  }, [activeThread, paperId])

  useEffect(() => {
    if (!active || runs.length === 0) return
    if (!stickToBottomRef.current) return
    const node = scrollRef.current
    if (!node) return
    node.scrollTo({ top: node.scrollHeight, behavior: streaming ? 'auto' : 'smooth' })
  }, [runs, streaming, active])

  useEffect(() => {
    const el = composerRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [draft])

  useEffect(() => {
    if (!active || typeof window === 'undefined') return
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'k' || !(event.metaKey || event.ctrlKey)) return
      if (event.target instanceof HTMLElement) {
        const tag = event.target.tagName
        if (tag === 'INPUT' || tag === 'TEXTAREA' || event.target.isContentEditable) return
      }
      event.preventDefault()
      if (narrow) setSidebarOpen(true)
      window.setTimeout(() => searchRef.current?.focus(), narrow ? 80 : 0)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [active, narrow])

  useEffect(() => () => abortRef.current?.abort(), [])

  const selectSession = (threadId: string) => {
    if (paperId) onClearPaper?.()
    abortRef.current?.abort()
    abortRef.current = null
    streamingThreadRef.current = null
    setStreaming(false)
    activeThreadRef.current = threadId
    setActiveThread(threadId)
    setSidebarOpen(false)
    setQuery('')
    stickToBottomRef.current = true
    setShowJumpLatest(false)
  }

  const newChat = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    streamingThreadRef.current = null
    setStreaming(false)
    activeThreadRef.current = null
    setActiveThread(null)
    setRuns([])
    setSelectedFiles([])
    setSidebarOpen(false)
    setQuery('')
    stickToBottomRef.current = true
    setShowJumpLatest(false)
  }, [])

  useEffect(() => {
    if (newChatSignal > 0) newChat()
  }, [newChatSignal, newChat])

  useEffect(() => {
    if (!active) setSidebarOpen(false)
  }, [active])

  useEffect(() => {
    if (active) void refreshModelState()
  }, [active, refreshModelState])

  const stopStreaming = () => {
    abortRef.current?.abort()
    abortRef.current = null
    streamingThreadRef.current = null
    setStreaming(false)
    setRuns((prev) =>
      prev.map((run, index) =>
        index === prev.length - 1 && run.streaming
          ? {
              ...run,
              streaming: false,
              active_tool: null,
              answer: run.answer || '已停止生成。',
              steps_live: (run.steps_live ?? []).map((step) =>
                step.status === 'running' ? { ...step, status: 'done', summary: step.summary || '已中止' } : step,
              ),
            }
          : run,
      ),
    )
  }

  const performAsk = async ({
    question,
    threadId,
    assistantId,
    regenerate = false,
    replaceLast = false,
    replaceFromRunId = 0,
    attachments = [],
    previousAnswer = '',
  }: {
    question: string
    threadId: string
    assistantId: number
    regenerate?: boolean
    replaceLast?: boolean
    replaceFromRunId?: number
    attachments?: { id: number; filename: string; kind: string }[]
    previousAnswer?: string
  }) => {
    streamingThreadRef.current = threadId
    setStreaming(true)
    const controller = new AbortController()
    abortRef.current = controller
    const patchAssistant = (patch: (run: AgentRun) => AgentRun) => {
      setRuns((prev) => prev.map((run) => (run.id === assistantId ? patch(run) : run)))
    }

    let streamError = ''
    try {
      const final = await streamAsk(
        {
          question,
          thread_id: threadId,
          web_search: webSearch,
          deep_research: deepResearch,
          answer_mode: answerMode,
          regenerate,
          replace_last: replaceLast,
          replace_from_run_id: replaceFromRunId || undefined,
          attachments,
        },
        {
          onText: (delta) => {
            patchAssistant((run) => ({
              ...run,
              answer: run.answer + delta,
              active_tool: null,
            }))
          },
          onTool: (tool) => {
            patchAssistant((run) => {
              const steps = (run.steps_live ?? []).slice()
              const runningIndex = steps.findIndex(
                (step) => step.status === 'running' && step.name === tool.name,
              )
              if (tool.status === 'running') {
                steps.push({
                  name: tool.name ?? 'tool',
                  args: tool.args,
                  status: 'running',
                  summary: tool.summary,
                })
                return { ...run, steps_live: steps, active_tool: tool.name ?? null }
              }
              const doneStep: AgentStep = {
                name: tool.name ?? 'tool',
                args: tool.args,
                status: tool.status === 'error' ? 'error' : 'done',
                summary: tool.summary,
                duration_ms: tool.duration_ms,
              }
              if (runningIndex >= 0) steps[runningIndex] = { ...steps[runningIndex], ...doneStep }
              else steps.push(doneStep)
              return { ...run, steps_live: steps, active_tool: null }
            })
          },
          onThinking: (content) => {
            patchAssistant((run) => ({
              ...run,
              thinking: run.thinking ? `${run.thinking}\n${content}` : content,
            }))
          },
          onError: (message) => {
            streamError = message
          },
        },
        controller.signal,
      )
      if (final) {
        const finalAnswer = typeof final.answer === 'string' ? final.answer : ''
        patchAssistant((run) => ({
          ...run,
          answer: finalAnswer || run.answer,
          error: undefined,
          streaming: false,
          active_tool: null,
          id: typeof final.run_id === 'number' && final.run_id > 0 ? final.run_id : run.id,
          sources: Array.isArray(final.sources) ? (final.sources as AgentRun['sources']) : run.sources,
          tools: Array.isArray(final.tools) ? (final.tools as string[]) : run.tools,
          steps: run.steps_live ?? run.steps,
          steps_live: undefined,
        }))
        if (!regenerate) setSelectedFiles([])
      } else if (!streamError) {
        patchAssistant((run) => ({
          ...run,
          streaming: false,
          active_tool: null,
          answer: run.answer || '这一轮没有收到回答，请稍后再试。',
        }))
      } else {
        patchAssistant((run) => ({
          ...run,
          streaming: false,
          active_tool: null,
          answer: run.answer || previousAnswer,
          error: streamError,
        }))
      }
    } catch (err) {
      const aborted = (err as { name?: string })?.name === 'AbortError'
      if (aborted) {
        patchAssistant((run) => ({
          ...run,
          streaming: false,
          active_tool: null,
          answer: run.answer || previousAnswer || '已停止生成。',
        }))
      } else {
        const message = errorMessage(err, '发送失败，请稍后再试')
        patchAssistant((run) => ({
          ...run,
          streaming: false,
          active_tool: null,
          answer: run.answer || previousAnswer,
          error: message,
        }))
      }
    } finally {
      // 切换会话后可能已开始新一轮请求；只允许结束自己这一轮的流式状态。
      if (abortRef.current === controller) {
        abortRef.current = null
        streamingThreadRef.current = null
        setStreaming(false)
      }
      void refreshSessions(threadId)
    }
  }

  const sendMessage = async (preset?: string) => {
    const question = (preset ?? draft).trim()
    if (!question) {
      if (!preset) toast.message('先写下你想问的问题')
      return
    }
    if (question.length > 2000) {
      validationError('问题最多 2000 字，请精简后再发送')
      return
    }
    if (streaming) return
    if (!preset) setDraft('')
    if (paperId) onClearPaper?.()
    const threadId =
      activeThread ?? `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 14)}`
    const localId = -Date.now()
    const sentFiles = selectedFiles.slice()
    const userRun: AgentRun = {
      id: localId,
      thread_id: threadId,
      question,
      answer: '',
      created_at: new Date().toISOString(),
      attachments: sentFiles.map(({ id, filename, kind }) => ({ id, filename, kind })),
    }
    const assistantRun: AgentRun = {
      id: localId - 1,
      thread_id: threadId,
      question: '',
      answer: '',
      created_at: new Date().toISOString(),
      streaming: true,
      steps_live: [],
      thinking: '',
      active_tool: null,
    }

    stickToBottomRef.current = true
    setShowJumpLatest(false)
    if (!activeThread) {
      activeThreadRef.current = threadId
      setActiveThread(threadId)
      setRuns([userRun, assistantRun])
    } else {
      setRuns((prev) => [...prev, userRun, assistantRun])
    }
    await performAsk({
      question,
      threadId,
      assistantId: assistantRun.id,
      attachments: sentFiles.map(({ id, filename, kind }) => ({ id, filename, kind })),
    })
  }

  const regenerateRun = async (runIndex: number) => {
    if (streaming) return
    const threadId = activeThreadRef.current
    if (!threadId) return
    const assistantRun = runs[runIndex]
    if (!assistantRun || assistantRun.streaming) return
    const isSplit = !assistantRun.question && runIndex > 0 && Boolean(runs[runIndex - 1]?.question)
    const sourceRun = isSplit ? runs[runIndex - 1] : assistantRun
    const question = (assistantRun.question || sourceRun?.question || '').trim()
    if (!question) return
    const attachments = (assistantRun.attachments ?? sourceRun?.attachments ?? []).map(
      ({ id, filename, kind }) => ({ id, filename, kind }),
    )
    const replaceFrom = isSplit ? runIndex - 1 : runIndex
    const localId = -Date.now()
    const previousAnswer = assistantRun.answer
    const pendingRun: AgentRun = {
      id: localId,
      thread_id: threadId,
      question,
      answer: '',
      created_at: sourceRun?.created_at || new Date().toISOString(),
      attachments,
      streaming: true,
      steps_live: [],
      thinking: '',
      active_tool: null,
    }
    stickToBottomRef.current = true
    setShowJumpLatest(false)
    setRuns((prev) => [...prev.slice(0, replaceFrom), pendingRun])
    await performAsk({
      question,
      threadId,
      assistantId: localId,
      regenerate: true,
      attachments,
      previousAnswer,
    })
  }

  const continueRun = async (runIndex: number) => {
    if (streaming) return
    const threadId = activeThreadRef.current
    const source = runs[runIndex]
    if (!threadId || !source || source.streaming) return
    const question = '请接着你上一条回答继续展开，保持原有上下文与结构，不要重复已经写过的内容。'
    const localId = -Date.now()
    const userRun: AgentRun = {
      id: localId,
      thread_id: threadId,
      question,
      answer: '',
      created_at: new Date().toISOString(),
    }
    const assistantRun: AgentRun = {
      id: localId - 1,
      thread_id: threadId,
      question: '',
      answer: '',
      created_at: new Date().toISOString(),
      streaming: true,
      steps_live: [],
      thinking: '',
      active_tool: null,
    }
    stickToBottomRef.current = true
    setShowJumpLatest(false)
    setRuns((prev) => [...prev, userRun, assistantRun])
    await performAsk({ question, threadId, assistantId: assistantRun.id })
  }

  const insertTemplate = (text: string) => {
    setDraft((prev) => {
      const base = prev.trimEnd()
      return base ? `${base}\n\n${text}` : text
    })
    setTemplatesOpen(false)
    window.setTimeout(() => composerRef.current?.focus(), 0)
  }

  const toggleVoiceInput = () => {
    if (listening) {
      recognitionRef.current?.stop()
      setListening(false)
      return
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike
      webkitSpeechRecognition?: new () => SpeechRecognitionLike
    }
    const SpeechRecognitionCtor = w.SpeechRecognition || w.webkitSpeechRecognition
    if (!SpeechRecognitionCtor) {
      toast.message('当前浏览器不支持语音输入，请直接用键盘输入')
      return
    }
    try {
      const recognition = new SpeechRecognitionCtor()
      recognition.lang = 'zh-CN'
      recognition.continuous = false
      recognition.interimResults = false
      recognition.onresult = (event) => {
        const transcript = Array.from(event.results)
          .map((item) => item[0]?.transcript || '')
          .join('')
          .trim()
        if (!transcript) return
        setDraft((prev) => (prev.trimEnd() ? `${prev.trimEnd()} ${transcript}` : transcript))
      }
      recognition.onerror = () => {
        setListening(false)
        toast.error('语音识别失败，请检查麦克风权限')
      }
      recognition.onend = () => {
        recognitionRef.current = null
        setListening(false)
      }
      recognitionRef.current = recognition
      recognition.start()
      setListening(true)
    } catch {
      setListening(false)
      toast.error('无法启动语音输入')
    }
  }

  const generateEvidenceTable = async () => {
    const question = draft.trim()
    if (!question) {
      toast.message('先在输入框写下要检索的问题')
      return
    }
    setEvidenceBusy(true)
    try {
      const res = await fetchEvidenceTable(question)
      if (res.error) {
        toast.error(res.error)
        return
      }
      setEvidenceText(res.markdown || '')
      setEvidenceMode(
        res.retrieval_mode === 'hybrid'
          ? '混合检索（BM25 + 向量）'
          : 'BM25（未配置嵌入，已自动降级）',
      )
      setEvidenceOpen(true)
    } catch (err) {
      toast.error(errorMessage(err, '生成证据表失败'))
    } finally {
      setEvidenceBusy(false)
    }
  }

  const activeSession = useMemo(
    () => sessions.find((item) => item.thread_id === activeThread) ?? null,
    [sessions, activeThread],
  )

  const openShareDialog = () => {
    setShareOpen(true)
    setShareDays(7)
    setShareLink('')
    setShareToken('')
    setShareExpires('')
  }

  const createShareLink = async () => {
    if (!activeSession) return
    setShareBusy(true)
    try {
      const res = await createConversationShare(activeSession.id, shareDays)
      setShareToken(res.token)
      setShareExpires(res.expires_at)
      setShareLink(`${window.location.origin}${res.path}`)
      toast.success('只读分享链接已生成')
    } catch (err) {
      toast.error(errorMessage(err, '生成分享链接失败'))
    } finally {
      setShareBusy(false)
    }
  }

  const copyShareLink = async () => {
    if (!shareLink) return
    try {
      await navigator.clipboard.writeText(shareLink)
      toast.success('分享链接已复制')
    } catch {
      toast.error('复制失败，请手动复制链接')
    }
  }

  const revokeShareLink = async () => {
    if (!shareToken) return
    setShareBusy(true)
    try {
      await revokeConversationShare(shareToken)
      setShareToken('')
      setShareLink('')
      setShareExpires('')
      toast.success('分享链接已撤销')
    } catch (err) {
      toast.error(errorMessage(err, '撤销分享失败'))
    } finally {
      setShareBusy(false)
    }
  }

  const exportConversation = () => {
    if (!runs.length || streaming) return
    const title = activeThread
      ? sessions.find((s) => s.thread_id === activeThread)?.title || '学术对话'
      : '学术对话'
    const blob = new Blob([conversationToMarkdown(title, runs)], {
      type: 'text/markdown;charset=utf-8',
    })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    const safeTitle = title.replace(/[\\/:*?"<>|]/g, ' ').trim().slice(0, 40) || '对话'
    link.href = url
    link.download = `SI6-学术对话-${safeTitle}-${todayString()}.md`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    toast.success('对话已导出')
  }

  const forkFromRun = async (runIndex: number) => {
    if (streaming) return
    const threadId = activeThreadRef.current
    const session = sessions.find((item) => item.thread_id === threadId)
    const run = runs[runIndex]
    if (!threadId || !session || !run || run.id <= 0) return
    try {
      const result = await forkSession(session.id, run.id)
      toast.success(`已从这一轮分叉，复制了 ${result.copied} 轮对话`)
      await refreshSessions(result.thread_id)
      selectSession(result.thread_id)
    } catch (err) {
      toast.error(errorMessage(err, '分叉失败，请稍后再试'))
    }
  }

  const submitEditedQuestion = async (runIndex: number) => {
    const question = editQuestion.trim()
    if (!question) {
      toast.message('先写下你想问的问题')
      return
    }
    if (question.length > 2000) {
      validationError('问题最多 2000 字，请精简后再发送')
      return
    }
    if (streaming) return
    const threadId = activeThreadRef.current
    const previous = runs[runIndex]
    if (!threadId || !previous) return
    const localId = -Date.now()
    const attachments = (previous.attachments ?? []).map(({ id, filename, kind }) => ({ id, filename, kind }))
    const pendingRun: AgentRun = {
      id: localId,
      thread_id: threadId,
      question,
      answer: '',
      created_at: previous.created_at,
      attachments,
      streaming: true,
      steps_live: [],
      thinking: '',
      active_tool: null,
    }
    stickToBottomRef.current = true
    setShowJumpLatest(false)
    setRuns((prev) => [...prev.slice(0, runIndex), pendingRun])
    setEditingQuestionIndex(null)
    setEditQuestion('')
    await performAsk({
      question,
      threadId,
      assistantId: localId,
      regenerate: true,
      replaceLast: false,
      replaceFromRunId: previous.id > 0 ? previous.id : 0,
      attachments,
    })
  }

  const handleComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void sendMessage()
    }
  }

  const handleFilesSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (!files.length) return
    setUploading(true)
    try {
      for (const file of files.slice(0, 5)) {
        try {
          const uploaded = await uploadAttachment(file)
          setSelectedFiles((prev) =>
            prev.some((item) => item.id === uploaded.id) ? prev : [...prev, uploaded],
          )
        } catch (err) {
          toast.error(`${file.name}：${errorMessage(err, '上传失败')}`)
        }
      }
    } finally {
      setUploading(false)
    }
  }

  const beginRename = (session: AgentSession) => {
    setEditingId(session.id)
    setEditTitle(session.title)
    setConfirmDeleteId(null)
  }

  const commitRename = async (session: AgentSession) => {
    const title = editTitle.trim()
    setEditingId(null)
    if (!title || title === session.title) return
    try {
      await renameSession(session.id, title)
      setSessions((prev) =>
        prev.map((item) => (item.id === session.id ? { ...item, title } : item)),
      )
    } catch (err) {
      toast.error(errorMessage(err, '重命名失败'))
    }
  }

  const togglePin = async (session: AgentSession) => {
    const next = !session.pinned
    try {
      await setSessionPinned(session.id, next)
      setSessions((prev) =>
        prev
          .map((item) => (item.id === session.id ? { ...item, pinned: next ? 1 : 0 } : item))
          .sort((a, b) => {
            if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1
            return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
          }),
      )
    } catch (err) {
      toast.error(errorMessage(err, '置顶操作失败'))
    }
  }

  const removeSession = async (session: AgentSession) => {
    setConfirmDeleteId(null)
    try {
      await deleteSession(session.id)
      setSessions((prev) => prev.filter((item) => item.id !== session.id))
      if (activeThreadRef.current === session.thread_id) newChat()
      toast.success('会话已删除')
    } catch (err) {
      toast.error(errorMessage(err, '删除失败'))
    }
  }

  const grouped = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    const matched = visibleSessions
      .filter((item) => !normalized || item.title.toLowerCase().includes(normalized))
      .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
    const pinned = matched.filter((item) => Boolean(item.pinned))
    const rest = matched.filter((item) => !item.pinned)
    const groups: { label: string; items: AgentSession[]; icon?: 'pin' }[] = []
    if (pinned.length > 0) groups.push({ label: '置顶', items: pinned, icon: 'pin' })
    for (const label of ['今天', '最近七天', '更早'] as const) {
      const items = rest.filter((item) => sessionBucket(item.updated_at || item.created_at) === label)
      if (items.length > 0) groups.push({ label, items })
    }
    return groups
  }, [visibleSessions, query])

  const handleMessagesScroll = () => {
    const node = scrollRef.current
    if (!node) return
    const nearBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 72
    stickToBottomRef.current = nearBottom
    setShowJumpLatest(!nearBottom && runs.length > 0)
  }

  const scrollToLatest = () => {
    const node = scrollRef.current
    if (!node) return
    stickToBottomRef.current = true
    setShowJumpLatest(false)
    node.scrollTo({ top: node.scrollHeight, behavior: 'auto' })
  }

  const sidebar = (
    <aside
      className={cn('ac-sidebar', narrow && sidebarOpen && 'is-open')}
      aria-label="奶龙的助手导航与会话"
    >
        <div className="ac-sidebar-head">
          {sidebarBrand}
          <button
            type="button"
            className="ac-sidebar-close"
            aria-label="收起会话列表"
            onClick={() => setSidebarOpen(false)}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="ac-sidebar-top">
          <Button type="button" className="ac-new-chat" onClick={() => { if (paperId) onClearPaper?.(); newChat() }}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            新对话
          </Button>
        </div>
        <div className="ac-sidebar-search-wrap">
          <Search className="h-3.5 w-3.5" aria-hidden="true" />
          <input
            ref={searchRef}
            type="search"
            value={query}
            placeholder="搜索对话"
            aria-label="搜索对话"
            onChange={(event) => setQuery(event.target.value)}
          />
          {query ? (
            <button
              type="button"
              aria-label="清空搜索"
              title="清空搜索"
              onClick={() => {
                setQuery('')
                searchRef.current?.focus()
              }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : (
            <kbd aria-hidden="true">{narrow ? '搜索' : isMac ? '⌘K' : 'Ctrl K'}</kbd>
          )}
        </div>
        <div className="ac-sidebar-scroll">
          {sidebarNav && (
            <div
              className="ac-sidebar-nav-wrap"
              onClick={(event) => {
                if ((event.target as HTMLElement).closest('a, button')) setSidebarOpen(false)
              }}
            >
              {sidebarNav}
            </div>
          )}
          {sessionsLoading ? (
            <div className="ac-sidebar-hint">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> 正在读取会话…
            </div>
          ) : visibleSessions.length === 0 ? (
            <div className="ac-sidebar-empty">
              <MessageSquare className="h-5 w-5" aria-hidden="true" />
              <p>还没有对话记录</p>
              <span>从右侧问一句，会话会自动留在这里。</span>
            </div>
          ) : grouped.length === 0 ? (
            <div className="ac-sidebar-empty">
              <Search className="h-5 w-5" aria-hidden="true" />
              <p>没有找到匹配的对话</p>
              <span>换个关键词，或清空搜索查看全部会话。</span>
              <button type="button" className="ac-sidebar-clear-search" onClick={() => setQuery('')}>
                清空搜索
              </button>
            </div>
          ) : (
            grouped.map((group) => (
              <section key={group.label} className="ac-session-group">
                <h3>
                  {group.icon === 'pin' && <Pin className="h-3 w-3" aria-hidden="true" />}
                  {group.label}
                  <span>{group.items.length}</span>
                </h3>
                <ul>
                  {group.items.map((session) => {
                    const active = session.thread_id === activeThread
                    if (editingId === session.id) {
                      return (
                        <li key={session.id} className="ac-session-item is-editing">
                          <input
                            autoFocus
                            value={editTitle}
                            maxLength={40}
                            onChange={(event) => setEditTitle(event.target.value)}
                            onBlur={() => void commitRename(session)}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') void commitRename(session)
                              if (event.key === 'Escape') setEditingId(null)
                            }}
                          />
                        </li>
                      )
                    }
                    return (
                      <li
                        key={session.id}
                        className={cn('ac-session-item', active && 'is-active')}
                      >
                        {confirmDeleteId === session.id ? (
                          <div className="ac-session-confirm">
                            <span>删除这个会话？</span>
                            <button type="button" onClick={() => setConfirmDeleteId(null)}>
                              取消
                            </button>
                            <button
                              type="button"
                              className="is-danger"
                              // 仅在点击事件里读取会话引用，不在渲染期执行
                              // eslint-disable-next-line react-hooks/refs
                              onClick={() => void removeSession(session)}
                            >
                              删除
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="ac-session-main"
                              // 仅在点击事件里中止旧流并切换引用
                              // eslint-disable-next-line react-hooks/refs
                              onClick={() => selectSession(session.thread_id)}
                              title={session.title}
                            >
                              {session.pinned ? (
                                <Pin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              ) : (
                                <MessageSquare className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              )}
                              <span>{session.title || '新会话'}</span>
                            </button>
                            <div className="ac-session-actions">
                              <button
                                type="button"
                                title={session.pinned ? '取消置顶' : '置顶'}
                                aria-label={session.pinned ? '取消置顶' : '置顶'}
                                onClick={() => void togglePin(session)}
                              >
                                {session.pinned ? (
                                  <PinOff className="h-3.5 w-3.5" />
                                ) : (
                                  <Pin className="h-3.5 w-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                title="重命名"
                                aria-label="重命名"
                                onClick={() => beginRename(session)}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                title="删除"
                                aria-label="删除"
                                onClick={() => setConfirmDeleteId(session.id)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </section>
            ))
          )}
        </div>
        <div className="ac-sidebar-foot">
          <div className="ac-account-card">
            <span className="ac-account-avatar" aria-hidden="true">
              {displayInitial}
            </span>
            <div className="ac-account-copy">
              <strong>{displayName}</strong>
              <span>只读取你的学术资料</span>
            </div>
            <button
              type="button"
              className="ac-account-settings"
              aria-label="助手设置"
              title="助手设置"
              onClick={() => onOpenSettings?.()}
            >
              <Settings2 className="h-4 w-4" aria-hidden="true" />
              <span>设置</span>
            </button>
          </div>
          {sidebarFooter}
        </div>
    </aside>
  )

  return (
    <div className="ac-agent-shell">
      {!narrow && sidebar}
      {narrow &&
        sidebarOpen &&
        createPortal(
          <>
            <button
              type="button"
              className="ac-sidebar-scrim"
              aria-label="关闭会话列表"
              onClick={() => setSidebarOpen(false)}
            />
            {sidebar}
          </>,
          document.body,
        )}

      <section className="ac-chat-panel">
        <h1 className="sr-only">奶龙的助手</h1>
        <header className="ac-chat-top">
          <button
            type="button"
            className="ac-sidebar-toggle"
            aria-label="打开会话列表"
            onClick={() => setSidebarOpen(true)}
          >
            <PanelLeft className="h-4 w-4" />
          </button>
          <div className="ac-chat-title">
            <span className="ac-kicker">奶龙的助手</span>
            <h2>{activeThread ? sessions.find((s) => s.thread_id === activeThread)?.title || '学术对话' : '新的学术对话'}</h2>
          </div>
          <div className="ac-chat-top-actions">
            {modelConfigured === false && (
              <button
                type="button"
                className="ac-model-pill is-warn"
                onClick={() => onOpenSettings?.()}
              >
                <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                配置模型
              </button>
            )}
            {modelConfigured === true && (
              <span className="ac-model-pill" title={modelName || '模型已配置'}>
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                {modelName || '模型已就绪'}
              </span>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="sm:hidden"
              aria-label="新对话"
              title="新对话"
              onClick={() => { if (paperId) onClearPaper?.(); newChat() }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </Button>
            {activeSession && runs.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="分享对话"
                title="生成只读分享链接"
                disabled={streaming}
                onClick={openShareDialog}
              >
                <Share2 className="h-4 w-4" />
              </Button>
            )}
            {runs.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="导出对话"
                title="导出为 Markdown"
                disabled={streaming}
                onClick={exportConversation}
              >
                <Download className="h-4 w-4" />
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="助手设置"
              title="助手设置"
              onClick={() => onOpenSettings?.()}
            >
              <Settings2 className="h-4 w-4" />
            </Button>
          </div>
        </header>

        <div className="ac-messages-wrap">
        <div
          ref={scrollRef}
          className="ac-messages"
          aria-live="polite"
          onScroll={handleMessagesScroll}
        >
          {historyLoading ? (
            <div className="ac-center-hint">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> 正在载入对话…
            </div>
          ) : runs.length === 0 ? (
            <div className="ac-welcome">
              <span className="ac-welcome-mark" aria-hidden="true">
                <Sparkles className="h-6 w-6" />
              </span>
              <h2>把研究里的事，交给奶龙的助手</h2>
              <p>
                它能读懂你的研究项目、日志、待办与文献库，也能帮你梳理论文结构、润色段落、整理引用格式。
                所有读写只发生在你的账号里。
              </p>
              <div className="ac-suggestions">
                {SUGGESTIONS.map((item) => (
                  <button
                    key={item.text}
                    type="button"
                    disabled={streaming}
                    onClick={() => void sendMessage(item.text)}
                  >
                    <strong>{item.text}</strong>
                    <span>{item.hint}</span>
                  </button>
                ))}
              </div>
              <Link to="/practice" className="ac-plugin-card">
                <span className="ac-plugin-card-icon" aria-hidden="true">
                  <BookOpenCheck className="h-4 w-4" />
                </span>
                <span className="ac-plugin-card-copy">
                  <span className="ac-plugin-card-kicker">专项插件</span>
                  <strong>刷题专项</strong>
                  <span>刷题、组卷、错题复习与 AI 出题，作为助手的一项专项能力。</span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              </Link>
            </div>
          ) : (
            <div className="ac-thread">
              {runs.map((run, index) => {
                // 历史记录把一问一答存在同一条 run 里；本地流式则拆成两条临时 run。
                const showAssistant =
                  !run.question ||
                  Boolean(run.answer || run.error || run.streaming || run.thinking || run.steps?.length)
                return (
                  <Fragment key={`${run.id}-${index}`}>
                    {run.question ? (
                      <div className="ac-turn ac-turn-user">
                        {editingQuestionIndex === index ? (
                          <div className="ac-user-edit">
                            <textarea
                              autoFocus
                              value={editQuestion}
                              maxLength={2000}
                              rows={3}
                              aria-label="编辑提问"
                              onChange={(event) => setEditQuestion(event.target.value)}
                              onKeyDown={(event) => {
                                if (event.key === 'Escape') {
                                  setEditingQuestionIndex(null)
                                  setEditQuestion('')
                                }
                                if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                                  event.preventDefault()
                                  void submitEditedQuestion(index)
                                }
                              }}
                            />
                            <div className="ac-user-edit-actions">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingQuestionIndex(null)
                                  setEditQuestion('')
                                }}
                              >
                                取消
                              </button>
                              <button
                                type="button"
                                className="is-primary"
                                disabled={streaming || !editQuestion.trim()}
                                onClick={() => void submitEditedQuestion(index)}
                              >
                                保存并重发
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="ac-user-bubble">
                              {run.attachments && run.attachments.length > 0 && (
                                <div className="ac-inline-files">
                                  {run.attachments.map((file) => (
                                    <span key={file.id}>
                                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                                      {file.filename}
                                    </span>
                                  ))}
                                </div>
                              )}
                              <p>{run.question}</p>
                            </div>
                            <div className="ac-user-meta">
                              <time>{timeText(run.created_at)}</time>
                              <button
                                type="button"
                                className="ac-user-copy"
                                aria-label="复制提问"
                                title="复制提问"
                                onClick={() => {
                                  void navigator.clipboard?.writeText(run.question).then(
                                    () => toast.success('已复制提问'),
                                    () => toast.error('复制失败，请手动选择文本复制'),
                                  )
                                }}
                              >
                                <Copy className="h-3 w-3" aria-hidden="true" />
                                复制提问
                              </button>
                              {!streaming && !run.streaming && run.id > 0 && (
                                <button
                                  type="button"
                                  className="ac-user-copy"
                                  aria-label="编辑这一问并重发"
                                  title="编辑这一问题并从该轮重发"
                                  onClick={() => {
                                    setEditingQuestionIndex(index)
                                    setEditQuestion(run.question)
                                  }}
                                >
                                  <Pencil className="h-3 w-3" aria-hidden="true" />
                                  编辑重发
                                </button>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    ) : null}
                    {showAssistant ? (
                      <div className="ac-turn ac-turn-assistant">
                        <span className="ac-avatar" aria-hidden="true">
                          <Sparkles className="h-4 w-4" />
                        </span>
                        <AnswerBlocks
                          run={run}
                          onRegenerate={
                            index === runs.length - 1 && !streaming && !run.streaming
                              ? () => void regenerateRun(index)
                              : undefined
                          }
                          onContinue={
                            index === runs.length - 1 && !streaming && !run.streaming && run.answer
                              ? () => void continueRun(index)
                              : undefined
                          }
                          onFork={
                            !streaming && !run.streaming && run.id > 0 && activeThread
                              ? () => void forkFromRun(index)
                              : undefined
                          }
                        />
                      </div>
                    ) : null}
                  </Fragment>
                )
              })}
            </div>
          )}
        </div>
        {showJumpLatest && (
          <button
            type="button"
            className="ac-jump-latest"
            aria-label="回到最新消息"
            title="回到最新消息"
            onClick={scrollToLatest}
          >
            <ArrowRight className="h-3.5 w-3.5 rotate-90" aria-hidden="true" />
            回到最新
          </button>
        )}
        </div>

        <div className="ac-composer-wrap">
          {active && paperId && (
            <PaperDraftSource
              id={paperId}
              draft={draft}
              onDismiss={() => onClearPaper?.()}
              onInsert={(text) => {
                setDraft(text)
                onClearPaper?.()
                window.requestAnimationFrame(() => composerRef.current?.focus())
              }}
            />
          )}
          {selectedFiles.length > 0 && (
            <div className="ac-composer-files">
              {selectedFiles.map((file) => (
                <span key={file.id} className="ac-file-chip">
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{file.filename}</span>
                  <button
                    type="button"
                    aria-label={`移除 ${file.filename}`}
                    onClick={() =>
                      setSelectedFiles((prev) => prev.filter((item) => item.id !== file.id))
                    }
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="ac-composer">
            <textarea
              ref={composerRef}
              value={draft}
              rows={1}
              maxLength={2000}
              placeholder="问问你的研究：论文结构、文献梳理、待办安排、引用格式…"
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={handleComposerKeyDown}
              disabled={streaming}
              aria-label="输入学术问题"
            />
            <div className="ac-composer-bar">
              <div className="ac-composer-tools">
                <input
                  ref={fileInputRef}
                  type="file"
                  hidden
                  multiple
                  accept=".txt,.md,.csv,.json,.pdf,.png,.jpg,.jpeg,.webp,.gif"
                  onChange={(event) => void handleFilesSelected(event)}
                />
                <div className="ac-template-wrap">
                  <button
                    type="button"
                    className={cn('ac-toggle-btn', templatesOpen && 'is-on')}
                    aria-expanded={templatesOpen}
                    aria-haspopup="menu"
                    title="插入学术快捷模板（追加到现有正文之后）"
                    onClick={() => setTemplatesOpen((value) => !value)}
                  >
                    <BookOpenCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    模板
                  </button>
                  {templatesOpen && (
                    <div className="ac-template-pop" role="menu" aria-label="快捷模板">
                      <p className="ac-template-title">快捷模板 · 追加到输入框</p>
                      {QUICK_TEMPLATES.map((item) => (
                        <button
                          key={item.label}
                          type="button"
                          role="menuitem"
                          className="ac-template-item"
                          onClick={() => insertTemplate(item.text)}
                        >
                          <strong>{item.label}</strong>
                          <span>{item.text.slice(0, 46)}…</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  className={cn('ac-toggle-btn', listening && 'is-on')}
                  title={listening ? '停止语音输入' : '语音输入（浏览器支持时可用）'}
                  aria-label={listening ? '停止语音输入' : '语音输入'}
                  aria-pressed={listening}
                  disabled={streaming}
                  onClick={toggleVoiceInput}
                >
                  <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                  {listening ? '聆听中' : '语音'}
                </button>
                <button
                  type="button"
                  className="ac-tool-btn"
                  title="上传资料（文本 / PDF / 图片，最多 8MB）"
                  aria-label="上传资料"
                  disabled={uploading || streaming}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {uploading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Paperclip className="h-4 w-4" />
                  )}
                </button>
                <button
                  type="button"
                  className={cn('ac-toggle-btn', webSearch && 'is-on')}
                  title="让助手联网检索并给出来源"
                  aria-pressed={webSearch}
                  onClick={() => setWebSearch((value) => !value)}
                >
                  <Globe2 className="h-3.5 w-3.5" aria-hidden="true" />
                  联网
                </button>
                <button
                  type="button"
                  className={cn('ac-toggle-btn', deepResearch && 'is-on')}
                  title="多角度检索并输出研究报告"
                  aria-pressed={deepResearch}
                  onClick={() => setDeepResearch((value) => !value)}
                >
                  <Microscope className="h-3.5 w-3.5" aria-hidden="true" />
                  深度
                </button>
                <button
                  type="button"
                  className="ac-toggle-btn"
                  title="按输入的问题从知识库汇总证据表（Markdown）"
                  disabled={evidenceBusy || !draft.trim()}
                  onClick={() => void generateEvidenceTable()}
                >
                  {evidenceBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  证据表
                </button>
                <select
                  aria-label="回答长度"
                  className="ac-mode-select"
                  value={answerMode}
                  onChange={(event) =>
                    setAnswerMode(event.target.value as 'concise' | 'standard' | 'detailed')
                  }
                >
                  <option value="concise">简洁</option>
                  <option value="standard">标准</option>
                  <option value="detailed">详尽</option>
                </select>
              </div>
              {streaming ? (
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  className="ac-stop-btn"
                  aria-label="停止"
                  title="停止生成"
                  onClick={stopStreaming}
                >
                  <Square className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              ) : (
                <Button
                  type="button"
                  size="icon"
                  className="ac-send-btn"
                  aria-label="发送"
                  title="发送"
                  onClick={() => void sendMessage()}
                  disabled={!draft.trim() || uploading}
                >
                  <ArrowUp className="h-4 w-4" aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>
          <p className="ac-composer-note">
            Enter 发送，Shift + Enter 换行。助手会先查你的学术资料再回答，不会编造记录或文献。
          </p>
        </div>
      </section>

      {evidenceOpen &&
        createPortal(
          <div
            className="ac-share-scrim"
            role="presentation"
            onClick={(event) => {
              if (event.target === event.currentTarget) setEvidenceOpen(false)
            }}
          >
            <div className="ac-share-dialog" role="dialog" aria-modal="true" aria-label="证据表">
              <div className="ac-share-head">
                <div>
                  <span className="ac-kicker">证据表 · {evidenceMode}</span>
                  <h3>知识库证据汇总</h3>
                </div>
                <button
                  type="button"
                  className="ac-share-close"
                  aria-label="关闭证据表"
                  onClick={() => setEvidenceOpen(false)}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <textarea
                className="ac-evidence-text"
                readOnly
                aria-label="证据表 Markdown"
                value={evidenceText}
                rows={11}
                onFocus={(event) => event.currentTarget.select()}
              />
              <div className="ac-share-actions">
                <button
                  type="button"
                  className="ac-share-primary"
                  onClick={() => {
                    void navigator.clipboard.writeText(evidenceText).then(
                      () => toast.success('证据表已复制'),
                      () => toast.error('复制失败，请手动复制'),
                    )
                  }}
                >
                  <Copy className="h-3.5 w-3.5" /> 复制 Markdown
                </button>
                <button
                  type="button"
                  className="ac-share-link"
                  onClick={() => {
                    setDraft(evidenceText)
                    setEvidenceOpen(false)
                    toast.success('已填入输入框，可继续编辑后发送')
                  }}
                >
                  填入输入框
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {shareOpen &&
        createPortal(
          <div
            className="ac-share-scrim"
            role="presentation"
            onClick={(event) => {
              if (event.target === event.currentTarget) setShareOpen(false)
            }}
          >
            <div className="ac-share-dialog" role="dialog" aria-modal="true" aria-label="只读分享对话">
              <div className="ac-share-head">
                <div>
                  <span className="ac-kicker">只读分享</span>
                  <h3>把这段对话分享给同伴</h3>
                </div>
                <button
                  type="button"
                  className="ac-share-close"
                  aria-label="关闭分享窗口"
                  onClick={() => setShareOpen(false)}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="ac-share-hint">
                生成一个匿名可读的只读快照，包含当前问答与来源，不暴露你的账号、附件与工作区。链接到期自动失效，也可以随时手动撤销。
              </p>
              {!shareLink ? (
                <>
                  <div className="ac-share-expiry" role="group" aria-label="有效期">
                    {[1, 7, 30].map((days) => (
                      <button
                        key={days}
                        type="button"
                        className={cn('ac-share-day', shareDays === days && 'is-on')}
                        aria-pressed={shareDays === days}
                        onClick={() => setShareDays(days)}
                      >
                        {days} 天
                      </button>
                    ))}
                  </div>
                  <div className="ac-share-actions">
                    <button
                      type="button"
                      className="ac-share-primary"
                      disabled={shareBusy}
                      onClick={() => void createShareLink()}
                    >
                      {shareBusy ? '生成中…' : '生成只读链接'}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="ac-share-result">
                    <input
                      readOnly
                      aria-label="分享链接"
                      value={shareLink}
                      onFocus={(event) => event.currentTarget.select()}
                    />
                    <button type="button" className="ac-share-primary" onClick={() => void copyShareLink()}>
                      <Copy className="h-3.5 w-3.5" /> 复制
                    </button>
                  </div>
                  <p className="ac-share-meta">
                    有效期比至 {new Date(shareExpires).toLocaleString('zh-CN')}，到期后自动失效。
                  </p>
                  <div className="ac-share-actions">
                    <a className="ac-share-link" href={shareLink} target="_blank" rel="noreferrer">
                      打开只读页
                    </a>
                    <button
                      type="button"
                      className="ac-share-revoke"
                      disabled={shareBusy}
                      onClick={() => void revokeShareLink()}
                    >
                      撤销链接
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}
