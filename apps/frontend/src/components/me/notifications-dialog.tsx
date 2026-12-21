import { useEffect, useState, type KeyboardEvent } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { ArrowUpRight, Bell, CheckCheck, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  useDeleteNotification,
  useMarkAllRead,
  useMarkRead,
  useNotifications,
  type NotificationCategory,
} from '@/hooks/api/use-modules'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ErrorState, Loading } from '@/components/common/state'
import { Pagination } from '@/components/common/pagination'
import { notificationDestination } from '@/lib/notification-link'
import { cn } from '@/lib/utils'
import {
  NOTIFICATION_LINE_SCROLL_PX,
  NOTIFICATION_LIST_CLASS,
  notificationListScrollAction,
} from './notification-scroll'
import { shortDateTime } from './format'

const NOTIFICATION_TABS: { label: string; value: NotificationCategory | null }[] = [
  { label: '全部', value: null },
  { label: '回复与评论', value: 'community' },
  { label: '提及', value: 'mention' },
  { label: '互评', value: 'review' },
  { label: '投稿', value: 'submission' },
  { label: '系统', value: 'system' },
]

export function NotificationsDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [page, setPage] = useState(1)
  // 分类不是「筛选」，是四种不同的注意力：有人回我、有人点我名、工作流要我动手、系统通知。
  const [category, setCategory] = useState<NotificationCategory | undefined>(undefined)
  const notifications = useNotifications(page, 50, category)
  const markAll = useMarkAllRead()
  const markOne = useMarkRead()
  const remove = useDeleteNotification()
  const navigate = useNavigate()

  useEffect(() => {
    if (open) setPage(1)
  }, [open])

  const pickCategory = (next: NotificationCategory | undefined) => {
    setCategory(next)
    setPage(1)
  }

  const onMarkAll = async () => {
    try {
      await markAll.mutateAsync()
      toast.success('通知已全部标为已读')
    } catch {
      toast.error('没能全部标为已读，可再试一次')
    }
  }

  const onMarkOne = async (id: number) => {
    try {
      await markOne.mutateAsync(id)
    } catch {
      toast.error('标记已读失败')
    }
  }

  const onDelete = async (id: number) => {
    try {
      await remove.mutateAsync(id)
      toast.success('通知已删除')
    } catch {
      toast.error('通知删除失败，可再试一次。')
    }
  }

  const openNotification = (
    id: number,
    isRead: boolean,
    destination: ReturnType<typeof notificationDestination>,
  ) => {
    if (!isRead) void onMarkOne(id)
    if (!destination) {
      onOpenChange(false)
      return
    }
    if (destination.to === '/me') {
      // 这类通知没有更具体的目标；关掉弹窗留在个人中心，不要假装跳转。
      onOpenChange(false)
      return
    }
    // 直接去目标页，不先关弹窗：关闭会清理 URL 参数，和这次跳转抢同一次导航。
    void navigate({
      to: destination.to,
      params: destination.params,
      search: destination.search,
    } as never)
  }

  const onListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const action = notificationListScrollAction(event.key)
    if (!action) return
    event.preventDefault()
    const el = event.currentTarget
    if (action.mode === 'top') {
      el.scrollTo({ top: 0 })
    } else if (action.mode === 'bottom') {
      el.scrollTo({ top: el.scrollHeight })
    } else {
      const amount =
        action.mode === 'page' ? el.clientHeight : NOTIFICATION_LINE_SCROLL_PX
      el.scrollBy({ top: action.direction * amount })
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex flex-col gap-0 overflow-hidden p-0 sm:inset-y-0 sm:right-0 sm:left-auto sm:top-0 sm:h-[100dvh] sm:max-h-none sm:w-full sm:max-w-[420px] sm:translate-x-0 sm:translate-y-0 sm:rounded-none sm:border-y-0 sm:border-r-0 sm:border-l sm:shadow-2xl"
      >
        <DialogHeader className="shrink-0 border-b px-5 py-4">
          <div className="flex flex-wrap items-start justify-between gap-3 pr-6">
            <div>
              <DialogTitle className="flex items-center gap-2 text-lg">
                <Bell className="h-4 w-4 text-primary" />
                通知
              </DialogTitle>
              <DialogDescription className="mt-1 text-xs">
                最近 50 条。点一条，直接去处理；Esc 可关。
              </DialogDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  onOpenChange(false)
                  void navigate({
                    to: '/me',
                    search: { tab: 'settings', section: 'notifications' },
                  })
                }}
              >
                通知偏好
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => void onMarkAll()}
                disabled={markAll.isPending || (notifications.data?.data.length ?? 0) === 0}
              >
                <CheckCheck className="h-3.5 w-3.5" />
                全部已读
              </Button>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {NOTIFICATION_TABS.map((tab) => {
              const active = (tab.value ?? undefined) === category
              return (
                <button
                  key={tab.label}
                  type="button"
                  aria-pressed={active}
                  onClick={() => pickCategory(tab.value ?? undefined)}
                  className={cn(
                    'rounded-full border px-2.5 py-1 text-[11px] transition-colors',
                    active
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border text-muted-foreground hover:border-primary/40 hover:text-foreground',
                  )}
                >
                  {tab.label}
                </button>
              )
            })}
          </div>
        </DialogHeader>

        <div
          className={NOTIFICATION_LIST_CLASS}
          role="region"
          aria-label="通知列表"
          tabIndex={-1}
          onKeyDown={onListKeyDown}
        >
          {notifications.isError ? (
            <ErrorState
              message="通知没加载出来"
              onRetry={() => void notifications.refetch()}
            />
          ) : null}
          {notifications.isLoading ? <Loading /> : null}
          {!notifications.isLoading && !notifications.isError && (notifications.data?.data.length ?? 0) === 0 ? (
            <div className="flex min-h-[160px] items-center justify-center py-14 text-center text-sm text-muted-foreground">
              {category === 'mention'
                ? '还没有人提到你。在帖子里写 @用户名，被点到的人就会在这里看到。'
                : '还没有通知。有人回应、提到你或关注的人发布内容时会出现在这里。'}
            </div>
          ) : null}
          {!notifications.isError ? (
          <ul className="divide-y">
            {notifications.data?.data.map((item) => {
              const destination = notificationDestination(item)
              return (
                <li key={item.id} className="group flex min-w-0 items-start gap-2">
                  <button
                    type="button"
                    onClick={() => openNotification(item.id, item.is_read, destination)}
                    className={cn(
                      'flex min-w-0 flex-1 items-start gap-3 py-4 text-left transition-colors hover:bg-primary/[0.03]',
                      !item.is_read && 'bg-primary/[0.025]',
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
                      <span data-i18n-skip className={cn('block break-words text-sm', !item.is_read && 'font-medium')}>
                        {item.title}
                      </span>
                      {item.body ? (
                        <span data-i18n-skip className="mt-1 block break-words text-xs leading-relaxed text-muted-foreground">
                          {item.body}
                        </span>
                      ) : null}
                      <span className="mt-1 flex items-center gap-2 text-[10px] text-muted-foreground">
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
                    className="mt-3 min-h-10 text-muted-foreground opacity-70 hover:text-destructive group-hover:opacity-100"
                    aria-label={`删除通知：${item.title}`}
                    onClick={() => void onDelete(item.id)}
                    disabled={remove.isPending}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </li>
              )
            })}
          </ul>
          ) : null}
          {!notifications.isError && notifications.data && notifications.data.meta.total_pages > 1 ? (
            <div className="border-t py-3">
              <Pagination
                page={notifications.data.meta.page}
                totalPages={notifications.data.meta.total_pages}
                onPageChange={setPage}
              />
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}
