import { useEffect, useState } from 'react'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { ArrowUpRight, Bell, CheckCheck, Loader2, MessageCircle, Search, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import {
  useDeleteNotification,
  useMarkAllRead,
  useMarkRead,
  useNotifications,
  useUnreadCount,
  type NotificationCategory,
} from '@/hooks/api/use-modules'
import { useAuth } from '@/hooks/use-auth'
import { PageHeader } from '@/components/common/page-header'
import { ErrorState, LoadingSkeleton } from '@/components/common/state'
import { Pagination } from '@/components/common/pagination'
import { Button } from '@/components/ui/button'
import { shortDateTime } from '@/components/me/format'
import { notificationDestination } from '@/lib/notification-link'
import { DirectMessagesPanel } from '@/components/messages/direct-messages-panel'
import { cn } from '@/lib/utils'

/**
 * 独立的消息页。
 *
 * 通知之前只有一个侧滑抽屉：看完就关，没法从别处链过来，也没法坐下来一条条处理。
 * 论坛的核心回路是「有人回应我 → 我去看 → 我再回应」，这个回路值得有个常驻的位置。
 * 抽屉留着给顺手看一眼，页面给认真处理的人。
 */
const TABS: { label: string; value: NotificationCategory | null }[] = [
  { label: '全部', value: null },
  { label: '回复与评论', value: 'community' },
  { label: '提及', value: 'mention' },
  { label: '互评', value: 'review' },
  { label: '投稿', value: 'submission' },
  { label: '认领', value: 'claim' },
  { label: '反馈', value: 'feedback' },
  { label: '系统', value: 'system' },
]

export type MessageTab = 'notifications' | 'dm'

const NOTIFICATION_CATEGORIES: readonly NotificationCategory[] = [
  'review',
  'mention',
  'submission',
  'claim',
  'feedback',
  'community',
  'system',
]

function parseCategory(value: unknown): NotificationCategory | undefined {
  return typeof value === 'string' && (NOTIFICATION_CATEGORIES as readonly string[]).includes(value)
    ? (value as NotificationCategory)
    : undefined
}

export const Route = createFileRoute('/messages')({
  validateSearch: (
    search: Record<string, unknown>,
  ): { tab?: MessageTab; to?: string; category?: NotificationCategory; q?: string } => {
    const category = parseCategory(search.category)
    const keyword =
      typeof search.q === 'string' ? search.q.trim().slice(0, 100) : ''
    return {
      ...(search.tab === 'dm' ? { tab: 'dm' as const } : {}),
      ...(typeof search.to === 'string' && search.to ? { to: search.to } : {}),
      ...(category ? { category } : {}),
      ...(keyword ? { q: keyword } : {}),
    }
  },
  component: MessagesPage,
})

function MessagesPage() {
  const { isAuthenticated } = useAuth()
  const navigate = useNavigate()
  const search = Route.useSearch()
  const activeTab: MessageTab = search.tab === 'dm' ? 'dm' : 'notifications'
  const category = search.category
  const keyword = search.q ?? ''
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [page, setPage] = useState(1)
  const [query, setQuery] = useState(keyword)
  const notifications = useNotifications(page, 20, category, unreadOnly, keyword)
  const unread = useUnreadCount({ enabled: isAuthenticated })
  const markAll = useMarkAllRead()
  const markOne = useMarkRead()
  const remove = useDeleteNotification()

  // URL 被前进/后退或外部链接改动时，把输入框同步回来。
  useEffect(() => {
    setQuery(keyword)
  }, [keyword])

  // 输入即搜：稍等片刻再写入 URL，避免每敲一个字都压一条历史记录。
  useEffect(() => {
    const next = query.trim().slice(0, 100)
    if (next === keyword) return
    const timer = window.setTimeout(() => {
      setPage(1)
      void navigate({
        to: '/messages',
        search: {
          ...(category ? { category } : {}),
          ...(next ? { q: next } : {}),
        },
        replace: true,
      })
    }, 350)
    return () => window.clearTimeout(timer)
  }, [query, keyword, category, navigate])

  useEffect(() => {
    if (!isAuthenticated) {
      void navigate({
        to: '/login',
        search: { redirect: window.location.pathname + window.location.search + window.location.hash },
      })
    }
  }, [isAuthenticated, navigate])

  // 删除第 2 页最后一条消息后，后端把实际页数收回到第 1 页；
  // 不把 page 同步回去会一直停在空列表上。
  const totalPages = notifications.data?.meta?.total_pages
  useEffect(() => {
    if (totalPages === undefined) return
    const lastPage = Math.max(1, totalPages)
    if (page > lastPage) setPage(lastPage)
  }, [page, totalPages])

  const switchTab = (tab: MessageTab) => {
    void navigate({
      to: '/messages',
      search:
        tab === 'dm'
          ? {
              tab: 'dm' as const,
              ...(search.to ? { to: search.to } : {}),
              ...(category ? { category } : {}),
            }
          : {
              ...(category ? { category } : {}),
              ...(keyword ? { q: keyword } : {}),
            },
      replace: true,
    })
  }

  const selectCategory = (next: NotificationCategory | undefined) => {
    setPage(1)
    void navigate({
      to: '/messages',
      search: {
        ...(next ? { category: next } : {}),
        ...(keyword ? { q: keyword } : {}),
      },
      replace: true,
    })
  }

  const setPeer = (peer: string | null) => {
    void navigate({
      to: '/messages',
      search: {
        tab: 'dm' as const,
        ...(peer ? { to: peer } : {}),
        ...(category ? { category } : {}),
      },
      replace: true,
    })
  }

  const open = (
    id: number,
    isRead: boolean,
    destination: ReturnType<typeof notificationDestination>,
  ) => {
    if (!isRead) void markOne.mutateAsync(id).catch(() => undefined)
    if (!destination) return
    void navigate({
      to: destination.to,
      params: destination.params,
      search: destination.search,
    } as never)
  }

  const header = (
    <PageHeader
      title="消息"
      description="通知与私信都在这里。有人回应、提到你，或流程等你处理；也可以私下聊。"
      actions={
        activeTab === 'notifications' ? (
          <Button
            variant="outline"
            size="sm"
            disabled={markAll.isPending || !unread.data?.unread}
            onClick={() =>
              void markAll
                .mutateAsync()
                .then(() => toast.success('都标成已读了'))
                .catch(() => toast.error('没能全部标为已读，稍后再试'))
            }
          >
            <CheckCheck className="h-3.5 w-3.5" />
            全部已读
          </Button>
        ) : undefined
      }
      tabs={
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="消息类型">
          {([
            { key: 'notifications' as const, label: '通知', icon: Bell },
            { key: 'dm' as const, label: '私信', icon: MessageCircle },
          ]).map(({ key, label, icon: Icon }) => {
            const active = activeTab === key
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => switchTab(key)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors',
                  active
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border text-muted-foreground hover:border-primary/40 hover:text-foreground',
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
                {key === 'notifications' && unread.data?.unread ? (
                  <span className={cn('rounded-full px-1.5 py-0.5 text-[12px] leading-none', active ? 'bg-primary-foreground/20' : 'bg-primary/10 text-primary')}>
                    {unread.data.unread > 99 ? '99+' : unread.data.unread}
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>
      }
    />
  )

  const notificationBar = (
    <div className="mb-4 space-y-2.5">
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索通知标题或内容"
            aria-label="搜索通知"
            maxLength={100}
            className="h-9 w-full rounded-full border border-border bg-background pl-9 pr-9 text-xs text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-primary/50 focus-visible:ring-2 focus-visible:ring-primary/15 [&::-webkit-search-cancel-button]:hidden"
          />
          {notifications.isFetching && !notifications.isLoading ? (
            <Loader2
              className="absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-muted-foreground"
              aria-hidden="true"
            />
          ) : query ? (
            <button
              type="button"
              aria-label="清空搜索"
              onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={unreadOnly}
          onClick={() => {
            setUnreadOnly((v) => !v)
            setPage(1)
          }}
          className={cn(
            'ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors',
            unreadOnly
              ? 'border-primary bg-primary/10 text-primary'
              : 'border-border text-muted-foreground hover:border-primary/40 hover:text-foreground',
          )}
        >
          <span
            aria-hidden
            className={cn(
              'inline-block h-1.5 w-1.5 rounded-full',
              unreadOnly ? 'bg-primary' : 'bg-muted-foreground/50',
            )}
          />
          只看未读
        </button>
      </div>
      {/* The unread switch is a sibling of the tab list, not one of its tabs (axe: aria-required-children). */}
      <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="消息分类">
        {TABS.map((tab) => {
          const active = (tab.value ?? undefined) === category
          const count =
            tab.value === null
              ? unread.data?.unread
              : unread.data?.by_category?.[tab.value]
          return (
            <button
              key={tab.label}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => selectCategory(tab.value ?? undefined)}
              className={cn(
                'inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs transition-colors',
                active
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border text-muted-foreground hover:border-primary/40 hover:text-foreground',
              )}
            >
              {tab.label}
              {count ? (
                <span
                  className={cn(
                    'rounded-full px-1.5 py-0.5 font-mono text-[12px] leading-none',
                    active
                      ? 'bg-primary-foreground/20 text-primary-foreground'
                      : 'bg-primary/10 text-primary',
                  )}
                  aria-label={`${count} 条未读`}
                >
                  {count > 99 ? '99+' : count}
                </span>
              ) : null}
            </button>
          )
        })}
      </div>
    </div>
  )

  if (activeTab === 'dm') {
    if (!isAuthenticated) return header
    return (
      <>
        {header}
        <DirectMessagesPanel peer={search.to ?? null} onPeerChange={setPeer} />
      </>
    )
  }

  if (!isAuthenticated) return header
  if (notifications.isLoading) {
    return (
      <>
        {header}
        {notificationBar}
        <LoadingSkeleton rows={5} />
      </>
    )
  }
  if (notifications.isError) {
    return (
      <>
        {header}
        {notificationBar}
        <ErrorState message="消息没加载出来" onRetry={() => void notifications.refetch()} />
      </>
    )
  }

  const rows = notifications.data?.data ?? []
  const meta = notifications.data?.meta

  return (
    <>
      {header}
      {notificationBar}
      {rows.length === 0 ? (
        <div key={`empty-${activeTab}-${category ?? 'all'}-${keyword}`} className="motion-swap rounded-lg border border-dashed px-6 py-14 text-center text-sm text-muted-foreground">
          {keyword ? (
            <>
              <Search className="mx-auto mb-3 h-5 w-5" />
              <p>没有找到和「{keyword}」有关的通知。</p>
              <p className="mt-1 text-xs">换个关键词，或清空搜索看看全部消息。</p>
              <Button
                variant="outline"
                size="sm"
                className="mt-4"
                onClick={() => setQuery('')}
              >
                清空搜索
              </Button>
            </>
          ) : (
            <>
              <Bell className="mx-auto mb-3 h-5 w-5" />
              {unreadOnly
                ? '这一栏的未读处理完了。关掉「只看未读」可以回看以前的消息。'
                : category === 'mention'
                  ? '还没有人提到你。在帖子里写 @用户名，被点到的人就会在这里看到。'
                  : category === 'claim'
                    ? '还没有认领消息。认领结果和核对进展会出现在这里。'
                    : category === 'feedback'
                      ? '还没有反馈消息。你提交的站内反馈有进展时会出现在这里。'
                      : '这里还空着。有人回应你的帖子、提到你，或者审核有了结果，就会出现在这里。'}
            </>
          )}
        </div>
      ) : (
        <ul
          key={`list-${category ?? 'all'}`}
          className={cn(
            'motion-swap divide-y rounded-lg border transition-opacity',
            notifications.isFetching && !notifications.isLoading && 'opacity-60',
          )}
          aria-busy={notifications.isFetching}
        >
          {rows.map((item) => {
            const destination = notificationDestination(item)
            return (
              <li key={item.id} className="group flex min-w-0 items-start gap-1">
                <button
                  type="button"
                  onClick={() => open(item.id, item.is_read, destination)}
                  className={cn(
                    'flex min-w-0 flex-1 items-start gap-3 px-4 py-4 text-left transition-colors hover:bg-primary/[0.03]',
                    !item.is_read && 'bg-primary/[0.02]',
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      'mt-1.5 h-2 w-2 shrink-0 rounded-full',
                      item.is_read ? 'bg-transparent' : 'bg-primary',
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span
                      data-i18n-skip
                      className={cn('block break-words text-sm', !item.is_read && 'font-medium')}
                    >
                      {item.title}
                    </span>
                    {item.body ? (
                      <span data-i18n-skip className="mt-1 block break-words text-xs leading-relaxed text-muted-foreground">
                        {item.body}
                      </span>
                    ) : null}
                    <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted-foreground">
                      <span className="font-mono">{shortDateTime(item.created_at)}</span>
                      {destination ? (
                        <span className="inline-flex items-center gap-0.5 font-medium text-primary/80">
                          {destination.label}
                          <ArrowUpRight className="h-3 w-3" />
                        </span>
                      ) : null}
                    </span>
                  </span>
                </button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="mt-3 mr-2 min-h-10 text-muted-foreground opacity-70 hover:text-destructive group-hover:opacity-100"
                  aria-label={`删除消息：${item.title}`}
                  onClick={() =>
                    void remove
                      .mutateAsync(item.id)
                      .then(() => toast.success('消息已删除'))
                      .catch(() => toast.error('删除失败，可再试一次'))
                  }
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            )
          })}
        </ul>
      )}
      {meta && meta.total_pages > 1 ? (
        <Pagination page={meta.page} totalPages={meta.total_pages} onPageChange={setPage} />
      ) : null}
      <p className="mt-6 text-xs text-muted-foreground">
        不想每件事都收站内信？在
        <Link
          to="/me"
          search={{ tab: 'settings', section: 'notifications' }}
          className="mx-1 underline"
        >
          通知偏好
        </Link>
        里按类型关掉站内或邮件。
      </p>
    </>
  )
}
