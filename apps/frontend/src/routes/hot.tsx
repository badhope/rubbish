import { type CSSProperties } from 'react'
import { createFileRoute, Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { Eye, MessageSquare, ThumbsUp } from 'lucide-react'

import { api } from '@/lib/api'
import { Masthead } from '@/components/layout/masthead'
import { HotGauge } from '@/components/explore/hot-gauge'
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/common/state'
import { Button } from '@/components/ui/button'
import { useLang } from '@/lib/i18n'

type HotWindow = '24h' | '7d'

interface HotItem {
  rank: number
  topic_id: number
  title: string
  kind: string
  reply_count: number
  agree_count: number
  view_count: number
  score: number
  age_hours: number
  last_activity_at: string
}

interface HotResponse {
  window: HotWindow
  generated_at: string
  items: HotItem[]
}

function ago(hours: number): string {
  if (hours < 1) return '刚刚'
  if (hours < 24) return `${Math.round(hours)} 小时前`
  return `${Math.round(hours / 24)} 天前`
}

export const Route = createFileRoute('/hot')({
  validateSearch: (search: Record<string, unknown>): { window?: HotWindow } =>
    search.window === '24h' ? { window: '24h' } : {},
  component: HotPage,
})

function HotPage() {
  const lang = useLang()
  const navigate = useNavigate()
  const search = useSearch({ from: '/hot' })
  const window: HotWindow = search.window ?? '7d'
  const setWindow = (value: HotWindow) => {
    void navigate({
      to: '/hot',
      search: value === '7d' ? {} : { window: value },
      replace: true,
    })
  }
  const { data, isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: ['hot', window],
    queryFn: async () => (await api.get<HotResponse>(`/explore/hot?window=${window}&limit=20`)).data,
    staleTime: 60_000,
    // 切 24 小时 / 7 天先把上一份榜单留在原位，避免整块列表闪空。
    placeholderData: (prev) => prev,
  })

  const { data: picks } = useQuery<{ id: number; content_type: string; title: string; excerpt: string; url: string; author_name?: string | null; note?: string | null }[]>({
    queryKey: ['editorial', 'picks'],
    queryFn: async () => (await api.get('/editorial/picks?limit=6')).data,
    staleTime: 60_000,
  })

  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <Masthead
        title={lang === 'en' ? "What's burning right now" : '这阵子在烧什么'}
        note={
          lang === 'en'
            ? 'Weighted by replies, upvotes and reads, decayed by the hour. Only threads with movement inside the window make the list — on a young site that is short, and short is fine.'
            : '按回帖、赞同与浏览加权，再按小时衰减。只有窗口里有新动静的帖子才进榜——新站内容少，榜短是正常的。'
        }
      />


      {picks && picks.length > 0 ? (
        <section className="mb-8">
          <h2 className="mb-3 text-sm font-medium">{lang === 'en' ? 'Editor’s picks' : '编辑精选'}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {picks.map((pick) => (
              <a key={pick.id} href={pick.url} className="rounded-xl border p-3 transition-colors hover:bg-muted/40">
                <div className="flex items-center gap-2 text-[10px] text-emerald-700 dark:text-emerald-300">
                  <span className="rounded-full border border-emerald-700/30 px-1.5 py-0.5 dark:border-emerald-400/30">编辑精选</span>
                  {pick.author_name ? <span className="text-muted-foreground">{pick.author_name}</span> : null}
                </div>
                <div className="mt-1.5 line-clamp-2 text-sm font-medium">{pick.title}</div>
                {pick.excerpt ? <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{pick.excerpt}</p> : null}
              </a>
            ))}
          </div>
        </section>
      ) : null}

      <div className="hot-window-bar">
        <div className="hot-window-switch" role="group" aria-label={lang === 'en' ? 'Ranking window' : '榜单时间范围'}>
          {(['24h', '7d'] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={window === value}
              onClick={() => setWindow(value)}
              className="hot-window-button"
              data-active={window === value || undefined}
            >
              {value === '24h' ? (lang === 'en' ? '24 hours' : '24 小时') : lang === 'en' ? '7 days' : '7 天'}
            </button>
          ))}
        </div>
        {data && !isLoading ? (
          <span className="hot-window-count">
            {lang === 'en' ? `${data.items.length} moving in this window` : `窗口里 ${data.items.length} 条在烧`}
          </span>
        ) : null}
      </div>

      {isLoading ? (
        <LoadingSkeleton rows={5} />
      ) : isError ? (
        <ErrorState message="榜单没加载出来" onRetry={() => void refetch()} />
      ) : data && data.items.length === 0 ? (
        <EmptyState
          title="这个窗口里还没有动静"
          description="去论坛开个题，下一版榜单就有你了。"
          action={
            <Button asChild variant="outline" size="sm">
              <Link to="/forum">去论坛开一题</Link>
            </Button>
          }
        />
      ) : (
        <ol
          className={`hot-list ${isFetching ? 'is-fetching' : ''}`}
          aria-busy={isFetching}
        >
          {data?.items.map((item, index) => (
            <li
              key={item.topic_id}
              className="motion-reveal"
              data-reveal="up"
              style={{ '--motion-delay': `${Math.min(index * 45, 270)}ms` } as CSSProperties}
            >
              <Link
                to="/forum/$topicId"
                params={{ topicId: String(item.topic_id) }}
                data-motion="hot-row"
                className="hot-row"
              >
                <span className="hot-rank inline-flex h-8 w-8 shrink-0 items-center justify-center text-sm font-semibold" data-rank={item.rank}>
                  {item.rank}
                </span>
                <span className="hot-row-main">
                  <span className="hot-row-title">{item.title}</span>
                  <span className="hot-row-meta">
                    {item.kind === 'question' && <span className="hot-badge hot-badge-question">提问</span>}
                    {item.age_hours <= 6 && <span className="hot-badge hot-badge-new">新动静</span>}
                    <span className="inline-flex items-center gap-1">
                      <MessageSquare className="h-3.5 w-3.5" />
                      {item.reply_count}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <ThumbsUp className="h-3.5 w-3.5" />
                      {item.agree_count}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Eye className="h-3.5 w-3.5" />
                      {item.view_count}
                    </span>
                    <span>{ago(item.age_hours)}</span>
                  </span>
                </span>
                <HotGauge score={item.score} label={lang === 'en' ? 'heat' : '火候'} />
              </Link>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
