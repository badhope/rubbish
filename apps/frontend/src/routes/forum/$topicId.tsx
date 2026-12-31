import { refreshGrowth } from '@/hooks/api/refresh-growth'
import { MedalButton } from '@/components/growth/medal'
import { useInlineReward } from '@/components/growth/feedback'
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createFileRoute, Link, useLocation, useNavigate } from '@tanstack/react-router'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  BadgeCheck,
  ArrowLeft,
  Bookmark,
  CheckCircle2,
  Flag,
  HeartHandshake, Lightbulb, Link2, Loader2, Sparkles,
  ImagePlus,
  Bell,
  BellOff,
  FileText,
  GitBranch,
  ExternalLink,
  Lock,
  MessageSquare,
  Pencil,
  PenLine,
  Pin,
  Reply,
  Send,
  Share2,
  Star,
  ThumbsUp,
  Trash2,
  UserPlus,
  Wrench,
} from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { uploadForumImage } from '@/lib/forum'
import { mediaThumb } from '@/lib/media'
import { extractError, formatDateTime } from '@/lib/utils'
import { useAuth } from '@/hooks/use-auth'
import { useResources } from '@/hooks/api/use-modules'
import { EmptyState, ErrorState, InlineLoading, LoadingSkeleton } from '@/components/common/state'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { ShareDialog } from '@/components/common/share-dialog'
import { MarkdownContent } from '@/components/common/markdown-content'
import { Badge } from '@/components/ui/badge'
import { Masthead } from '@/components/layout/masthead'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { MODERATION_STATUS_LABEL } from '@/lib/forum-copy'
import { ModerationNotice } from '@/components/forum/moderation-status'
import { TopicRelated, type TopicLinkedWork } from '@/components/forum/topic-related'
import { TopicPoll, type TopicPollData } from '@/components/forum/topic-poll'
import { TopicSurvey, type TopicSurveyData } from '@/components/forum/topic-survey'
import { OperatorQuickPanel } from '@/components/forum/operator-quick-panel'
import { WantButton } from '@/components/forum/want-button'
import { ClaimButton } from '@/components/forum/claim-button'
import { TopicPassage } from '@/components/margins/topic-passage'
import type { Passage } from '@/lib/margins'
import { presenceClass, usePresence } from '@/hooks/use-presence'
import { minutesLabel, readingMinutes } from '@/lib/first-lines'
import { extractMarkdownHeadings, normalizeHeadingText } from '@/lib/markdown-outline'

const ForumEditor = lazy(() =>
  import('@/components/forum/forum-editor').then((m) => ({ default: m.ForumEditor })),
)

export const Route = createFileRoute('/forum/$topicId')({
  // ?reply=<楼层 id>：通知点进来时直接落到那一层，不再让用户自己翻。
  validateSearch: (search: Record<string, unknown>) => {
    const raw = search.reply
    const parsed = typeof raw === 'number' ? raw : Number(typeof raw === 'string' ? raw : '')
    return Number.isInteger(parsed) && parsed > 0 ? { reply: parsed } : {}
  },
  component: ForumTopicPage,
})

type ReactionKind = 'agree' | 'helpful' | 'insightful' | 'interesting' | 'bookmark' | 'oppose'

interface ForumTopic {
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
  view_count?: number
  paper_id?: number | null
  project?: { url: string; stack?: string | null; focus?: string | null } | null
  project_accepted_count?: number
  toolbox_item?: { slug: string; name: string } | null
  passage?: Passage | null
  has_passage?: boolean
  kind?: 'discussion' | 'question'
  reply_count: number
  answer_count?: number
  accepted_reply_id?: number | null
  created_at: string
  last_reply_at: string | null
  moderation_status?: string | null
  risk_score?: number | null
  manual_review_reason?: string | null
  review_eta_at?: string | null
  published_at?: string | null
  author: {
    id: number
    username: string
    display_name?: string | null
    avatar_url?: string | null
    verified?: boolean
    primary_badge?: import('@/lib/types').DisplayMedal | null
  } | null
  anonymous?: boolean
  reactions?: Record<string, number>
  viewer_reactions?: string[]
  poll?: TopicPollData | null
  survey?: TopicSurveyData | null
}

interface BoardNode {
  id: number
  name: string
  slug?: string
  children: BoardNode[]
}

interface ForumReply {
  id: number
  topic_id: number
  parent_id: number | null
  body: string
  created_at: string
  edited_at?: string | null
  parent_excerpt?: string | null
  project_accepted_at?: string | null
  author: {
    id: number
    username: string
    display_name?: string | null
    avatar_url?: string | null
    verified?: boolean
    primary_badge?: import('@/lib/types').DisplayMedal | null
  } | null
  anonymous?: boolean
  reactions?: Record<string, number>
  viewer_reactions?: string[]
  viewer_can_edit?: boolean
  viewer_can_delete?: boolean
  collapsed?: boolean
  pinned?: boolean
}

const REACTIONS: {
  kind: ReactionKind
  label: string
  icon: typeof ThumbsUp
}[] = [
  { kind: 'agree', label: '赞同', icon: ThumbsUp },
  { kind: 'helpful', label: '有帮助', icon: HeartHandshake },
  { kind: 'insightful', label: '受启发', icon: Lightbulb },
  { kind: 'interesting', label: '有意思', icon: Sparkles },
  { kind: 'bookmark', label: '收藏', icon: Bookmark },
  { kind: 'oppose', label: '没帮助', icon: ThumbsUp },
]

const REPORT_REASONS = ['垃圾广告', '不友善内容', '违法违规', '其他']
const PROJECT_FEEDBACK_TEMPLATE = `我读了：README / 部署文件 / 具体模块
我跑了：命令，以及跑到哪一步停下
我看到：文件、函数、行号或页面路径 + 现象
我建议：一个具体改法，或一个需要作者确认的问题
`

/** 仓库地址只用来显示 host/path；解析失败时退回原串，绝不拼接 HTML。 */
function repoLabel(url: string): string {
  try {
    const parsed = new URL(url)
    const path = parsed.pathname.replace(/^\/+|\/+$/g, '')
    return path ? `${parsed.hostname.replace(/^www\./, '')}/${path}` : parsed.hostname
  } catch {
    return url
  }
}

function isGithubRepo(url: string): boolean {
  try {
    return new URL(url).hostname.replace(/^www\./, '') === 'github.com'
  } catch {
    return false
  }
}

function flattenBoards(nodes: BoardNode[], depth = 0): Array<BoardNode & { depth: number }> {
  return nodes.flatMap((node) => [
    { ...node, depth },
    ...flattenBoards(node.children ?? [], depth + 1),
  ])
}

function ReactionBar({
  targetType,
  targetId,
  reactions,
  viewer,
  isQuestion = false,
}: {
  targetType: 'topic' | 'reply'
  targetId: number
  reactions?: Record<string, number>
  viewer?: string[]
  isQuestion?: boolean
}) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { isAuthenticated } = useAuth()
  const mut = useMutation({
    mutationFn: async (kind: ReactionKind) =>
      (await api.post('/forum/reactions/toggle', { target_type: targetType, target_id: targetId, kind }))
        .data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['forum'] })
    },
    onError: (err) => toast.error(extractError(err, '操作失败')),
  })

  // 问题是“同问 + 我来写 + 有用/受启发/有意思/收藏”，讨论与回答不显示这两个
  // 问题专属信号；问题也不显示“赞同”，避免“同问”和“赞同”表达同一件事。
  const visibleReactions = REACTIONS.filter(({ kind }) => !(isQuestion && kind === 'agree'))
  return (
    <div className="flex flex-wrap items-center gap-1">
      {isQuestion ? (
        <>
          <WantButton
            topicId={targetId}
            count={reactions?.want ?? 0}
            active={viewer?.includes('want') ?? false}
          />
          <ClaimButton
            topicId={targetId}
            count={reactions?.claim ?? 0}
            active={viewer?.includes('claim') ?? false}
          />
        </>
      ) : null}
      {visibleReactions.map(({ kind, label, icon: Icon }) => {
        const active = viewer?.includes(kind) ?? false
        const count = reactions?.[kind] ?? 0
        return (
          <Button
            key={kind}
            type="button"
            size="sm"
            variant={active ? 'secondary' : 'ghost'}
            aria-pressed={active}
            disabled={mut.isPending}
            onClick={() => {
              if (!isAuthenticated) {
                void navigate({ to: '/login', search: { redirect: window.location.pathname } })
                return
              }
              mut.mutate(kind)
            }}
            className={cn(
              'h-7 gap-1 rounded-full px-2 text-[11px]',
              active ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
            {count > 0 && <span className="tabular-nums">{count}</span>}
          </Button>
        )
      })}
    </div>
  )
}

function ReplyCard({
  reply,
  isRoot,
  parentAuthor,
  topicAuthorId,
  canReply,
  onReply,
  onReport,
  inlineReply,
  isAccepted,
  canAccept,
  onAccept,
  acceptPending,
  acceptKind = 'answer',
  canPinReply,
}: {
  reply: ForumReply
  isRoot: boolean
  parentAuthor?: string
  topicAuthorId?: number
  canReply: boolean
  onReply: (reply: ForumReply) => void
  onReport: (target: { reply_id: number; reason: string }) => void
  inlineReply?: ReactNode
  isAccepted?: boolean
  canAccept?: boolean
  onAccept?: (reply: ForumReply) => void
  acceptPending?: boolean
  acceptKind?: 'answer' | 'project'
  canPinReply?: boolean
}) {
  const { isAuthenticated, user } = useAuth()
  const qc = useQueryClient()
  const isTopicAuthor = reply.author?.id !== undefined && reply.author.id === topicAuthorId
  const own = reply.author?.id === user?.id
  const authorUsername = reply.anonymous ? undefined : reply.author?.username
  const authorName = reply.anonymous
    ? '匿名读者'
    : reply.author?.display_name || reply.author?.username || '已注销用户'
  const canEdit = reply.viewer_can_edit ?? (own && isAuthenticated)
  const canDelete = reply.viewer_can_delete ?? own
  const [editing, setEditing] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [draft, setDraft] = useState(reply.body)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const canPin = isRoot && Boolean(canPinReply) && (isTopicAuthor || Boolean(user?.is_admin) || (user?.roles ?? []).some((r) => ['chief_editor', 'deputy_editor', 'editor_in_chief'].includes(r)))
  const pinMut = useMutation({
    mutationFn: async () => (await api.post(`/forum/replies/${reply.id}/pin`)).data,
    onSuccess: () => { toast.success('置顶状态已更新'); void qc.invalidateQueries({ queryKey: ['forum', 'topic', reply.topic_id] }) },
    onError: (e: unknown) => toast.error(extractError(e, '操作失败')),
  })

  const editMut = useMutation({
    mutationFn: async () =>
      (
        await api.patch(`/forum/topics/${reply.topic_id}/replies/${reply.id}`, {
          body: draft.trim(),
        })
      ).data,
    onSuccess: () => {
      setEditing(false)
      void qc.invalidateQueries({ queryKey: ['forum', 'replies', reply.topic_id] })
      toast.success('已更新这一层')
    },
    onError: (err) => toast.error(extractError(err, '保存失败')),
  })

  const deleteMut = useMutation({
    mutationFn: async () =>
      (await api.delete(`/forum/topics/${reply.topic_id}/replies/${reply.id}`)).data,
    onSuccess: () => {
      setDeleteOpen(false)
      void qc.invalidateQueries({ queryKey: ['forum'] })
      toast.success('楼层已删除')
    },
    onError: (err) => toast.error(extractError(err, '删除失败')),
  })

  return (
    <Card
      id={`reply-${reply.id}`}
      className={cn(
        'scroll-mt-24',
        isAccepted ? 'border-primary/40 bg-primary/[0.02]' : '',
        isRoot ? '' : 'reply-child',
      )}
    >
      <CardContent className="space-y-2 py-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            {!isRoot && parentAuthor && (
              <p className="mb-0.5 text-[11px] text-muted-foreground">
                回复 @{parentAuthor}
              </p>
            )}
            <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
              {reply.author?.avatar_url ? (
                authorUsername ? (
                  <Link
                    to="/u/$username"
                    params={{ username: authorUsername }}
                    aria-label={`查看 ${authorName} 的主页`}
                    className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
                  >
                    <img
                      src={mediaThumb(reply.author.avatar_url, 48)}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="h-5 w-5 rounded-full object-cover"
                    />
                  </Link>
                ) : (
                  <img
                    src={mediaThumb(reply.author.avatar_url, 48)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="h-5 w-5 rounded-full object-cover"
                  />
                )
              ) : null}
              {authorUsername ? (
                <Link
                  to="/u/$username"
                  params={{ username: authorUsername }}
                  className="font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
                >
                  {authorName}
                </Link>
              ) : (
                <span className="font-medium text-foreground">{authorName}</span>
              )}
              {!reply.anonymous && reply.author?.primary_badge && <MedalButton medal={reply.author.primary_badge} primary />}
              {reply.author?.verified ? (
                <BadgeCheck className="h-3.5 w-3.5 text-sky-500" aria-label="官方认证" />
              ) : null}
              {isAccepted && (
                <Badge className="h-4 gap-0.5 bg-primary/10 px-1 text-[10px] text-primary hover:bg-primary/10">
                  <Star className="h-2.5 w-2.5" />
                  {acceptKind === 'project' ? '已采纳反馈' : '已采纳'}
                </Badge>
              )}
              {isTopicAuthor && (
                <Badge variant="outline" className="h-4 px-1 text-[10px]">
                  主题帖作者
                </Badge>
              )}
              <span>·</span>
              <span>{formatDateTime(reply.created_at)}</span>
              {reply.edited_at ? (
                <span className="text-[10px] text-muted-foreground/80" title={`改于 ${formatDateTime(reply.edited_at)}`}>
                  已编辑
                </span>
              ) : null}
            </p>
          </div>
          {isAuthenticated && (own || canEdit || canDelete) ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 shrink-0 text-muted-foreground"
                  aria-label="管理该楼层"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {canEdit ? (
                  <DropdownMenuItem
                    onClick={() => {
                      setDraft(reply.body)
                      setEditing(true)
                    }}
                  >
                    编辑
                  </DropdownMenuItem>
                ) : null}
                {canDelete ? (
                  <DropdownMenuItem className="text-destructive" onClick={() => setDeleteOpen(true)}>
                    删除
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : isAuthenticated ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 shrink-0 text-muted-foreground"
                  aria-label="举报该楼层"
                >
                  <Flag className="h-3.5 w-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {REPORT_REASONS.map((reason) => (
                  <DropdownMenuItem
                    key={reason}
                    onClick={() => onReport({ reply_id: reply.id, reason })}
                  >
                    {reason}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>

        {!editing && !isRoot && reply.parent_excerpt ? (
          <blockquote className="rounded-sm border-l-2 border-primary/35 bg-muted/25 px-2.5 py-1.5 text-[12px] leading-relaxed text-muted-foreground">
            <span className="line-clamp-3">{reply.parent_excerpt}</span>
          </blockquote>
        ) : null}

        {reply.pinned ? <span className="inline-flex w-fit rounded-full border border-primary/40 bg-primary/[0.06] px-2 py-0.5 text-[11px] text-primary">作者置顶</span> : null}

        {reply.collapsed && !expanded && !editing ? (
          <div className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
            已被多人认为没有帮助，点击展开
            <button type="button" className="ml-2 text-primary hover:underline" onClick={() => setExpanded(true)}>展开</button>
          </div>
        ) : editing ? (
          <div className="space-y-2">
            <Suspense
              fallback={
                <div className="flex h-[120px] items-center justify-center rounded-md border bg-card">
                  <InlineLoading label="编辑器加载中…" />
                </div>
              }
            >
              <ForumEditor
                value={draft}
                onChange={setDraft}
                onUploadImage={uploadForumImage}
                minHeight={120}
                autoFocus
                ariaLabel="编辑该楼层"
                onSubmitShortcut={() => {
                  if (!editMut.isPending && draft.trim()) editMut.mutate()
                }}
                placeholder="改这一层；Ctrl / ⌘ + Enter 保存"
              />
            </Suspense>
            <div className="flex items-center justify-end gap-2">
              <span className="mr-auto text-[11px] text-muted-foreground">改过会标「已编辑」</span>
              <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
                取消
              </Button>
              <Button
                size="sm"
                onClick={() => editMut.mutate()}
                disabled={editMut.isPending || draft.trim().length < 1}
              >
                {editMut.isPending ? '保存中…' : '保存'}
              </Button>
            </div>
          </div>
        ) : (
          <MarkdownContent text={reply.body} mentions className="text-[15px] leading-relaxed" />
        )}

        <div className="flex items-center gap-1 border-t pt-1.5">
          <ReactionBar
            targetType="reply"
            targetId={reply.id}
            reactions={reply.reactions}
            viewer={reply.viewer_reactions}
          />
          {canPin ? (
            <Button type="button" size="sm" variant="ghost" disabled={pinMut.isPending} onClick={() => pinMut.mutate()} className="h-7 rounded-full px-2 text-[11px]">
              {reply.pinned ? '取消置顶' : '置顶'}
            </Button>
          ) : null}
          {canAccept && (
            <Button
              type="button"
              size="sm"
              variant={isAccepted ? 'ghost' : 'default'}
              disabled={acceptPending}
              onClick={() => onAccept?.(reply)}
              className="ml-auto h-7 gap-1 rounded-full px-2 text-[11px]"
            >
              <Star className="h-3.5 w-3.5" />
              {isAccepted
                ? acceptKind === 'project'
                  ? '已采纳反馈'
                  : '已采纳'
                : acceptPending
                  ? '采纳中…'
                  : acceptKind === 'project'
                    ? '采纳反馈'
                    : '采纳回答'}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              const url = new URL(window.location.href)
              url.searchParams.set('reply', String(reply.id))
              url.hash = ''
              void navigator.clipboard?.writeText(url.toString()).then(
                () => toast.success('楼层链接已复制'),
                () => toast.error('复制失败，请手动复制地址栏'),
              )
            }}
            className={cn('h-7 gap-1 rounded-full px-2 text-[11px] text-muted-foreground', !canReply && 'ml-auto')}
            aria-label="复制楼层链接"
            title="复制这一层的直达链接"
          >
            <Link2 className="h-3.5 w-3.5" />
            复制链接
          </Button>
          {canReply && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => onReply(reply)}
              className="ml-auto h-7 gap-1 rounded-full px-2 text-[11px] text-muted-foreground"
            >
              <Reply className="h-3.5 w-3.5" />
              回应
            </Button>
          )}
        </div>
        {inlineReply}
      </CardContent>
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="删除这一层？"
        description={
          reply.parent_id
            ? '这条回复会被撤掉；它下面如果还有人接着回，会挂回上一层，不会一起消失。'
            : '这一层会被撤掉；楼下接着回的人会挂回顶层，讨论不会跟着丢。'
        }
        confirmText="删除"
        destructive
        onConfirm={() => deleteMut.mutate()}
      />
    </Card>
  )
}

function ForumTopicPage() {
  const { topicId } = Route.useParams()
  const { reply: focusReplyId } = Route.useSearch()
  const id = Number(topicId)
  const here = useLocation({ select: (location) => location.href })
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { isAuthenticated, user, isAdmin } = useAuth()
  const [reply, setReply] = useState('')
  const [replyTo, setReplyTo] = useState<ForumReply | null>(null)
  const [composerOpen, setComposerOpen] = useState(false)

  const topicQ = useQuery<ForumTopic>({
    queryKey: ['forum', 'topic', id],
    queryFn: async () => (await api.get<ForumTopic>(`/forum/topics/${id}`)).data,
    enabled: id > 0,
  })
  const topicOutline = topicQ.data?.body ? extractMarkdownHeadings(topicQ.data.body) : []

  // 楼层按页取：首屏只拉最近一页，长长的老帖不再一次全量灌下来。
  const REPLIES_PAGE = 100
  const repliesQ = useInfiniteQuery({
    queryKey: ['forum', 'replies', id],
    initialPageParam: undefined as number | undefined,
    queryFn: async ({ pageParam, signal }) => {
      const res = await api.get<ForumReply[]>(`/forum/topics/${id}/replies`, {
        signal, params: { limit: REPLIES_PAGE, before_id: pageParam },
      })
      const cursor = Number(res.headers['x-next-before-id'])
      return { rows: res.data, next: cursor > 0 ? cursor : undefined }
    },
    getNextPageParam: (page) => page.next,
    enabled: id > 0,
  })
  const pageRows = useMemo(() => {
    const pages = repliesQ.data?.pages ?? []
    const ordered = topicQ.data?.kind === 'question' ? pages : [...pages].reverse()
    return ordered.flatMap((page) => page.rows)
  }, [repliesQ.data, topicQ.data?.kind])
  const needsFocus = Boolean(focusReplyId && repliesQ.data && !pageRows.some(
    (r) => r.id === focusReplyId && (!r.parent_id || pageRows.some((p) => p.id === r.parent_id)),
  ))
  const focusQ = useQuery({
    queryKey: ['forum', 'replies', id, 'focus', focusReplyId],
    enabled: needsFocus,
    queryFn: async ({ signal }) => (await api.get<ForumReply[]>(`/forum/topics/${id}/replies`, {
      signal, params: { focus_id: focusReplyId },
    })).data,
  })
  const allReplies = useMemo(() => {
    const rows = new Map(pageRows.map((r) => [r.id, r]))
    if (needsFocus) for (const r of focusQ.data ?? []) if (!rows.has(r.id)) rows.set(r.id, r)
    return [...rows.values()]
  }, [pageRows, needsFocus, focusQ.data])
  const hasOlder = repliesQ.hasNextPage
  const loadingOlder = repliesQ.isFetchingNextPage
  // 草稿只留在这台设备的浏览器里：写到一半切走、刷新、断网都不至于白写。
  const draftKey = `rubbish-forum-draft-${id}`
  const restoredDraft = useRef(false)
  const skipPersist = useRef(false)
  const [draftRestored, setDraftRestored] = useState(false)
  const draftNotice = usePresence(draftRestored ? 'restored' : null)
  useEffect(() => {
    restoredDraft.current = false
    skipPersist.current = false
    setDraftRestored(false)
  }, [id])
  useEffect(() => {
    if (restoredDraft.current || !repliesQ.data) return
    restoredDraft.current = true
    try {
      const raw = window.localStorage.getItem(`rubbish-forum-draft-${id}`)
      if (!raw) return
      const saved = JSON.parse(raw) as { body?: string; to?: number | null }
      if (!saved.body?.trim()) return
      // 先把“恢复中”标记立起来：同一轮 effect 里的持久化不能拿旧的空 reply
      // 把刚读到的草稿又删掉。
      skipPersist.current = true
      setReply(saved.body)
      setDraftRestored(true)
      if (saved.to) {
        const target = allReplies.find((r) => r.id === saved.to)
        if (target) setReplyTo(target)
        else setComposerOpen(true)
      } else {
        setComposerOpen(true)
      }
    } catch {
      // 本地存坏了就当没有草稿，不要影响发帖。
    }
  }, [repliesQ.data, allReplies, id])
  useEffect(() => {
    if (id <= 0 || !restoredDraft.current) return
    // 恢复草稿的那一帧，reply 还没有反映 setReply 的新值；跳过这一帧，
    // 等下一帧真正带着草稿内容再写回。
    if (skipPersist.current) {
      skipPersist.current = false
      return
    }
    try {
      if (!reply.trim() && !replyTo) window.localStorage.removeItem(draftKey)
      else
        window.localStorage.setItem(
          draftKey,
          JSON.stringify({ body: reply, to: replyTo?.id ?? null }),
        )
    } catch {
      // 隐私模式下 localStorage 可能不可写：静默放弃，不拦发布。
    }
  }, [reply, replyTo, draftKey, id])

  const reward = useInlineReward()
  const replyButton = useRef<HTMLButtonElement>(null)
  const replyMut = useMutation({
    mutationFn: async () =>
      (
        await api.post(`/forum/topics/${id}/replies`, {
          body: reply,
          parent_id: replyTo ? (replyTo.parent_id ?? replyTo.id) : null,
        })
      ).data,
    onSuccess: (data) => {
      setReply('')
      setReplyTo(null)
      setComposerOpen(false)
      setDraftRestored(false)
      void qc.invalidateQueries({ queryKey: ['forum'] })
      if (data?.xp_awarded) refreshGrowth(qc)
      reward.show('reply', data?.xp_awarded, '回复已发布', replyButton.current)
    },
    onError: (err) => toast.error(extractError(err, '楼层互动发布失败')),
  })

  const sendReply = () => {
    if (replyMut.isPending || reply.trim().length < 1) return
    replyMut.mutate()
  }

  // 「补一条证据」不是另一种发帖：只把回答编辑器打开、放好开头，
  // 让没有整篇判断的人也能先补一条可核查的材料。
  const startEvidence = () => {
    setReplyTo(null)
    setComposerOpen(true)
    setReply((prev) => (prev.trim() ? prev : '补一条证据：\n\n'))
    window.requestAnimationFrame(() => {
      const box = document.getElementById('topic-reply-composer')
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      box?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
    })
  }

  const deleteMut = useMutation({
    mutationFn: async () => (await api.delete(`/forum/topics/${id}`)).data,
    onSuccess: () => {
      toast.success('已删除')
      void qc.invalidateQueries({ queryKey: ['forum'] })
      void navigate({ to: '/forum' })
    },
    onError: (err) => toast.error(extractError(err, '删除失败')),
  })

  const followQ = useQuery<{ following: boolean; followers_count: number }>({
    queryKey: ['forum', 'topic', id, 'follow'],
    queryFn: async () => (await api.get(`/forum/topics/${id}/follow`)).data,
    enabled: id > 0 && isAuthenticated,
  })

  const followMut = useMutation({
    mutationFn: async (next: boolean) =>
      (
        await (next
          ? api.post(`/forum/topics/${id}/follow`)
          : api.delete(`/forum/topics/${id}/follow`))
      ).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['forum', 'topic', id, 'follow'] })
      toast.success(followQ.data?.following ? '已取消关注' : '已关注，有新的楼层互动会通知你')
    },
    onError: (err) => toast.error(extractError(err, '操作失败')),
  })

  // 关注的帖子打开过就清未读点：列表上的「有新回复」只在没读时亮。
  const markRead = useMutation({
    mutationFn: async () =>
      (await api.post(`/forum/topics/${id}/follow/read`)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['forum', 'topics'] })
      void qc.invalidateQueries({ queryKey: ['explore', 'following'] })
    },
  })
  const readSent = useRef(false)
  useEffect(() => {
    readSent.current = false
  }, [id])
  useEffect(() => {
    if (readSent.current || !isAuthenticated) return
    if (!followQ.data?.following) return
    readSent.current = true
    markRead.mutate()
    // markRead 是一次性副作用，不需要进依赖。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [followQ.data?.following, isAuthenticated, id])

  const [editOpen, setEditOpen] = useState(false)
  const [editTitle, setEditTitle] = useState('')
  const [editBody, setEditBody] = useState('')
  const [editFictional, setEditFictional] = useState(false)
  const [editBoardId, setEditBoardId] = useState<number | null>(null)
  const [editProjectUrl, setEditProjectUrl] = useState('')
  const [editProjectStack, setEditProjectStack] = useState('')
  const [editProjectFocus, setEditProjectFocus] = useState('')
  const [editPaperId, setEditPaperId] = useState<number | null>(null)
  const [editPaperTitle, setEditPaperTitle] = useState('')
  const [editPaperTouched, setEditPaperTouched] = useState(false)
  const [editCover, setEditCover] = useState<string | null>(null)
  const [editCoverUploading, setEditCoverUploading] = useState(false)
  const editCoverRef = useRef<HTMLInputElement>(null)
  const [paperEditing, setPaperEditing] = useState(false)
  const [paperQuery, setPaperQuery] = useState('')
  const [shareOpen, setShareOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  // 邀请回答：只记用户名，接口按 username 找人，前端不做用户搜索。
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteName, setInviteName] = useState('')
  const boardsQ = useQuery({
    queryKey: ['forum', 'boards'],
    queryFn: async () => (await api.get('/forum/boards')).data,
    enabled: editOpen,
  })
  const relatedQ = useQuery<{ paper: TopicLinkedWork | null }>({
    queryKey: ['forum', 'topic', id, 'related'],
    queryFn: async () => (await api.get(`/forum/topics/${id}/related`)).data,
    enabled: id > 0,
  })
  const paperResults = useResources(
    { q: paperQuery.trim() || undefined, page_size: 5 },
    editOpen && paperEditing && paperQuery.trim().length >= 2,
  )
  const editBoards = useMemo(
    () => flattenBoards((boardsQ.data?.tree ?? []) as BoardNode[]),
    [boardsQ.data],
  )
  const editingProject =
    (editBoards.find((board) => board.id === editBoardId)?.slug ??
      (editBoardId === topicQ.data?.board_id ? topicQ.data?.board_slug : null)) === 'projects'

  const openEdit = () => {
    if (!topicQ.data) return
    setEditTitle(topicQ.data.title)
    setEditBody(topicQ.data.body)
    setEditFictional(topicQ.data.is_fictional)
    setEditBoardId(topicQ.data.board_id)
    setEditProjectUrl(topicQ.data.project?.url ?? '')
    setEditProjectStack(topicQ.data.project?.stack ?? '')
    setEditProjectFocus(topicQ.data.project?.focus ?? '')
    setEditPaperId(topicQ.data.paper_id ?? null)
    setEditPaperTitle(relatedQ.data?.paper?.title ?? '')
    setEditPaperTouched(false)
    setPaperEditing(!topicQ.data.paper_id)
    setPaperQuery('')
    setEditCover(topic.cover_image_url ?? null)
    setEditOpen(true)
  }

  const editMut = useMutation({
    mutationFn: async () => {
      const editBoard = editBoards.find((board) => board.id === editBoardId)
      const editBoardSlug =
        editBoard?.slug ??
        (editBoardId === topicQ.data?.board_id ? topicQ.data.board_slug : null)
      const payload: Record<string, unknown> = {
        title: editTitle.trim(),
        body: editBody.trim(),
        board_id: editBoardId,
        is_fictional: editFictional,
        cover_image_url: editCover ?? '',
        ...(editPaperTouched
          ? editPaperId
            ? { paper_id: editPaperId }
            : { clear_paper: true }
          : {}),
      }
      // 项目三栏只在项目版块提交；普通帖即使残留了旧状态也不带出去。
      if (editBoardSlug === 'projects') {
        payload.project = {
          url: editProjectUrl.trim(),
          stack: editProjectStack.trim(),
          focus: editProjectFocus.trim(),
        }
      }
      return (await api.patch(`/forum/topics/${id}/edit`, payload)).data
    },
    onSuccess: () => {
      setEditOpen(false)
      void qc.invalidateQueries({ queryKey: ['forum'] })
      toast.success('主题帖已更新')
    },
    onError: (err) => toast.error(extractError(err, '保存失败')),
  })

  const reportMut = useMutation({
    mutationFn: async (target: { topic_id?: number; reply_id?: number; reason?: string }) =>
      (await api.post('/forum/reports', target)).data,
    onSuccess: () => toast.success('已举报，站务会尽快处理'),
    onError: (err) => toast.error(extractError(err, '举报失败')),
  })

  // 举报属对外动作：先选类别，再二次确认；确认后才提交。
  const [pendingReport, setPendingReport] = useState<{
    topic_id?: number
    reply_id?: number
    reason: string
  } | null>(null)

  const requestReport = (target: { topic_id?: number; reply_id?: number; reason: string }) =>
    setPendingReport(target)

  const acceptAnswerMut = useMutation({
    mutationFn: async (reply: ForumReply) =>
      (await api.post(`/forum/topics/${id}/accept/${reply.id}`)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['forum', 'topic', id] })
      void qc.invalidateQueries({ queryKey: ['forum', 'replies', id] })
      toast.success('已采纳这个回答')
    },
    onError: (err) => toast.error(extractError(err, '采纳失败')),
  })

  const acceptProjectMut = useMutation({
    mutationFn: async (reply: ForumReply) =>
      (
        await api.post(`/forum/topics/${id}/replies/${reply.id}/project-accept`)
      ).data as { xp_awarded?: number },
    onSuccess: (data) => {
      if (data.xp_awarded) refreshGrowth(qc)
      void qc.invalidateQueries({ queryKey: ['forum', 'topic', id] })
      void qc.invalidateQueries({ queryKey: ['forum', 'topics'] })
      void qc.invalidateQueries({ queryKey: ['forum', 'replies', id] })
      toast.success(data.xp_awarded ? `已采纳这条反馈，反馈者 +${data.xp_awarded} 经验` : '已采纳这条反馈')
    },
    onError: (err) => toast.error(extractError(err, '采纳失败')),
  })

  // 服务端对重复邀请返回 already_invited 而不是报错，这里按成功处理。
  const inviteMut = useMutation({
    mutationFn: async (username: string) =>
      (
        await api.post(`/forum/topics/${id}/invite`, { username })
      ).data as { status?: string; already_invited?: boolean },
    onSuccess: (data) => {
      if (data?.status === 'already_invited' || data?.already_invited) {
        toast.success('已经邀请过 TA 了，等 TA 来回答就好')
      } else {
        toast.success('邀请已发出，TA 会收到站内通知')
      }
      setInviteOpen(false)
      setInviteName('')
    },
    onError: (err) => toast.error(extractError(err, '邀请失败')),
  })

  const threads = useMemo(() => {
    const ids = new Set(allReplies.map((r) => r.id))
    const roots = allReplies.filter((r) => !r.parent_id || !ids.has(r.parent_id))
    const children = new Map<number, ForumReply[]>()
    for (const r of allReplies) {
      if (!r.parent_id) continue
      const list = children.get(r.parent_id) ?? []
      list.push(r)
      children.set(r.parent_id, list)
    }
    return roots.map((root) => ({ root, children: children.get(root.id) ?? [] }))
  }, [allReplies])

  // 从通知点进来：滚到那一层并短暂描边。楼层可能是楼中楼，
  // 所以拿 DOM id 找，不按「第几楼」算。
  useEffect(() => {
    if (!focusReplyId || !allReplies.length) return
    let cleanedUp = false
    let endTimer = 0
    // 站内页面不是 window 在滚，是布局里的 overflow 容器在滚；楼层列表又在挂载后
    // 才长高，所以不能只调一次 scrollIntoView（实测会停在顶部）。这里自己找
    // 可滚动的祖先、按偏移算位置，隔一会儿再校准一次。
    const reveal = () => {
      if (cleanedUp) return
      const el = document.getElementById(`reply-${focusReplyId}`)
      if (!el) return
      el.classList.add('reply-focus')
      let scroller: HTMLElement | null = el.parentElement
      while (scroller) {
        const style = getComputedStyle(scroller)
        if (/(auto|scroll)/.test(style.overflowY)) break
        scroller = scroller.parentElement
      }
      const target = scroller ?? document.scrollingElement
      if (target) {
        const elTop = el.getBoundingClientRect().top
        const baseTop =
          target === document.scrollingElement
            ? 0
            : (target as HTMLElement).getBoundingClientRect().top
        const view = target === document.scrollingElement ? window.innerHeight : (target as HTMLElement).clientHeight
        const delta = elTop - baseTop - Math.max(0, (view - el.offsetHeight) / 2)
        target.scrollTop += delta
      }
      endTimer = window.setTimeout(() => el.classList.remove('reply-focus'), 2600)
    }
    const frame = window.requestAnimationFrame(() => window.requestAnimationFrame(reveal))
    const settle = window.setTimeout(reveal, 800)
    return () => {
      cleanedUp = true
      window.cancelAnimationFrame(frame)
      window.clearTimeout(settle)
      window.clearTimeout(endTimer)
      document.getElementById(`reply-${focusReplyId}`)?.classList.remove('reply-focus')
    }
  }, [focusReplyId, allReplies])

  const parentName = (replyItem: ForumReply) =>
    allReplies.find((r) => r.id === replyItem.parent_id)?.author?.username

  const startReply = (target: ForumReply) => {
    if (replyTo?.id !== target.id) setReply('')
    setReplyTo(target)
  }

  const cancelReply = () => {
    setReply('')
    setReplyTo(null)
  }

  const renderInlineReply = (target: ForumReply) => {
    if (replyTo?.id !== target.id) return null
    return (
      <div className="mt-2 rounded-lg border bg-muted/25 p-2.5">
        <div className="mb-2 text-[11px] text-muted-foreground">
          回复 @{target.anonymous ? '匿名读者' : target.author?.display_name || target.author?.username || '已注销用户'}
        </div>
        {target.body ? (
          <p className="mb-2 line-clamp-2 rounded-sm border-l-2 border-primary/35 bg-muted/25 px-2 py-1 text-[12px] text-muted-foreground">
            {target.body}
          </p>
        ) : null}
        <Suspense fallback={<div className="flex h-[120px] items-center justify-center rounded-md border bg-card"><InlineLoading label="编辑器加载中…" /></div>}>
          <ForumEditor
            value={reply}
            onChange={setReply}
            onUploadImage={uploadForumImage}
            minHeight={120}
            autoFocus
            ariaLabel={`回复 @${target.anonymous ? '匿名读者' : target.author?.display_name || target.author?.username || '已注销用户'}`}
            onSubmitShortcut={sendReply}
            placeholder="写在这条回应下面；Ctrl / ⌘ + Enter 发送"
          />
        </Suspense>
        <div className="mt-2 flex items-center justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={cancelReply}>
            取消
          </Button>
          <Button ref={replyButton} size="sm" onClick={sendReply} disabled={replyMut.isPending || reply.trim().length < 1}>
            <Send className="h-4 w-4" />
            {replyMut.isPending ? '发布中…' : isQuestion ? '发布回答' : '回应'}
          </Button>
        </div>
      </div>
    )
  }

  useEffect(() => {
    if (!composerOpen) return
    const timers = [120, 450, 900, 1500].map((delay) =>
      window.setTimeout(() => {
        window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'auto' })
      }, delay),
    )
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [composerOpen])

  if (topicQ.isLoading) return <LoadingSkeleton rows={6} />
  if (topicQ.isError || !topicQ.data) {
    return <ErrorState message="主题帖不存在或已被删除" onRetry={() => topicQ.refetch()} />
  }
  const topic = topicQ.data
  const isQuestion = topic.kind === 'question'
  const shareDescription = topic.body
    .replace(/[#>*_`~]/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160)
  const statusPending = !!topic.moderation_status && topic.moderation_status !== 'published' && topic.moderation_status !== 'auto_approved' && topic.moderation_status !== 'approved'
  const canOperate =
    isAdmin ||
    (user?.roles ?? []).some((role) =>
      ['editor', 'editor_in_chief', 'chief_editor', 'deputy_editor', 'section_editor', 'board_editor'].includes(role),
    )
  const canAcceptAnswer =
    isQuestion && isAuthenticated && (topic.author?.id === user?.id || canOperate) && !topic.is_locked && !statusPending
  const isProject = topic.board_slug === 'projects'
  const canAcceptProjectFeedback =
    isProject && isAuthenticated && topic.author?.id === user?.id && !topic.is_locked && !statusPending
  const canInvite = canAcceptAnswer && !statusPending
  const canDelete = isAuthenticated && (isAdmin || topic.author?.id === user?.id)
  const canEdit = isAuthenticated && topic.author?.id === user?.id && !topic.is_locked
  const following = followQ.data?.following ?? false
  const followersCount = followQ.data?.followers_count ?? 0

  if (editOpen) {
    return (
      <div className="forum-compose-page forum-writing-desk mx-auto w-full max-w-4xl px-4 pb-24 sm:px-6 sm:pb-10">
        <div className="flex items-center justify-between gap-3 py-3">
          <Button variant="ghost" size="sm" className="-ml-2 gap-1.5" onClick={() => setEditOpen(false)}>
            <ArrowLeft className="h-4 w-4" />
            返回主题
          </Button>
          <span className="text-xs text-muted-foreground">编辑主题帖</span>
        </div>

        <div className="overflow-hidden rounded-2xl border bg-background shadow-sm">
          <div className="border-b px-4 py-4 sm:px-6 sm:py-5">
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">编辑主题帖</h1>
            <p className="mt-1 text-xs leading-5 text-muted-foreground sm:text-[13px]">
              标题或正文改动会重新进入人工核验；只换封面不影响正文。
            </p>
          </div>

          <div className="space-y-4 px-4 py-4 sm:px-6 sm:py-5">
            <Input
              value={editTitle}
              onChange={(event) => setEditTitle(event.target.value)}
              maxLength={200}
              placeholder="标题"
              aria-label="主题帖标题"
              className="h-11 border-0 bg-transparent px-0 text-xl font-semibold tracking-tight shadow-none focus-visible:ring-0 sm:text-2xl"
            />

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={editBoardId ?? ''}
                onChange={(event) => setEditBoardId(event.target.value ? Number(event.target.value) : null)}
                aria-label="主题帖分区"
                className="min-h-9 rounded-full border bg-card px-3 py-1 text-xs text-foreground outline-none focus:border-primary"
              >
                <option value="" disabled>
                  选择分区
                </option>
                {editBoards.map((board) => (
                  <option key={board.id} value={board.id}>
                    {`${'　'.repeat(board.depth)}${board.name}`}
                  </option>
                ))}
              </select>
              <label className="inline-flex min-h-9 items-center gap-2 rounded-full border px-2.5 py-1 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={editFictional}
                  onChange={(event) => setEditFictional(event.target.checked)}
                  className="h-3.5 w-3.5 accent-primary"
                />
                这是虚构内容
              </label>
            </div>

            {editingProject ? (
              <div className="space-y-2 rounded-xl border border-primary/20 bg-primary/[0.03] p-3">
                <div>
                  <p className="text-xs font-medium">项目卡</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    仓库、技术栈、最想被看的三件事。改这里不会让正文重新进人工核验。
                  </p>
                </div>
                <Input
                  value={editProjectUrl}
                  onChange={(event) => setEditProjectUrl(event.target.value)}
                  maxLength={500}
                  placeholder="https://github.com/… 或 Gitee / GitCode 仓库地址"
                  aria-label="项目仓库地址"
                />
                <Input
                  value={editProjectStack}
                  onChange={(event) => setEditProjectStack(event.target.value)}
                  maxLength={120}
                  placeholder="技术栈，例如 FastAPI / React / PostgreSQL"
                  aria-label="项目技术栈"
                />
                <textarea
                  value={editProjectFocus}
                  onChange={(event) => setEditProjectFocus(event.target.value)}
                  maxLength={300}
                  rows={3}
                  placeholder="希望被看的三件事，每行一条"
                  aria-label="希望被看的三件事"
                  className="w-full resize-y rounded-md border bg-card px-3 py-2 text-sm outline-none focus:border-primary"
                />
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
                value={editBody}
                onChange={setEditBody}
                onUploadImage={uploadForumImage}
                minHeight={480}
                ariaLabel="编辑主题帖正文"
                placeholder="修改正文…"
              />
            </Suspense>

            <div className="rounded-xl border bg-muted/15 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-medium">关联作品（可选）</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    读者会在详情页看到作品卡片；只能关联已公开的作品。
                  </p>
                </div>
                {editPaperId !== null && !paperEditing ? (
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 text-[11px]"
                      onClick={() => {
                        setPaperEditing(true)
                        setPaperQuery('')
                      }}
                    >
                      更换
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 text-[11px] text-destructive"
                      onClick={() => {
                        setEditPaperId(null)
                        setEditPaperTitle('')
                        setEditPaperTouched(true)
                        setPaperEditing(false)
                      }}
                    >
                      取消关联
                    </Button>
                  </div>
                ) : null}
              </div>

              {editPaperId !== null && !paperEditing ? (
                <div className="mt-2 rounded-md border bg-card px-3 py-2">
                  <p className="line-clamp-2 text-sm font-medium">
                    {editPaperTitle || `已关联作品 #${editPaperId}`}
                  </p>
                </div>
              ) : (
                <div className="mt-2 space-y-2">
                  <Input
                    value={paperQuery}
                    onChange={(event) => setPaperQuery(event.target.value)}
                    placeholder="输入作品标题关键词（至少 2 个字）"
                    aria-label="搜索要关联的作品"
                  />
                  {paperQuery.trim().length >= 2 ? (
                    paperResults.isLoading ? (
                      <p className="text-[11px] text-muted-foreground">搜索中…</p>
                    ) : paperResults.data?.data.length ? (
                      <div className="max-h-56 space-y-1 overflow-y-auto rounded-md border bg-card p-1">
                        {paperResults.data.data.map((resource) => (
                          <button
                            key={resource.id}
                            type="button"
                            className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-muted/50"
                            onClick={() => {
                              setEditPaperId(resource.id)
                              setEditPaperTitle(resource.short_title?.trim() || resource.title)
                              setEditPaperTouched(true)
                              setPaperEditing(false)
                              setPaperQuery('')
                            }}
                          >
                            <span className="min-w-0 flex-1">
                              <span className="line-clamp-2 block text-sm font-medium">
                                {resource.short_title?.trim() || resource.title}
                              </span>
                              <span className="mt-0.5 block text-[11px] text-muted-foreground">
                                {resource.discipline} · {resource.year}
                                {resource.authors?.length ? ` · ${resource.authors.join('、')}` : ''}
                              </span>
                            </span>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-muted-foreground">没有匹配的公开作品。</p>
                    )
                  ) : null}
                  {editPaperId !== null && paperEditing ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 px-0 text-[11px] text-muted-foreground"
                      onClick={() => {
                        setPaperEditing(false)
                        setPaperQuery('')
                      }}
                    >
                      取消更换，保留原关联
                    </Button>
                  ) : null}
                </div>
              )}
            </div>

            {/* 封面单独一行：换图不该逼作者动正文，动正文会重新进人工核验。 */}
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={editCoverRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={async (event) => {
                  const file = event.target.files?.[0]
                  event.target.value = ''
                  if (!file) return
                  setEditCoverUploading(true)
                  try {
                    setEditCover(await uploadForumImage(file))
                  } catch (err) {
                    toast.error(extractError(err, '封面上传失败'))
                  } finally {
                    setEditCoverUploading(false)
                  }
                }}
              />
              {editCover ? (
                <span className="inline-flex items-center gap-2 rounded-md border bg-card p-1 pr-2">
                  <img src={editCover} alt="封面预览" className="h-10 w-16 rounded object-cover" />
                  <span className="text-[11px] text-muted-foreground">封面</span>
                  <button
                    type="button"
                    onClick={() => editCoverRef.current?.click()}
                    className="text-[11px] text-primary hover:underline"
                  >
                    换
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditCover(null)}
                    className="text-[11px] text-muted-foreground hover:text-foreground"
                  >
                    移除
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => editCoverRef.current?.click()}
                  disabled={editCoverUploading}
                  className="inline-flex min-h-9 items-center gap-1 rounded-full border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground disabled:opacity-60"
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  {editCoverUploading ? '上传中…' : '加一张封面'}
                </button>
              )}
              <span className="text-[11px] text-muted-foreground">
                封面上传不影响正文，也不会触发重新核验。
              </span>
            </div>
          </div>
        </div>

        <div className="forum-compose-actions sticky bottom-0 z-20 mt-4 rounded-xl border bg-background/95 px-3 py-3 shadow-lg backdrop-blur supports-[backdrop-filter]:bg-background/85 sm:static sm:shadow-none">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
            <span className="text-[11px] leading-5 text-muted-foreground">
              正文 {editBody.length} 字 · 标题或正文改动会重新进入人工核验
            </span>
            <div className="flex items-center justify-end gap-2">
              <Button variant="outline" className="min-h-11 flex-1 sm:flex-none" onClick={() => setEditOpen(false)}>
                取消
              </Button>
              <Button
                className="min-h-11 flex-[2] sm:flex-none"
                onClick={() => editMut.mutate()}
                disabled={
                  editMut.isPending ||
                  editTitle.trim().length < 2 ||
                  // 项目卡必填仓库和「三件事」；技术栈可以留空。
                  (editingProject &&
                    (!/^https?:\/\/\S+/.test(editProjectUrl.trim()) ||
                      editProjectFocus.trim().length < 2)) ||
                  // 页边讨论在不换作品时可以没有正文；换作品或取消关联会撤下引文，就需要正文了。
                  (editBody.trim().length < 2 && !(topic.has_passage && !editPaperTouched))
                }
              >
                {editMut.isPending ? '保存中…' : '保存修改'}
              </Button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="topic-page">
      <Masthead className="topic-board" title={topic.title}
        cover={topic.cover_image_url ? <img src={mediaThumb(topic.cover_image_url, 1600)} alt="" loading="lazy" decoding="async" /> : undefined}
        back={<Link to="/forum" className="masthead-back"><ArrowLeft className="mr-1 h-4 w-4" />{isQuestion ? '返回讨论问答' : '返回主题列表'}</Link>}>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
            {topic.author ? (
              <Link
                to="/u/$username"
                params={{ username: topic.author.username }}
                className="inline-flex items-center gap-1.5 font-medium text-foreground hover:text-primary"
              >
                {topic.author.avatar_url ? (
                  <img
                    src={mediaThumb(topic.author.avatar_url, 64)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="h-6 w-6 rounded-full object-cover"
                  />
                ) : (
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/10 text-[10px] font-semibold text-primary">
                    {(topic.author.display_name || topic.author.username).slice(0, 1)}
                  </span>
                )}
                {topic.author.display_name || topic.author.username}
              </Link>
            ) : (
              <span>{topic.anonymous ? '匿名读者' : '已注销用户'}</span>
            )}
            <span aria-hidden>·</span>
            {!topic.anonymous && topic.author?.primary_badge && <MedalButton medal={topic.author.primary_badge} primary />}
            <span>发布于 {formatDateTime(topic.created_at)}</span>
            <span aria-hidden>·</span>
            <span>{minutesLabel(readingMinutes(topic.body))}</span>
            {(topic.view_count ?? 0) > 0 ? (
              <>
                <span aria-hidden>·</span>
                <span>{topic.view_count} 次浏览</span>
              </>
            ) : null}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {topic.is_featured && (
              <Badge variant="secondary" className="gap-1">
                <Star className="h-3 w-3" />
                精华
              </Badge>
            )}
            {topic.is_pinned && (
              <Badge className="gap-1 bg-primary/15 text-primary">
                <Pin className="h-3 w-3" />
                置顶
              </Badge>
            )}
            {isQuestion && (
              <Badge className="gap-1 bg-amber-500/10 text-amber-700 hover:bg-amber-500/10 dark:text-amber-300">
                问题 · {topic.answer_count ?? 0} 回答
              </Badge>
            )}
            <Badge variant="outline">{topic.board_name ?? '主题帖'}</Badge>
            {topic.toolbox_item ? (
              <Link to="/toolbox/$slug" params={{ slug: topic.toolbox_item.slug }}>
                <Badge
                  variant="outline"
                  className="gap-1 border-emerald-300 bg-emerald-50 text-emerald-800 hover:border-emerald-500 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200"
                >
                  <Wrench className="h-3 w-3" />
                  来自工具库 · {topic.toolbox_item.name}
                </Badge>
              </Link>
            ) : null}
            {topic.moderation_status && topic.moderation_status !== 'published' ? (
              <Badge variant="outline">{MODERATION_STATUS_LABEL[topic.moderation_status] ?? topic.moderation_status}</Badge>
            ) : null}
            {topic.is_fictional ? (
              <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200">
                虚构
              </Badge>
            ) : null}
            {topic.board_path && topic.board_path !== topic.board_name ? (
              <span className="text-[11px] text-muted-foreground">{topic.board_path}</span>
            ) : null}
            {topic.is_locked && (
              <Badge variant="secondary" className="gap-1">
                <Lock className="h-3 w-3" />
                已锁定
              </Badge>
            )}
          </div>
        </div>
      </Masthead>

      <section className="sheet topic-text">
        <ModerationNotice topic={topic} canOperate={canOperate} />
        <div className="space-y-4">
          <TopicPassage
            topicId={topic.id}
            paperId={topic.paper_id}
            passage={topic.passage}
            hasPassage={!!topic.has_passage}
            workTitle={relatedQ.data?.paper ? relatedQ.data.paper.short_title?.trim() || relatedQ.data.paper.title : null}
            workAuthors={relatedQ.data?.paper?.authors}
          />
          {topic.project?.url ? (
            <div className="rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/[0.06] via-card to-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">项目会诊</p>
                  <a
                    href={topic.project.url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="mt-1 inline-flex max-w-full items-center gap-2 text-[15px] font-semibold text-foreground hover:text-primary"
                  >
                    <GitBranch className="h-4 w-4 shrink-0" />
                    <span className="truncate">{repoLabel(topic.project.url)}</span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  </a>
                  {(topic.project_accepted_count ?? 0) > 0 ? (
                    <p className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 tabular-nums dark:text-emerald-300">
                      <CheckCircle2 className="h-3 w-3" />
                      已采纳 {topic.project_accepted_count} 条反馈
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  {canEdit ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-8 rounded-full px-2.5 text-xs text-muted-foreground"
                      onClick={openEdit}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      编辑项目卡
                    </Button>
                  ) : null}
                  <Button asChild size="sm" variant="outline" className="h-8 shrink-0 rounded-full px-3 text-xs">
                    <a href={topic.project.url} target="_blank" rel="noopener noreferrer nofollow">
                      <Star className="h-3.5 w-3.5" />
                      {isGithubRepo(topic.project.url) ? '去点 Star' : '打开仓库'}
                    </a>
                  </Button>
                </div>
              </div>
              {topic.project.stack ? (
                <p className="mt-2 text-[12px] leading-5 text-muted-foreground">
                  <span className="font-medium text-foreground">技术栈：</span>
                  {topic.project.stack}
                </p>
              ) : null}
              {topic.project.focus ? (
                <p className="mt-1 text-[12px] leading-5 text-muted-foreground">
                  <span className="font-medium text-foreground">希望被看的三件事：</span>
                  {topic.project.focus}
                </p>
              ) : null}
              <p className="mt-2 border-t pt-2 text-[11px] leading-5 text-muted-foreground">
                作者采纳一条有帮助的反馈，反馈者 +10 经验。Star 只是仓库页上的普通按钮：不记录、不返积分，也不做互换。
              </p>
            </div>
          ) : null}
          {/* 话题正文按 Markdown 渲染；react-markdown 默认转义原始 HTML，XSS 面为零。
              页边讨论可以只有一个问题（引文就是上下文），此时不渲染空正文。 */}
          {topic.body.trim() ? (
            <>
              {topicOutline.length >= 3 ? (
                <details className="rounded-xl border border-dashed bg-muted/20 px-3 py-2">
                  <summary className="cursor-pointer select-none text-[12px] font-medium text-muted-foreground">
                    本文目录 · {topicOutline.length} 节
                  </summary>
                  <ol className="mt-2 space-y-1">
                    {topicOutline.map((item, index) => (
                      <li
                        key={`${item.text}-${index}`}
                        style={{ paddingLeft: `${(item.level - 2) * 12}px` }}
                      >
                        <button
                          type="button"
                          className="w-full rounded-sm py-0.5 text-left text-[13px] leading-5 text-muted-foreground hover:text-foreground hover:underline"
                          onClick={() => {
                            const heading = Array.from(
                              document.querySelectorAll<HTMLElement>('.forum-topic-body :is(h2,h3,h4)'),
                            ).find((node) => normalizeHeadingText(node.textContent || '') === normalizeHeadingText(item.text))
                            if (!heading) return
                            const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
                            window.scrollTo({
                              top: heading.getBoundingClientRect().top + window.scrollY - 96,
                              behavior: reduce ? 'auto' : 'smooth',
                            })
                          }}
                        >
                          {item.text}
                        </button>
                      </li>
                    ))}
                  </ol>
                </details>
              ) : null}
              <div className="forum-topic-body markdown-body">
                <MarkdownContent text={topic.body} mentions />
              </div>
            </>
          ) : null}

          {topic.poll ? (
            <TopicPoll topicId={topic.id} poll={topic.poll} isAuthenticated={isAuthenticated} />
          ) : null}
          {topic.survey ? (
            <TopicSurvey topicId={topic.id} survey={topic.survey} isAuthenticated={isAuthenticated} />
          ) : null}

          <div className="flex flex-wrap items-center gap-1 border-t pt-2">
            <ReactionBar
              targetType="topic"
              targetId={topic.id}
              reactions={topic.reactions}
              viewer={topic.viewer_reactions}
              isQuestion={isQuestion}
            />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setShareOpen(true)}
              className="h-7 gap-1 rounded-full px-2 text-[11px] text-muted-foreground"
            >
              <Share2 className="h-3.5 w-3.5" />
              分享
            </Button>
            {!topic.is_locked && !statusPending ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 gap-1 rounded-full px-2 text-[11px] text-muted-foreground"
                onClick={() => setComposerOpen(true)}
              >
                <MessageSquare className="h-3.5 w-3.5" />
                {isQuestion ? '写回答' : '写回应'}
              </Button>
            ) : null}
            {isQuestion && !topic.is_locked && !statusPending ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 gap-1 rounded-full px-2 text-[11px] text-muted-foreground"
                onClick={startEvidence}
              >
                <PenLine className="h-3.5 w-3.5" />
                补一条证据
              </Button>
            ) : null}
            {isQuestion && !topic.is_locked && !statusPending ? (
              <Button
                asChild
                size="sm"
                variant="outline"
                className="h-7 gap-1 rounded-full border-primary/30 px-2.5 text-[11px] text-primary hover:bg-primary/5 hover:text-primary"
              >
                <Link
                  to="/write"
                  search={{ from_question: topic.id }}
                  title="把这个问题带进创作台，写一篇 800–1500 字的文章"
                  data-testid="question-write-article"
                  className="question-write-article"
                >
                  <FileText className="h-3.5 w-3.5" />
                  写成一篇
                </Link>
              </Button>
            ) : null}
            {canInvite ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 gap-1 rounded-full px-2 text-[11px] text-muted-foreground"
                onClick={() => setInviteOpen(true)}
              >
                <UserPlus className="h-3.5 w-3.5" />
                邀请回答
              </Button>
            ) : null}
            {isAuthenticated && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => followMut.mutate(!following)}
                disabled={followMut.isPending}
                className="h-7 gap-1 rounded-full px-2 text-[11px] text-muted-foreground"
              >
                {following ? <BellOff className="h-3.5 w-3.5" /> : <Bell className="h-3.5 w-3.5" />}
                {following ? '已关注' : '关注'} {followersCount > 0 ? followersCount : ''}
              </Button>
            )}
            {canEdit || canDelete ? (
              <div className="ml-auto flex items-center gap-1">
                {canEdit && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 gap-1 px-2 text-[11px] text-muted-foreground"
                    onClick={openEdit}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    编辑
                  </Button>
                )}
                {canDelete && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 gap-1 px-2 text-[11px] text-destructive"
                    onClick={() => setDeleteOpen(true)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    删除
                  </Button>
                )}
              </div>
            ) : null}
            {isAuthenticated && !canDelete && !canEdit && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="ml-auto h-7 gap-1 px-2 text-[11px] text-muted-foreground"
                  >
                    <Flag className="h-3.5 w-3.5" />
                    举报
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {REPORT_REASONS.map((reason) => (
                    <DropdownMenuItem
                      key={reason}
                      onClick={() => requestReport({ topic_id: id, reason })}
                    >
                      {reason}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
      </section>

      <section className="sheet topic-replies">
        <h2>{isQuestion ? `回答（${topic.answer_count ?? topic.reply_count}）` : `楼层互动（${topic.reply_count}）`}</h2>
        {repliesQ.isLoading ? (
          <LoadingSkeleton rows={4} />
        ) : !allReplies.length ? (
          <EmptyState
            title={statusPending ? '核验通过后开放互动' : isQuestion ? '还没有回答' : '还没有楼层互动'}
            description={statusPending ? '当前主题帖在运营人工核验中，通过后会自动开放互动。' : isQuestion ? '把你的经验或判断写下来，成为第一个回答的人。' : '你可以成为第一个参与讨论的人。'}
          />
        ) : (
          <div className="space-y-3">
            {!isQuestion && hasOlder && (
              <div className="flex justify-center">
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-full text-xs"
                  disabled={loadingOlder}
                  onClick={() => void repliesQ.fetchNextPage()}
                >
                  {loadingOlder ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      加载中…
                    </span>
                  ) : '加载更早的楼层'}
                </Button>
              </div>
            )}
            {!isQuestion && hasOlder && allReplies.length > 0 ? (
              <p className="text-center text-[11px] text-muted-foreground">
                先显示最近 {REPLIES_PAGE} 层，更早的楼层点上面按钮往前翻
              </p>
            ) : null}
            {threads.map(({ root, children }) => (
              <div key={root.id} className="space-y-2">
                <ReplyCard
                  reply={root}
                  isRoot
                  canPinReply={isQuestion}
                  parentAuthor={parentName(root)}
                  topicAuthorId={topic.author?.id}
                  canReply={(isAuthenticated || !isProject) && !topic.is_locked && !statusPending}
                  onReply={startReply}
                  onReport={requestReport}
                  inlineReply={renderInlineReply(root)}
                  isAccepted={
                    isQuestion
                      ? topic.accepted_reply_id === root.id
                      : isProject
                        ? !!root.project_accepted_at
                        : false
                  }
                  canAccept={
                    isQuestion
                      ? canAcceptAnswer && topic.accepted_reply_id !== root.id
                      : isProject
                        ? canAcceptProjectFeedback &&
                          !root.project_accepted_at &&
                          root.author?.id !== user?.id
                        : false
                  }
                  acceptKind={isProject ? 'project' : 'answer'}
                  onAccept={(reply) =>
                    isProject ? acceptProjectMut.mutate(reply) : acceptAnswerMut.mutate(reply)
                  }
                  acceptPending={isProject ? acceptProjectMut.isPending : acceptAnswerMut.isPending}
                />
                {children.length > 0 && (
                  <div className="space-y-2">
                    {children.map((child) => (
                      <ReplyCard
                        key={child.id}
                        reply={child}
                        isRoot={false}
                        parentAuthor={parentName(child)}
                        topicAuthorId={topic.author?.id}
                        canReply={(isAuthenticated || !isProject) && !topic.is_locked && !statusPending}
                        onReply={startReply}
                        onReport={requestReport}
                        inlineReply={renderInlineReply(child)}
                      />
                    ))}
            {isQuestion && hasOlder && (
              <Button variant="outline" size="sm" disabled={loadingOlder} onClick={() => void repliesQ.fetchNextPage()}>
                {loadingOlder ? (
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  加载中…
                </span>
              ) : '加载更多回答和评论'}
              </Button>
            )}
            {repliesQ.isFetchNextPageError && <p role="status">加载失败，请再试一次。</p>}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="tool tool-between topic-reply">
      {statusPending ? (
        <p className="rounded-md border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-sm text-muted-foreground">
          这条主题帖还在运营人工核验中，核验通过后会自动开放楼层互动。
        </p>
      ) : topic.is_locked ? (
        <p className="rounded-md border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
          这个主题帖已锁定，不再接受新的楼层互动。
        </p>
      ) : isProject && !isAuthenticated ? (
        <p className="rounded-md border border-primary/20 bg-primary/[0.03] px-3 py-2 text-sm text-muted-foreground">
          项目会诊的反馈要落到账号上，作者才能采纳、你才能拿到经验。{' '}
          <Link
            to="/login"
            search={{ redirect: here }}
            className="font-medium text-primary hover:underline"
          >
            登录后写反馈
          </Link>
          。
        </p>
      ) : replyTo ? null : (
        <Card id="topic-reply-composer" className="scroll-mt-24">
          <CardContent className="space-y-2 py-4">
            {reward.line}
            {isProject ? (
              <p className="text-[12px] leading-relaxed text-muted-foreground">
                按「我读了 / 我跑了 / 我看到 / 我建议」写，一条能指到位置的反馈就够了。
              </p>
            ) : !isAuthenticated ? (
              <p className="text-[12px] leading-relaxed text-muted-foreground">
                不用注册也能回应，这条会署名「匿名读者」，同一网络每小时最多 10 条。
                想改稿、收回复通知就{' '}
                <Link to="/login" search={{ redirect: here }} className="text-primary hover:underline">
                  登录
                </Link>
                。
              </p>
            ) : null}
            {composerOpen ? (
                <>
                  {draftNotice.present ? (
                    <p
                      role="status"
                      className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-amber-600/20 bg-amber-500/5 px-3 py-2 text-[12px] leading-5 text-muted-foreground ${presenceClass(draftNotice.leaving)}`}
                    >
                      <span>已恢复上次未发送的草稿。</span>
                      <button
                        type="button"
                        onClick={() => {
                          setReply('')
                          setReplyTo(null)
                          setDraftRestored(false)
                          try {
                            window.localStorage.removeItem(draftKey)
                          } catch {
                            // 存储不可写时，清空当前编辑器即可。
                          }
                        }}
                        className="font-medium text-foreground underline underline-offset-4"
                      >
                        丢弃草稿
                      </button>
                    </p>
                  ) : null}
                  <Suspense fallback={<div className="flex h-[160px] items-center justify-center rounded-md border bg-card"><InlineLoading label="编辑器加载中…" /></div>}>
                    <ForumEditor
                      value={reply}
                      onChange={setReply}
                      onUploadImage={uploadForumImage}
                      minHeight={160}
                      autoFocus
                      ariaLabel="回复这个主题帖"
                      onSubmitShortcut={sendReply}
                      placeholder={
                        isProject
                          ? '一条有用的反馈：我读了…我跑了…我看到…我建议…'
                          : '写下你的楼层互动…（支持标题、引用、列表、表情和站内表情包）'
                      }
                    />
                  </Suspense>
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-muted-foreground">
                      Ctrl / ⌘ + Enter 发送；请针对内容，不针对人。
                    </span>
                    <Button
                      ref={replyButton}
                      onClick={sendReply}
                      disabled={replyMut.isPending || reply.trim().length < 1}
                    >
                      <Send className="h-4 w-4" />
                      {replyMut.isPending ? '发布中…' : isQuestion ? '发布回答' : '回应'}
                    </Button>
                  </div>
                </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setComposerOpen(true)
                  if (isProject) {
                    setReply((prev) => (prev.trim() ? prev : PROJECT_FEEDBACK_TEMPLATE))
                  }
                }}
                  className="flex w-full items-center gap-2 rounded-md border border-dashed bg-card px-3 py-4 text-left text-sm text-muted-foreground transition-colors hover:border-primary/40 hover:bg-card hover:text-foreground"
                >
                  <MessageSquare className="h-4 w-4 shrink-0" />
                  <span>{isProject ? '按模板写一条反馈…' : '写下你的楼层互动…'}</span>
                  <span className="ml-auto text-[11px]">{isProject ? '我读了 / 我跑了 / 我看到 / 我建议' : 'Markdown / 图片 / 表情'}</span>
                </button>
            )}
          </CardContent>
        </Card>
      )}
      </div>

      <div className="sheet topic-more"><TopicRelated topicId={topic.id} /></div>

      <Dialog
        open={inviteOpen}
        onOpenChange={(open) => {
          setInviteOpen(open)
          if (!open) setInviteName('')
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogTitle className="text-xl tracking-tight">邀请回答</DialogTitle>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault()
              const name = inviteName.trim()
              if (!name || inviteMut.isPending) return
              inviteMut.mutate(name)
            }}
          >
            <p className="text-sm text-muted-foreground">
              输入对方的用户名，TA 会收到一条站内通知。同一个问题对同一个人只会邀请一次。
            </p>
            <Input
              value={inviteName}
              onChange={(event) => setInviteName(event.target.value)}
              maxLength={100}
              placeholder="对方的用户名"
              aria-label="被邀请人的用户名"
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setInviteOpen(false)}>
                取消
              </Button>
              <Button type="submit" disabled={!inviteName.trim() || inviteMut.isPending}>
                {inviteMut.isPending ? '发送中…' : '发出邀请'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>


      <ShareDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        title={topic.title}
        description={shareDescription}
        url={window.location.href}
      />

      <ConfirmDialog
        open={pendingReport !== null}
        title="提交举报？"
        description="这条内容会提交给站务组处理；举报人身份不会公开。"
        confirmText="提交举报"
        onConfirm={() => {
          if (pendingReport) reportMut.mutate(pendingReport)
          setPendingReport(null)
        }}
        onOpenChange={(open) => !open && setPendingReport(null)}
      />

      <ConfirmDialog
        open={deleteOpen}
        title="删除这个主题帖？"
        description="删除后主题帖与回复将不再公开，此操作不可恢复。"
        confirmText="删除"
        destructive
        onConfirm={() => {
          setDeleteOpen(false)
          deleteMut.mutate()
        }}
        onOpenChange={setDeleteOpen}
      />
      {canOperate ? <OperatorQuickPanel topicId={topic.id} pending={statusPending} /> : null}
    </div>
  )
}