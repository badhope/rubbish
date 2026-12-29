import { useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createFileRoute, Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowRight,
  Check,
  ExternalLink,
  Loader2,
  MessageSquare,
  Search,
  Wrench,
  X,
} from 'lucide-react'
import { toast } from 'sonner'

import { api } from '@/lib/api'
import { useLang } from '@/lib/i18n'
import { useMediaQuery } from '@/hooks/use-media-query'
import {
  TOOLBOX_CATEGORY_RULE,
  TOOLBOX_OFFICIAL_RULE,
  isInternalToolUrl,
  toolboxClient,
  toolboxCategoryDescription,
  toolboxCategoryLabel,
  toolboxItemLabel,
} from '@/lib/toolbox-category'
import { Masthead } from '@/components/layout/masthead'
import { ClientBanner } from '@/components/toolbox/client-banner'
import { OnsiteTools } from '@/components/toolbox/onsite-tools'
import { PracticeBanner } from '@/components/toolbox/practice-banner'
import { ToolboxCategoryBoard } from '@/components/toolbox/toolbox-category-board'
import { ToolboxDrawerTabs } from '@/components/toolbox/toolbox-drawer-tabs'
import { ClientDownloadLinks } from '@/components/toolbox/client-download-links'
import { EmptyState, ErrorState } from '@/components/common/state'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

interface ToolboxItem {
  id: number
  slug: string
  name: string
  url: string
  github_download_url?: string | null
  category: string
  summary: string
  caveat: string
  tags: string | null
  sort_order: number
  used_count: number
  used_by_me: boolean
  discussion: ToolboxDiscussion | null
}

interface ToolboxDiscussion {
  id: number
  title: string
  reply_count: number
  last_activity_at: string | null
}

interface ToolboxResponse {
  items: ToolboxItem[]
  categories: { key: string; label: string; count: number }[]
  discussions: ToolboxDiscussion[]
}

// 分类名与顶线颜色跟首页、详情页共用一份，改口径只改 lib/toolbox-category。

interface ToolboxSearch {
  q?: string
  category?: string
}

export const Route = createFileRoute('/toolbox/')({
  validateSearch: (search: Record<string, unknown>): ToolboxSearch => ({
    q: typeof search.q === 'string' && search.q.trim() ? search.q.trim() : undefined,
    category: typeof search.category === 'string' && search.category ? search.category : undefined,
  }),
  component: ToolboxPage,
})

/** 工具库是卡片网格，加载态也用卡片骨架，避免先出一行字再把版面撑开。 */
function ToolboxGridSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="工具库加载中">
      <ul className="grid items-stretch gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, index) => (
          <li
            key={index}
            className="skeleton-row flex min-h-[188px] flex-col rounded-xl border border-black/[0.07] bg-card p-4 pt-5"
            style={{ '--skeleton-delay': `${index * 55}ms` } as CSSProperties}
          >
            <div className="flex items-start justify-between gap-3">
              <span className="skeleton-shimmer h-4 w-1/2 rounded" />
              <span className="skeleton-shimmer h-4 w-12 rounded" />
            </div>
            <div className="mt-4 space-y-2">
              <span className="skeleton-shimmer block h-3 w-full rounded" />
              <span className="skeleton-shimmer block h-3 w-11/12 rounded" />
              <span className="skeleton-shimmer block h-3 w-3/4 rounded" />
            </div>
            <div className="mt-auto flex items-center justify-between gap-2 border-t pt-3">
              <span className="skeleton-shimmer h-3 w-16 rounded" />
              <span className="skeleton-shimmer h-6 w-16 rounded-full" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** 首屏把九格书架先摆出来，加载态也用书架轮廓，避免先铺一堆卡片再收起来。 */
function ToolboxBoardSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="工具分类加载中">
      <div className="grid items-stretch gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 9 }).map((_, index) => (
          <div
            key={index}
            className="skeleton-row flex min-h-[190px] flex-col rounded-xl border border-black/[0.07] bg-card p-4 pt-5"
            style={{ '--skeleton-delay': `${index * 45}ms` } as CSSProperties}
          >
            <div className="flex items-center justify-between">
              <span className="skeleton-shimmer h-3 w-8 rounded" />
              <span className="skeleton-shimmer h-5 w-10 rounded" />
            </div>
            <span className="skeleton-shimmer mt-5 h-5 w-1/2 rounded" />
            <div className="mt-3 space-y-2">
              <span className="skeleton-shimmer block h-3 w-full rounded" />
              <span className="skeleton-shimmer block h-3 w-4/5 rounded" />
            </div>
            <span className="skeleton-shimmer mt-auto h-3 w-2/3 rounded" />
          </div>
        ))}
      </div>
    </div>
  )
}

/** The site's own apps, linked from the board so they never need a scroll to find (one line of text). */
const OWN_CLIENTS = [
  { slug: 'rubbish-android', zh: '安卓', en: 'Android' },
  { slug: 'rubbish-windows', zh: 'Windows', en: 'Windows' },
  { slug: 'rubbish-cli', zh: '命令行', en: 'CLI' },
  { slug: 'rubbish-mcp', zh: 'MCP', en: 'MCP' },
] as const

function ToolboxPage() {
  const lang = useLang()
  // Under 360 px the search hint keeps to what fits.
  const narrow = useMediaQuery('(max-width: 359px)')
  const qc = useQueryClient()
  const navigate = useNavigate()
  const search = useSearch({ from: '/toolbox/' })
  const category = search.category ?? ''
  const [keyword, setKeyword] = useState(search.q ?? '')
  const lastPushed = useRef<string | undefined>(search.q)
  const query = useDeferredValue(keyword.trim())

  // 地址栏是筛选的落点：从首页、站内搜索或别人发来的链接进来时，
  // ?q= 与 ?category= 能直接还原列表；输入停下后再把词写回 URL，
  // 避免每敲一个字都产生一条路由记录。
  useEffect(() => {
    // 自己写回 URL 的那一次不要反向覆盖输入框：用户可能在这 250ms 里
    // 又多敲了一个字，按旧 q 重置会把新字吞掉。只有外部后退/深链才同步。
    if ((search.q ?? undefined) === (lastPushed.current ?? undefined)) return
    lastPushed.current = search.q ?? undefined
    setKeyword(search.q ?? '')
  }, [search.q])

  useEffect(() => {
    const clean = keyword.trim()
    if ((search.q ?? '') === clean) return
    const timer = window.setTimeout(() => {
      lastPushed.current = clean || undefined
      void navigate({
        to: '/toolbox',
        search: { q: clean || undefined, category: search.category },
        replace: true,
      })
    }, 250)
    return () => window.clearTimeout(timer)
  }, [keyword, search.q, search.category, navigate])

  const chooseCategory = (next: string) => {
    void navigate({
      to: '/toolbox',
      search: { q: search.q, category: next || undefined },
      replace: true,
    })
  }

  const { data, isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: ['toolbox', category, query],
    queryFn: async () =>
      (
        await api.get<ToolboxResponse>('/toolbox', {
          params: { category: category || undefined, q: query || undefined },
        })
      ).data,
    staleTime: 5 * 60_000,
    // 切分类/改关键词时先保留上一份列表，别把已经看到的卡片抽走再放回。
    placeholderData: (prev) => prev,
  })

  const useMut = useMutation({
    mutationFn: async (id: number) =>
      (
        await api.post<{ used_count: number; already: boolean }>(
          `/toolbox/items/${id}/used`,
        )
      ).data,
    onSuccess: (res) => {
      if (res.already) toast('这条已经记过了')
      else toast('记下了，谢谢')
      void qc.invalidateQueries({ queryKey: ['toolbox'] })
    },
    onError: () => toast.error('没能记上，过会儿再试'),
  })

  const total = useMemo(
    () => (data?.categories ?? []).reduce((sum, c) => sum + c.count, 0),
    [data],
  )

  const items = data?.items ?? []
  const featureClients = !query && (!category || category === 'client')
  const clients = featureClients
    ? items.filter((item) => toolboxClient(item.slug))
    : []
  const featurePractice = !query && category === 'practice'
  const practiceItem = featurePractice
    ? items.find((item) => item.slug === 'tixing')
    : undefined
  const gridItems = featureClients
    ? items.filter((item) => !toolboxClient(item.slug))
    : featurePractice
      ? items.filter((item) => item.slug !== 'tixing')
      : items
  const hasFilters = Boolean(query || category)
  const showBoard =
    !hasFilters && (data?.categories ?? []).some((c) => c.key !== 'client')
  const categoryNote = category
    ? toolboxCategoryDescription(category, lang === 'en')
    : ''
  const clearFilters = () => {
    lastPushed.current = undefined
    setKeyword('')
    void navigate({ to: '/toolbox', search: {}, replace: true })
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      {/* Round 11 review: the first screen went to the long note and an Android installer. Now the board
          holds what the two real tasks need — a search for a research tool, and the site's own clients —
          and the full note moves to the end of the page, unchanged. */}
      <Masthead
        title={lang === 'en' ? 'Toolbox' : '工具库'}
        note={
          lang === 'en'
            ? 'Every entry says what it is for and what it costs. Search, or open a drawer.'
            : '每条都写了用途和代价。直接搜，或者按格子翻。'
        }
      >
        <div className="toolbox-find">
          <Search className="pointer-events-none h-5 w-5 shrink-0" aria-hidden="true" />
          <Input
            type="search"
            enterKeyHint="search"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder={lang === 'en' ? 'Name or purpose, e.g. OpenAlex' : narrow ? '搜名字或用途，如 OpenAlex' : '搜名字或用途，如 OpenAlex、查引用'}
            className="toolbox-find-input"
            aria-label="搜索工具"
          />
          {keyword ? (
            <button
              type="button"
              onClick={() => setKeyword('')}
              className="toolbox-find-clear"
              aria-label="清除工具搜索"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>
        {/* Reply 3 review: two readers start here. The search is the door for a research tool; the site's
            own apps are one quiet line of text under it, not four bright buttons over three lines. Every
            way to download (下载与接入) is in the place row and at the head of the install section. */}
        <nav className="toolbox-own" aria-label={lang === 'en' ? 'Rubbish apps' : 'Rubbish 自己的客户端'}>
          <span className="toolbox-own-lead">{lang === 'en' ? 'Rubbish apps:' : 'Rubbish 客户端：'}</span>
          <span className="toolbox-own-links">
            {OWN_CLIENTS.map((client) => (
              <Link key={client.slug} to="/toolbox/$slug" params={{ slug: client.slug }}>
                {lang === 'en' ? client.en : client.zh}
              </Link>
            ))}
          </span>
        </nav>
      </Masthead>

      {!query && !category ? <OnsiteTools tight /> : null}

      <ToolboxDrawerTabs
        en={lang === 'en'}
        total={total}
        active={category}
        onChoose={chooseCategory}
        tabs={[
          { key: '', label: lang === 'en' ? 'All' : '全部', count: total },
          ...(data?.categories ?? []).map((c) => ({
            ...c,
            label: lang === 'en' ? toolboxCategoryLabel(c.key, true) : c.label,
          })),
        ]}
      />

      {categoryNote ? (
        <p className="toolbox-shelf-note">
          <strong>
            {lang === 'en'
              ? toolboxCategoryLabel(category, true)
              : ((data?.categories.find((c) => c.key === category)?.label) ??
                toolboxCategoryLabel(category))}
          </strong>
          {categoryNote}
        </p>
      ) : null}

      {clients.length && category === 'client' ? (
        <div className="grid gap-3 lg:grid-cols-2">
          {clients.map((item) => (
            <ClientBanner key={item.slug} item={item} />
          ))}
        </div>
      ) : null}

      {featurePractice ? <PracticeBanner item={practiceItem} /> : null}

      {isLoading ? (
        hasFilters ? <ToolboxGridSkeleton /> : <ToolboxBoardSkeleton />
      ) : isError ? (
        <ErrorState message="工具库没加载出来" onRetry={() => void refetch()} />
      ) : !data?.items.length ? (
        <EmptyState
          title={hasFilters ? '没有匹配的工具' : '工具库还是空的'}
          description={
            hasFilters
              ? '换个关键词，或清除筛选看全部。也可以去论坛里问一句。'
              : '等第一份工具清单入库；想推荐，去论坛发一条。'
          }
          action={
            hasFilters ? (
              <Button variant="outline" size="sm" onClick={clearFilters}>
                清除筛选
              </Button>
            ) : undefined
          }
        />
      ) : showBoard ? (
        <ToolboxCategoryBoard
          categories={lang === 'en' ? data.categories.map((c) => ({ ...c, label: toolboxCategoryLabel(c.key, true) })) : data.categories}
          items={data.items}
          onChoose={chooseCategory}
          en={lang === 'en'}
        />
      ) : gridItems.length ? (
        <ul
          className={`grid items-stretch gap-3 transition-opacity duration-200 sm:grid-cols-2 lg:grid-cols-3 ${
            isFetching ? 'opacity-60' : 'opacity-100'
          }`}
          aria-busy={isFetching}
        >
          {gridItems.map((item, index) => (
            <li
              key={item.id}
              style={{ '--motion-delay': `${Math.min(index * 50, 300)}ms` } as CSSProperties}
              className="motion-reveal group relative flex h-full flex-col overflow-hidden rounded-xl border border-black/[0.07] bg-card p-4 pt-5 shadow-[0_1px_2px_rgba(23,25,29,0.05)] transition-[border-color,box-shadow] duration-200 hover:border-border hover:shadow-[0_10px_24px_-16px_rgba(23,25,29,0.28)]"
              data-reveal="up"
            >
              <span
                aria-hidden
                className={`absolute inset-x-0 top-0 h-[2px] ${
                  toolboxClient(item.slug)
                    ? TOOLBOX_OFFICIAL_RULE
                    : (TOOLBOX_CATEGORY_RULE[item.category] ??
                      'bg-[#254fa6]/40')
                }`}
              />
              <div className="mb-1.5 flex items-start justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2">
                  {item.slug === 'academic' ? (
                    <Link
                      to="/toolbox/academic"
                      className="truncate font-medium text-foreground underline-offset-4 hover:text-[color:var(--link)] hover:underline"
                    >
                      {item.name}
                    </Link>
                  ) : (
                    <Link
                      to="/toolbox/$slug"
                      params={{ slug: item.slug }}
                      className="truncate font-medium text-foreground underline-offset-4 hover:text-[color:var(--link)] hover:underline"
                    >
                      {item.name}
                    </Link>
                  )}
                  {!item.github_download_url &&
                    (isInternalToolUrl(item.url) ? (
                      <Link
                        to={item.url as never}
                        aria-label={
                          lang === 'en'
                            ? `Open ${item.name}`
                            : `打开 ${item.name}`
                        }
                        className="shrink-0 text-cyan-800/70 transition-colors hover:text-[color:var(--link)]"
                      >
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    ) : (
                      <a
                        href={item.url}
                        target="_blank"
                        rel="nofollow ugc noopener noreferrer"
                        aria-label={
                          lang === 'en'
                            ? `Open ${item.name}`
                            : `打开 ${item.name}`
                        }
                        className="shrink-0 text-muted-foreground/60 transition-colors hover:text-[color:var(--link)]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    ))}
                </span>
                <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                  {toolboxItemLabel(item.slug, item.category, lang === 'en')}
                </span>
              </div>

              <p className="line-clamp-3 text-sm leading-relaxed text-foreground/80">
                {item.summary}
              </p>

              {item.github_download_url && (
                <ClientDownloadLinks
                  slug={item.slug}
                  officialUrl={item.url}
                  githubUrl={item.github_download_url}
                  compact
                />
              )}

              <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-amber-900/70">
                <span className="mr-1 font-medium">
                  {item.github_download_url
                    ? lang === 'en'
                      ? 'Installation'
                      : '安装要求'
                    : lang === 'en'
                      ? 'Cost'
                      : '代价'}
                </span>
                {item.caveat}
              </p>

              {item.tags ? (
                <div className="mt-2 flex flex-wrap gap-1">
                  {item.tags
                    .split(',')
                    .filter(Boolean)
                    .slice(0, 3)
                    .map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full bg-muted/60 px-2 py-0.5 text-[11px] text-muted-foreground"
                      >
                        {tag}
                      </span>
                    ))}
                </div>
              ) : null}

              {item.discussion ? (
                <Link
                  to="/forum/$topicId"
                  params={{ topicId: String(item.discussion.id) }}
                  className="mt-2 inline-flex max-w-full items-center gap-1 truncate text-[11px] text-muted-foreground hover:underline"
                >
                  <MessageSquare className="h-3 w-3 shrink-0" />
                  <span className="truncate">
                    {item.discussion.title} · {item.discussion.reply_count} 回复
                  </span>
                </Link>
              ) : null}

              <div className="mt-auto flex items-center justify-between gap-2 border-t pt-2.5">
                <span className="text-[11px] text-muted-foreground">
                  {item.used_count > 0
                    ? lang === 'en'
                      ? `${item.used_count} used it`
                      : `${item.used_count} 人用过`
                    : lang === 'en'
                      ? 'no one logged it yet'
                      : '还没人记下用过'}
                </span>
                <button
                  type="button"
                  disabled={item.used_by_me || useMut.isPending}
                  aria-busy={(useMut.isPending && useMut.variables === item.id) || undefined}
                  onClick={() => useMut.mutate(item.id)}
                  className={
                    item.used_by_me
                      ? 'inline-flex items-center gap-1 rounded-full border border-border bg-muted/60 px-2.5 py-1 text-[11px] text-muted-foreground'
                      : 'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] text-muted-foreground hover:border-foreground/35 hover:text-foreground/90 disabled:opacity-60'
                  }
                >
                  {useMut.isPending && useMut.variables === item.id ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : item.used_by_me ? (
                    <Check className="h-3 w-3" />
                  ) : null}
                  {useMut.isPending && useMut.variables === item.id
                    ? lang === 'en'
                      ? 'Logging…'
                      : '记下中…'
                    : item.used_by_me
                      ? lang === 'en'
                        ? 'logged'
                        : '已记下'
                      : lang === 'en'
                        ? 'I used it'
                        : '我用了'}
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-10 rounded-lg border border-dashed p-5 text-sm">
        <p className="flex items-center gap-2 font-medium">
          <Wrench className="h-4 w-4 text-[color:var(--link)]" />
          这里只放入口
        </p>
        <p className="mt-1 text-muted-foreground">
          每条点进去都有单独一页：谁用过、踩过什么坑、有没有更好的替代，都能在那一条下面说。说出来的帖子落在论坛的「资源与工具」。
        </p>
        {data?.discussions?.length ? (
          <ul className="mt-3 space-y-1.5 border-t pt-3">
            {data.discussions.map((d) => (
              <li
                key={d.id}
                className="flex items-baseline justify-between gap-3"
              >
                <Link
                  to="/forum/$topicId"
                  params={{ topicId: String(d.id) }}
                  className="min-w-0 flex-1 truncate text-foreground/80 underline-offset-4 hover:text-[color:var(--link)] hover:underline"
                >
                  {d.title}
                </Link>
                <span className="shrink-0 text-[11px] text-muted-foreground">
                  {d.reply_count} 回复
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        <Link
          to="/forum"
          search={{ board: 'tools', sort: 'useful' }}
          className="mt-3 inline-flex items-center gap-1 text-[color:var(--link)] hover:underline"
        >
          去「资源与工具」看大家在用什么
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
      {clients.length && category !== 'client' ? (
        <section className="toolbox-clients" aria-labelledby="toolbox-clients-title">
          <div className="toolbox-clients-head">
            <h2 id="toolbox-clients-title">{lang === 'en' ? 'Rubbish apps: install and connect' : 'Rubbish 自己的客户端：安装与接入'}</h2>
            <Link to="/clients">{lang === 'en' ? 'All downloads →' : '全部下载方式 →'}</Link>
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            {clients.map((item) => (
              <ClientBanner key={item.slug} item={item} />
            ))}
          </div>
        </section>
      ) : null}

      <details className="toolbox-about">
        <summary>{lang === 'en' ? 'How this list is kept' : '这份清单怎么收的'}</summary>
        <p>
          {lang === 'en'
            ? 'A list the site stands behind: where to find papers, how to write and typeset, which AI assistants are within reach, how to turn Word into PDF, plus link directories and practice banks. Rubbish’s own apps have their own install section after the shelves; one shelf holds only resources that stay legal to use. Every entry states its cost — a recommendation that hides the cost is not one.'
            : '站点自己认账的一份清单：查文献从哪儿进、论文怎么写和排版、AI 助手能用谁、Word 怎么转 PDF、网址导航和刷题去哪儿；Rubbish 自己的客户端在书架下方的安装卡里单列，另有一格只收能长期合法使用的免费资源。每条都写了代价——不写代价的推荐不算推荐。'}
        </p>
      </details>
    </div>
  )
}
