import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import {
  BookOpen,
  CheckCircle2,
  Flame,
  MessageSquare,
  MessagesSquare,
  Sparkles,
  Users,
} from 'lucide-react'

import { api } from '@/lib/api'
import { useAuthStore } from '@/lib/auth'
import { useFollowingFeed } from '@/hooks/api/use-explore'

type FeedTab = 'recommend' | 'following' | 'hot'

interface FeedQuestion {
  id: number
  title: string
  kind?: string
  answer_count?: number
  reply_count?: number
  accepted_reply_id?: number | null
  created_at: string
  board_name?: string | null
}

interface FeedWork {
  id: number
  title: string
  short_title?: string | null
  author_name?: string | null
  created_at?: string
}

interface FeedThought {
  id: number
  body: string
  author: { display_name?: string | null; username: string }
  created_at: string
}

interface HotItem {
  rank: number
  topic_id: number
  title: string
  kind: string
  reply_count: number
  agree_count: number
}

function relTime(iso?: string | null): string {
  if (!iso) return ''
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return ''
  const minutes = Math.floor((Date.now() - t) / 60000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  return `${Math.floor(hours / 24)} 天前`
}

/**
 * 社区首页三切页：推荐 / 关注 / 热榜。
 * 推荐把问题、作品、讨论自由混排，不给某一种内容固定比例；
 * 所有内容都来自现有公开接口，不另建索引。
 */
export function CommunityFeed() {
  const [tab, setTab] = useState<FeedTab>('recommend')
  const isAuthed = useAuthStore((state) => Boolean(state.user))

  const recommendQ = useQuery({
    queryKey: ['home', 'community', 'recommend'],
    enabled: tab === 'recommend',
    staleTime: 45_000,
    queryFn: async () => {
      const [questions, works, discussions, thoughts] = await Promise.all([
        api.get<{ data: FeedQuestion[] }>('/forum/topics', {
          params: { kind: 'question', sort: 'hot', page_size: 6 },
        }),
        api.get<{ data: FeedWork[] }>('/catalog', {
          params: { sort: 'created_at', order: 'desc', page_size: 3 },
        }),
        api.get<{ data: FeedQuestion[] }>('/forum/topics', {
          params: { kind: 'discussion', sort: 'latest', page_size: 4 },
        }),
        api.get<{ data: FeedThought[] }>('/thoughts', {
          params: { tab: 'latest', page_size: 3 },
        }),
      ])
      return {
        questions: questions.data.data ?? [],
        works: works.data.data ?? [],
        discussions: discussions.data.data ?? [],
        thoughts: thoughts.data.data ?? [],
      }
    },
  })

  const followingQ = useFollowingFeed(tab === 'following' && isAuthed)

  const hotQ = useQuery({
    queryKey: ['home', 'community', 'hot'],
    enabled: tab === 'hot',
    staleTime: 60_000,
    queryFn: async () =>
      (await api.get<{ items: HotItem[] }>('/explore/hot', { params: { window: '24h', limit: 10 } }))
        .data,
  })

  const tabs: Array<{ key: FeedTab; label: string; icon: typeof Sparkles }> = [
    { key: 'recommend', label: '推荐', icon: Sparkles },
    { key: 'following', label: '关注', icon: Users },
    { key: 'hot', label: '热榜', icon: Flame },
  ]

  return (
    <section className="sheet home-module" data-module="community" aria-label="社区动态">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="home-follow-kicker">社区</span>
          <div className="flex gap-1 rounded-2xl border border-border/70 bg-muted/30 p-1" role="group" aria-label="社区内容切页">
            {tabs.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                type="button"
                aria-pressed={tab === key}
                onClick={() => setTab(key)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm transition-colors ${
                  tab === key
                    ? 'bg-card font-medium text-foreground shadow-sm ring-1 ring-border/70'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-4 text-sm">
          <Link to="/roundtables" className="text-muted-foreground hover:text-foreground">
            圆桌 →
          </Link>
          <Link to="/thoughts" className="text-primary hover:underline">
            写想法 →
          </Link>
          <Link to="/qa" className="text-muted-foreground hover:text-foreground">
            去问答 →
          </Link>
        </div>
      </div>

      {tab === 'recommend' && (
        <div className="grid gap-2" aria-busy={recommendQ.isLoading}>
          {recommendQ.isLoading ? (
            <div className="space-y-2">
              {[0, 1, 2, 3].map((n) => (
                <div key={n} className="h-14 animate-pulse rounded-xl bg-muted/60" />
              ))}
            </div>
          ) : recommendQ.isError ? (
            <p className="text-sm text-muted-foreground">社区动态没加载出来，稍后刷新看看。</p>
          ) : (
            (() => {
              const q = recommendQ.data?.questions ?? []
              const w = recommendQ.data?.works ?? []
              const d = recommendQ.data?.discussions ?? []
              const th = recommendQ.data?.thoughts ?? []
              const rows: Array<
                | { type: 'question'; item: FeedQuestion }
                | { type: 'work'; item: FeedWork }
                | { type: 'discussion'; item: FeedQuestion }
                | { type: 'thought'; item: FeedThought }
              > = []
              for (let i = 0; i < Math.max(q.length, w.length, d.length, th.length); i++) {
                if (q[i]) rows.push({ type: 'question', item: q[i] })
                if (th[i]) rows.push({ type: 'thought', item: th[i] })
                if (w[i]) rows.push({ type: 'work', item: w[i] })
                if (d[i]) rows.push({ type: 'discussion', item: d[i] })
              }
              if (rows.length === 0) {
                return <p className="text-sm text-muted-foreground">还没有内容，来写第一条提问或第一篇文章。</p>
              }
              return (
                <ul className="divide-y divide-border/60">
                  {rows.map((row) => {
                    if (row.type === 'thought') {
                      const th = row.item
                      return (
                        <li key={`th-${th.id}`}>
                          <Link
                            to="/thoughts"
                            className="flex items-start gap-3 rounded-lg px-2 py-3 transition hover:bg-muted/40"
                          >
                            <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-md bg-rose-500/10 px-1.5 py-0.5 text-[11px] font-medium text-rose-700 dark:text-rose-300">
                              <Sparkles className="h-3 w-3" />
                              想法
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="line-clamp-2 text-[15px] font-medium leading-snug">
                                {th.body}
                              </span>
                              <span className="mt-1 block text-xs text-muted-foreground">
                                {th.author?.display_name || th.author?.username || '匿名读者'}
                                {th.created_at ? ` · ${relTime(th.created_at)}` : ''}
                              </span>
                            </span>
                          </Link>
                        </li>
                      )
                    }
                    if (row.type === 'work') {
                      const work = row.item
                      return (
                        <li key={`w-${work.id}`}>
                          <Link
                            to="/catalog/$resourceId"
                            params={{ resourceId: String(work.id) }}
                            className="flex items-start gap-3 rounded-lg px-2 py-3 transition hover:bg-muted/40"
                          >
                            <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-md bg-emerald-500/10 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                              <BookOpen className="h-3 w-3" />
                              作品
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="line-clamp-2 text-[15px] font-medium leading-snug">
                                {work.short_title?.trim() || work.title}
                              </span>
                              <span className="mt-1 block text-xs text-muted-foreground">
                                {work.author_name || '匿名作者'}
                                {work.created_at ? ` · ${relTime(work.created_at)}` : ''}
                              </span>
                            </span>
                          </Link>
                        </li>
                      )
                    }
                    const topic = row.item
                    const isQuestion = row.type === 'question'
                    return (
                      <li key={`${row.type}-${topic.id}`}>
                        <Link
                          to={isQuestion ? '/qa/$questionId' : '/forum/$topicId'}
                          params={
                            isQuestion
                              ? { questionId: String(topic.id) }
                              : { topicId: String(topic.id) }
                          }
                          className="flex items-start gap-3 rounded-lg px-2 py-3 transition hover:bg-muted/40"
                        >
                          <span
                            className={`mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium ${
                              isQuestion
                                ? 'bg-primary/10 text-primary'
                                : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            {isQuestion ? (
                              <MessageSquare className="h-3 w-3" />
                            ) : (
                              <MessagesSquare className="h-3 w-3" />
                            )}
                            {isQuestion ? '问题' : '讨论'}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="line-clamp-2 text-[15px] font-medium leading-snug">
                              {topic.title}
                            </span>
                            <span className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                              {topic.board_name ? <span>{topic.board_name}</span> : null}
                              {isQuestion ? (
                                <span>{topic.answer_count ?? topic.reply_count} 个回答</span>
                              ) : (
                                <span>{topic.reply_count} 条回应</span>
                              )}
                              {isQuestion && topic.accepted_reply_id ? (
                                <span className="inline-flex items-center gap-1 text-primary">
                                  <CheckCircle2 className="h-3 w-3" />
                                  已解决
                                </span>
                              ) : null}
                              <span>{relTime(topic.created_at)}</span>
                            </span>
                          </span>
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              )
            })()
          )}
        </div>
      )}

      {tab === 'following' && (
        <div>
          {!isAuthed ? (
            <div className="rounded-xl border border-dashed bg-muted/20 px-4 py-6 text-center text-sm">
              <p className="font-medium">登录后看关注动态</p>
              <p className="mt-1 text-muted-foreground">
                关注的人提问、回答、发帖或发布作品，会按时间出现在这里。
              </p>
              <Link to="/login" className="mt-3 inline-block text-primary hover:underline">
                去登录 →
              </Link>
            </div>
          ) : followingQ.isLoading ? (
            <div className="space-y-2">
              {[0, 1, 2].map((n) => (
                <div key={n} className="h-14 animate-pulse rounded-xl bg-muted/60" />
              ))}
            </div>
          ) : followingQ.isError ? (
            <p className="text-sm text-muted-foreground">关注动态没加载出来，稍后刷新看看。</p>
          ) : (() => {
              const f = followingQ.data
              const resources = f?.resources ?? []
              const topics = f?.topics ?? []
              const series = f?.series ?? []
              if (!resources.length && !topics.length && !series.length) {
                return (
                  <p className="text-sm text-muted-foreground">
                    你还没有关注任何人或话题。去问答、讨论区或作品页点个关注试试。
                  </p>
                )
              }
              return (
                <ul className="divide-y divide-border/60">
                  {resources.slice(0, 4).map((r) => (
                    <li key={`r-${r.id}`}>
                      <Link
                        to="/catalog/$resourceId"
                        params={{ resourceId: String(r.id) }}
                        className="flex items-center gap-3 rounded-lg px-2 py-3 transition hover:bg-muted/40"
                      >
                        <span className="rounded-md bg-emerald-500/10 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                          作品
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[15px] font-medium">
                          {r.short_title?.trim() || r.title}
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground">{r.author_name}</span>
                      </Link>
                    </li>
                  ))}
                  {topics.slice(0, 5).map((t) => (
                    <li key={`t-${t.id}`}>
                      <Link
                        to="/forum/$topicId"
                        params={{ topicId: String(t.id) }}
                        className="flex items-center gap-3 rounded-lg px-2 py-3 transition hover:bg-muted/40"
                      >
                        <span className="rounded-md bg-amber-500/10 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                          讨论
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[15px] font-medium">{t.title}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">{t.reply_count} 回应</span>
                      </Link>
                    </li>
                  ))}
                  {series.slice(0, 2).map((s) => (
                    <li key={`s-${s.id}`}>
                      <Link
                        to="/series/$listId"
                        params={{ listId: String(s.id) }}
                        className="flex items-center gap-3 rounded-lg px-2 py-3 transition hover:bg-muted/40"
                      >
                        <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium">系列</span>
                        <span className="min-w-0 flex-1 truncate text-[15px] font-medium">{s.name}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">{s.item_count} 篇</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )
            })()}
        </div>
      )}

      {tab === 'hot' && (
        <div>
          {hotQ.isLoading ? (
            <div className="space-y-2">
              {[0, 1, 2, 3].map((n) => (
                <div key={n} className="h-14 animate-pulse rounded-xl bg-muted/60" />
              ))}
            </div>
          ) : hotQ.isError ? (
            <p className="text-sm text-muted-foreground">热榜没加载出来，稍后刷新看看。</p>
          ) : !hotQ.data?.items?.length ? (
            <p className="text-sm text-muted-foreground">过去 24 小时还没有新动静。</p>
          ) : (
            <ol className="space-y-1">
              {hotQ.data.items.map((item) => (
                <li key={item.topic_id}>
                  <Link
                    to={item.kind === 'question' ? '/qa/$questionId' : '/forum/$topicId'}
                    params={
                      item.kind === 'question'
                        ? { questionId: String(item.topic_id) }
                        : { topicId: String(item.topic_id) }
                    }
                    className="flex items-start gap-3 rounded-lg px-2 py-2.5 transition hover:bg-muted/40"
                  >
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-xs font-semibold ${
                        item.rank <= 3 ? 'bg-rose-500 text-white' : 'bg-muted text-foreground'
                      }`}
                    >
                      {item.rank}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-1 text-[15px] font-medium">{item.title}</span>
                      <span className="mt-0.5 flex items-center gap-3 text-xs text-muted-foreground">
                        {item.kind === 'question' ? <span>问题</span> : <span>讨论</span>}
                        <span>{item.reply_count} 回应</span>
                        <span className="hidden sm:inline">{item.agree_count} 赞同</span>
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          )}
          <div className="mt-3 text-right text-sm">
            <Link to="/hot" className="text-primary hover:underline">
              查看完整热榜 →
            </Link>
          </div>
        </div>
      )}
    </section>
  )
}