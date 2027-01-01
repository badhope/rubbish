import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import {
  ArrowRight,
  Bell,
  ClipboardCheck,
  FileText,
  MessageSquare,
  PenLine,
  ShieldCheck,
} from 'lucide-react'
import { useAuth } from '@/hooks/use-auth'
import { getAuthState } from '@/lib/auth'
import { EDITOR_ROLES, REVIEWER_ROLES } from '@/lib/editor-roles'
import { cn, formatDateTime } from '@/lib/utils'
import {
  useAuthorWorkbench,
  useEditorWorkbench,
  useMeProfile,
  useNotifications,
  useReviewerWorkbench,
  useUnreadCount,
} from '@/hooks/api/use-modules'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { InlineLoading } from '@/components/common/state'
import { CountUp } from '@/components/motion/count-up'
import { Reveal } from '@/components/motion/reveal'
import { shortDateTime } from '@/components/me/format'
import { WorkflowVisual } from '@/components/studio/workflow-visual'

export const Route = createFileRoute('/studio/')({
  beforeLoad: () => {
    if (!getAuthState().isAuthenticated) {
      throw redirect({ to: '/login', search: { redirect: '/studio' } })
    }
  },
  component: WorkbenchPage,
})

/** 工作台只暴露账号真实拥有的队列；普通作者只看自己的稿件与作品。 */
export function workbenchCapabilities(roles: string[], isAdmin: boolean) {
  return {
    canReview: isAdmin || roles.some((role) => REVIEWER_ROLES.includes(role)),
    canEdit: isAdmin || roles.some((role) => EDITOR_ROLES.includes(role)),
  }
}

function WorkbenchPage() {
  const { isAdmin, user } = useAuth()
  const roles = user?.roles ?? []
  const { canReview, canEdit } = workbenchCapabilities(roles, isAdmin)

  const reviewerQ = useReviewerWorkbench({ enabled: canReview })
  const editorQ = useEditorWorkbench({ enabled: canEdit })
  const authorQ = useAuthorWorkbench()
  const profileQ = useMeProfile()
  const unreadQ = useUnreadCount()
  const recentMessagesQ = useNotifications(1, 3, undefined, true)
  const { data: profile } = profileQ

  const workStats = profile?.work_stats
  const totalAssign = editorQ.data?.columns.to_assign.count
  const totalDecide = editorQ.data?.columns.to_decide.count
  const editorQueueTotal =
    typeof totalAssign === 'number' || typeof totalDecide === 'number'
      ? (totalAssign ?? 0) + (totalDecide ?? 0)
      : undefined

  const editorialIndex = canReview ? 1 : 0
  const worksIndex = editorialIndex + (canEdit ? 1 : 0)
  const revisionIndex = worksIndex + 1

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6">
      {/* 概览只回答三件事：有什么要动、写到哪了、下一步去哪。队列明细留在各自的页签里。 */}
      <div className="workbench-cards grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {canReview ? (
          <WorkbenchCard
            index={0}
            to="/studio/review"
            search={{ tab: 'assignments' }}
            icon={ClipboardCheck}
            label="待我互评"
            loading={reviewerQ.isLoading}
            value={reviewerQ.data?.pending.count}
            hint="邀请与在手互评"
            accent="bg-sky-500/10 text-sky-700 dark:text-sky-300"
          />
        ) : null}
        {canEdit ? (
          <WorkbenchCard
            index={editorialIndex}
            to="/studio/editorial"
            search={{ stage: 'pipeline' }}
            icon={ShieldCheck}
            label="编辑工作台"
            loading={editorQ.isLoading}
            value={editorQueueTotal}
            hint="待配审与待复核"
            accent="bg-amber-500/10 text-amber-700 dark:text-amber-300"
          />
        ) : null}
        <WorkbenchCard
          index={worksIndex}
          to="/studio/works"
          icon={FileText}
          label="我的稿件"
          loading={profileQ.isLoading}
          value={workStats?.total}
          hint="草稿、投稿、修回与已公开"
          accent="bg-primary/10 text-primary"
        />
        <WorkbenchCard
          index={revisionIndex}
          to="/studio/works"
          search={{ status: 'needs_revision' }}
          icon={PenLine}
          label="待我修改"
          loading={authorQ.isLoading}
          value={authorQ.data?.needs_action_count}
          hint="大改、小改与退回修改"
          accent="bg-orange-500/10 text-orange-700 dark:text-orange-400"
        />
      </div>

      <WorkflowVisual
        stats={workStats}
        loading={profileQ.isLoading}
        className="mt-4"
      />

      {isAdmin && (
        <nav aria-label="质疑交锋审核" className="mt-4 flex flex-wrap gap-x-6 text-sm">
          <Link to="/inquiry" search={{ view: 'queue' }} className="inline-flex min-h-11 items-center gap-2 font-medium hover:underline">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />待审核的质疑
          </Link>
          <Link to="/inquiry" search={{ view: 'queue', panel: 'entries' }} className="inline-flex min-h-11 items-center gap-1 hover:underline">
            复核回应与举报<ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </nav>
      )}

      <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
      <section className="rounded-lg border bg-card p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">我的待办</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              只列需要你动手的稿件和读者留言，不重复编辑队列。
            </p>
          </div>
          {authorQ.isLoading ? (
            <span className="skeleton-shimmer mt-0.5 block h-5 w-9 shrink-0 rounded-full" aria-hidden="true" />
          ) : (
            <Badge variant="secondary" className="shrink-0 tabular-nums">
              {(authorQ.data?.needs_action_count ?? 0) +
                (authorQ.data?.unanswered_comment_count ?? 0)}
            </Badge>
          )}
        </div>
        <div className="mt-3 divide-y border-t">
          {authorQ.isLoading ? (
            <div className="py-4">
              <InlineLoading label="正在整理你的待办…" />
            </div>
          ) : authorQ.isError && !authorQ.data ? (
            <p className="py-4 text-sm">
              待办暂时无法加载。{' '}
              <Button variant="outline" size="sm" onClick={() => void authorQ.refetch()}>
                重试
              </Button>
            </p>
          ) : (authorQ.data?.needs_action_count ?? 0) +
              (authorQ.data?.unanswered_comment_count ?? 0) ===
            0 ? (
            <p className="py-4 text-sm text-muted-foreground">
              目前没有需要你处理的稿件或留言。
            </p>
          ) : (
            <>
              {authorQ.data?.needs_action.map((item) => (
                <Link
                  key={`submission-${item.submission_id}`}
                  to="/studio/works"
                  search={{ submission: item.submission_id }}
                  className="flex items-center gap-3 py-3 transition-colors hover:bg-muted/35"
                >
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-1 text-sm font-medium">{item.title}</span>
                    <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                      {item.action_label}
                      {item.due_at ? ` · 截止 ${formatDateTime(item.due_at)}` : ''}
                    </span>
                  </span>
                  {item.overdue ? (
                    <Badge
                      variant="outline"
                      className="shrink-0 border-destructive/40 text-[12px] text-destructive"
                    >
                      逾期
                    </Badge>
                  ) : (
                    <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground/50" />
                  )}
                </Link>
              ))}
              {authorQ.data?.unanswered_comments.map((item) => (
                <Link
                  key={`comment-${item.comment_id}`}
                  to="/catalog/$resourceId"
                  params={{ resourceId: String(item.resource_id) }}
                  hash="comments"
                  className="flex items-start gap-3 py-3 transition-colors hover:bg-muted/35"
                >
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-1 text-sm font-medium">
                      {item.resource_title}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {commentKindLabel(item.kind)} · {formatDateTime(item.created_at)}
                    </span>
                    <span className="mt-1 line-clamp-2 block text-xs text-muted-foreground">
                      {item.body_excerpt}
                    </span>
                  </span>
                  <MessageSquare className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground/50" />
                </Link>
              ))}
            </>
          )}
        </div>
      </section>

      <section className="rounded-lg border bg-card p-4" aria-labelledby="workbench-messages-title">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="workbench-messages-title" className="flex items-center gap-1.5 text-sm font-semibold">
              <Bell className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              最近消息
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              还没看的通知先放在这里，处理完再去消息中心翻旧账。
            </p>
          </div>
          {unreadQ.data?.unread ? (
            <Badge variant="secondary" className="shrink-0 tabular-nums">
              {unreadQ.data.unread > 99 ? '99+' : unreadQ.data.unread}
            </Badge>
          ) : null}
        </div>
        <div className="mt-3 divide-y border-t">
          {recentMessagesQ.isLoading ? (
            <div className="py-4">
              <InlineLoading label="正在查看消息…" />
            </div>
          ) : recentMessagesQ.isError && !recentMessagesQ.data ? (
            <p className="py-4 text-sm text-muted-foreground">
              消息暂时无法加载。
              <button
                type="button"
                className="ml-2 underline underline-offset-2"
                onClick={() => void recentMessagesQ.refetch()}
              >
                重试
              </button>
            </p>
          ) : (recentMessagesQ.data?.data.length ?? 0) === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">没有未读消息，暂时不用处理。</p>
          ) : (
            recentMessagesQ.data?.data.map((item) => (
              <Link
                key={item.id}
                to="/messages"
                className="block py-3 transition-colors hover:bg-muted/35"
              >
                <span className="line-clamp-1 text-sm font-medium">{item.title}</span>
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                  {shortDateTime(item.created_at)}
                  {item.body ? ` · ${item.body}` : ''}
                </span>
              </Link>
            ))
          )}
        </div>
        <div className="mt-2 flex items-center justify-between border-t pt-3 text-xs">
          <Link to="/messages" className="inline-flex items-center gap-1 font-medium hover:underline">
            打开消息中心
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
          <Link to="/me" search={{ tab: 'settings', section: 'notifications' }} className="text-muted-foreground hover:underline">
            通知偏好
          </Link>
        </div>
      </section>
      </div>
    </div>
  )
}

function commentKindLabel(kind: string) {
  switch (kind) {
    case 'question':
      return '提问'
    case 'supplement':
      return '补充'
    case 'challenge':
      return '反对'
    default:
      return '留言'
  }
}

function WorkbenchCard({
  index,
  to,
  search,
  icon: Icon,
  label,
  value,
  loading = false,
  hint,
  accent,
}: {
  index: number
  to: '/studio/review' | '/studio/editorial' | '/studio/works'
  search?: {
    tab?: 'assignments'
    stage?: 'pipeline' | 'triage'
    status?: 'needs_revision'
  }
  icon: typeof FileText
  label: string
  value?: number
  loading?: boolean
  hint: string
  accent: string
}) {
  return (
    <Reveal asChild index={index}>
      <Link
        to={to}
        search={search as never}
        aria-busy={loading}
        className="motion-card group flex min-h-[132px] flex-col justify-between rounded-lg border bg-card p-4 hover:border-primary/40 hover:shadow-sm"
      >
        <div className="flex items-start justify-between gap-3">
          <span className="text-xs font-medium text-muted-foreground">{label}</span>
          <span className={cn('flex h-8 w-8 items-center justify-center rounded-full', accent)}>
            <Icon className="h-4 w-4" />
          </span>
        </div>
        <div className="mt-3">
          {loading ? (
            <span className="skeleton-shimmer block h-8 w-12 rounded-md" aria-hidden="true" />
          ) : typeof value === 'number' ? (
            <p className="text-3xl leading-none tabular-nums">
              <CountUp value={value} />
            </p>
          ) : (
            <p className="text-3xl leading-none tabular-nums">—</p>
          )}
          <div className="mt-2 flex items-end justify-between gap-2">
            <p className="text-xs leading-5 text-muted-foreground">{hint}</p>
            <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
          </div>
        </div>
      </Link>
    </Reveal>
  )
}
