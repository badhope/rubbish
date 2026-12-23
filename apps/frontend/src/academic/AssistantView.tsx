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
  BookOpenCheck,
  Brain,
  Check,
  ChevronDown,
  Copy,
  FileText,
  Globe2,
  Loader2,
  MessageSquare,
  Microscope,
  PanelLeft,
  Paperclip,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Settings2,
  Sparkles,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { Link } from '@tanstack/react-router'
import { createPortal } from 'react-dom'
import { toast } from 'sonner'
import { validationError } from '@/lib/notify'

import { MarkdownContent } from '@/components/common/markdown-content'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useAuthStore } from '@/lib/auth'
import { cn } from '@/lib/utils'
import {
  addMemory,
  deleteAttachment,
  deleteMemory,
  deleteSession,
  errorMessage,
  fetchAttachments,
  fetchHistory,
  fetchMemory,
  fetchSessions,
  fetchAgentHealth,
  fetchSettings,
  probeModels,
  renameSession,
  saveSettings,
  setSessionPinned,
  streamAsk,
  suggestMemories,
  uploadAttachment,
  type AgentAttachment,
  type AgentMemory,
  type AgentRun,
  type AgentSession,
  type AgentSettings,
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
}: {
  run: AgentRun
  onRegenerate?: () => void
}) {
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
          {onRegenerate && (
            <button type="button" className="ac-answer-action" onClick={onRegenerate}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              重新生成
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
  active = true,
  newChatSignal = 0,
  sidebarBrand,
  sidebarNav,
  sidebarFooter,
}: {
  active?: boolean
  newChatSignal?: number
  sidebarBrand?: ReactNode
  sidebarNav?: ReactNode
  sidebarFooter?: ReactNode
}) {
  const authToken = useAuthStore((s) => s.token)
  const userId = useAuthStore((s) => s.user?.id)
  const [sessions, setSessions] = useState<AgentSession[]>([])
  const [sessionsLoading, setSessionsLoading] = useState(true)
  const [activeThread, setActiveThread] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null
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
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [modelConfigured, setModelConfigured] = useState<boolean | null>(null)
  const [modelName, setModelName] = useState('')
  const narrow = useNarrowViewport()

  const scrollRef = useRef<HTMLDivElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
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
    if (activeThread) window.localStorage.setItem('rubbish.academic.thread', activeThread)
    else window.localStorage.removeItem('rubbish.academic.thread')
  }, [activeThread])

  useEffect(() => {
    if (!active || runs.length === 0) return
    const node = scrollRef.current
    if (!node) return
    node.scrollTo({ top: node.scrollHeight, behavior: streaming ? 'auto' : 'smooth' })
  }, [runs, streaming, active])

  useEffect(() => () => abortRef.current?.abort(), [])

  const selectSession = (threadId: string) => {
    abortRef.current?.abort()
    abortRef.current = null
    streamingThreadRef.current = null
    setStreaming(false)
    activeThreadRef.current = threadId
    setActiveThread(threadId)
    setSidebarOpen(false)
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
  }, [])

  useEffect(() => {
    if (newChatSignal > 0) newChat()
  }, [newChatSignal, newChat])

  useEffect(() => {
    if (!active) setSidebarOpen(false)
  }, [active])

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
    attachments = [],
    previousAnswer = '',
  }: {
    question: string
    threadId: string
    assistantId: number
    regenerate?: boolean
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
    const ordered = visibleSessions.slice().sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1
      return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
    })
    const groups: { label: string; items: AgentSession[] }[] = [
      { label: '今天', items: [] },
      { label: '最近七天', items: [] },
      { label: '更早', items: [] },
    ]
    for (const item of ordered) {
      const label = sessionBucket(item.updated_at || item.created_at)
      groups.find((group) => group.label === label)?.items.push(item)
    }
    return groups.filter((group) => group.items.length > 0)
  }, [visibleSessions])

  const sidebar = (
    <aside
      className={cn('ac-sidebar', narrow && sidebarOpen && 'is-open')}
      aria-label="学术助手导航与会话"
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
          <Button type="button" className="ac-new-chat" onClick={newChat}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            新对话
          </Button>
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
          ) : grouped.length === 0 ? (
            <div className="ac-sidebar-empty">
              <MessageSquare className="h-5 w-5" aria-hidden="true" />
              <p>还没有对话记录</p>
              <span>从右侧问一句，会话会自动留在这里。</span>
            </div>
          ) : (
            grouped.map((group) => (
              <section key={group.label} className="ac-session-group">
                <h3>{group.label}</h3>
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
          <button type="button" onClick={() => setSettingsOpen(true)}>
            <Brain className="h-4 w-4" aria-hidden="true" />
            助手设置
          </button>
          <span>只读取你自己的学术资料</span>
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
        <h1 className="sr-only">Rubbish 学术助手</h1>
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
            <span className="ac-kicker">Rubbish 学术助手</span>
            <h2>{activeThread ? sessions.find((s) => s.thread_id === activeThread)?.title || '学术对话' : '新的学术对话'}</h2>
          </div>
          <div className="ac-chat-top-actions">
            {modelConfigured === false && (
              <button
                type="button"
                className="ac-model-pill is-warn"
                onClick={() => setSettingsOpen(true)}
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
              onClick={newChat}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="助手设置"
              title="助手设置"
              onClick={() => setSettingsOpen(true)}
            >
              <Settings2 className="h-4 w-4" />
            </Button>
          </div>
        </header>

        <div ref={scrollRef} className="ac-messages" aria-live="polite">
          {historyLoading ? (
            <div className="ac-center-hint">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> 正在载入对话…
            </div>
          ) : runs.length === 0 ? (
            <div className="ac-welcome">
              <span className="ac-welcome-mark" aria-hidden="true">
                <Sparkles className="h-6 w-6" />
              </span>
              <h2>把研究里的事，交给学术助手</h2>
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
                  <span>刷题、组卷、错题复习与 AI 出题，作为学术助手的一项专项能力。</span>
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
                        <time>{timeText(run.created_at)}</time>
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
                        />
                      </div>
                    ) : null}
                  </Fragment>
                )
              })}
            </div>
          )}
        </div>

        <div className="ac-composer-wrap">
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
                <Button type="button" size="sm" variant="outline" onClick={stopStreaming}>
                  <Square className="h-3.5 w-3.5" aria-hidden="true" />
                  停止
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void sendMessage()}
                  disabled={!draft.trim() || uploading}
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  发送
                </Button>
              )}
            </div>
          </div>
          <p className="ac-composer-note">
            Enter 发送，Shift + Enter 换行。助手会先查你的学术资料再回答，不会编造记录或文献。
          </p>
        </div>
      </section>

      <AssistantSettingsDialog
        open={settingsOpen}
        onOpenChange={(open) => {
          setSettingsOpen(open)
          if (!open) void refreshModelState()
        }}
        onModelSaved={() => {
          void refreshModelState()
        }}
      />
    </div>
  )
}

function AssistantSettingsDialog({
  open,
  onOpenChange,
  onModelSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onModelSaved: () => void
}) {
  const [tab, setTab] = useState<'ai' | 'memory' | 'files'>('ai')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [settings, setSettings] = useState<AgentSettings>({})
  const [baseUrl, setBaseUrl] = useState('')
  const [model, setModel] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [enabled, setEnabled] = useState(true)
  const [models, setModels] = useState<string[]>([])
  const [probing, setProbing] = useState(false)
  const [memories, setMemories] = useState<AgentMemory[]>([])
  const [memoryDraft, setMemoryDraft] = useState('')
  const [memorySuggestions, setMemorySuggestions] = useState<string[]>([])
  const [suggesting, setSuggesting] = useState(false)
  const [files, setFiles] = useState<AgentAttachment[]>([])
  const [busyId, setBusyId] = useState<number | null>(null)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true)
    setMemorySuggestions([])
    void (async () => {
      try {
        const [settingsData, memoryData, fileData] = await Promise.allSettled([
          fetchSettings(),
          fetchMemory(),
          fetchAttachments(),
        ])
        if (cancelled) return
        if (settingsData.status === 'fulfilled') {
          const data = settingsData.value
          setSettings(data)
          setBaseUrl(data.ai_base_url ?? '')
          setModel(data.ai_model ?? '')
          setEnabled(data.ai_enabled !== 'off')
          setApiKey('')
          setModels([])
        }
        if (memoryData.status === 'fulfilled') setMemories(memoryData.value)
        if (fileData.status === 'fulfilled') setFiles(fileData.value)
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [open])

  const saveAi = async () => {
    setSaving(true)
    try {
      const updates: Record<string, string> = {
        ai_base_url: baseUrl.trim(),
        ai_model: model.trim(),
        ai_enabled: enabled ? 'on' : 'off',
      }
      if (apiKey.trim() && apiKey.trim() !== '********') updates.ai_api_key = apiKey.trim()
      const saved = await saveSettings(updates)
      setSettings(saved)
      setApiKey('')
      onModelSaved()
      toast.success('AI 配置已保存，下一轮对话生效')
    } catch (err) {
      toast.error(errorMessage(err, '保存失败，请检查配置'))
    } finally {
      setSaving(false)
    }
  }

  const probeAvailableModels = async () => {
    if (!baseUrl.trim()) {
      toast.message('先填写模型端点 Base URL')
      return
    }
    setProbing(true)
    try {
      const result = await probeModels(baseUrl, apiKey)
      if (!result.ok) {
        toast.error(result.error || '没有拉到模型列表，请检查端点与 API Key')
        return
      }
      setModels(result.models)
      toast.success(`已获取 ${result.models.length} 个模型，可在模型名称输入框中选择`)
    } catch (err) {
      toast.error(errorMessage(err, '拉取模型列表失败，请检查端点与 API Key'))
    } finally {
      setProbing(false)
    }
  }

  const fillPreset = (base: string, presetModel: string) => {
    setBaseUrl(base)
    if (!model.trim()) setModel(presetModel)
    setModels([])
  }

  const submitMemory = async () => {
    const content = memoryDraft.trim()
    if (!content) return
    setSaving(true)
    try {
      await addMemory(content)
      setMemoryDraft('')
      setMemories(await fetchMemory())
      toast.success('已记住')
    } catch (err) {
      toast.error(errorMessage(err, '保存失败'))
    } finally {
      setSaving(false)
    }
  }

  const rememberSuggestion = async (content: string) => {
    const text = content.trim()
    if (!text || saving) return
    setSaving(true)
    try {
      await addMemory(text)
      setMemories(await fetchMemory())
      setMemorySuggestions((prev) => prev.filter((item) => item !== text))
      toast.success('已记住')
    } catch (err) {
      toast.error(errorMessage(err, '保存失败'))
    } finally {
      setSaving(false)
    }
  }

  const suggestMemoryItems = async () => {
    if (suggesting) return
    setSuggesting(true)
    try {
      const result = await suggestMemories()
      if (!result.ok) {
        toast.error(result.error || '暂时没有可归纳的记忆')
        return
      }
      setMemorySuggestions(result.suggestions)
      if (result.suggestions.length === 0) toast.message('没有归纳出新的长期记忆')
    } catch (err) {
      toast.error(errorMessage(err, '归纳失败，请稍后再试'))
    } finally {
      setSuggesting(false)
    }
  }

  const removeMemoryItem = async (item: AgentMemory) => {
    setBusyId(item.id)
    try {
      await deleteMemory(item.id)
      setMemories((prev) => prev.filter((m) => m.id !== item.id))
    } catch (err) {
      toast.error(errorMessage(err, '删除失败'))
    } finally {
      setBusyId(null)
    }
  }

  const removeFile = async (file: AgentAttachment) => {
    setBusyId(file.id)
    try {
      await deleteAttachment(file.id)
      setFiles((prev) => prev.filter((item) => item.id !== file.id))
      toast.success('资料已删除')
    } catch (err) {
      toast.error(errorMessage(err, '删除失败'))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="ac-settings-dialog sm:max-w-[620px]">
        <DialogHeader>
          <DialogTitle>学术助手设置</DialogTitle>
          <DialogDescription>
            这里只影响你自己的学术助手账号；API Key 仅用于本账号的模型请求，不会公开展示。
          </DialogDescription>
        </DialogHeader>
        <div className="ac-settings-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'ai'}
            className={tab === 'ai' ? 'is-active' : undefined}
            onClick={() => setTab('ai')}
          >
            AI 回答
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'memory'}
            className={tab === 'memory' ? 'is-active' : undefined}
            onClick={() => setTab('memory')}
          >
            <Brain className="h-3.5 w-3.5" aria-hidden="true" /> 长期记忆
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'files'}
            className={tab === 'files' ? 'is-active' : undefined}
            onClick={() => setTab('files')}
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" /> 已上传资料
          </button>
        </div>

        {loading ? (
          <div className="ac-settings-loading">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> 正在读取设置…
          </div>
        ) : tab === 'ai' ? (
          <div className="ac-settings-pane">
            <div className="ac-provider-presets">
              <span>快速填入</span>
              <button
                type="button"
                onClick={() => fillPreset('https://api.deepseek.com/v1', 'deepseek-chat')}
              >
                DeepSeek
              </button>
              <button
                type="button"
                onClick={() =>
                  fillPreset('https://dashscope.aliyuncs.com/compatible-mode/v1', 'qwen-plus')
                }
              >
                通义千问
              </button>
            </div>
            <label className="ac-field">
              <span>模型端点 Base URL</span>
              <input
                value={baseUrl}
                aria-label="模型端点 Base URL"
                placeholder="例如 https://api.deepseek.com/v1"
                onChange={(event) => {
                  setBaseUrl(event.target.value)
                  setModels([])
                }}
                autoComplete="off"
              />
              <small>兼容 OpenAI Chat Completions 的国内端点即可；留空则使用站点默认地址。</small>
            </label>
            <div className="ac-field">
              <span>模型名称</span>
              <div className="ac-model-row">
                <input
                  value={model}
                  aria-label="模型名称"
                  placeholder="例如 deepseek-chat"
                  list="ac-model-options"
                  onChange={(event) => setModel(event.target.value)}
                  autoComplete="off"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void probeAvailableModels()}
                  disabled={probing || !baseUrl.trim()}
                >
                  {probing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  拉取模型
                </Button>
              </div>
              <datalist id="ac-model-options">
                {models.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
              <small>
                {models.length > 0
                  ? `已获取 ${models.length} 个可用模型，点开输入框即可选择，也可手动填写。`
                  : '可手动填写，或点“拉取模型”从你的端点获取列表。'}
              </small>
            </div>
            <label className="ac-field">
              <span>API Key</span>
              <input
                type="password"
                aria-label="API Key"
                value={apiKey}
                placeholder={settings.ai_api_key ? '已配置（留空保持不变）' : '填入你的模型 API Key'}
                onChange={(event) => setApiKey(event.target.value)}
                autoComplete="new-password"
              />
              <small>密钥会加密保存在你账号的独立数据空间里，页面不会回显明文。</small>
            </label>
            <label className="ac-check-line">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(event) => setEnabled(event.target.checked)}
              />
              <span>启用 AI 回答</span>
            </label>
            <div className="ac-settings-actions">
              <Button type="button" onClick={() => void saveAi()} disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                保存 AI 配置
              </Button>
            </div>
          </div>
        ) : tab === 'memory' ? (
          <div className="ac-settings-pane">
            <div className="ac-memory-add">
              <input
                value={memoryDraft}
                maxLength={200}
                placeholder="例如：我的论文题目是……，每周三晚上写论文"
                onChange={(event) => setMemoryDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    void submitMemory()
                  }
                }}
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => void submitMemory()}
                disabled={saving || !memoryDraft.trim()}
              >
                记住
              </Button>
            </div>
            <p className="ac-pane-hint">助手会在之后的回答里参考这些长期信息；你可以随时删除单条。</p>
            <div className="ac-memory-tools">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void suggestMemoryItems()}
                disabled={suggesting || saving || loading}
              >
                {suggesting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                从最近对话归纳
              </Button>
              <span>只生成建议，点「记住」后才会保存。</span>
            </div>
            {memorySuggestions.length > 0 && (
              <ul className="ac-memory-suggest-list" aria-label="长期记忆建议">
                {memorySuggestions.map((text) => (
                  <li key={text}>
                    <span>{text}</span>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void rememberSuggestion(text)}
                    >
                      记住
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {memories.length === 0 ? (
              <div className="ac-pane-empty">还没有长期记忆。把稳定的研究习惯或背景记下来，助手会记得更久。</div>
            ) : (
              <ul className="ac-memory-list">
                {memories.map((item) => (
                  <li key={item.id}>
                    <span>{item.content}</span>
                    <button
                      type="button"
                      aria-label="删除这条记忆"
                      disabled={busyId === item.id}
                      onClick={() => void removeMemoryItem(item)}
                    >
                      {busyId === item.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <div className="ac-settings-pane">
            <p className="ac-pane-hint">
              在对话输入框里上传的文本、PDF 和图片会出现在这里；文本类资料会进入你的知识库，供后续提问参考。
            </p>
            {files.length === 0 ? (
              <div className="ac-pane-empty">
                <Upload className="h-5 w-5" aria-hidden="true" />
                还没有上传资料。回到对话，点输入框左侧的回形针添加。
              </div>
            ) : (
              <ul className="ac-files-list">
                {files.map((file) => (
                  <li key={file.id}>
                    <span className="ac-file-ico" aria-hidden="true">
                      <FileText className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <strong>{file.filename}</strong>
                      <span>
                        {file.kind || 'text'}
                        {typeof file.size === 'number' ? ` · ${Math.max(1, Math.round(file.size / 1024))} KB` : ''}
                        {file.indexed
                          ? ' · 已入知识库'
                          : file.kind === 'image'
                            ? ' · 仅附件'
                            : ' · 未入知识库'}
                      </span>
                    </div>
                    <button
                      type="button"
                      aria-label={`删除 ${file.filename}`}
                      disabled={busyId === file.id}
                      onClick={() => void removeFile(file)}
                    >
                      {busyId === file.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}