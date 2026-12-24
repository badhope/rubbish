import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import {
  ArrowRight,
  FileText,
  MessagesSquare,
  Tag,
} from 'lucide-react'
import type { ExploreTopicCard } from '@/hooks/api/use-explore'
import { useUnifiedSearch, type SearchKind, type SearchPersonCard } from '@/hooks/api/use-search'
import { useDisciplines } from '@/hooks/api/use-modules'
import { Masthead } from '@/components/layout/masthead'
import { useStructures } from '@/hooks/api/use-structures'
import { useTabSlide } from '@/hooks/use-tab-slide'
import { CatalogIndexRow } from './catalog/-catalog-index-row'
import { recordRecentSearch } from '@/components/layout/search-overlay'
import { shortDate } from '@/components/me/format'
import { Highlight } from '@/components/common/highlight'
import { translateText, useLang } from '@/lib/i18n'
import { trackProductEventOnce } from '@/lib/product-events'
import { mediaThumb } from '@/lib/media'
import { Pagination } from '@/components/common/pagination'
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/common/state'
import { Reveal } from '@/components/motion/reveal'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

export const Route = createFileRoute('/search')({
  validateSearch: (
    search: Record<string, unknown>,
  ): { q?: string; type?: Exclude<SearchKind, 'all'>; page?: number; discipline?: string } => {
    const q = typeof search.q === 'string' && search.q.trim() ? search.q.trim() : undefined
    const type =
      search.type === 'resources' ||
      search.type === 'topics' ||
      search.type === 'people' ||
      search.type === 'tags'
        ? search.type
        : undefined
    const page = typeof search.page === 'number' && search.page > 1 ? Math.floor(search.page) : undefined
    const discipline =
      typeof search.discipline === 'string' && /^[a-z0-9][a-z0-9-]{0,99}$/.test(search.discipline)
        ? search.discipline
        : undefined
    return { q, type, page, discipline }
  },
  component: SearchPage,
})

function hit(value: string | null | undefined, query: string): boolean {
  if (!value || !query) return false
  return value.toLocaleLowerCase('zh-CN').includes(query.toLocaleLowerCase('zh-CN'))
}

function topicReason(row: ExploreTopicCard, query: string): string | null {
  if (hit(row.title, query)) return '标题命中'
  if (hit(row.excerpt, query)) return '摘要命中'
  if (hit(row.author_name, query)) return '作者命中'
  return null
}

function personReason(row: SearchPersonCard, query: string, disciplineNames?: Map<string, string>): string | null {
  if (hit(row.display_name, query) || hit(row.username, query)) return '名字命中'
  const areas = (row.subject_disciplines ?? []).map((slug) => disciplineNames?.get(slug) ?? slug)
  if (areas.some((area) => hit(area, query))) return '方向命中'
  if (hit(row.bio, query) || hit(row.affiliation, query)) return '简介命中'
  return null
}

function ReasonChip({ reason }: { reason: string | null }) {
  if (!reason) return null
  return (
    <span className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-normal text-primary">
      {reason}
    </span>
  )
}

function MetaLine({ children }: { children: ReactNode }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
      {children}
    </span>
  )
}

function TopicResult({ row, query, index = 0 }: { row: ExploreTopicCard; query: string; index?: number }) {
  const reason = topicReason(row, query)
  return (
    <Reveal index={index}>
      <Link
        to="/forum/$topicId"
        params={{ topicId: String(row.id) }}
        className="group block border-b py-4"
      >
        <span className="flex min-w-0 items-start gap-2">
          <MessagesSquare className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="line-clamp-2 text-[17px] font-semibold leading-snug group-hover:underline">
            <Highlight text={row.title} query={query} />
          </span>
          <ReasonChip reason={reason} />
        </span>
        {row.excerpt ? (
          <span className="mt-1.5 line-clamp-2 block text-sm leading-6 text-muted-foreground">
            <Highlight text={row.excerpt} query={query} />
          </span>
        ) : null}
        <MetaLine>
          <span>{row.author_name}</span>
          <span>{translateText(`· ${row.reply_count} 条回应`)}</span>
          {row.last_reply_at ? <span>· {shortDate(row.last_reply_at)}</span> : null}
        </MetaLine>
      </Link>
    </Reveal>
  )
}

function TagResult({ row, query }: { row: { name: string; count: number }; query?: string }) {
  return (
      <Link
      to="/search"
      search={{ q: row.name, type: 'resources' }}
      className="inline-flex max-w-full items-center gap-2 rounded-full border bg-card px-3.5 py-2 text-xs transition-colors hover:border-primary/40 hover:text-primary"
    >
      <Tag className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      <span className="truncate">{row.name}</span>
      {query ? <ReasonChip reason="标签命中" /> : null}
      <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{row.count}</span>
      </Link>
  )
}

function PersonResult({
  row,
  query,
  disciplineNames,
  index = 0,
}: {
  row: SearchPersonCard
  query?: string
  disciplineNames?: Map<string, string>
  index?: number
}) {
  const reason = query ? personReason(row, query, disciplineNames) : null
  const areas = (row.subject_disciplines ?? []).slice(0, 4)
  return (
    <Reveal index={index} className="h-full">
      <Link
        to="/u/$username"
        params={{ username: row.username }}
        className="motion-card group flex h-full items-start gap-3 rounded-lg border bg-card p-4 transition-colors hover:border-primary/40 hover:shadow-sm"
      >
        {row.avatar_url ? (
          <img
            src={mediaThumb(row.avatar_url, 96)}
            alt=""
            loading="lazy"
            decoding="async"
            className="h-11 w-11 shrink-0 rounded-full object-cover"
          />
        ) : (
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-lg text-primary">
            {(row.display_name || row.username).slice(0, 1)}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="block truncate text-sm font-medium group-hover:text-primary">
              {row.display_name || row.username}
            </span>
            <ReasonChip reason={reason} />
          </span>
          <span className="block truncate text-[11px] text-muted-foreground">@{row.username}</span>
          {row.bio || row.affiliation ? (
            <span className="mt-1.5 line-clamp-2 block text-sm leading-6 text-muted-foreground">
              {row.bio || row.affiliation}
            </span>
          ) : null}
          {areas.length > 0 ? (
            <span className="mt-2 flex flex-wrap gap-1">
              {areas.map((slug) => (
                <Badge key={slug} variant="secondary" className="text-[10px] font-normal">
                  {translateText(disciplineNames?.get(slug) ?? slug)}
                </Badge>
              ))}
            </span>
          ) : null}
          <span className="mt-2 block text-[11px] text-muted-foreground">
            {translateText(`${row.works} 篇作品 · ${row.followers} 关注者`)}
          </span>
        </span>
      </Link>
    </Reveal>
  )
}

function SectionHead({
  title,
  count,
  onMore,
}: {
  title: string
  count: number
  onMore?: () => void
}) {
  return (
    <div className="browse-section-head">
      <h2>
        {title} <span className="ml-1 font-mono text-[11px] font-normal text-muted-foreground">{count}</span>
      </h2>
      {onMore && count > 0 ? (
        <button
          type="button"
          onClick={onMore}
          className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-primary"
        >
          看全部 <ArrowRight className="h-3 w-3" />
        </button>
      ) : null}
    </div>
  )
}

function SearchPage() {
  const lang = useLang()
  const navigate = useNavigate()
  const { q, type, page = 1, discipline } = Route.useSearch()
  const [input, setInput] = useState(q ?? '')
  const inputRef = useRef<HTMLInputElement>(null)
  const kind: SearchKind = type ?? 'all'
  const query = useUnifiedSearch(kind, q, page, discipline)
  const disciplineRows = useDisciplines()
  const disciplineNames = new Map(
    (disciplineRows.data ?? []).map((item) => [item.slug, item.name]),
  )
  const disciplineName = discipline ? (disciplineNames.get(discipline) ?? discipline) : ''
  const queryText = q ?? ''

  useEffect(() => {
    setInput(q ?? '')
    if (q) recordRecentSearch(q)
  }, [q])

  useEffect(() => {
    if (!q) return
    trackProductEventOnce('search', `query:${q.toLocaleLowerCase('zh-CN').slice(0, 80)}`, {
      path: '/search',
      detail: `chars:${q.length}`,
    })
  }, [q])

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const next = input.trim()
    void navigate({
      to: '/search',
      search: next
        ? { q: next, ...(kind !== 'all' ? { type: kind } : {}) }
        : discipline
          ? { type: 'people', discipline }
          : {},
    })
  }

  const go = (nextKind: SearchKind, nextPage = 1) => {
    if (!q && !discipline) return
    void navigate({
      to: '/search',
      search: {
        ...(q ? { q } : {}),
        ...(discipline ? { discipline } : {}),
        ...(nextKind === 'all' ? {} : { type: nextKind }),
        ...(nextPage > 1 ? { page: nextPage } : {}),
      },
    })
  }

  const row = useTabSlide<HTMLDivElement>('search')
  const data = query.data
  const { shapes, ready } = useStructures((data?.resources ?? []).filter((row) => !row.cover_image).map((row) => row.id))
  const totals = data?.meta.totals
  const pageSize = data?.meta.page_size ?? 20
  const totalPages = totals
    ? kind === 'resources'
      ? Math.ceil(totals.resources / pageSize)
      : kind === 'topics'
        ? Math.ceil(totals.topics / pageSize)
        : kind === 'people'
          ? Math.ceil(totals.people / pageSize)
          : kind === 'tags'
            ? Math.ceil(totals.tags / pageSize)
            : 0
    : 0

  const tabs: Array<{ key: SearchKind; label: string; count?: number }> = [
    { key: 'all', label: '全部' },
    { key: 'resources', label: '作品', count: totals?.resources },
    { key: 'topics', label: '主题帖', count: totals?.topics },
    { key: 'people', label: '成员', count: totals?.people },
    { key: 'tags', label: '标签', count: totals?.tags },
  ]

  return (
    <div className="locator-page">
      <Masthead>
      <h1 className={q ? 'sr-only' : undefined}>检索</h1>
      <div className="locator-query">
      <form onSubmit={submit} role="search">
        <input
          type="search" enterKeyHint="search"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={lang === 'en' ? 'Work, DOI, tag or member' : '作品、DOI、标签或成员'}
          ref={inputRef}
          aria-label="站内检索词"
        />
        <button type="submit">检索</button>
      </form>
      <p className="locator-coverage">{lang === 'en' ? "Search work titles, summaries, author names, editorial notes, tags and DOI, as well as discussions and member profiles." : "作品查标题、概要、作者、编辑按语、标签和 DOI，也可找讨论、成员和话题。"}</p>
      {data && totals && (
        <div ref={row} className="locator-scopes" role="tablist" aria-label="搜索结果类型">
          {tabs.map((tab, index) => (
            <button
              key={tab.key}
              id={`search-tab-${tab.key}`}
              type="button"
              role="tab"
              aria-selected={kind === tab.key}
              aria-controls="search-results"
              tabIndex={kind === tab.key ? 0 : -1}
              onClick={() => go(tab.key)}
              onKeyDown={(event) => {
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
                event.preventDefault()
                const nextIndex =
                  event.key === 'Home'
                    ? 0
                    : event.key === 'End'
                      ? tabs.length - 1
                      : event.key === 'ArrowRight'
                        ? (index + 1) % tabs.length
                        : (index - 1 + tabs.length) % tabs.length
                const next = tabs[nextIndex].key
                go(next)
                window.requestAnimationFrame(() => {
                  document.getElementById(`search-tab-${next}`)?.focus()
                })
              }}
            >
              {tab.label}{typeof tab.count === 'number' ? <span>&nbsp;{tab.count}</span> : null}
            </button>
          ))}
        </div>
      )}
      </div>
      </Masthead>
      <div className="space-y-6 pt-8">

      {discipline ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground">正在按领域找人</span>
          <Badge variant="secondary" className="font-normal">
            {disciplineName}
          </Badge>
          <Link
            to="/fields/$slug"
            params={{ slug: discipline }}
            className="text-primary hover:underline"
          >
            进入领域页
          </Link>
          <button
            type="button"
            className="text-muted-foreground hover:text-primary"
            onClick={() => void navigate({ to: '/search', search: q ? { q } : {} })}
          >
            清除领域筛选
          </button>
        </div>
      ) : null}

      {!q && !discipline ? (
        <EmptyState
          title="输入一个词，四类结果一起出现"
          description="不用先选去内容库还是论坛。搜作者名会看到人和作品，搜标签会看到同题内容。也可以从领域页直接找同方向的人。要找现成的工具和站点，去工具库。"
          action={<Link to="/toolbox" className="text-sm text-primary hover:underline">打开工具库 →</Link>}
        />
      ) : query.isPending ? (
        <LoadingSkeleton rows={5} />
      ) : query.isError || !data || !totals ? (
        <ErrorState message="检索结果没加载出来" onRetry={() => void query.refetch()} />
      ) : (
        <div id="search-results" role="tabpanel" aria-labelledby={`search-tab-${kind}`} tabIndex={0} className="space-y-6">
          {kind === 'all' ? (
            <div className="space-y-9">
              {totals.resources > 0 ? (
                <section className="space-y-1">
                  <SectionHead title="作品" count={totals.resources} onMore={() => go('resources')} />
                  <div>
                    {data.resources.map((row, index) => (
                      <CatalogIndexRow key={row.id} index={index} priority={index < 2} resource={row} query={queryText} origin="search" total={totals.resources} structure={shapes[row.id]} ready={ready} />
                    ))}
                  </div>
                </section>
              ) : null}

              {totals.topics > 0 ? (
                <section className="space-y-3">
                  <SectionHead title="主题帖" count={totals.topics} onMore={() => go('topics')} />
                  <div className="space-y-3">
                    {data.topics.map((row, index) => (
                      <TopicResult key={row.id} row={row} query={queryText} index={index} />
                    ))}
                  </div>
                </section>
              ) : null}

              {totals.people > 0 ? (
                <section className="space-y-3">
                  <SectionHead title="成员" count={totals.people} onMore={() => go('people')} />
                  <div className="grid gap-3 sm:grid-cols-2">
                    {data.people.map((row, index) => (
                      <PersonResult key={row.username} row={row} query={queryText} disciplineNames={disciplineNames} index={index} />
                    ))}
                  </div>
                </section>
              ) : null}

              {totals.tags > 0 ? (
                <section className="space-y-3">
                  <SectionHead title="标签" count={totals.tags} onMore={() => go('tags')} />
                  <div className="flex flex-wrap gap-2">
                    {data.tags.map((row) => (
                      <TagResult key={row.name} row={row} query={queryText} />
                    ))}
                  </div>
                </section>
              ) : null}

              {totals.resources + totals.topics + totals.people + totals.tags === 0 ? (
                <div className="space-y-3">
                  <EmptyState
                    title={q ? `没有找到「${q}」` : `「${disciplineName}」暂时没有公开成员`}
                    description={
                      q
                        ? '可以缩短关键词、换一个作者名，或者直接去内容库按方向和年份浏览。'
                        : '领域词表里有这个方向，但还没有人把它写进公开资料。可以先关注这个方向，等新成员补上。'
                    }
                  />
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button variant="ghost" size="sm" onClick={() => inputRef.current?.focus()}>
                      换关键词
                    </Button>
                    <Button variant="outline" size="sm" asChild>
                      <Link to="/catalog">去内容库</Link>
                    </Button>
                    <Button variant="outline" size="sm" asChild>
                      <Link to="/forum">去讨论问答</Link>
                    </Button>
                    <Button variant="outline" size="sm" asChild>
                      <Link to="/toolbox">去工具库</Link>
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="space-y-4">
              {kind === 'resources' ? (
                data.resources.length ? (
                  <div>
                    {data.resources.map((row, index) => (
                      <CatalogIndexRow key={row.id} index={index} priority={index < 2} resource={row} query={queryText} origin="search" total={totals.resources} structure={shapes[row.id]} ready={ready} />
                    ))}
                  </div>
                ) : (
                  <NoKindResult kind="作品" q={q} fallback="/catalog" fallbackLabel="去内容库" />
                )
              ) : null}

              {kind === 'topics' ? (
                data.topics.length ? (
                  <div className="space-y-3">
                    {data.topics.map((row, index) => (
                      <TopicResult key={row.id} row={row} query={queryText} index={index} />
                    ))}
                  </div>
                ) : (
                  <NoKindResult kind="主题帖" q={q} fallback="/forum" fallbackLabel="去讨论问答" />
                )
              ) : null}

              {kind === 'people' ? (
                data.people.length ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {data.people.map((row, index) => (
                      <PersonResult key={row.username} row={row} query={queryText} disciplineNames={disciplineNames} index={index} />
                    ))}
                  </div>
                ) : (
                  <NoKindResult kind="成员" q={q} fallback="/explore" fallbackLabel="去发现页" />
                )
              ) : null}

              {kind === 'tags' ? (
                data.tags.length ? (
                  <div className="flex flex-wrap gap-2">
                    {data.tags.map((row) => (
                      <TagResult key={row.name} row={row} query={queryText} />
                    ))}
                  </div>
                ) : (
                  <NoKindResult kind="标签" q={q} fallback="/tags" fallbackLabel="浏览全部标签" />
                )
              ) : null}

              {totalPages > 1 ? (
                <Pagination page={page} totalPages={totalPages} onPageChange={(next) => go(kind, next)} />
              ) : null}
            </div>
          )}

          <div className="flex items-start gap-2 rounded-lg border border-dashed bg-muted/30 px-3 py-2.5 text-[11px] leading-5 text-muted-foreground">
            <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              作品按标题、摘要、作者与标签匹配，标题命中排在前面；主题帖只搜标题和正文；成员只展示公开资料。
            </span>
          </div>
        </div>
      )}
      </div>
    </div>
  )
}

function NoKindResult({
  kind,
  q,
  fallback,
  fallbackLabel,
}: {
  kind: string
  q?: string
  fallback: '/catalog' | '/forum' | '/explore' | '/tags'
  fallbackLabel: string
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed px-4 py-5 text-sm text-muted-foreground">
      <span>
        {q ? `没有与「${q}」匹配的${kind}。` : `这个条件下暂时没有${kind}。`}
      </span>
      <Button variant="outline" size="sm" asChild>
        <Link to={fallback}>{fallbackLabel}</Link>
      </Button>
    </div>
  )
}
