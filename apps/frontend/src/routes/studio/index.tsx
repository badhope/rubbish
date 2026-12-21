import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  ClipboardCheck,
  FileText,
  Gavel,
  LayoutDashboard,
  MessageSquare,
  PenLine,
  Settings,
} from 'lucide-react'
import { useAuth } from '@/hooks/use-auth'
import { getAuthState } from '@/lib/auth'
import { EDITOR_ROLES, REVIEWER_ROLES } from '@/lib/editor-roles'
import { cn, formatDateTime } from '@/lib/utils'
import {
  useAuthorWorkbench,
  useEditorWorkbench,
  useMeProfile,
  useReviewerWorkbench,
} from '@/hooks/api/use-modules'
import { PageHeader } from '@/components/common/page-header'
import { CreatorCenter } from '@/components/me/creator-center'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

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

  const reviewerQ = useReviewerWorkbench({ enabled: canReview, pendingPreview: 4 })
  const editorQ = useEditorWorkbench({ enabled: canEdit })
  const authorQ = useAuthorWorkbench()
  const { data: profile } = useMeProfile()

  const workStats = profile?.work_stats
  const reviewPending = reviewerQ.data?.pending.items ?? []
  const toAssign = editorQ.data?.columns.to_assign.items ?? []
  const toDecide = editorQ.data?.columns.to_decide.items ?? []

  const totalAssign = editorQ.data?.columns.to_assign.count
  const totalDecide = editorQ.data?.columns.to_decide.count

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
      {/* Strata · web: the board already says what this desk is. A reviewer or an editor sees what is
          waiting for them first; the creator figures follow. A writer still sees them first. */}
      <PageHeader
        title="概览"
        actions={
          <Button size="sm" asChild>
            <Link to="/write">
              <PenLine className="mr-1 h-4 w-4" />
              写一篇
            </Link>
          </Button>
        }
      />

      {!(canReview || canEdit) && <CreatorCenter />}

      <div className="workbench-cards mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {canReview ? (
          <WorkbenchCard
            to="/studio/review"
            search={{ tab: 'assignments' }}
            icon={ClipboardCheck}
            label="待我互评"
            value={reviewerQ.data?.pending.count}
            hint="邀请与在手互评"
            accent="bg-sky-500/10 text-sky-700 dark:text-sky-300 "
          />
        ) : null}
        {canEdit ? (
          <WorkbenchCard
            to="/studio/editorial"
            search={{ stage: 'pipeline' }}
            icon={ClipboardCheck}
            label="待配审"
            value={totalAssign}
            hint="已过初审，等分配互评"
            accent="bg-amber-500/10 text-amber-700 dark:text-amber-300 "
          />
        ) : null}
        {canEdit ? (
          <WorkbenchCard
            to="/studio/editorial"
            search={{ stage: 'pipeline' }}
            icon={Gavel}
            label="待复核"
            value={totalDecide}
            hint="互评意见已齐，等决定"
            accent="bg-rose-500/10 text-rose-700 dark:text-rose-300 "
          />
        ) : null}
        <WorkbenchCard
          to="/studio/works"
          icon={FileText}
          label="我的稿件"
          value={workStats?.total}
          hint="草稿、投稿、修回与已公开"
          accent="bg-primary/10 text-primary"
        />
        <WorkbenchCard
          to="/studio/works"
          search={{ status: 'needs_revision' }}
          icon={PenLine}
          label="待我修改"
          value={authorQ.data?.needs_action_count}
          hint="大改、小改与退回修改"
          accent="bg-orange-500/10 text-orange-700 dark:text-orange-400"
        />
        <WorkbenchCard
          to="/me"
          search={{ tab: 'creator' }}
          icon={BookOpen}
          label="已公开作品"
          value={workStats?.published}
          hint="进入创作数据与作品表现"
          accent="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 "
        />
      </div>

      <div className="mt-8 grid gap-5 lg:grid-cols-2">
        {canReview ? (
          <WorkbenchPanel
            title="待我互评"
            pending={reviewerQ.isPending}
            failed={reviewerQ.isError}
            retry={reviewerQ.refetch}
            count={reviewerQ.data?.pending.count}
            to="/studio/review"
            search={{ tab: 'assignments' }}
            empty="目前没有待处理的互评。"
          >
            {reviewPending.slice(0, 4).map((item) => (
              <WorkbenchRow
                key={item.assignment_id}
                to="/studio/review"
                search={{ tab: 'assignments', assignment: item.assignment_id }}
                title={item.title ?? `稿件 #${item.submission_id}`}
                meta={
                  item.status === 'pending'
                    ? '互评邀请'
                    : item.due_label
                      ? `截止 ${item.due_label}`
                      : '已接受，等待提交意见'
                }
                overdue={item.is_overdue}
              />
            ))}
          </WorkbenchPanel>
        ) : null}

        {canEdit ? (
          <WorkbenchPanel
            title="等待配审"
            count={totalAssign}
            to="/studio/editorial"
            search={{ stage: 'pipeline' }}
            empty="待配审队列是空的。"
            pending={editorQ.isPending}
            failed={editorQ.isError}
            retry={editorQ.refetch}
          >
            {toAssign.slice(0, 4).map((item) => (
              <WorkbenchRow
                key={item.submission_id}
                to="/studio/editorial"
                search={{ submission: item.submission_id }}
                title={item.title ?? `稿件 #${item.submission_id}`}
                meta={[item.discipline, item.status].filter(Boolean).join(' · ')}
                overdue={item.is_overdue}
              />
            ))}
          </WorkbenchPanel>
        ) : null}

        {canEdit ? (
          <WorkbenchPanel
            title="等待复核"
            count={totalDecide}
            to="/studio/editorial"
            search={{ stage: 'pipeline' }}
            empty="待复核队列是空的。"
            pending={editorQ.isPending}
            failed={editorQ.isError}
            retry={editorQ.refetch}
          >
            {toDecide.slice(0, 4).map((item) => (
              <WorkbenchRow
                key={item.submission_id}
                to="/studio/editorial"
                search={{ submission: item.submission_id }}
                title={item.title ?? `稿件 #${item.submission_id}`}
                meta={[item.discipline, item.status].filter(Boolean).join(' · ')}
                overdue={item.is_overdue}
              />
            ))}
          </WorkbenchPanel>
        ) : null}

        <section className="rounded-lg border bg-card p-4 lg:col-span-2">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">我的待办</h2>
              <p className="mt-1 text-[11px] text-muted-foreground">
                只列需要你动手的稿件和读者留言，不重复编辑队列。
              </p>
            </div>
            <Badge variant="secondary" className="shrink-0 tabular-nums">
              {!authorQ.data
                ? '—'
                : (authorQ.data?.needs_action_count ?? 0) +
                  (authorQ.data?.unanswered_comment_count ?? 0)}
            </Badge>
          </div>
          <div className="mt-3 divide-y border-t">
            {authorQ.isLoading ? (
              <p className="py-4 text-sm text-muted-foreground">正在整理你的待办…</p>
            ) : authorQ.isError && !authorQ.data ? (
              <p className="py-4 text-sm">待办暂时无法加载。 <Button variant="outline" size="sm" onClick={() => void authorQ.refetch()}>重试</Button></p>
            ) : (authorQ.data?.needs_action_count ?? 0) +
                (authorQ.data?.unanswered_comment_count ?? 0) === 0 ? (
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
                      <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                        {item.action_label}
                        {item.due_at ? ` · 截止 ${formatDateTime(item.due_at)}` : ''}
                      </span>
                    </span>
                    {item.overdue ? (
                      <Badge
                        variant="outline"
                        className="shrink-0 border-destructive/40 text-[10px] text-destructive"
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
                      <span className="mt-0.5 block text-[11px] text-muted-foreground">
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

        <section className="rounded-lg border bg-card p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="mt-1 text-xl tracking-tight">下一步</h2>
            </div>
            <LayoutDashboard className="h-5 w-5 text-muted-foreground" />
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <QuickLink to="/studio/review" icon={ClipboardCheck} label="互评与审阅" />
            <QuickLink to="/studio/works" icon={FileText} label="我的创作" />
            <QuickLink to="/issues" search={{ tab: 'reader' }} icon={BookOpen} label="读者书单" />
            <QuickLink to="/me" search={{ tab: 'settings' }} icon={Settings} label="设置" />
          </div>
          {workStats ? (
            <div className="mt-4 flex flex-wrap gap-2 border-t pt-3 text-[11px] text-muted-foreground">
              <span>草稿 {workStats.draft}</span>
              <span>·</span>
              <span>待修回 {workStats.revision}</span>
              <span>·</span>
              <span>投稿记录 {workStats.total - workStats.draft}</span>
            </div>
          ) : null}
        </section>
      </div>
      {(canReview || canEdit) && <div className="mt-8"><CreatorCenter /></div>}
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
  to,
  search,
  icon: Icon,
  label,
  value,
  hint,
  accent,
}: {
  to: '/studio/review' | '/studio/editorial' | '/studio/works' | '/me'
  search?: {
    tab?: 'assignments' | 'creator'
    stage?: 'pipeline' | 'triage'
    submission?: number
    status?: 'needs_revision'
  }
  icon: typeof FileText
  label: string
  value?: number
  hint: string
  accent: string
}) {
  return (
    <Link
      to={to}
      search={search}
      className="group flex min-h-[132px] flex-col justify-between rounded-lg border bg-card p-4 transition-colors hover:border-primary/40"
    >
      <div className="flex items-start justify-between gap-3">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        <span className={cn('flex h-8 w-8 items-center justify-center rounded-full', accent)}>
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <div className="mt-3">
        <p className="text-3xl leading-none tabular-nums">
          {value ?? '—'}
        </p>
        <div className="mt-2 flex items-end justify-between gap-2">
          <p className="text-[11px] leading-5 text-muted-foreground">{hint}</p>
          <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
        </div>
      </div>
    </Link>
  )
}

function WorkbenchPanel({
  title,
  count,
  to,
  search,
  empty,
  pending,
  failed,
  retry,
  children,
}: {
  title: string
  count?: number
  to: '/studio/review' | '/studio/editorial'
  search: { tab?: 'assignments'; stage?: 'pipeline' | 'triage' }
  empty: string
  pending: boolean
  failed: boolean
  retry: () => void
  children: React.ReactNode
}) {
  const hasChildren = Array.isArray(children) ? children.length > 0 : Boolean(children)
  return (
    <div className="relative">
    <details open className="group rounded-lg border bg-card">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3.5 [&::-webkit-details-marker]:hidden">
        <h2 className="text-sm font-semibold">{title}</h2>
        {typeof count === 'number' ? (
          <Badge variant="secondary" className="tabular-nums">{count}</Badge>
        ) : null}
        <ChevronDown className="ml-auto h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t">
        {hasChildren ? (
          <div className="divide-y">{children}</div>
        ) : pending ? (
          <p className="px-4 py-5 text-sm text-muted-foreground" role="status">正在加载…</p>
        ) : failed ? (
          <p className="px-4 py-5 text-sm">队列暂时无法加载。 <Button variant="outline" size="sm" onClick={() => retry()}>重试</Button></p>
        ) : (
          <p className="px-4 py-5 text-sm text-muted-foreground">{empty}</p>
        )}
      </div>
    </details>
    {/* Beside the summary, not inside it: a link in a summary cannot be reached reliably by keyboard or screen reader. */}
    <Link
      to={to}
      search={search}
      className="absolute right-11 top-2.5 inline-flex min-h-8 items-center gap-1 px-1 text-xs text-muted-foreground hover:text-primary"
    >
      全部
      <ArrowRight className="h-3.5 w-3.5" />
    </Link>
    </div>
  )
}

function WorkbenchRow({
  to,
  search,
  title,
  meta,
  overdue,
}: {
  to: '/studio/review' | '/studio/editorial'
  search: { tab?: 'assignments'; assignment?: number; submission?: number }
  title: string
  meta: string
  overdue?: boolean
}) {
  return (
    <Link
      to={to}
      search={search}
      className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/35"
    >
      <span className="min-w-0 flex-1">
        <span className="line-clamp-1 text-sm font-medium">{title}</span>
        <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">{meta}</span>
      </span>
      {overdue ? (
        <Badge variant="outline" className="shrink-0 border-destructive/40 text-[10px] text-destructive">
          逾期
        </Badge>
      ) : null}
      <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground/50" />
    </Link>
  )
}

function QuickLink({
  to,
  search,
  icon: Icon,
  label,
}: {
  to: '/write' | '/studio/works' | '/studio/review' | '/issues' | '/me'
  search?: { tab?: 'settings' | 'reader' }
  icon: typeof PenLine
  label: string
}) {
  return (
    <Link
      to={to}
      search={search}
      className="flex items-center gap-2 rounded-lg border bg-background px-3 py-2.5 text-xs transition-colors hover:border-primary/40 hover:text-primary"
    >
      <Icon className="h-3.5 w-3.5" />
      {label}
    </Link>
  )
}
