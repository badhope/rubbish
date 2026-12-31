import { refreshGrowth } from '@/hooks/api/refresh-growth'
import { MedalButton } from '@/components/growth/medal'
import { useXpBubble } from '@/components/growth/xp-bubble'
import { lazy, Suspense, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { createFileRoute, Link, useLocation, useNavigate, useSearch } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Bookmark,
  ChevronDown,
  ChevronRight,
  BarChart3,
  CircleHelp,
  Clock3,
  Eye,
  Filter,
  Flame,
  Flag,
  GraduationCap,
  ImagePlus,
  Lock,
  Megaphone,
  MessageSquare,
  Pin,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  ThumbsUp,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { validationError } from '@/lib/notify'
import { api } from '@/lib/api'
import { TOOLBOX_CATEGORY_DOT } from '@/lib/toolbox-category'
import { uploadForumImage } from '@/lib/forum'
import { mediaThumb } from '@/lib/media'
import { extractError } from '@/lib/utils'
import { useAuth } from '@/hooks/use-auth'
import { PageHeader } from '@/components/common/page-header'
import { EmptyState, ErrorState, InlineLoading, LoadingSkeleton } from '@/components/common/state'
import { Reveal } from '@/components/motion/reveal'
import { Pagination } from '@/components/common/pagination'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { WantButton } from '@/components/forum/want-button'
import { ClaimButton } from '@/components/forum/claim-button'
import { FORUM_COPY } from '@/lib/forum-copy'
import { SurveyComposer, emptySurveyQuestions, type SurveyQuestionDraft } from '@/components/forum/survey-composer'
import { ModerationBadge } from '@/components/forum/moderation-status'
import { Badge } from '@/components/ui/badge'
import { ForumStarterCard } from '@/components/forum/forum-starter-card'
import { MarginQuote } from '@/components/margins/margin-quote'
import { parseLocator, locatorPath } from '@/lib/locator'
import { recordNumber } from '@/lib/evidence'
import { detectLang, type Passage } from '@/lib/margins'

const ForumEditor = lazy(() =>
  import('@/components/forum/forum-editor').then((m) => ({
    default: m.ForumEditor,
  })),
)
const FeedbackBoardPage = lazy(() =>
  import('@/components/forum/feedback-board').then((m) => ({
    default: m.FeedbackBoardPage,
  })),
)

export const Route = createFileRoute('/forum/')({
  component: ForumListPage,
})

interface ForumTopic {
  xp_awarded?: number
  id: number
  title: string
  body: string
  board_id: number
  board_slug: string
  board_name: string | null
  is_fictional: boolean
  cover_image_url?: string | null
  board_path: string | null
  is_pinned: boolean
  is_featured?: boolean
  is_locked: boolean
  kind?: 'discussion' | 'question'
  reply_count: number
  answer_count?: number
  accepted_reply_id?: number | null
  view_count?: number
  created_at: string
  last_reply_at: string | null
  paper_id: number | null
  project?: { url: string; stack?: string | null; focus?: string | null } | null
  project_accepted_count?: number
  toolbox_item?: { slug: string; name: string; category: string } | null
  passage?: Passage | null
  has_passage?: boolean
  moderation_status?: string | null
  risk_score?: number | null
  review_eta_at?: string | null
  author: {
    primary_badge?: import('@/lib/types').DisplayMedal | null
    id: number
    username: string
    display_name?: string | null
    avatar_url?: string | null
  } | null
  anonymous?: boolean
  reactions?: Record<string, number>
  viewer_reactions?: string[]
  viewer_following?: boolean
  viewer_unread?: boolean
}

interface BoardNode {
  id: number
  parent_id: number | null
  slug: string
  name: string
  description: string | null
  topics: number
  total_topics: number
  last_active: string | null
  children: BoardNode[]
}

function collectBoards(nodes: BoardNode[], depth = 0): Array<BoardNode & { depth: number; path: string }> {
  return nodes.flatMap((node) => [
    {
      ...node,
      depth,
      path: `${'　'.repeat(depth)}${depth ? '└ ' : ''}${node.name}`,
    },
    ...collectBoards(node.children, depth + 1),
  ])
}

/** 相对时间：讨论列表的活跃信号比绝对时间更直观。 */
function fmtRelative(iso: string): string {
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return ''
  const minutes = Math.floor((Date.now() - t) / 60000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days} 天前`
  return new Date(iso).toLocaleDateString('zh-CN')
}

function plainExcerpt(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[#>*_~`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const FORUM_DRAFT_KEY = 'rubbish:forum-draft:v1'
const WEEKLY_PROMPT = '你最近一次推翻重写，是因为什么？'
const ADMISSIONS_RECRUIT_BODY = `单位 / 城市：
研究方向：
名额与层次（硕士 / 博士 / 博士后 / 研究助理）：
开始时间：
要求（背景、技能、语言）：
支持（资助、远程、联合培养）：
申请方式与截止时间：`
const ADMISSIONS_SEEK_BODY = `方向：
教育背景：
技能与作品（论文 / 代码 / 项目链接）：
可开始时间：
希望的合作方式（全日制 / 联合培养 / 远程）：
联系方式：`

interface ForumDraft {
  title: string
  body: string
  kind?: 'discussion' | 'question'
  board_id: number | null
  paper_id: number | null
  is_fictional: boolean
  cover_image_url?: string | null
  project_url?: string
  project_stack?: string
  project_focus?: string
}

function readForumDraft(): ForumDraft | null {
  try {
    const raw = window.localStorage.getItem(FORUM_DRAFT_KEY)
    if (!raw) return null
    const value = JSON.parse(raw) as Partial<ForumDraft>
    if (typeof value.title !== 'string' || typeof value.body !== 'string') return null
    return {
      title: value.title,
      body: value.body,
      kind: value.kind === 'question' ? 'question' : 'discussion',
      board_id: typeof value.board_id === 'number' ? value.board_id : null,
      paper_id: typeof value.paper_id === 'number' ? value.paper_id : null,
      is_fictional: value.is_fictional === true,
      cover_image_url: typeof value.cover_image_url === 'string' ? value.cover_image_url : null,
      project_url: typeof value.project_url === 'string' ? value.project_url : '',
      project_stack: typeof value.project_stack === 'string' ? value.project_stack : '',
      project_focus: typeof value.project_focus === 'string' ? value.project_focus : '',
    }
  } catch {
    return null
  }
}

function saveForumDraft(draft: ForumDraft) {
  try {
    if (!draft.title.trim() && !draft.body.trim()) {
      window.localStorage.removeItem(FORUM_DRAFT_KEY)
      return
    }
    window.localStorage.setItem(FORUM_DRAFT_KEY, JSON.stringify(draft))
  } catch {
    // 本机存储不可用时，草稿自动保存静默降级。
  }
}

type ForumSort = 'latest' | 'hot' | 'useful' | 'unanswered' | 'following' | 'featured'
type ForumKind = 'all' | 'question' | 'discussion'

interface ReplyHit {
  reply_id: number
  topic_id: number
  topic_title: string
  excerpt: string
  author_name: string
  author_username?: string | null
  created_at: string
}

/** 搜标题/正文之外，再看一眼楼层里有没有人提到同一个词。 */
function ReplyHits({ keyword }: { keyword: string }) {
  const q = keyword.trim()
  const hitsQ = useQuery<ReplyHit[]>({
    queryKey: ['forum', 'reply-search', q],
    queryFn: async () => (await api.get<ReplyHit[]>('/forum/search/replies', { params: { q } })).data,
    enabled: q.length >= 2,
  })
  if (q.length < 2 || !hitsQ.data?.length) return null
  return (
    <section className="mt-6 border-t pt-4">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h3 className="text-[13px] font-semibold">楼层里也有人提到</h3>
        <span className="text-[11px] text-muted-foreground">最多 8 条，按最近说的时间排</span>
      </div>
      <ul className="divide-y rounded-lg border">
        {hitsQ.data.map((hit) => (
          <li key={hit.reply_id}>
            <Link
              to="/forum/$topicId"
              params={{ topicId: String(hit.topic_id) }}
              search={{ reply: hit.reply_id }}
              className="block px-3 py-2.5 transition-colors hover:bg-primary/[0.03]"
            >
              <p className="line-clamp-2 text-[13px] leading-relaxed">{hit.excerpt}</p>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground">
                <span className="truncate">《{hit.topic_title}》</span>
                <span aria-hidden>·</span>
                <span>{hit.author_name}</span>
                <span aria-hidden>·</span>
                <span className="tabular-nums">{fmtRelative(hit.created_at)}</span>
              </p>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

function ForumListPage() {
  const showXp = useXpBubble()
  const here = useLocation({ select: (location) => location.href })
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { isAuthenticated } = useAuth()
  const search = useSearch({ strict: false }) as {
    board?: string
    page?: number
    paperId?: number | string
    paperTitle?: string
    prompt?: string
    locator?: string
    sort?: string
    kind?: string
    q?: string
    stack?: string
    view?: string
    compose?: number
    ask?: string
  }
  const view = search.view === 'feedback' ? 'feedback' : 'list'
  // 「写作讨论」已并入「记录与复盘」：旧链接（收藏、外链）仍带着
  // ?board=discussion，直接映射过去，别让人落到一个空板块。
  const boardSlug = search.board === 'discussion' ? 'study' : (search.board ?? 'all')
  const page = search.page ?? 1
  const sort: ForumSort =
    search.sort === 'hot'
      ? 'hot'
      : search.sort === 'useful'
        ? 'useful'
        : search.sort === 'featured'
          ? 'featured'
          : search.sort === 'unanswered'
            ? 'unanswered'
            : search.sort === 'following'
              ? 'following'
              : boardSlug === 'tools'
                ? 'useful'
                : 'latest'
  const kindFilter: ForumKind =
    search.kind === 'question' ? 'question' : search.kind === 'discussion' ? 'discussion' : 'all'
  const keyword = search.q ?? ''
  const stackFilter = search.stack ?? ''
  const [queryInput, setQueryInput] = useState(keyword)

  useEffect(() => {
    setQueryInput(keyword)
  }, [keyword])

  const paperId = search.paperId ? Number(search.paperId) : null
  const paperTitle = search.paperTitle ?? ''
  const discussionPrompt = search.prompt?.trim() ?? ''
  const locator =
    parseLocator(search.locator) ?? parseLocator(new URLSearchParams(window.location.search).get('locator'))
  const paperDraftBody = (pid: number) =>
    locator
      ? `[${recordNumber(pid)} ¶${locator.number}](${locatorPath(pid, locator)})\n\n`
      : `作品链接：/catalog/${pid}\n\n${discussionPrompt ? `先回应这个问题：${discussionPrompt}\n\n` : ''}`

  const [open, setOpen] = useState(false)
  const pendingComposerSeedRef = useRef<
    | {
        title?: string
        body?: string
        boardId?: number | null
        kind?: 'discussion' | 'question'
      }
    | null
    | undefined
  >(undefined)
  // Round 11 review: on a phone the search field took a row of its own before any thread.
  // It now opens from the filter row, and stays open whenever the address carries a query.
  const [searchOpen, setSearchOpen] = useState(Boolean(keyword))
  const [boardPickerOpen, setBoardPickerOpen] = useState(false)
  const titleRef = useRef<HTMLTextAreaElement>(null)
  const bodyRef = useRef<HTMLTextAreaElement>(null)
  const [form, setForm] = useState({
    kind: 'discussion' as 'discussion' | 'question',
    title: paperId ? `讨论：${(paperTitle || `作品 #${paperId}`).slice(0, 170)}` : '',
    body: paperId ? paperDraftBody(paperId) : '',
    board_id: null as number | null,
    paper_id: paperId,
    is_fictional: false,
    cover_image_url: null as string | null,
    project_url: '',
    project_stack: '',
    project_focus: '',
    bounty_points: 0,
  })
  const [draftSavedAt, setDraftSavedAt] = useState<Date | null>(null)
  const [pollEnabled, setPollEnabled] = useState(false)
  const [pollQuestion, setPollQuestion] = useState('')
  const [pollOptions, setPollOptions] = useState(['', ''])
  const [pollMultiple, setPollMultiple] = useState(false)
  const [surveyEnabled, setSurveyEnabled] = useState(false)
  const [surveyQuestions, setSurveyQuestions] = useState<SurveyQuestionDraft[]>(emptySurveyQuestions)
  const [surveyAnonymous, setSurveyAnonymous] = useState(false)
  const coverInputRef = useRef<HTMLInputElement>(null)
  const [coverUploading, setCoverUploading] = useState(false)

  // 封面走投稿同一套图片端点，MIME/大小/魔数校验都复用它；这里只管把地址塞进表单。
  const uploadCover = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setCoverUploading(true)
    try {
      const url = await uploadForumImage(file)
      setForm((prev) => ({ ...prev, cover_image_url: url }))
    } catch (err) {
      toast.error(extractError(err, '封面上传失败'))
    } finally {
      setCoverUploading(false)
    }
  }

  useEffect(() => {
    if (!open) return
    const hasText = form.title.trim().length > 0 || form.body.trim().length > 0
    if (!hasText) {
      setDraftSavedAt(null)
      return
    }
    const timer = window.setTimeout(() => {
      saveForumDraft(form)
      setDraftSavedAt(new Date())
    }, 400)
    return () => window.clearTimeout(timer)
  }, [form, open])

  // 草稿跨标签页同步：另一个标签页发布/修改草稿后，这里也跟上（storage 事件只在其它标签触发）。
  useEffect(() => {
    if (!open) return
    const onStorage = (event: StorageEvent) => {
      if (event.key !== FORUM_DRAFT_KEY) return
      const incoming = readForumDraft()
      if (!incoming) return
      setForm((prev) => ({
        ...prev,
        title: incoming.title,
        body: incoming.body,
        kind: incoming.kind ?? prev.kind,
      }))
      setDraftSavedAt(new Date())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [open])

  const boardsQ = useQuery({
    queryKey: ['forum', 'boards'],
    queryFn: async () => (await api.get('/forum/boards')).data,
  })
  const boardTree: BoardNode[] = boardsQ.data?.tree ?? []
  const allBoards = collectBoards(boardTree)
  const leafBoards = allBoards.filter((b) => b.children.length === 0)

  // 不强制用户选分区：留空时由后端按标题/正文自动归类，降低发帖门槛。
  const activeBoard = boardSlug === 'all' ? null : allBoards.find((b) => b.slug === boardSlug)
  // 子版选中时，父版块页签仍要保持高亮；否则用户会以为自己离开了招生分区。
  const boardWithin = (slug: string, rootSlug: string): boolean => {
    let board = allBoards.find((b) => b.slug === slug)
    while (board) {
      if (board.slug === rootSlug) return true
      const parentId = board.parent_id
      if (!parentId) break
      board = allBoards.find((b) => b.id === parentId)
    }
    return false
  }
  const admissionsRoot = allBoards.find((b) => b.slug === 'admissions')
  const admissionsRecruit = allBoards.find((b) => b.slug === 'admissions-recruit')
  const admissionsSeek = allBoards.find((b) => b.slug === 'admissions-seek')
  const inAdmissions = boardWithin(boardSlug, 'admissions')

  const listQ = useQuery({
    queryKey: ['forum', 'topics', boardSlug, page, sort, kindFilter, keyword, stackFilter],
    queryFn: async () =>
      (
        await api.get('/forum/topics', {
          params: {
            ...(boardSlug === 'all' ? {} : { board: boardSlug }),
            page,
            page_size: 20,
            sort,
            ...(kindFilter === 'all' ? {} : { kind: kindFilter }),
            ...(keyword ? { q: keyword } : {}),
            ...(stackFilter && boardSlug === 'projects' ? { stack: stackFilter } : {}),
          },
        })
      ).data,
  })

  const createMut = useMutation({
    mutationFn: async () => {
      const board = leafBoards.find((item) => item.id === form.board_id)
      const { project_url, project_stack, project_focus, ...base } = form
      let payload: Record<string, unknown> =
        board?.slug === 'projects'
          ? {
              ...base,
              project: {
                url: project_url.trim(),
                stack: project_stack.trim(),
                focus: project_focus.trim(),
              },
            }
          : base
      if (pollEnabled) {
        payload = {
          ...payload,
          poll: {
            question: pollQuestion.trim(),
            options: pollOptions.map((item) => item.trim()).filter(Boolean),
            multiple: pollMultiple,
          },
        }
      }
      if (surveyEnabled) {
        payload = {
          ...payload,
          survey: {
            anonymous: surveyAnonymous,
            questions: surveyQuestions.map((q) => ({
              id: q.id,
              question: q.question.trim(),
              options: q.options.map((item) => item.trim()),
              multiple: q.multiple,
              show_if: q.show_if,
            })),
          },
        }
      }
      return (await api.post('/forum/topics', payload)).data
    },
    onSuccess: (data: ForumTopic) => {
      if (data.xp_awarded) refreshGrowth(qc)
      if (data.moderation_status === 'manual_review' || data.moderation_status === 'pending') {
        const minutes = data.review_eta_at
          ? Math.max(1, Math.round((new Date(data.review_eta_at).getTime() - Date.now()) / 60000))
          : 30
        toast.success(`主题帖已提交，进入运营人工核验，预计 ${minutes} 分钟内完成。`)
      } else if (!showXp('topic', data.xp_awarded)) {
        toast.success('主题帖已自动归类并公开。')
      }
      void qc.invalidateQueries({ queryKey: ['forum'] })
      setOpen(false)
      composeReturnSearchRef.current = null
      setForm({
        kind: 'discussion',
        title: '',
        body: '',
        board_id: null,
        paper_id: null,
        is_fictional: false,
        cover_image_url: null,
        project_url: '',
        project_stack: '',
        project_focus: '',
        bounty_points: 0,
      })
      setDraftSavedAt(null)
      setPollEnabled(false)
      setPollQuestion('')
      setPollOptions(['', ''])
      setPollMultiple(false)
      setSurveyEnabled(false)
      setSurveyQuestions(emptySurveyQuestions())
      setSurveyAnonymous(false)
      try {
        window.localStorage.removeItem(FORUM_DRAFT_KEY)
      } catch {
        // ignore
      }
      void navigate({
        to: '/forum/$topicId',
        params: { topicId: String(data.id) },
      })
    },
    onError: (err) => toast.error(extractError(err, '发送失败')),
  })

  const reportMut = useMutation({
    mutationFn: async (target: { topic_id: number; reason?: string }) =>
      (await api.post('/forum/reports', target)).data,
    onSuccess: () => toast.success('已举报，站务会尽快处理'),
    onError: (err) => toast.error(extractError(err, '举报失败')),
  })

  const bookmarkMut = useMutation({
    mutationFn: async (topicId: number) =>
      (
        await api.post('/forum/reactions/toggle', {
          target_type: 'topic',
          target_id: topicId,
          kind: 'bookmark',
        })
      ).data as { active: boolean },
    onSuccess: (data) => {
      toast.success(data.active ? '已收藏，可在「我的 · 收藏」里回看' : '已取消收藏')
      void qc.invalidateQueries({ queryKey: ['forum'] })
    },
    onError: (err) => toast.error(extractError(err, '收藏失败')),
  })

  const publishTopic = () => {
    if (createMut.isPending || form.title.trim().length < 2 || form.body.trim().length < 2) {
      return
    }
    if (pollEnabled) {
      if (!isAuthenticated) {
        validationError('发布投票需要先登录。')
        return
      }
      const options = pollOptions.map((item) => item.trim()).filter(Boolean)
      if (pollQuestion.trim().length < 2) {
        validationError('先写下投票问题，至少 2 个字。')
        return
      }
      if (options.length < 2) {
        validationError('投票至少需要 2 个选项。')
        return
      }
      if (new Set(options).size !== options.length) {
        validationError('投票选项不能重复。')
        return
      }
    }
    if (surveyEnabled) {
      if (!isAuthenticated) {
        validationError('发布问卷需要先登录。')
        return
      }
      for (let i = 0; i < surveyQuestions.length; i += 1) {
        const q = surveyQuestions[i]
        if (q.question.trim().length < 2) {
          validationError(`第 ${i + 1} 题还需要填写题目（至少 2 个字）。`)
          return
        }
        const opts = q.options.map((item) => item.trim()).filter(Boolean)
        if (opts.length < 2) {
          validationError(`第 ${i + 1} 题至少需要 2 个选项。`)
          return
        }
        if (new Set(opts).size !== opts.length) {
          validationError(`第 ${i + 1} 题的选项不能重复。`)
          return
        }
      }
    }
    const board = leafBoards.find((item) => item.id === form.board_id)
    if (board?.slug === 'projects') {
      const url = form.project_url.trim()
      const focus = form.project_focus.trim()
      if (!/^https?:\/\//i.test(url) || focus.length < 2) {
        validationError('项目会诊要填仓库地址，并写清希望被看的三件事。')
        return
      }
    }
    createMut.mutate()
  }

  type ComposerSeed = {
    title?: string
    body?: string
    boardId?: number | null
    kind?: 'discussion' | 'question'
  }
  const composeReturnSearchRef = useRef<Record<string, unknown> | null>(null)

  const applyComposerSeed = (seed?: ComposerSeed) => {
    // 讨论区对未登录开放：不注册也能起个话头，署名是「匿名读者」。
    const stored = paperId ? null : readForumDraft()
    const usableDraft = stored?.paper_id === null ? stored : null
    const storedBoardId =
      usableDraft?.board_id && leafBoards.some((b) => b.id === usableDraft.board_id) ? usableDraft.board_id : null
    setForm({
      kind: seed?.kind ?? usableDraft?.kind ?? 'discussion',
      title:
        seed?.title ??
        (paperId ? `讨论：${(paperTitle || `作品 #${paperId}`).slice(0, 170)}` : (usableDraft?.title ?? '')),
      body: seed?.body ?? (paperId ? paperDraftBody(paperId) : (usableDraft?.body ?? '')),
      board_id: seed?.boardId ?? (paperId ? null : (activeBoard?.id ?? storedBoardId)),
      paper_id: paperId,
      is_fictional: usableDraft?.is_fictional ?? false,
      cover_image_url: usableDraft?.cover_image_url ?? null,
      project_url: usableDraft?.project_url ?? '',
      project_stack: usableDraft?.project_stack ?? '',
      project_focus: usableDraft?.project_focus ?? '',
      bounty_points: 0,
    })
    setBoardPickerOpen(false)
    setOpen(true)
  }

  const closeComposer = () => {
    setOpen(false)
    if (search.compose !== 1) return
    const saved = composeReturnSearchRef.current
    composeReturnSearchRef.current = null
    let nextSearch: Record<string, unknown>
    if (saved) {
      nextSearch = saved
    } else {
      nextSearch = { ...(search as Record<string, unknown>) }
      delete nextSearch.compose
      delete nextSearch.ask
      delete nextSearch.kind
    }
    void navigate({ to: '/forum', search: nextSearch, replace: true })
  }

  // 写主题帖/提问改为完整页面（不再用大弹窗）：地址栏保留 compose=1，
  // 手机返回键能回到论坛列表，刷新/分享也不会丢掉写作入口。
  const openComposer = (seed?: ComposerSeed) => {
    if (search.compose === 1) {
      applyComposerSeed(seed)
      return
    }
    composeReturnSearchRef.current = { ...(search as Record<string, unknown>) }
    pendingComposerSeedRef.current = seed ?? null
    void navigate({
      to: '/forum',
      search: {
        ...search,
        compose: 1,
        ask: undefined,
        kind: seed?.kind ?? undefined,
      },
      replace: false,
    })
  }

  const openAdmissionsComposer = (track: 'recruit' | 'seek') => {
    const board =
      track === 'recruit'
        ? leafBoards.find((b) => b.slug === 'admissions-recruit')
        : leafBoards.find((b) => b.slug === 'admissions-seek')
    openComposer({
      title: track === 'recruit' ? '[招生] 方向 + 层次' : '[找导师] 方向 + 自我介绍',
      body: track === 'recruit' ? ADMISSIONS_RECRUIT_BODY : ADMISSIONS_SEEK_BODY,
      boardId: board?.id ?? null,
    })
  }

  useEffect(() => {
    if (search.compose !== 1) {
      setOpen(false)
      composeReturnSearchRef.current = null
      pendingComposerSeedRef.current = undefined
      return
    }
    if (pendingComposerSeedRef.current !== undefined) {
      const pending = pendingComposerSeedRef.current
      pendingComposerSeedRef.current = undefined
      applyComposerSeed(pending ?? undefined)
      return
    }
    const asked = search.ask?.trim()
    if (asked) {
      const draft = readForumDraft()
      const hasDraft = Boolean(draft?.title.trim() || draft?.body.trim())
      if (hasDraft) {
        applyComposerSeed()
        toast.info('上次草稿还在，已先保留。', {
          duration: 8000,
          action: {
            label: '仍问这句',
            onClick: () => applyComposerSeed({ kind: 'question', title: asked.slice(0, 200), body: '' }),
          },
        })
        return
      }
      applyComposerSeed({ kind: 'question', title: asked.slice(0, 200), body: '' })
      return
    }
    applyComposerSeed({ kind: search.kind === 'question' ? 'question' : undefined })
    // applyComposerSeed 每次渲染都会重新创建；只在 compose 参数变化时触发一次。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.compose, search.ask, search.kind, isAuthenticated])

  const updateSearch = (patch: Record<string, unknown>) => {
    void navigate({
      to: '/forum',
      search: { ...search, ...patch },
      replace: true,
    })
  }

  const selectedBoard = allBoards.find((b) => b.id === form.board_id)
  const topics: ForumTopic[] = listQ.data?.data ?? []
  const meta = listQ.data?.meta
  const stackOptions = (meta?.stacks ?? []) as string[]
  const isProjectsBoard = boardSlug === 'projects'

  useEffect(() => {
    if (!open) return
    const id = window.requestAnimationFrame(() => {
      const el = titleRef.current
      if (!el) return
      el.style.height = 'auto'
      el.style.height = `${Math.max(36, el.scrollHeight + 6)}px`
    })
    return () => window.cancelAnimationFrame(id)
  }, [open, form.title])

  if (view === 'feedback') {
    return (
      <Suspense fallback={<LoadingSkeleton rows={5} />}>
        <FeedbackBoardPage />
      </Suspense>
    )
  }

  const kindOptions = [
    { key: 'all' as const, label: '全部', icon: MessageSquare },
    { key: 'question' as const, label: '问答', icon: CircleHelp },
    { key: 'discussion' as const, label: '讨论', icon: MessageSquare },
  ]
  const sortOptions = [
    { key: 'latest' as const, label: '最新', icon: Clock3 },
    ...(boardSlug === 'tools' ? [{ key: 'useful' as const, label: '好用', icon: ThumbsUp }] : []),
    { key: 'hot' as const, label: '活跃', icon: Flame },
    { key: 'featured' as const, label: '精华', icon: Star },
    {
      key: 'unanswered' as const,
      label: kindFilter === 'question' ? '待回答' : '零回应',
      icon: CircleHelp,
    },
    ...(isAuthenticated ? [{ key: 'following' as const, label: '关注', icon: Bell }] : []),
  ]
  const activeRoot = boardTree.find((root) => boardWithin(boardSlug, root.slug))

  if (open && search.compose === 1) {
    return (
      <div className="forum-compose-page forum-writing-desk mx-auto w-full max-w-4xl px-4 pb-24 sm:px-6 sm:pb-10">
        <div className="flex items-center justify-between gap-3 py-3">
          <Button variant="ghost" size="sm" className="-ml-2 gap-1.5" onClick={closeComposer}>
            <ArrowLeft className="h-4 w-4" />
            返回论坛
          </Button>
          <span className="text-xs text-muted-foreground">
            {form.kind === 'question' ? '新问题' : '新主题帖'}
          </span>
        </div>

        <div className="overflow-hidden rounded-2xl border bg-background shadow-sm">
          <div className="space-y-4 border-b px-4 py-4 sm:px-6 sm:py-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
                  {form.kind === 'question' ? '把问题说清楚，等人回答' : '写一个新主题帖'}
                </h1>
                <p className="mt-1 text-xs leading-5 text-muted-foreground sm:text-[13px]">
                  {form.kind === 'question'
                    ? '补充背景、试过什么、卡在哪；回答者需要这些才能接得上。'
                    : '短话、问题、复盘、组队都可以。先把想说的写下来。'}
                </p>
              </div>
              <div className="flex items-center gap-1 rounded-full border bg-muted/25 p-1 text-xs">
                {[
                  { key: 'discussion' as const, label: '发起讨论' },
                  { key: 'question' as const, label: '提出问题' },
                ].map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, kind: option.key }))}
                    className={cn(
                      'min-h-9 rounded-full px-3 font-medium transition-colors',
                      form.kind === option.key
                        ? 'bg-background text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            {isAuthenticated ? null : (
              <p className="rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-[12px] leading-relaxed text-muted-foreground">
                你现在没登录，这条会以「匿名读者」发布，同一网络每小时最多 3 帖，发布后不能自己修改。
                想留名字、改稿、收到回复通知，就先{' '}
                <button
                  type="button"
                  className="text-primary underline-offset-2 hover:underline"
                  onClick={() => {
                    closeComposer()
                    void navigate({
                      to: '/login',
                      search: { redirect: here },
                    })
                  }}
                >
                  登录
                </button>
                ；只想说一句话，直接发就行。
              </p>
            )}
          </div>

          <div className="space-y-4 px-4 py-4 sm:px-6 sm:py-5">
            <textarea
              ref={titleRef}
              value={form.title}
              onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
              onInput={(event) => {
                const el = event.currentTarget
                el.style.height = 'auto'
                el.style.height = `${Math.max(40, el.scrollHeight + 6)}px`
              }}
              maxLength={200}
              rows={1}
              placeholder={form.kind === 'question' ? '标题：把你的问题一句话说清楚' : '标题：这个主题帖想聊什么'}
              aria-label="主题帖标题"
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  bodyRef.current?.focus()
                }
              }}
              className="min-h-10 w-full resize-none overflow-hidden border-0 bg-transparent p-0 text-xl font-semibold leading-snug tracking-tight outline-none placeholder:font-normal placeholder:text-muted-foreground sm:text-2xl"
            />

            <div className="flex flex-wrap items-center gap-2">
              {boardPickerOpen ? (
                <Select
                  value={form.board_id ? String(form.board_id) : ''}
                  onValueChange={(v) => {
                    setForm((p) => ({ ...p, board_id: Number(v) }))
                    setBoardPickerOpen(false)
                  }}
                >
                  <SelectTrigger className="h-9 w-full text-xs sm:w-auto sm:min-w-48" aria-label="选择分区">
                    <SelectValue placeholder="可留空，系统会自动归类" />
                  </SelectTrigger>
                  <SelectContent>
                    {leafBoards.map((b) => (
                      <SelectItem key={b.id} value={String(b.id)}>
                        {b.path}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <button
                  type="button"
                  onClick={() => setBoardPickerOpen(true)}
                  className="inline-flex min-h-9 items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors hover:border-primary/40"
                >
                  <span className="text-muted-foreground">分区：</span>
                  <span className="font-medium">{selectedBoard?.name ?? '选择分区'}</span>
                  <span className="text-primary">{selectedBoard ? '修改' : '手动选择'}</span>
                </button>
              )}
              <label className="inline-flex min-h-9 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={form.is_fictional}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      is_fictional: e.target.checked,
                    }))
                  }
                  className="h-3.5 w-3.5 accent-primary"
                />
                这是虚构内容
              </label>
              <span className="hidden text-[11px] text-muted-foreground sm:inline">
                不选分区时系统会自动归类；登录即可发布，不需要经验。
              </span>
            </div>

            <div className="space-y-2 rounded-xl border border-border/70 bg-muted/20 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-xs font-medium">
                  <BarChart3 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  主题投票（可选）
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setPollEnabled((value) => {
                      if (!value) setSurveyEnabled(false)
                      return !value
                    })
                  }}
                  className="rounded-full border px-2.5 py-1 text-[11px] text-muted-foreground hover:border-primary/40 hover:text-foreground"
                >
                  {pollEnabled ? '移除投票' : '加一个投票'}
                </button>
              </div>
              {pollEnabled ? (
                <div className="space-y-2">
                  <Input
                    value={pollQuestion}
                    maxLength={120}
                    placeholder="投票问题，例如：下一期共读选哪本？"
                    aria-label="投票问题"
                    onChange={(event) => setPollQuestion(event.target.value)}
                  />
                  {pollOptions.map((option, index) => (
                    <div key={index} className="flex items-center gap-1.5">
                      <Input
                        value={option}
                        maxLength={60}
                        placeholder={`选项 ${index + 1}`}
                        aria-label={`投票选项 ${index + 1}`}
                        onChange={(event) =>
                          setPollOptions((prev) =>
                            prev.map((item, itemIndex) => (itemIndex === index ? event.target.value : item)),
                          )
                        }
                      />
                      {pollOptions.length > 2 ? (
                        <button
                          type="button"
                          aria-label={`删除选项 ${index + 1}`}
                          className="grid h-9 w-9 shrink-0 place-items-center rounded-md border text-muted-foreground hover:text-destructive"
                          onClick={() =>
                            setPollOptions((prev) => prev.filter((_, itemIndex) => itemIndex !== index))
                          }
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>
                  ))}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={pollOptions.length >= 6}
                        onClick={() => setPollOptions((prev) => [...prev, ''])}
                        className="text-[11px] text-primary hover:underline disabled:opacity-40"
                      >
                        + 添加选项（最多 6 个）
                      </button>
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        <input
                          type="checkbox"
                          checked={pollMultiple}
                          onChange={(event) => setPollMultiple(event.target.checked)}
                          className="h-3.5 w-3.5 accent-primary"
                        />
                        允许多选
                      </label>
                    </div>
                    <span className="text-[11px] text-muted-foreground">登录后可投票；结果实时统计</span>
                  </div>
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-2">
                <span className="text-[11px] text-muted-foreground">
                  想一次问多道题、按答案跳题？用问卷（与投票互斥）
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSurveyEnabled((value) => {
                      if (!value) setPollEnabled(false)
                      return !value
                    })
                  }}
                  className="rounded-full border px-2.5 py-1 text-[11px] text-muted-foreground hover:border-primary/40 hover:text-foreground"
                >
                  {surveyEnabled ? '移除问卷' : '改成问卷'}
                </button>
              </div>
              {surveyEnabled ? (
                <SurveyComposer
                  questions={surveyQuestions}
                  onChange={setSurveyQuestions}
                  anonymous={surveyAnonymous}
                  onAnonymousChange={setSurveyAnonymous}
                />
              ) : null}
            </div>

            {selectedBoard?.slug === 'projects' ? (
              <div className="space-y-2 rounded-xl border border-primary/20 bg-primary/[0.04] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">项目会诊 · 让懂的人真的读一遍</span>
                  <span className="text-[11px] text-muted-foreground">反馈被采纳 +10 经验</span>
                </div>
                <Input
                  value={form.project_url}
                  onChange={(e) => setForm((p) => ({ ...p, project_url: e.target.value }))}
                  placeholder="仓库地址，例如 https://github.com/you/repo"
                  aria-label="项目仓库地址"
                  inputMode="url"
                  autoComplete="off"
                  maxLength={500}
                  className="h-9 text-sm"
                />
                <Input
                  value={form.project_stack}
                  onChange={(e) => setForm((p) => ({ ...p, project_stack: e.target.value }))}
                  placeholder="技术栈，例如 TypeScript / FastAPI（可选）"
                  aria-label="项目技术栈"
                  maxLength={120}
                  className="h-9 text-sm"
                />
                <textarea
                  value={form.project_focus}
                  onChange={(e) => setForm((p) => ({ ...p, project_focus: e.target.value }))}
                  placeholder="希望被看的三件事：比如首次运行、issue 响应、部署脚本。越具体，越容易得到能落地的反馈。"
                  aria-label="希望被看的三件事"
                  maxLength={300}
                  rows={3}
                  className="w-full resize-y rounded-md border bg-background px-3 py-2 text-sm leading-6 outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
                />
                <p className="text-[11px] leading-5 text-muted-foreground">
                  只收 GitHub / Gitee / GitCode / GitLab / Bitbucket / Codeberg。Star 只是仓库页上的普通入口，不记录、不返积分，也不做互换。
                </p>
              </div>
            ) : null}

            <Suspense
              fallback={
                <div className="flex justify-center rounded-md border border-dashed px-3 py-6">
                  <InlineLoading label="编辑器加载中…" />
                </div>
              }
            >
              <ForumEditor
                value={form.body}
                onChange={(body) => setForm((p) => ({ ...p, body }))}
                onUploadImage={uploadForumImage}
                minHeight={480}
                textareaRef={bodyRef}
                onSubmitShortcut={publishTopic}
                placeholder={
                  form.kind === 'question'
                    ? '补充背景、你已经试过什么、卡在哪；回答者需要这些才能给出有用的答案。支持标题、引用、列表、表情和图片。'
                    : '把背景、过程、你的判断写清楚；想问什么，也一起写。支持标题、引用、列表、表情和图片。'
                }
              />
            </Suspense>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={coverInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={uploadCover}
              />
              {form.cover_image_url ? (
                <span className="inline-flex items-center gap-2 rounded-md border bg-card p-1 pr-2">
                  <img
                    src={mediaThumb(form.cover_image_url, 192)}
                    alt="封面预览"
                    loading="lazy"
                    decoding="async"
                    className="h-10 w-16 rounded object-cover"
                  />
                  <span className="text-[11px] text-muted-foreground">封面</span>
                  <button
                    type="button"
                    onClick={() => coverInputRef.current?.click()}
                    className="text-[11px] text-primary hover:underline"
                  >
                    换
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, cover_image_url: null }))}
                    className="text-[11px] text-muted-foreground hover:text-foreground"
                  >
                    移除
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => coverInputRef.current?.click()}
                  disabled={coverUploading}
                  className="inline-flex min-h-9 items-center gap-1 rounded-full border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground disabled:opacity-60"
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  {coverUploading ? '上传中…' : '加一张封面'}
                </button>
              )}
              <span className="text-[11px] text-muted-foreground">
                可留空；4:3 横图最合适，只在列表和标题区显示。
              </span>
            </div>

            {form.kind === 'question' && (
              <div className="rounded-xl border border-border/70 bg-muted/20 px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-xs font-medium">悬赏积分</span>
                  {[0, 5, 10, 20, 50].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, bounty_points: v }))}
                      className={`min-h-8 rounded-full border px-2.5 py-1 text-xs transition-colors ${
                        form.bounty_points === v
                          ? 'border-primary/40 bg-primary/10 font-medium text-primary'
                          : 'border-transparent bg-background text-muted-foreground hover:border-border hover:text-foreground'
                      }`}
                    >
                      {v === 0 ? '不悬赏' : `${v} 积分`}
                    </button>
                  ))}
                </div>
                <p className="mt-1.5 text-[11px] leading-5 text-muted-foreground">
                  {form.bounty_points > 0
                    ? isAuthenticated
                      ? `提问时冻结 ${form.bounty_points} 积分；回答被采纳后转给答主，30 天无人采纳自动退回。采纳后 24 小时内可改选一次。`
                      : '设置悬赏需要先登录。'
                    : '可选悬赏，让认真回答的人得到回报；站内积分不可充值、不可提现。'}
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="forum-compose-actions sticky bottom-0 z-20 mt-4 rounded-xl border bg-background/95 px-3 py-3 shadow-lg backdrop-blur supports-[backdrop-filter]:bg-background/85 sm:static sm:shadow-none">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
            <span className="text-[11px] leading-5 text-muted-foreground">
              {draftSavedAt
                ? `${FORUM_COPY.draftSaved} · ${draftSavedAt.toLocaleTimeString()}`
                : FORUM_COPY.draftSaved}
              <span className="hidden sm:inline">{' · '}Ctrl / ⌘ + Enter 发布</span>
              {' · '}正文 {form.body.length} 字
            </span>
            <div className="flex items-center justify-end gap-2">
              <Button variant="outline" className="min-h-11 flex-1 sm:flex-none" onClick={closeComposer}>
                取消
              </Button>
              <Button
                className="min-h-11 flex-[2] sm:flex-none"
                onClick={publishTopic}
                disabled={createMut.isPending || form.title.trim().length < 2 || form.body.trim().length < 2 || (form.bounty_points > 0 && !isAuthenticated)}
              >
                {createMut.isPending ? '提交中…' : form.kind === 'question' ? '发布问题' : '发布主题帖'}
              </Button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div>
      <PageHeader
        title={activeBoard ? activeBoard.name : '社区讨论'}
        description={activeBoard?.description || '讨论、问答、复盘与组队。发帖时选个标签，不用换一个模块。'}
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="shrink-0 px-2.5 max-sm:hidden sm:px-3" asChild>
              <Link to="/forum" search={{ view: 'feedback' }}>
                <MessageSquare className="h-4 w-4" />
                <span>反馈墙</span>
              </Link>
            </Button>
            {/* Phones: search sits with the page's actions, so the pickers keep to one line. */}
            <Button
              variant="outline"
              size="sm"
              className="forum-search-toggle hidden shrink-0 max-sm:inline-flex"
              aria-expanded={searchOpen}
              aria-controls="forum-search"
              onClick={() => setSearchOpen((v) => !v)}
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              {searchOpen ? '收起搜索' : '搜索'}
            </Button>
            <Button size="sm" onClick={() => openComposer()}>
              <Plus className="h-4 w-4" />
              发主题帖
            </Button>
          </div>
        }
      />
      <div className="tool forum-tools">
        {/* Strata · web: below 1024 px (where the sections sidebar is not shown) the sections, the kind
            and the order are three native pickers in one line; the same choices and the same addresses
            as the chips and buttons they replace there. From 1024 px the sidebar and the buttons stay. */}
        <div className="forum-picks">
          <label className="forum-pick">
            <span className="sr-only">分区</span>
            <select
              value={activeRoot?.slug ?? 'all'}
              onChange={(e) => updateSearch({ board: e.target.value === 'all' ? undefined : e.target.value, stack: undefined, page: 1 })}
            >
              <option value="all">全部分区</option>
              {boardTree.map((root) => (
                <option key={root.slug} value={root.slug}>{root.name} · {root.total_topics}</option>
              ))}
            </select>
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          </label>
          <label className="forum-pick">
            <span className="sr-only">主题帖类型</span>
            <select
              value={kindFilter}
              onChange={(e) => updateSearch({ kind: e.target.value === 'all' ? undefined : (e.target.value as 'question' | 'discussion'), page: 1 })}
            >
              {kindOptions.map(({ key, label }) => <option key={key} value={key}>{key === 'all' ? '全部类型' : label}</option>)}
            </select>
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          </label>
          <label className="forum-pick">
            <span className="sr-only">主题帖排序</span>
            <select value={sort} onChange={(e) => updateSearch({ sort: e.target.value as ForumSort, page: 1 })}>
              {sortOptions.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
            </select>
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          </label>
        </div>
        <div className="forum-filter-row flex flex-wrap items-center gap-2 border-b px-3 py-2.5" data-search={searchOpen ? 'open' : 'closed'}>
          <div className="forum-filter-scroll flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] max-lg:hidden">
          <div className="forum-kind flex shrink-0 items-center gap-0.5" aria-label="主题帖类型" role="group">
          {kindOptions.map(({ key, label, icon: Icon }) => {
            const active = kindFilter === key
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  updateSearch({
                    kind: key === 'all' ? undefined : key,
                    page: 1,
                  })
                }
                className={cn(
                  'inline-flex min-h-8 shrink-0 items-center gap-1 rounded-full px-3 text-[12px] font-medium transition-colors',
                  active
                    ? 'bg-foreground text-background'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            )
          })}
          </div>
          <span className="forum-filter-sep" aria-hidden="true" />
          <div
            role="tablist"
            aria-label="主题帖排序"
            className="flex shrink-0 items-center gap-0.5"
          >
            {sortOptions.map(({ key, label, icon: Icon }) => {
              const active = sort === key
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => updateSearch({ sort: key, page: 1 })}
                  className={cn(
                    'inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full border px-3 text-[13px] transition-colors',
                    active
                      ? 'border-primary bg-primary font-semibold text-primary-foreground'
                      : 'border-transparent text-muted-foreground hover:border-border hover:bg-card hover:text-foreground',
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              )
            })}
          </div>
          </div>
          <form
            id="forum-search"
            className="relative w-full sm:w-[210px]"
            onSubmit={(e) => {
              e.preventDefault()
              updateSearch({ q: queryInput.trim() || undefined, page: 1 })
            }}
          >
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              enterKeyHint="search"
              autoComplete="off"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="搜索标题或正文"
              aria-label="搜索主题帖"
              className="h-9 max-sm:h-11 pl-8 pr-8 text-[13px]"
            />
            {queryInput ? (
              <button
                type="button"
                className="absolute right-1.5 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded text-muted-foreground hover:text-foreground max-sm:h-11 max-sm:w-11"
                onClick={() => {
                  setQueryInput('')
                  updateSearch({ q: undefined, page: 1 })
                }}
                aria-label="清除搜索"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </form>
        </div>
      </div>
      <div className="forum-page">
        {activeBoard?.slug === 'projects' && !keyword ? (
          <div className="mb-3 rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/[0.07] via-card to-card p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">项目会诊</p>
                <h2 className="mt-1 text-lg font-semibold tracking-tight">把仓库放上来，换一次真的读代码</h2>
                <p className="mt-1 max-w-2xl text-[13px] leading-6 text-muted-foreground">
                  这里不是 star 互刷墙。作者写清希望被看的三件事，读者读代码、跑一次、留下可复现的问题；作者采纳有帮助的反馈，反馈者得经验。
                </p>
              </div>
              <Button size="sm" className="shrink-0" onClick={() => openComposer()}>
                <Plus className="h-4 w-4" />
                贴一个项目
              </Button>
            </div>
            <div className="mt-3 grid gap-2 text-[12px] leading-5 text-muted-foreground sm:grid-cols-3">
              <div className="rounded-lg border bg-background/60 p-2.5">
                <span className="font-medium text-foreground">1 · 作者</span>
                <p>仓库、技术栈、最想被看的三件事。</p>
              </div>
              <div className="rounded-lg border bg-background/60 p-2.5">
                <span className="font-medium text-foreground">2 · 读者</span>
                <p>读了哪些文件、怎么复现、问题在文件第几行。</p>
              </div>
              <div className="rounded-lg border bg-background/60 p-2.5">
                <span className="font-medium text-foreground">3 · 采纳</span>
                <p>作者点「采纳反馈」，反馈者 +10 经验；star 不返点。</p>
              </div>
            </div>
          </div>
        ) : null}
        {isProjectsBoard && stackOptions.length > 0 ? (
          <div className="mb-3 flex flex-wrap items-center gap-1.5 rounded-xl border bg-card/70 px-3 py-2.5">
            <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
              <Filter className="h-3.5 w-3.5" />
              按技术栈看
            </span>
            {stackOptions.map((stackItem) => {
              const active = stackFilter === stackItem
              return (
                <button
                  key={stackItem}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    updateSearch({
                      stack: active ? undefined : stackItem,
                      page: 1,
                    })
                  }
                  className={cn(
                    'inline-flex min-h-8 items-center rounded-full border px-2.5 text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                    active
                      ? 'border-primary/45 bg-primary/10 font-medium text-primary'
                      : 'border-border/70 bg-background/60 text-muted-foreground hover:border-primary/35 hover:text-foreground',
                  )}
                >
                  {stackItem}
                </button>
              )
            })}
            {stackFilter ? (
              <button
                type="button"
                onClick={() => updateSearch({ stack: undefined, page: 1 })}
                className="ml-1 inline-flex min-h-8 items-center gap-1 rounded-full px-2 text-[11px] text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                <X className="h-3 w-3" />
                清除
              </button>
            ) : null}
          </div>
        ) : null}
        {isAuthenticated && activeBoard?.slug !== 'projects' ? <ForumStarterCard /> : null}

        {!activeBoard && !keyword ? (
          <div className="border-b py-3 lg:hidden">
            <div className="flex items-center gap-3">
              <span className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary sm:flex">
                <CircleHelp className="h-3.5 w-3.5" />
              </span>
              <p className="min-w-0 flex-1 truncate text-[13px] leading-5 text-muted-foreground sm:text-[14px]">
                <span className="mr-2 font-medium text-primary">本周话题</span>
                <span className="text-foreground">{WEEKLY_PROMPT}</span>
              </p>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 shrink-0 px-2 text-[11px] text-primary sm:h-8 sm:text-xs"
                onClick={() =>
                  openComposer({
                    title: WEEKLY_PROMPT,
                    body: '我的回答：\n\n',
                  })
                }
              >
                回答
                <ChevronRight className="h-3 w-3" />
              </Button>
            </div>
          </div>
        ) : null}

        {paperId ? (
          <Card className="border-primary/30 bg-primary/5">
            <CardContent className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
              <span className="min-w-0">
                正在围绕一篇作品
                <Link
                  to="/catalog/$resourceId"
                  params={{ resourceId: String(paperId) }}
                  className="mx-1 font-medium text-primary hover:underline"
                >
                  {paperTitle || `#${paperId}`}
                </Link>
                发起讨论。
              </span>
              <Button size="sm" onClick={() => openComposer()}>
                <Plus className="h-4 w-4" />
                发布主题帖
              </Button>
            </CardContent>
          </Card>
        ) : null}

        <div className="forum-main-grid grid items-start gap-8 lg:grid-cols-[220px_minmax(0,1fr)] xl:grid-cols-[220px_minmax(0,1fr)_286px]">
          <aside className="hidden min-w-0 pt-2 lg:sticky lg:top-20 lg:block">
            <div>
              <div className="flex items-end justify-between gap-2 px-2.5 py-2">
                <div>
                  <h2 className="text-[15px] font-semibold">分区</h2>
                </div>
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  {boardTree.reduce((sum, board) => sum + board.total_topics, 0)} 帖
                </span>
              </div>
              <nav aria-label="论坛分区" className="max-h-[calc(100vh-10rem)] overflow-y-auto p-2">
                <button
                  type="button"
                  aria-current={!activeBoard ? 'page' : undefined}
                  onClick={() => updateSearch({ board: undefined, stack: undefined, page: 1 })}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2.5 text-left text-[14px] transition-colors',
                    !activeBoard
                      ? 'bg-primary/10 font-medium text-primary'
                      : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                  )}
                >
                  <span>全部分区</span>
                  <span className="font-mono text-[11px] tabular-nums text-current">
                    {boardTree.reduce((sum, board) => sum + board.total_topics, 0)}
                  </span>
                </button>
                {boardTree.map((root) => {
                  const activeRoot = boardWithin(boardSlug, root.slug)
                  return (
                    <div key={root.slug} className="mt-0.5">
                      <button
                        type="button"
                        aria-current={activeRoot ? 'page' : undefined}
                        onClick={() => updateSearch({ board: root.slug, stack: undefined, page: 1 })}
                        className={cn(
                          'flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2.5 text-left text-[14px] transition-colors',
                          activeRoot
                            ? 'bg-primary/10 font-medium text-primary'
                            : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                        )}
                      >
                        <span className="truncate">{root.name}</span>
                        <span className="font-mono text-[11px] tabular-nums text-current">{root.total_topics}</span>
                      </button>
                      {activeRoot && root.children.length > 0 ? (
                        <div className="mb-1 ml-2 border-l pl-2">
                          {root.children.map((child) => {
                            const activeChild = boardSlug === child.slug
                            return (
                              <button
                                key={child.slug}
                                type="button"
                                aria-current={activeChild ? 'page' : undefined}
                                onClick={() => updateSearch({ board: child.slug, stack: undefined, page: 1 })}
                                className={cn(
                                  'flex w-full items-center justify-between gap-2 rounded-md px-2 py-2 text-left text-[13px] transition-colors',
                                  activeChild
                                    ? 'text-primary'
                                    : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
                                )}
                              >
                                <span className="truncate">{child.name}</span>
                                <span className="font-mono text-[11px] tabular-nums opacity-60">
                                  {child.total_topics}
                                </span>
                              </button>
                            )
                          })}
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </nav>
              {!activeBoard && !keyword ? (
                <div className="border-t px-3 py-3">
                  <p className="text-xs text-muted-foreground">本周话题</p>
                  <p className="mt-1 line-clamp-2 text-[12px] leading-5 text-foreground">{WEEKLY_PROMPT}</p>
                  <button
                    type="button"
                    onClick={() =>
                      openComposer({
                        title: WEEKLY_PROMPT,
                        body: '我的回答：\n\n',
                      })
                    }
                    className="mt-1.5 inline-flex items-center gap-0.5 text-[11px] text-primary hover:underline"
                  >
                    回答
                    <ChevronRight className="h-3 w-3" />
                  </button>
                </div>
              ) : null}
              <div className="border-t px-3 py-3 text-[11px] leading-5 text-muted-foreground">
                发主题帖不必先攒经验。站务、bug 与建议，走
                <Link
                  to="/forum"
                  search={{ view: 'feedback' }}
                  className="ml-1 text-primary underline underline-offset-2 hover:text-primary/80"
                >
                  反馈墙
                </Link>
                。
              </div>
            </div>
          </aside>

          <div className="min-w-0 space-y-3">
            <div>
              {inAdmissions ? (
                <div className="border-b bg-sky-500/[0.04] dark:bg-sky-500/[0.08] px-4 py-4 sm:px-5">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sky-500/10 text-sky-700 dark:text-sky-300">
                      <GraduationCap className="h-4.5 w-4.5" />
                    </span>
                    <div className="min-w-0">
                      <h2 className="mt-0.5 text-lg tracking-tight">招生与导师</h2>
                      <p className="mt-1 max-w-2xl text-xs leading-6 text-muted-foreground">
                        导师发布名额，学生发出自荐。两个子版各自成流：招生帖写清层次、方向、时间与支持；
                        自荐帖写清背景、技能、可开始时间。站方只提供场地，不做中介，也不为任何名额背书。
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 text-[11px] text-muted-foreground">按子版看</span>
                    {[
                      {
                        slug: 'admissions',
                        label: '全部',
                        count: admissionsRoot?.total_topics ?? 0,
                      },
                      {
                        slug: 'admissions-recruit',
                        label: '导师招生',
                        count: admissionsRecruit?.total_topics ?? 0,
                      },
                      {
                        slug: 'admissions-seek',
                        label: '学生找导师',
                        count: admissionsSeek?.total_topics ?? 0,
                      },
                    ].map((item) => {
                      const active = boardSlug === item.slug
                      return (
                        <button
                          key={item.slug}
                          type="button"
                          aria-pressed={active}
                          onClick={() => updateSearch({ board: item.slug, stack: undefined, page: 1 })}
                          className={cn(
                            'inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-xs transition-colors',
                            active
                              ? 'border-sky-500/45 bg-sky-500/15 font-medium text-sky-800 dark:text-sky-200'
                              : 'border-sky-500/15 bg-background/60 text-muted-foreground hover:border-sky-500/35 hover:text-foreground',
                          )}
                        >
                          {item.label}
                          <span className="tabular-nums opacity-60">{item.count}</span>
                        </button>
                      )
                    })}
                  </div>

                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => openAdmissionsComposer('recruit')}
                      className="group flex items-center justify-between gap-3 rounded-lg border border-sky-500/20 bg-background/70 px-3 py-2.5 text-left transition-colors hover:border-sky-500/45 hover:bg-background"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <GraduationCap className="h-4 w-4 shrink-0 text-sky-700 dark:text-sky-300" />
                        <span className="min-w-0">
                          <span className="block text-sm font-medium">我是导师，发布招生</span>
                          <span className="mt-0.5 block text-[11px] text-muted-foreground">
                            硕士 / 博士 / 博士后 / 研究助理
                          </span>
                        </span>
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/50 group-hover:text-sky-700 dark:text-sky-300" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openAdmissionsComposer('seek')}
                      className="group flex items-center justify-between gap-3 rounded-lg border border-sky-500/20 bg-background/70 px-3 py-2.5 text-left transition-colors hover:border-sky-500/45 hover:bg-background"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <Search className="h-4 w-4 shrink-0 text-sky-700 dark:text-sky-300" />
                        <span className="min-w-0">
                          <span className="block text-sm font-medium">我是学生，发布自荐</span>
                          <span className="mt-0.5 block text-[11px] text-muted-foreground">方向、材料、可开始时间</span>
                        </span>
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/50 group-hover:text-sky-700 dark:text-sky-300" />
                    </button>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] leading-5 text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <ShieldCheck className="h-3.5 w-3.5 text-sky-700 dark:text-sky-300" />
                      公开帖别写手机号、身份证和住址；先读栏目说明，再发。
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateSearch({
                          board: 'admissions',
                          q: '栏目说明',
                          page: 1,
                        })
                      }
                      className="font-medium text-sky-700 hover:underline dark:text-sky-300"
                    >
                      读栏目说明
                    </button>
                  </div>
                </div>
              ) : null}

              {listQ.isLoading ? (
                <LoadingSkeleton rows={5} />
              ) : listQ.isError ? (
                <ErrorState message="加载社区失败" onRetry={() => listQ.refetch()} />
              ) : topics.length === 0 ? (
                <EmptyState
                  title={
                    sort === 'following'
                      ? isAuthenticated
                        ? '还没有关注主题帖'
                        : '登录后查看关注的帖子'
                      : sort === 'unanswered'
                        ? '每个问题都有人接了话'
                        : stackFilter
                          ? `没有「${stackFilter}」的项目`
                          : keyword
                            ? '没有找到匹配的主题帖'
                          : kindFilter === 'question'
                            ? '这里还没有问题'
                            : '这里还没有主题'
                  }
                  description={
                    sort === 'following'
                      ? isAuthenticated
                        ? '在主题帖底部点“关注”，有新回应时会出现在这里。'
                        : '关注一条帖子，后续回应不会错过。'
                      : sort === 'unanswered'
                        ? '去最新一页看看，也可以自己起一个话头。'
                        : stackFilter
                          ? '换一个技术栈，或清除筛选看全部项目。'
                          : keyword
                            ? '换个更短的关键词，或清除搜索看全部主题帖。'
                          : kindFilter === 'question'
                            ? '提出第一个问题，把背景和卡点写清楚，等人回答。'
                            : '来开第一帖，或者去别处看看。'
                  }
                  action={
                    sort === 'following' && !isAuthenticated ? (
                      <Button
                        size="sm"
                        onClick={() =>
                          void navigate({
                            to: '/login',
                            search: { redirect: here },
                          })
                        }
                      >
                        去登录
                      </Button>
                    ) : stackFilter ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          updateSearch({
                            q: undefined,
                            stack: undefined,
                            page: 1,
                          })
                        }
                      >
                        看全部项目
                      </Button>
                    ) : sort === 'following' || sort === 'unanswered' || keyword ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          updateSearch({
                            q: undefined,
                            sort: 'latest',
                            page: 1,
                          })
                        }
                      >
                        看最新主题帖
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        onClick={() =>
                          openComposer({
                            kind: kindFilter === 'question' ? 'question' : 'discussion',
                          })
                        }
                      >
                        {kindFilter === 'question' ? '提出第一个问题' : '写下第一句'}
                      </Button>
                    )
                  }
                />
              ) : (
                <div className="divide-y">
                  {topics.map((t, topicIndex) => {
                    const authorName = t.anonymous
                      ? '匿名读者'
                      : t.author?.display_name || t.author?.username || '已注销用户'
                    const agreed =
                      t.kind === 'question'
                        ? (t.reactions?.want ?? 0)
                        : (boardSlug === 'tools' ? t.reactions?.helpful : t.reactions?.agree) ?? 0
                    const showModeration =
                      t.moderation_status && !['published', 'approved', 'auto_approved'].includes(t.moderation_status)
                    return (
                      <Reveal asChild key={t.id} index={topicIndex} step={55}>
                        <article
                          data-motion="forum-row"
                          className={cn(
                            'group relative flex min-w-0 items-start gap-2.5 py-4 sm:py-5',
                            t.is_pinned && 'border-l-4 border-l-primary pl-4',
                          )}
                        >
                          {t.cover_image_url ? (
                            <Link
                              to="/forum/$topicId"
                              params={{ topicId: String(t.id) }}
                              aria-hidden
                              tabIndex={-1}
                              className="forum-topic-thumb shrink-0 overflow-hidden rounded-md border border-border bg-card"
                            >
                              <img
                                src={mediaThumb(t.cover_image_url, 192)}
                                alt=""
                                loading={topicIndex < 3 ? 'eager' : 'lazy'}
                                decoding="async"
                                className="h-12 w-16 object-cover sm:h-[68px] sm:w-24"
                              />
                            </Link>
                          ) : null}
                          <div className="min-w-0 flex-1">
                            <div className="flex min-w-0 items-center gap-1.5">
                              {t.is_featured ? (
                                <Badge variant="secondary" className="shrink-0 gap-1">
                                  <Star className="h-3 w-3" />
                                  精华
                                </Badge>
                              ) : null}
                              {t.is_pinned ? (
                                <Pin className="h-3.5 w-3.5 shrink-0 text-primary" aria-label="置顶" />
                              ) : null}
                              {t.is_locked ? (
                                <Lock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="已锁定" />
                              ) : null}
                              {t.is_pinned ? (
                                <Megaphone className="h-3.5 w-3.5 shrink-0 text-primary" aria-label="置顶公告" />
                              ) : null}
                              {t.is_fictional ? (
                                <span className="shrink-0 rounded border border-amber-300 bg-amber-50 px-1 text-[9px] leading-4 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200">
                                  虚构
                                </span>
                              ) : null}
                              {showModeration ? <ModerationBadge status={t.moderation_status} /> : null}
                              {t.kind === 'question' ? (
                                <span className="shrink-0 rounded bg-amber-500/10 px-1.5 text-[10px] font-medium leading-4 text-amber-700 dark:text-amber-300">
                                  问答
                                </span>
                              ) : (
                                <span className="shrink-0 rounded bg-muted px-1.5 text-[10px] font-medium leading-4 text-muted-foreground">
                                  讨论
                                </span>
                              )}
                              {t.project?.url ? (
                                <span className="shrink-0 rounded bg-primary/10 px-1 text-[9px] font-medium leading-4 text-primary">
                                  项目会诊
                                </span>
                              ) : null}
                              {t.project?.url && (t.project_accepted_count ?? 0) > 0 ? (
                                <span className="shrink-0 rounded bg-emerald-500/10 px-1 text-[9px] font-medium leading-4 text-emerald-700 tabular-nums dark:text-emerald-300">
                                  已采纳 {t.project_accepted_count}
                                </span>
                              ) : null}
                              {t.toolbox_item ? (
                                <span
                                  className={`h-2 w-2 shrink-0 rounded-full ${
                                    TOOLBOX_CATEGORY_DOT[t.toolbox_item.category] ?? 'bg-emerald-600'
                                  }`}
                                  title={`来自工具库 · ${t.toolbox_item.name}`}
                                  aria-label={`来自工具库 ${t.toolbox_item.name}`}
                                />
                              ) : null}
                              <Link
                                to="/forum/$topicId"
                                params={{ topicId: String(t.id) }}
                                className="forum-row-title line-clamp-2 min-w-0 text-[17px] font-semibold leading-snug hover:underline sm:text-[18px]"
                              >
                                {t.title}
                              </Link>
                            </div>

                            {t.passage?.quote ? (
                              <MarginQuote
                                text={t.passage.quote}
                                lang={detectLang(t.passage.quote)}
                                size="sm"
                                clamp={2}
                                className="text-[12px] leading-5 text-muted-foreground"
                              />
                            ) : null}
                            {t.body.trim() ? (
                              <p className="forum-row-summary mt-1 line-clamp-2 text-[13px] leading-5 text-muted-foreground sm:text-[13.5px]">
                                {plainExcerpt(t.body)}
                              </p>
                            ) : null}

                            <div className="forum-row-meta mt-1.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[12px] leading-5 text-muted-foreground">
                              <span className="max-w-full truncate text-muted-foreground sm:max-w-[9rem]">
                                {t.board_name ?? '主题帖'}
                              </span>
                              <span aria-hidden>·</span>
                              {t.author ? (
                                <Link
                                  to="/u/$username"
                                  params={{ username: t.author.username }}
                                  className="max-w-full truncate font-medium text-foreground hover:text-primary sm:max-w-[8rem]"
                                >
                                  {authorName}
                                </Link>
                              ) : (
                                <span className="truncate">{authorName}</span>
                              )}
                              {!t.anonymous && t.author?.primary_badge && <MedalButton medal={t.author.primary_badge} primary />}
                              <span aria-hidden>·</span>
                              <span className="shrink-0 tabular-nums">
                                {fmtRelative(t.last_reply_at ?? t.created_at)}
                              </span>
                              {t.viewer_unread ? (
                                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-primary/12 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                                  有新回复
                                </span>
                              ) : t.viewer_following ? (
                                <span className="hidden shrink-0 items-center gap-0.5 text-primary sm:inline-flex">
                                  <Bell className="h-3 w-3" />
                                  关注中
                                </span>
                              ) : null}
                              <span className="ml-auto flex shrink-0 items-center gap-2.5 tabular-nums">
                                <span className="inline-flex items-center gap-1">
                                  {t.kind === 'question' ? (
                                    <CircleHelp className="h-3.5 w-3.5" />
                                  ) : (
                                    <MessageSquare className="h-3.5 w-3.5" />
                                  )}
                                  {t.kind === 'question' ? (t.answer_count ?? 0) : t.reply_count}
                                </span>
                                {(t.view_count ?? 0) > 0 ? (
                                  <span className="hidden items-center gap-1 sm:inline-flex">
                                    <Eye className="h-3.5 w-3.5" />
                                    {t.view_count}
                                  </span>
                                ) : null}
                                {t.kind === 'question' ? (
                                  <span className="inline-flex flex-wrap items-center gap-1">
                                    <WantButton
                                      topicId={t.id}
                                      count={agreed}
                                      active={t.viewer_reactions?.includes('want') ?? false}
                                    />
                                    <ClaimButton
                                      topicId={t.id}
                                      count={t.reactions?.claim ?? 0}
                                      active={t.viewer_reactions?.includes('claim') ?? false}
                                    />
                                  </span>
                                ) : agreed > 0 ? (
                                  <span className="inline-flex items-center gap-1">
                                    <ThumbsUp className="h-3.5 w-3.5" />
                                    {agreed}
                                    {boardSlug === 'tools' ? ' 好用' : ''}
                                  </span>
                                ) : null}
                                {isAuthenticated ? (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className={cn(
                                      'hidden h-6 w-6 text-muted-foreground opacity-70 hover:opacity-100 sm:inline-flex',
                                      t.viewer_reactions?.includes('bookmark') && 'text-primary opacity-100',
                                    )}
                                    aria-label={
                                      t.viewer_reactions?.includes('bookmark')
                                        ? `取消收藏 ${t.title}`
                                        : `收藏 ${t.title}`
                                    }
                                    onClick={() => bookmarkMut.mutate(t.id)}
                                    disabled={bookmarkMut.isPending}
                                  >
                                    <Bookmark
                                      className={cn(
                                        'h-3.5 w-3.5',
                                        t.viewer_reactions?.includes('bookmark') && 'fill-current',
                                      )}
                                    />
                                  </Button>
                                ) : null}
                                {isAuthenticated ? (
                                  <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-6 w-6 text-muted-foreground opacity-70 hover:opacity-100"
                                        aria-label={`举报 ${t.title}`}
                                      >
                                        <Flag className="h-3.5 w-3.5" />
                                      </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end">
                                      {['垃圾广告', '不友善内容', '违法违规', '其他'].map((reason) => (
                                        <DropdownMenuItem
                                          key={reason}
                                          onClick={() =>
                                            reportMut.mutate({
                                              topic_id: t.id,
                                              reason,
                                            })
                                          }
                                        >
                                          {reason}
                                        </DropdownMenuItem>
                                      ))}
                                    </DropdownMenuContent>
                                  </DropdownMenu>
                                ) : null}
                              </span>
                            </div>
                          </div>
                        </article>
                      </Reveal>
                    )
                  })}
                </div>
              )}

              {keyword.trim().length >= 2 ? <ReplyHits keyword={keyword} /> : null}

              {meta && meta.total_pages > 1 && (
                <Pagination
                  page={meta.page}
                  totalPages={meta.total_pages}
                  onPageChange={(p) => updateSearch({ page: p })}
                />
              )}
            </div>
          </div>

          <aside className="forum-right-rail hidden min-w-0 pt-2 xl:sticky xl:top-20 xl:block" aria-label="论坛动态">
            <section className="forum-rail-panel">
              <div className="forum-rail-head">
                <h2><Flame size={15} aria-hidden /> 正在发生</h2>
                <Link to="/forum">更多 →</Link>
              </div>
              <ul className="forum-rail-topics">
                {topics.slice(0, 4).map((topic, index) => (
                  <li key={topic.id}>
                    <Link to="/forum/$topicId" params={{ topicId: String(topic.id) }}>
                      <span className="forum-rail-rank">{index + 1}</span>
                      <span className="forum-rail-copy">
                        <strong>{topic.title}</strong>
                        <em>{topic.board_name || '主题帖'} · {topic.reply_count ?? 0} 回复</em>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>

            <section className="forum-rail-panel">
              <div className="forum-rail-head">
                <h2><Sparkles size={15} aria-hidden /> 分区一览</h2>
              </div>
              <ul className="forum-rail-boards">
                {boardTree.map((board) => (
                  <li key={board.id}>
                    <Link to="/forum" search={{ board: board.slug }}>
                      <span>{board.name}</span>
                      <em>{board.total_topics ?? 0}</em>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>

            <Link to="/toolbox/academic" className="forum-assistant-cta">
              <span className="forum-assistant-icon"><Sparkles size={19} aria-hidden /></span>
              <span>
                <strong>奶龙的助手</strong>
                <em>AI 实验室</em>
              </span>
              <ArrowRight size={17} aria-hidden />
            </Link>
          </aside>
        </div>

      </div>
    </div>
  )
}
