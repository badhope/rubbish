import { useState, type CSSProperties, type FormEvent } from 'react'
import { createFileRoute, Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowRight,
  CheckCircle2,
  CircleHelp,
  Eye,
  Flame,
  MessageSquare,
  MessagesSquare,
  PenLine,
  Sparkles,
} from 'lucide-react'

import { api } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/common/state'
import { Masthead } from '@/components/layout/masthead'
import { useLang } from '@/lib/i18n'

type QaTab = 'recommend' | 'latest' | 'unanswered'

interface QaQuestion {
  id: number
  title: string
  body: string
  board_name: string | null
  board_slug?: string
  kind?: 'discussion' | 'question'
  answer_count?: number
  reply_count: number
  view_count?: number
  accepted_reply_id?: number | null
  bounty_points?: number
  bounty_status?: string
  is_pinned?: boolean
  is_featured?: boolean
  created_at: string
  last_reply_at: string | null
  author: {
    id: number
    username: string
    display_name?: string | null
    avatar_url?: string | null
  } | null
  anonymous?: boolean
}

interface QaListResponse {
  data: QaQuestion[]
  meta: Record<string, unknown>
}

const TAB_SORT: Record<QaTab, 'hot' | 'latest' | 'unanswered'> = {
  recommend: 'hot',
  latest: 'latest',
  unanswered: 'unanswered',
}

function excerptOf(body: string, max = 110): string {
  const plain = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#>*_~`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return plain.length > max ? `${plain.slice(0, max)}…` : plain
}

function relativeTime(iso: string): string {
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

function authorName(q: QaQuestion, lang: 'zh' | 'en'): string {
  const anonymous = lang === 'en' ? 'Anonymous' : '匿名用户'
  if (q.anonymous) return anonymous
  return q.author?.display_name || q.author?.username || anonymous
}

export const Route = createFileRoute('/qa/')({
  validateSearch: (search: Record<string, unknown>): { tab?: QaTab } => {
    const tab = search.tab
    return tab === 'latest' || tab === 'unanswered' ? { tab } : {}
  },
  component: QaPage,
})

function QaPage() {
  const lang = useLang()
  const navigate = useNavigate()
  const search = useSearch({ from: '/qa/' })
  const tab: QaTab = search.tab ?? 'recommend'
  const [draft, setDraft] = useState('')

  const { data, isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: ['qa', 'questions', tab],
    queryFn: async () =>
      (
        await api.get<QaListResponse>('/forum/topics', {
          params: { kind: 'question', sort: TAB_SORT[tab], page: 1, page_size: 20 },
        })
      ).data,
    staleTime: 45_000,
    placeholderData: (prev) => prev,
  })

  const setTab = (value: QaTab) => {
    void navigate({ to: '/qa', search: value === 'recommend' ? {} : { tab: value }, replace: true })
  }

  const ask = (event: FormEvent) => {
    event.preventDefault()
    const question = draft.trim()
    void navigate({
      to: '/forum',
      search: {
        kind: 'question',
        compose: 1,
        ...(question ? { ask: question.slice(0, 200) } : {}),
      },
    })
  }

  const questions = data?.data ?? []

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-7 sm:py-10">
      <Masthead
        title={lang === 'en' ? 'Questions & Answers' : '问答'}
        note={
          lang === 'en'
            ? 'Ask what you actually want to know, answer what you actually know. Accepted answers rise first; a good answer is worth more than a loud one.'
            : '把真想问的问出来，把真知道的答清楚。被采纳的回答排在最前；这里奖励把话说明白的人，不奖励嗓门大的人。'
        }
      />

      <form
        onSubmit={ask}
        className="mb-6 flex flex-col gap-2 rounded-2xl border bg-card p-3 sm:flex-row sm:items-center"
      >
        <label htmlFor="qa-ask" className="sr-only">
          写下你的问题
        </label>
        <input
          id="qa-ask"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={200}
          placeholder="写下你的问题，比如：普通本科生怎么开始写第一篇文献综述？"
          className="min-h-11 flex-1 rounded-xl border border-transparent bg-muted/40 px-4 text-[15px] outline-none transition placeholder:text-muted-foreground focus:border-primary/40 focus:bg-background"
        />
        <Button type="submit" className="min-h-11 gap-1.5 rounded-xl px-5">
          <PenLine className="h-4 w-4" />
          提问
        </Button>
      </form>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div>
          <div
            className="mb-4 flex w-full gap-1 overflow-x-auto rounded-2xl border border-border/70 bg-muted/30 p-1 sm:w-fit"
            role="group"
            aria-label="问题排序"
          >
            {(
              [
                ['recommend', '推荐', Sparkles],
                ['latest', '最新', CircleHelp],
                ['unanswered', '待回答', MessageSquare],
              ] as const
            ).map(([value, label, Icon]) => (
              <button
                key={value}
                type="button"
                aria-pressed={tab === value}
                onClick={() => setTab(value)}
                className={`inline-flex flex-1 shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 py-1.5 text-sm transition-colors sm:flex-none ${
                  tab === value
                    ? 'bg-card font-medium text-foreground shadow-sm ring-1 ring-border/70'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

          {isLoading ? (
            <LoadingSkeleton rows={6} />
          ) : isError ? (
            <ErrorState message="问题没加载出来" onRetry={() => void refetch()} />
          ) : questions.length === 0 ? (
            <EmptyState
              title={tab === 'unanswered' ? '暂时没有待回答的问题' : '还没有人提问'}
              description="成为第一个提问的人，或者去讨论区看看大家在聊什么。"
              action={
                <Button asChild variant="outline" size="sm">
                  <Link to="/forum" search={{ kind: 'question', compose: 1 }}>
                    去提第一个问题
                  </Link>
                </Button>
              }
            />
          ) : (
            <ol
              className={`space-y-3 transition-opacity duration-200 ${
                isFetching ? 'opacity-60' : 'opacity-100'
              }`}
              aria-busy={isFetching}
            >
              {questions.map((q, index) => (
                <li
                  key={q.id}
                  className="motion-reveal"
                  data-reveal="up"
                  style={{ '--motion-delay': `${Math.min(index * 40, 240)}ms` } as CSSProperties}
                >
                  <article className="group rounded-2xl border bg-card p-4 transition hover:border-primary/35 hover:bg-muted/25 sm:p-5">
                    <div className="flex items-start justify-between gap-3">
                      <Link
                        to="/qa/$questionId"
                        params={{ questionId: String(q.id) }}
                        data-i18n-skip
                        className="min-w-0 text-[17px] font-semibold leading-snug tracking-tight [overflow-wrap:anywhere] transition-colors group-hover:text-primary"
                      >
                        {q.title}
                      </Link>
                      <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                        {(q.bounty_points ?? 0) > 0 ? (
                          <span className="inline-flex items-center rounded-full border border-amber-500/25 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                            悬赏 {q.bounty_points}
                          </span>
                        ) : null}
                        {q.accepted_reply_id ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            已解决
                          </span>
                        ) : null}
                      </div>
                    </div>

                    {q.body ? (
                      <p data-i18n-skip className="mt-2 line-clamp-2 text-sm leading-relaxed text-muted-foreground">
                        {excerptOf(q.body)}
                      </p>
                    ) : null}

                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
                      {q.board_name ? (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-foreground/70">
                          {q.board_name}
                        </span>
                      ) : null}
                      <span data-i18n-skip>{authorName(q, lang)}</span>
                      <span>{relativeTime(q.created_at)}</span>
                      <span className="inline-flex items-center gap-1">
                        <MessageSquare className="h-3.5 w-3.5" />
                        {`${q.answer_count ?? q.reply_count} 个回答`}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Eye className="h-3.5 w-3.5" />
                        {q.view_count ?? 0}
                      </span>
                      {q.is_featured ? (
                        <span className="rounded-full border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-amber-700 dark:text-amber-300">
                          编辑精选
                        </span>
                      ) : null}
                    </div>

                    <div className="mt-3 flex items-center justify-between border-t border-border/60 pt-3 text-xs">
                      <span className="text-muted-foreground">
                        {q.last_reply_at
                          ? <>{lang === 'en' ? 'Last reply' : '最后回应于'} {relativeTime(q.last_reply_at)}</>
                          : '还没有人回答，来写第一个'}
                      </span>
                      <Link
                        to="/qa/$questionId"
                        params={{ questionId: String(q.id) }}
                        className="inline-flex items-center gap-1 font-medium text-primary transition hover:gap-2"
                      >
                        写回答
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </article>
                </li>
              ))}
            </ol>
          )}
        </div>

        <aside className="hidden space-y-4 lg:block">
          <div className="rounded-2xl border bg-card p-4">
            <p className="text-sm font-semibold">问答怎么用</p>
            <ul className="mt-3 space-y-2.5 text-sm text-muted-foreground">
              <li>注册即可提问和回答；匿名提问与回答会显示临时昵称。</li>
              <li>提问者能采纳一个回答；采纳后 24 小时内可改选一次。</li>
              <li>回答按「被采纳 → 赞同与收藏 → 时间」排序。</li>
            </ul>
          </div>

          <div className="rounded-2xl border bg-card p-4">
            <p className="text-sm font-semibold">换个地方看看</p>
            <div className="mt-3 grid gap-1.5 text-sm">
              <Link
                to="/forum"
                className="flex min-h-10 items-center gap-2 rounded-lg px-2 text-muted-foreground transition hover:bg-muted/50 hover:text-foreground"
              >
                <MessagesSquare className="h-4 w-4 text-primary" />
                去讨论区聊两句
              </Link>
              <Link
                to="/hot"
                className="flex min-h-10 items-center gap-2 rounded-lg px-2 text-muted-foreground transition hover:bg-muted/50 hover:text-foreground"
              >
                <Flame className="h-4 w-4 text-primary" />
                看看热榜
              </Link>
              <Link
                to="/catalog"
                className="flex min-h-10 items-center gap-2 rounded-lg px-2 text-muted-foreground transition hover:bg-muted/50 hover:text-foreground"
              >
                <PenLine className="h-4 w-4 text-primary" />
                读一篇长文
              </Link>
            </div>
          </div>
        </aside>
      </div>
    </div>
  )
}