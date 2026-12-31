import { useEffect } from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import {
  ArrowRight,
  BookOpen,
  Clock3,
  Compass,
  Flame,
  MessageSquare,
  Sparkles,
  ThumbsUp,
  Users,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/hooks/use-auth'
import { useExploreOverview, useFollowingFeed } from '@/hooks/api/use-explore'
import type {
  ExploreAuthorCard,
  ExploreResourceCard,
  ExploreTopicCard,
  FollowingFeed,
  FollowingSeriesCard,
} from '@/hooks/api/use-explore'
import { PageHeader } from '@/components/common/page-header'
import { ErrorState, LoadingSkeleton } from '@/components/common/state'
import { Reveal } from '@/components/motion/reveal'
import { cn } from '@/lib/utils'
import { mediaThumb } from '@/lib/media'
import { HotPanel, type HotWindow } from '@/components/explore/hot-panel'
import { parseInternalLink } from '@/lib/internal-link'

type ExploreTab = 'resources' | 'hot' | 'topics' | 'authors' | 'following'

export const Route = createFileRoute('/explore')({
  validateSearch: (search: Record<string, unknown>): { tab?: ExploreTab; window?: HotWindow } => {
    const tab =
      search.tab === 'hot'
        ? 'hot'
        : search.tab === 'topics' || search.tab === 'discussion'
          ? 'topics'
          : search.tab === 'authors'
            ? 'authors'
            : search.tab === 'following'
              ? 'following'
              : search.tab === 'resources'
                ? 'resources'
                : undefined
    return {
      ...(tab ? { tab } : {}),
      ...(tab === 'hot' && search.window === '24h' ? { window: '24h' as const } : {}),
    }
  },
  component: ExplorePage,
})

function compact(n: number): string {
  if (n >= 10000) return `${(n / 10000).toFixed(1)}万`
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`
  return String(n)
}

function ago(value: string | null): string {
  if (!value) return '刚刚'
  const diff = Math.max(0, Date.now() - new Date(value).getTime())
  const minutes = Math.floor(diff / 60000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  const days = Math.floor(hours / 24)
  if (days < 8) return `${days} 天前`
  return new Date(value).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
}

function SectionHead({
  title,
  note,
  moreHref,
  moreLabel,
}: {
  title: string
  note: string
  moreHref?: string
  moreLabel?: string
}) {
  return (
    <div className="mb-1 border-b pb-4">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-[21px] font-bold leading-snug tracking-[-0.02em]">{title}</h2>
        </div>
        {moreHref ? (
          <Link
            {...parseInternalLink(moreHref)}
            className="inline-flex shrink-0 items-center gap-0.5 pb-0.5 text-[12px] text-muted-foreground hover:text-primary"
          >
            {moreLabel ?? '查看更多'}
            <ArrowRight className="h-3 w-3" />
          </Link>
        ) : null}
      </div>
      <p className="mt-2 text-[12px] leading-5 text-muted-foreground sm:text-[12.5px]">{note}</p>
    </div>
  )
}

function ResourceRow({ resource, index }: { resource: ExploreResourceCard; index: number }) {
  return (
    <Reveal asChild index={index}>
      <Link
      to="/catalog/$resourceId"
      params={{ resourceId: String(resource.id) }}
      className="group flex min-w-0 items-start gap-3 border-b py-4 last:border-b-0"
    >
      <span className="w-6 shrink-0 pt-0.5 font-mono text-[12px] tabular-nums text-muted-foreground">
        {String(index + 1).padStart(2, '0')}
      </span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-[17px] font-medium leading-snug tracking-tight group-hover:text-primary sm:text-[18px]">
          {resource.short_title?.trim() || resource.title}
        </span>
        <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-muted-foreground">
          <span className="truncate">{resource.author_name}</span>
          <span aria-hidden>·</span>
          <span>{resource.discipline}</span>
          <span className="ml-auto inline-flex shrink-0 items-center gap-1 tabular-nums">
            <BookOpen className="h-3 w-3" />
            {compact(resource.reads)}
          </span>
        </span>
      </span>
      </Link>
    </Reveal>
  )
}

function TopicRow({ topic, index }: { topic: ExploreTopicCard; index: number }) {
  return (
    <Reveal asChild index={index}>
      <Link
      to="/forum/$topicId"
      params={{ topicId: String(topic.id) }}
      className="group flex min-w-0 items-start gap-3 border-b py-4 last:border-b-0"
    >
      <span className="w-6 shrink-0 pt-0.5 font-mono text-[12px] tabular-nums text-muted-foreground">
        {String(index + 1).padStart(2, '0')}
      </span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-[15px] font-medium leading-snug group-hover:text-primary sm:text-[16px]">
          {topic.title}
          {topic.viewer_unread ? (
            <span className="ml-2 inline-flex translate-y-[-1px] items-center rounded-full bg-primary/12 px-1.5 py-0.5 align-middle text-[10px] font-medium text-primary">
              有新回复
            </span>
          ) : null}
        </span>
        <span className="mt-1 line-clamp-1 min-h-[1.25rem] text-[12px] leading-5 text-muted-foreground">
          {topic.excerpt}
        </span>
        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
          <span>{topic.author_name}</span>
          <span aria-hidden>·</span>
          <span className="inline-flex items-center gap-0.5">
            <MessageSquare className="h-3 w-3" />
            {topic.reply_count}
          </span>
          {topic.agree_count > 0 ? (
            <span className="inline-flex items-center gap-0.5">
              <ThumbsUp className="h-3 w-3" />
              {topic.agree_count}
            </span>
          ) : null}
          <span className="ml-auto inline-flex shrink-0 items-center gap-0.5">
            <Clock3 className="h-3 w-3" />
            {ago(topic.last_reply_at)}
          </span>
        </span>
      </span>
      </Link>
    </Reveal>
  )
}

function AuthorRow({ author, index }: { author: ExploreAuthorCard; index: number }) {
  return (
    <Reveal asChild index={index}>
      <Link
      to="/u/$username"
      params={{ username: author.username }}
      className="group flex min-w-0 items-center gap-3 border-b py-3.5 last:border-b-0"
    >
      <span className="w-6 shrink-0 font-mono text-[12px] tabular-nums text-muted-foreground">
        {String(index + 1).padStart(2, '0')}
      </span>
      {author.avatar_url ? (
        <img
          src={mediaThumb(author.avatar_url, 96)}
          alt=""
          loading="lazy"
          decoding="async"
          className="h-9 w-9 shrink-0 rounded-full border object-cover"
        />
      ) : (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm text-primary">
          {(author.display_name || author.username).slice(0, 1)}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-medium group-hover:text-primary sm:text-[15px]">
          {author.display_name || author.username}
        </span>
        <span className="mt-1 block text-[11px] text-muted-foreground">
          {author.works} 篇 · {compact(author.reads)} 阅读
        </span>
      </span>
      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/50 group-hover:text-primary" />
      </Link>
    </Reveal>
  )
}

function SeriesRow({ series, index }: { series: FollowingSeriesCard; index: number }) {
  return (
    <Reveal asChild index={index}>
      <Link
        to="/series/$listId"
        params={{ listId: String(series.id) }}
        className="group flex min-w-0 items-start gap-3 border-b py-4 last:border-b-0"
      >
        <span className="w-6 shrink-0 pt-0.5 font-mono text-[12px] tabular-nums text-muted-foreground">
          {String(index + 1).padStart(2, '0')}
        </span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-[15px] font-medium leading-snug group-hover:text-primary sm:text-[16px]">
            {series.name}
          </span>
          {series.description ? (
            <span className="mt-1 line-clamp-1 text-[12px] leading-5 text-muted-foreground">
              {series.description}
            </span>
          ) : null}
          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
            <span>{series.owner_display_name || series.owner_username || '作者'}</span>
            <span aria-hidden>·</span>
            <span className="inline-flex items-center gap-0.5">
              <BookOpen className="h-3 w-3" />
              {series.item_count} 篇
            </span>
            {series.preview_titles.length ? (
              <>
                <span aria-hidden>·</span>
                <span className="line-clamp-1 min-w-0 truncate">
                  {series.preview_titles.join(' / ')}
                </span>
              </>
            ) : null}
            <span className="ml-auto inline-flex shrink-0 items-center gap-0.5">
              <Clock3 className="h-3 w-3" />
              {ago(series.updated_at)}
            </span>
          </span>
        </span>
      </Link>
    </Reveal>
  )
}

function FollowingPanel({
  following,
  onFindPeople,
}: {
  following: FollowingFeed | undefined
  onFindPeople: () => void
}) {
  if (!following) return null
  const hasAny =
    following.resources.length > 0 ||
    following.topics.length > 0 ||
    following.series.length > 0
  if (!hasAny) {
    // 空关注流原来只有一句「还空着」，等于把刚点进「关注」的人关在空房间里。
    // 这里给三条具体的去处：站内活跃作者、按名字找人、论坛最新。
    return (
      <div className="border-y py-8">
        <p className="text-[15px] font-medium">关注动态还空着</p>
        <p className="mt-1.5 max-w-xl text-[13px] leading-6 text-muted-foreground">
          关注一位作者、一个方向，或一条主题帖，有新作品和新楼层时会出现在这里。先挑几个人？
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" onClick={onFindPeople}>
            <Users className="h-3.5 w-3.5" />
            看看活跃作者
          </Button>
          <Button size="sm" variant="outline" asChild>
            <Link to="/search" search={{ type: 'people' }}>
              按名字找人
            </Link>
          </Button>
          <Button size="sm" variant="ghost" asChild>
            <Link to="/forum" search={{ sort: 'latest' }}>
              去论坛最新
            </Link>
          </Button>
        </div>
      </div>
    )
  }
  return (
    <div className="grid gap-8 md:grid-cols-2">
      {following.resources.length ? (
        <section>
          <SectionHead
            title="他们最近写的"
            note="按发布时间倒序，只列已公开作品。"
          />
          {following.resources.slice(0, 6).map((resource, index) => (
            <ResourceRow key={resource.id} resource={resource} index={index} />
          ))}
        </section>
      ) : null}
      {following.topics.length ? (
        <section>
          <SectionHead
            title="关注的讨论有新动静"
            note="按最后回应时间排列。"
          />
          {following.topics.slice(0, 6).map((topic, index) => (
            <TopicRow key={topic.id} topic={topic} index={index} />
          ))}
        </section>
      ) : null}
      {following.series.length ? (
        <section>
          <SectionHead
            title="关注的系列有更新"
            note="只统计已经公开的作品，草稿不会出现在系列里。"
          />
          {following.series.slice(0, 6).map((series, index) => (
            <SeriesRow key={series.id} series={series} index={index} />
          ))}
        </section>
      ) : null}
    </div>
  )
}

function ExplorePage() {
  const search = Route.useSearch()
  const navigate = useNavigate()
  const { isAuthenticated } = useAuth()
  const overview = useExploreOverview()
  const following = useFollowingFeed(isAuthenticated)
  const tab: ExploreTab = search.tab ?? 'resources'
  const hotWindow: HotWindow = search.window ?? '7d'

  useEffect(() => {
    if (tab === 'following' && !isAuthenticated) {
      void navigate({ to: '/login', search: { redirect: '/explore?tab=following' } })
    }
  }, [tab, isAuthenticated, navigate])

  const switchTab = (next: ExploreTab) => {
    if (next === 'following' && !isAuthenticated) {
      void navigate({ to: '/login', search: { redirect: '/explore?tab=following' } })
      return
    }
    void navigate({
      to: '/explore',
      search: next === 'resources' ? {} : { tab: next },
      replace: true,
    })
  }

  const setHotWindow = (value: HotWindow) => {
    void navigate({
      to: '/explore',
      search: value === '24h' ? { tab: 'hot', window: '24h' } : { tab: 'hot' },
      replace: true,
    })
  }

  const header = (
    <PageHeader
      title="动态"
      description="站内热读、热榜、正在讨论、活跃作者与关注动态。顺序跟着阅读和回应走，算法不替这里拿主意。"
    />
  )

  const desktopTabs: Array<{ key: ExploreTab; label: string; icon: typeof Compass }> = [
    { key: 'resources', label: '总览', icon: Compass },
    { key: 'hot', label: '热榜', icon: Flame },
    { key: 'topics', label: '讨论', icon: MessageSquare },
    { key: 'authors', label: '作者', icon: Users },
    ...(isAuthenticated
      ? [{ key: 'following' as const, label: '关注', icon: Sparkles }]
      : []),
  ]

  const mobileTabs: Array<{ key: ExploreTab; label: string; icon: typeof Compass }> = [
    { key: 'resources', label: '热读', icon: BookOpen },
    { key: 'hot', label: '热榜', icon: Flame },
    { key: 'topics', label: '讨论', icon: MessageSquare },
    { key: 'authors', label: '作者', icon: Users },
    ...(isAuthenticated
      ? [{ key: 'following' as const, label: '关注', icon: Sparkles }]
      : []),
  ]

  const tabBars = (
    <>
      <div className="mb-4 hidden gap-1 overflow-x-auto border-b pb-2 lg:flex" role="tablist" aria-label="动态分类">
        {desktopTabs.map(({ key, label, icon: Icon }) => {
          const active = tab === key
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => switchTab(key)}
              className={cn(
                'inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] transition-colors',
                active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted',
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          )
        })}
      </div>

      <div className="sheet lg:hidden">
        <div className="flex gap-0.5 overflow-x-auto border-b pb-2" role="tablist" aria-label="动态分类">
          {mobileTabs.map(({ key, label, icon: Icon }) => {
            const active = tab === key
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => switchTab(key)}
                className={cn(
                  'inline-flex min-h-10 shrink-0 items-center gap-1 rounded-full px-2.5 text-[12.5px] transition-colors',
                  active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted',
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            )
          })}
        </div>
      </div>
    </>
  )

  const followingPanel = following.isLoading ? (
    <LoadingSkeleton rows={4} />
  ) : following.isError ? (
    <ErrorState message="加载关注动态失败" onRetry={() => following.refetch()} />
  ) : (
    <FollowingPanel following={following.data} onFindPeople={() => switchTab('authors')} />
  )

  if (tab === 'hot') {
    return (
      <div>
        {header}
        {tabBars}
        <div className="sheet">
          <HotPanel window={hotWindow} onWindowChange={setHotWindow} />
        </div>
      </div>
    )
  }

  if (tab === 'following') {
    return (
      <div>
        {header}
        {tabBars}
        <div className="sheet">
          {isAuthenticated ? followingPanel : <LoadingSkeleton rows={3} />}
        </div>
      </div>
    )
  }

  // Keep the same wrapper and controls through loading, failure and success.
  // Replacing the tab under a held pointer loses the click on release.
  if (overview.isLoading || overview.isError || !overview.data) {
    return (
      <div>
        {header}
        {tabBars}
        {overview.isLoading ? (
          <LoadingSkeleton rows={5} />
        ) : (
          <ErrorState message="加载动态失败" onRetry={() => overview.refetch()} />
        )}
      </div>
    )
  }

  const { top_resources: resources, top_topics: topics, top_authors: authors, top_tags: tags, stats } =
    overview.data

  return (
    <div>
      {header}
      {tabBars}

      {tab === 'resources' && isAuthenticated ? (
        <section className="tool max-lg:hidden">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-primary">
              <Sparkles className="h-3.5 w-3.5" />
              关注动态
            </span>
            {following.isLoading ? (
              <span className="text-[11px] text-muted-foreground">正在收拢你关注的人…</span>
            ) : following.data &&
              following.data.resources.length +
                following.data.topics.length +
                following.data.series.length >
                0 ? (
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1 text-[12px]">
                {following.data.resources.slice(0, 2).map((resource) => (
                  <Link
                    key={`r-${resource.id}`}
                    to="/catalog/$resourceId"
                    params={{ resourceId: String(resource.id) }}
                    className="max-w-[18rem] truncate text-muted-foreground hover:text-primary"
                  >
                    <span className="mr-1 text-[10px] text-primary">作品</span>
                    {resource.short_title?.trim() || resource.title}
                  </Link>
                ))}
                {following.data.topics.slice(0, 1).map((topic) => (
                  <Link
                    key={`t-${topic.id}`}
                    to="/forum/$topicId"
                    params={{ topicId: String(topic.id) }}
                    className="max-w-[18rem] truncate text-muted-foreground hover:text-primary"
                  >
                    <span className="mr-1 text-[10px] text-primary">讨论</span>
                    {topic.title}
                  </Link>
                ))}
                {following.data.series.slice(0, 1).map((series) => (
                  <Link
                    key={`s-${series.id}`}
                    to="/series/$listId"
                    params={{ listId: String(series.id) }}
                    className="max-w-[18rem] truncate text-muted-foreground hover:text-primary"
                  >
                    <span className="mr-1 text-[10px] text-primary">系列</span>
                    {series.name}
                  </Link>
                ))}
              </div>
            ) : (
              <span className="text-[12px] text-muted-foreground">
                关注作者、方向或主题帖，有新动静会先出现在这里。
              </span>
            )}
            <button
              type="button"
              onClick={() => switchTab('following')}
              className="ml-auto inline-flex shrink-0 items-center gap-0.5 text-[11px] text-muted-foreground hover:text-primary"
            >
              查看全部
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        </section>
      ) : null}

      {tab === 'topics' ? (
        <div className="sheet">
          <section>
            <SectionHead
              title="正在讨论"
              note="回应多、赞同多的靠前；刚开的帖，去论坛「最新」看。"
              moreHref="/forum?sort=latest"
              moreLabel="全部主题"
            />
            {topics.length ? (
              topics.slice(0, 5).map((topic, index) => (
                <TopicRow key={topic.id} topic={topic} index={index} />
              ))
            ) : (
              <p className="border-b py-8 text-sm text-muted-foreground">还没有公开讨论。去论坛起一个话头。</p>
            )}
          </section>
        </div>
      ) : null}

      {tab === 'authors' ? (
        <div className="sheet">
          <section>
            <SectionHead
              title="活跃作者"
              note="看已公开作品和站内阅读；粉丝数不参与。"
              moreHref="/search?type=people"
              moreLabel="按名字找人"
            />
            {authors.length ? (
              authors.slice(0, 5).map((author, index) => (
                <AuthorRow key={author.username} author={author} index={index} />
              ))
            ) : (
              <p className="border-b py-8 text-sm text-muted-foreground">还没有绑定作者的作品。</p>
            )}
          </section>
        </div>
      ) : null}

      {tab === 'resources' ? (
        <>
          <div className="sheet items-start gap-12 max-lg:hidden lg:grid lg:grid-cols-3">
            <section id="resources">
              <SectionHead
                title="热读"
                note="阅读、下载、收藏加在一起算；数据不够时，退回最新。"
                moreHref="/catalog"
                moreLabel="全部作品"
              />
              {resources.length ? (
                resources.slice(0, 5).map((resource, index) => (
                  <ResourceRow key={resource.id} resource={resource} index={index} />
                ))
              ) : (
                <p className="border-b py-8 text-sm text-muted-foreground">还没有公开作品。去作品页看看。</p>
              )}
            </section>

            <section id="topics">
              <SectionHead
                title="正在讨论"
                note="回应多、赞同多的靠前；刚开的帖，去论坛「最新」看。"
                moreHref="/forum?sort=latest"
                moreLabel="全部主题"
              />
              {topics.length ? (
                topics.slice(0, 5).map((topic, index) => (
                  <TopicRow key={topic.id} topic={topic} index={index} />
                ))
              ) : (
                <p className="border-b py-8 text-sm text-muted-foreground">还没有公开讨论。去论坛起一个话头。</p>
              )}
            </section>

            <section id="authors">
              <SectionHead
                title="活跃作者"
                note="看已公开作品和站内阅读；粉丝数不参与。"
                moreHref="/explore?tab=authors#authors"
                moreLabel="看作者"
              />
              {authors.length ? (
                authors.slice(0, 6).map((author, index) => (
                  <AuthorRow key={author.username} author={author} index={index} />
                ))
              ) : (
                <p className="border-b py-8 text-sm text-muted-foreground">还没有绑定作者的作品。</p>
              )}
            </section>
          </div>

          <div className="sheet lg:hidden">
            <section>
              <SectionHead
                title="热读"
                note="阅读、下载、收藏加在一起算；数据不够时，退回最新。"
                moreHref="/catalog"
                moreLabel="全部作品"
              />
              {resources.length ? (
                resources.slice(0, 5).map((resource, index) => (
                  <ResourceRow key={resource.id} resource={resource} index={index} />
                ))
              ) : (
                <p className="border-b py-8 text-sm text-muted-foreground">还没有公开作品。去作品页看看。</p>
              )}
            </section>
          </div>

          <section className="sheet">
            <div className="flex flex-wrap items-end justify-between gap-2 border-b pb-4">
              <div>
                <h2 className="text-[21px] font-bold leading-snug tracking-[-0.02em] sm:text-2xl">标签地图</h2>
                <p className="mt-2 text-[13px] leading-6 text-muted-foreground">站内正在用的词，按作品数量排；从一个词可以横向跳到另一条线。</p>
              </div>
              <Link to="/tags" className="inline-flex items-center gap-1 text-[12px] text-muted-foreground hover:text-primary">
                全部标签
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: '公开作品', value: stats.resources },
                { label: '主题帖', value: stats.topics },
                { label: '成员', value: stats.members },
                { label: '标签', value: stats.tags },
              ].map((item) => (
                <div key={item.label} className="rounded-lg border border-border/70 bg-muted/15 px-4 py-3">
                  <p className="font-mono text-[1.45rem] leading-none tabular-nums text-foreground sm:text-[1.7rem]">
                    {compact(item.value)}
                  </p>
                  <p className="mt-1.5 text-[11px] tracking-[0.08em] text-muted-foreground">{item.label}</p>
                </div>
              ))}
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              {tags.map((tag) => (
                <Link
                  key={tag.name}
                  to="/tags/$tag"
                  params={{ tag: tag.name }}
                  className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
                >
                  {tag.name}
                  <span className="tabular-nums opacity-60">{tag.count}</span>
                </Link>
              ))}
            </div>
            <p className="mt-5 border-t pt-4 text-[12px] leading-6 text-muted-foreground">
              标签只用来定位，不替代标题；同一篇作品可以出现在多个词下面。
            </p>
          </section>
        </>
      ) : null}
    </div>
  )
}
