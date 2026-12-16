import { useState, type CSSProperties, type FormEvent } from 'react'
import { createFileRoute, Link, useParams } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  ArrowLeft,
  Bookmark,
  CheckCircle2,
  Clock,
  Eye,
  MessageSquare,
  Send,
  ThumbsUp,
} from 'lucide-react'

import { api } from '@/lib/api'
import { useAuthStore } from '@/lib/auth'
import { extractError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { MarkdownContent } from '@/components/common/markdown-content'
import { ErrorState, LoadingSkeleton } from '@/components/common/state'

interface QaAuthor {
  id: number
  username: string
  display_name?: string | null
  avatar_url?: string | null
}

interface QaQuestion {
  id: number
  title: string
  body: string
  board_name?: string | null
  board_slug?: string | null
  kind?: 'discussion' | 'question'
  is_locked: boolean
  is_featured?: boolean
  answer_count?: number
  reply_count: number
  view_count?: number
  accepted_reply_id?: number | null
  bounty_points?: number
  bounty_status?: string
  bounty_reply_id?: number | null
  bounty_awarded_at?: string | null
  created_at: string
  author: QaAuthor | null
  anonymous?: boolean
  reactions?: Record<string, number>
  viewer_reactions?: string[]
  viewer_following?: boolean
}

interface QaAnswer {
  id: number
  topic_id: number
  parent_id: number | null
  body: string
  created_at: string
  edited_at?: string | null
  author: QaAuthor | null
  reactions?: Record<string, number>
  viewer_reactions?: string[]
}

function relTime(iso: string): string {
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

function nameOf(author: QaAuthor | null, anonymous?: boolean): string {
  if (anonymous) return '匿名用户'
  return author?.display_name || author?.username || '匿名用户'
}

export const Route = createFileRoute('/qa/$questionId')({
  component: QuestionPage,
})

function QuestionPage() {
  const params = useParams({ from: '/qa/$questionId' })
  const id = Number(params.questionId)
  const qc = useQueryClient()
  const me = useAuthStore((state) => state.user)
  const [answer, setAnswer] = useState('')

  const topicQ = useQuery({
    queryKey: ['qa', 'question', id],
    queryFn: async () => (await api.get<QaQuestion>(`/forum/topics/${id}`)).data,
    enabled: Number.isFinite(id) && id > 0,
  })

  const repliesQ = useQuery({
    queryKey: ['qa', 'answers', id],
    queryFn: async () =>
      (await api.get<QaAnswer[]>(`/forum/topics/${id}/replies`, { params: { limit: 200 } })).data,
    enabled: Number.isFinite(id) && id > 0,
  })

  const reactMut = useMutation({
    mutationFn: async (input: { target_type: 'topic' | 'reply'; target_id: number; kind: string }) =>
      (await api.post('/forum/reactions/toggle', input)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['qa', 'question', id] })
      void qc.invalidateQueries({ queryKey: ['qa', 'answers', id] })
    },
    onError: (err) => toast.error(extractError(err, '操作没成功，过一会儿再试')),
  })

  const answerMut = useMutation({
    mutationFn: async (body: string) =>
      (await api.post(`/forum/topics/${id}/replies`, { body })).data,
    onSuccess: () => {
      setAnswer('')
      toast.success('回答已发布')
      void qc.invalidateQueries({ queryKey: ['qa', 'answers', id] })
      void qc.invalidateQueries({ queryKey: ['qa', 'question', id] })
    },
    onError: (err) => toast.error(extractError(err, '回答发布失败')),
  })

  const acceptMut = useMutation({
    mutationFn: async (replyId: number) =>
      (await api.post(`/forum/topics/${id}/accept/${replyId}`)).data,
    onSuccess: () => {
      toast.success('已采纳这个回答')
      void qc.invalidateQueries({ queryKey: ['qa', 'question', id] })
      void qc.invalidateQueries({ queryKey: ['qa', 'answers', id] })
    },
    onError: (err) => toast.error(extractError(err, '采纳没成功')),
  })

  const followMut = useMutation({
    mutationFn: async (next: boolean) => {
      if (next) await api.post(`/forum/topics/${id}/follow`)
      else await api.delete(`/forum/topics/${id}/follow`)
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['qa', 'question', id] }),
    onError: (err) => toast.error(extractError(err, '关注没成功')),
  })

  const submitAnswer = (event: FormEvent) => {
    event.preventDefault()
    const text = answer.trim()
    if (text.length < 2) {
      toast.error('回答至少写两个字')
      return
    }
    answerMut.mutate(text)
  }

  if (topicQ.isLoading) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <LoadingSkeleton rows={6} />
      </div>
    )
  }
  if (topicQ.isError || !topicQ.data) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <ErrorState message="问题没加载出来" onRetry={() => void topicQ.refetch()} />
      </div>
    )
  }

  const q = topicQ.data
  const isAuthor = Boolean(me && q.author && me.id === q.author.id)
  const answers = (repliesQ.data ?? []).filter((r) => r.parent_id === null)
  const answerCount = answers.length || (q.answer_count ?? 0)
  const canReselect =
    isAuthor &&
    Boolean(q.accepted_reply_id) &&
    (q.bounty_points ?? 0) > 0 &&
    q.bounty_status === 'awarded' &&
    Boolean(q.bounty_awarded_at) &&
    Date.now() - new Date(q.bounty_awarded_at as string).getTime() < 24 * 3600 * 1000
  const wantCount = q.reactions?.want ?? 0
  const wantActive = (q.viewer_reactions ?? []).includes('want')

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:py-10">
      <div className="mb-4 flex items-center justify-between gap-3">
        <Link
          to="/qa"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          回到问答
        </Link>
        <Link
          to="/qa"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition hover:text-foreground sm:hidden"
        >
          <MessageSquare className="h-4 w-4" />
          全部问题
        </Link>
      </div>

      {q.kind && q.kind !== 'question' ? (
        <div className="mb-4 rounded-xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          这是一条讨论帖，不是问题。
          <Link to="/forum/$topicId" params={{ topicId: String(q.id) }} className="ml-1 underline">
            去讨论页继续读
          </Link>
        </div>
      ) : null}

      <article className="rounded-2xl border bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {q.board_name ? (
            <span className="rounded-full bg-muted px-2.5 py-1 text-foreground/70">
              {q.board_name}
            </span>
          ) : null}
          {q.is_featured ? (
            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-700">编辑精选</span>
          ) : null}
          {(q.bounty_points ?? 0) > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800">
              悬赏 {q.bounty_points} 积分
              {q.bounty_status === 'awarded' ? ' · 已发给答主' : q.bounty_status === 'refunded' ? ' · 已退回' : ' · 待采纳'}
            </span>
          ) : null}
          {q.accepted_reply_id ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 font-medium text-primary">
              <CheckCircle2 className="h-3.5 w-3.5" />
              已解决
            </span>
          ) : null}
        </div>

        <h1 className="mt-3 text-2xl font-bold leading-snug tracking-tight sm:text-[28px]">
          {q.title}
        </h1>

        {q.body ? (
          <div className="markdown-body mt-4 text-[15px] leading-relaxed">
            <MarkdownContent text={q.body} mentions />
          </div>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border/60 pt-3 text-xs text-muted-foreground">
          <span>{nameOf(q.author, q.anonymous)}</span>
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3.5 w-3.5" />
            {relTime(q.created_at)} 提问
          </span>
          <span className="inline-flex items-center gap-1">
            <Eye className="h-3.5 w-3.5" />
            {q.view_count ?? 0}
          </span>
          <span className="inline-flex items-center gap-1">
            <MessageSquare className="h-3.5 w-3.5" />
            {answerCount} 个回答
          </span>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={wantActive ? 'default' : 'outline'}
            size="sm"
            className="rounded-full"
            disabled={reactMut.isPending}
            onClick={() =>
              reactMut.mutate({ target_type: 'topic', target_id: q.id, kind: 'want' })
            }
          >
            <ThumbsUp className="mr-1.5 h-3.5 w-3.5" />
            {wantActive ? '已同问' : '同问'} {wantCount > 0 ? wantCount : ''}
          </Button>
          <Button
            type="button"
            variant={q.viewer_following ? 'secondary' : 'outline'}
            size="sm"
            className="rounded-full"
            disabled={followMut.isPending}
            onClick={() => followMut.mutate(!q.viewer_following)}
          >
            <Bookmark className="mr-1.5 h-3.5 w-3.5" />
            {q.viewer_following ? '已关注' : '关注问题'}
          </Button>
        </div>
      </article>

      <section className="mt-6" aria-label="写回答">
        <form onSubmit={submitAnswer} className="rounded-2xl border bg-card p-4">
          <label htmlFor="qa-answer" className="text-sm font-semibold">
            写回答
          </label>
          <p className="mt-1 text-xs text-muted-foreground">
            支持 Markdown、图片与表情；回答发出后可编辑，修改按站点规则扣积分。
          </p>
          <textarea
            id="qa-answer"
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            rows={5}
            maxLength={10000}
            placeholder="把你真正知道的写下来。有出处写出处，不确定就说不确定。"
            className="mt-3 w-full resize-y rounded-xl border bg-background px-3.5 py-3 text-[15px] leading-relaxed outline-none transition placeholder:text-muted-foreground focus:border-primary/50"
          />
          <div className="mt-3 flex items-center justify-between gap-3">
            <span className="text-xs text-muted-foreground">{answer.length} / 10000</span>
            <Button
              type="submit"
              disabled={answerMut.isPending || q.is_locked}
              className="gap-1.5 rounded-xl"
            >
              <Send className="h-4 w-4" />
              {answerMut.isPending ? '发布中…' : q.is_locked ? '问题已锁定' : '发布回答'}
            </Button>
          </div>
        </form>
      </section>

      <section className="mt-8" aria-label="全部回答">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{answerCount} 个回答</h2>
          <span className="text-xs text-muted-foreground">
            按「已采纳 → 赞同与收藏 → 时间」排序
          </span>
        </div>

        {repliesQ.isLoading ? (
          <LoadingSkeleton rows={4} />
        ) : repliesQ.isError ? (
          <ErrorState message="回答没加载出来" onRetry={() => void repliesQ.refetch()} />
        ) : answers.length === 0 ? (
          <div className="rounded-2xl border border-dashed bg-muted/20 px-5 py-10 text-center">
            <p className="font-medium">还没有回答</p>
            <p className="mt-1 text-sm text-muted-foreground">
              来写第一个回答；被提问者采纳的回答会排在最前面。
            </p>
          </div>
        ) : (
          <ol className="space-y-3">
            {answers.map((a, index) => {
              const accepted = q.accepted_reply_id === a.id
              const helpful = a.reactions?.helpful ?? 0
              const helpfulActive = (a.viewer_reactions ?? []).includes('helpful')
              const bookmarkActive = (a.viewer_reactions ?? []).includes('bookmark')
              const bookmarkCount = a.reactions?.bookmark ?? 0
              const agree = a.reactions?.agree ?? 0
              const agreeActive = (a.viewer_reactions ?? []).includes('agree')
              return (
                <li
                  key={a.id}
                  className="motion-reveal"
                  data-reveal="up"
                  style={{ '--motion-delay': `${Math.min(index * 40, 200)}ms` } as CSSProperties}
                >
                  <article
                    className={`rounded-2xl border bg-card p-5 ${
                      accepted ? 'border-primary/45 ring-1 ring-primary/15' : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-medium">{nameOf(a.author)}</span>
                        <span className="text-xs text-muted-foreground">
                          {relTime(a.created_at)}
                          {a.edited_at ? ' · 已编辑' : ''}
                        </span>
                      </div>
                      {accepted ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          已采纳
                        </span>
                      ) : (isAuthor && !q.accepted_reply_id) || canReselect ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="rounded-full"
                          disabled={acceptMut.isPending}
                          onClick={() => acceptMut.mutate(a.id)}
                        >
                          {q.accepted_reply_id ? '改选这个回答' : '采纳这个回答'}
                        </Button>
                      ) : null}
                    </div>

                    <div className="markdown-body mt-3 text-[15px] leading-relaxed">
                      <MarkdownContent text={a.body} mentions />
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
                      <button
                        type="button"
                        aria-pressed={agreeActive}
                        disabled={reactMut.isPending}
                        onClick={() =>
                          reactMut.mutate({ target_type: 'reply', target_id: a.id, kind: 'agree' })
                        }
                        className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs transition ${
                          agreeActive
                            ? 'border-primary/40 bg-primary/10 text-primary'
                            : 'text-muted-foreground hover:border-primary/35 hover:text-foreground'
                        }`}
                      >
                        <ThumbsUp className="h-3.5 w-3.5" />
                        赞同 {agree > 0 ? agree : ''}
                      </button>
                      <button
                        type="button"
                        aria-pressed={helpfulActive}
                        disabled={reactMut.isPending}
                        onClick={() =>
                          reactMut.mutate({ target_type: 'reply', target_id: a.id, kind: 'helpful' })
                        }
                        className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs transition ${
                          helpfulActive
                            ? 'border-primary/40 bg-primary/10 text-primary'
                            : 'text-muted-foreground hover:border-primary/35 hover:text-foreground'
                        }`}
                      >
                        有帮助 {helpful > 0 ? helpful : ''}
                      </button>
                      <button
                        type="button"
                        aria-pressed={bookmarkActive}
                        disabled={reactMut.isPending}
                        onClick={() =>
                          reactMut.mutate({ target_type: 'reply', target_id: a.id, kind: 'bookmark' })
                        }
                        className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs transition ${
                          bookmarkActive
                            ? 'border-primary/40 bg-primary/10 text-primary'
                            : 'text-muted-foreground hover:border-primary/35 hover:text-foreground'
                        }`}
                      >
                        <Bookmark className="h-3.5 w-3.5" />
                        收藏 {bookmarkCount > 0 ? bookmarkCount : ''}
                      </button>
                    </div>
                  </article>
                </li>
              )
            })}
          </ol>
        )}
      </section>
    </div>
  )
}