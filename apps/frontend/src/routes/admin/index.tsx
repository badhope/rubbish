import { Suspense, lazy } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import {
  ArrowRight,
  ArrowUpRight,
  FileSignature,
  Gavel,
  MessageSquare,
  ShieldAlert,
  UserRoundCheck,
} from 'lucide-react'

import { requireChiefGuard } from '@/lib/route-guards'
import { useAuth } from '@/hooks/use-auth'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { usePendingClaimsCount } from '@/hooks/api/use-modules'
import type { AdminRoleApplications } from '@/lib/types'
import { useAdminCommentCounts } from '@/hooks/api/use-comments'
import { PageHeader } from '@/components/common/page-header'
import { AdminClientsOverview } from '@/components/admin/clients-overview'

const AdminAnalyticsPanel = lazy(() =>
  import('@/components/admin/analytics-panel').then((m) => ({ default: m.AdminAnalyticsPanel })),
)

export const Route = createFileRoute('/admin/')({
  beforeLoad: () => {
    requireChiefGuard()
  },
  component: AdminDashboard,
})

type QueueCountKey = 'claims' | 'comments' | 'reports' | 'roles' | 'moderation' | 'appeals'

const CONTENT_QUEUES: {
  title: string
  desc: string
  to: string
  search: Record<string, string>
  icon: typeof Gavel
  count: QueueCountKey
}[] = [
  {
    title: '主题核验',
    desc: '规则引擎拦下的帖子，等人工判断',
    to: '/studio/editorial',
    search: { tab: 'moderation', sub: 'queue' },
    icon: ShieldAlert,
    count: 'moderation',
  },
  {
    title: '举报处理',
    desc: '讨论、评论与发布举报',
    to: '/studio/editorial',
    search: { tab: 'moderation', sub: 'reports' },
    icon: ShieldAlert,
    count: 'reports',
  },
  {
    title: '评论处理',
    desc: '待看评论的通过与否',
    to: '/studio/editorial',
    search: { tab: 'moderation', sub: 'comments' },
    icon: MessageSquare,
    count: 'comments',
  },
  {
    title: '申诉复核',
    desc: '撤回作品、重新核对分数与分区',
    to: '/admin/content',
    search: { section: 'appeals' },
    icon: Gavel,
    count: 'appeals',
  },
]

const PEOPLE_QUEUES: {
  title: string
  desc: string
  to: string
  search: Record<string, string>
  icon: typeof Gavel
  count: QueueCountKey
}[] = [
  {
    title: '作者认领',
    desc: '存量作品等待作者认领',
    to: '/admin/people',
    search: { section: 'claims' },
    icon: FileSignature,
    count: 'claims',
  },
  {
    title: '角色申请',
    desc: '互评成员、资深互评成员',
    to: '/admin/people',
    search: { section: 'roles' },
    icon: UserRoundCheck,
    count: 'roles',
  },
]

function AdminDashboard() {
  const { user, isAuthenticated } = useAuth()
  const {
    data: claimsCount,
    isLoading: claimsLoading,
    isError: claimsError,
  } = usePendingClaimsCount(isAuthenticated)
  const pendingClaims = claimsCount?.count ?? 0
  const {
    data: commentCounts,
    isLoading: commentsLoading,
    isError: commentsError,
  } = useAdminCommentCounts(isAuthenticated)
  const pendingComments = commentCounts?.pending ?? 0
  const {
    data: roleApplications,
    isLoading: rolesLoading,
    isError: rolesError,
  } = useQuery<AdminRoleApplications>({
    queryKey: ['admin', 'role-applications', 'pending-count'],
    queryFn: async () =>
      (await api.get('/gamification/admin/applications', {
        params: { status: 'pending', page_size: 1 },
      })).data,
    enabled: isAuthenticated,
    staleTime: 60_000,
  })
  const pendingRoles = roleApplications?.meta.total ?? 0
  const {
    data: moderationStats,
    isLoading: moderationLoading,
    isError: moderationError,
  } = useQuery<{ manual_review: number }>({
    queryKey: ['admin', 'forum-moderation', 'pending-count'],
    queryFn: async () => (await api.get('/forum/moderation/stats')).data,
    enabled: isAuthenticated,
    staleTime: 60_000,
  })
  const pendingModeration = moderationStats?.manual_review ?? 0
  const {
    data: appealsPage,
    isLoading: appealsLoading,
    isError: appealsError,
  } = useQuery<{ meta: { total: number } }>({
    queryKey: ['admin', 'appeals', 'pending-count'],
    queryFn: async () =>
      (await api.get('/catalog/admin/appeals', {
        params: { status: 'pending', page: 1, page_size: 1 },
      })).data,
    enabled: isAuthenticated,
    staleTime: 60_000,
  })
  const pendingAppeals = appealsPage?.meta.total ?? 0
  const {
    data: openReports,
    isLoading: reportsLoading,
    isError: reportsError,
  } = useQuery({
    queryKey: ['admin', 'reports', 'open', 'count'],
    queryFn: async () =>
      (await api.get('/forum/reports', { params: { status_filter: 'open' } })).data as unknown[],
    enabled: isAuthenticated,
    staleTime: 60_000,
  })
  const pendingReports = openReports?.length ?? 0
  const counts: Record<QueueCountKey, number> = {
    claims: pendingClaims,
    comments: pendingComments,
    reports: pendingReports,
    roles: pendingRoles,
    moderation: pendingModeration,
    appeals: pendingAppeals,
  }
  type QueueStatus = 'ready' | 'loading' | 'error'
  const queueStatus: Record<QueueCountKey, QueueStatus> = {
    claims: claimsError ? 'error' : claimsLoading ? 'loading' : 'ready',
    comments: commentsError ? 'error' : commentsLoading ? 'loading' : 'ready',
    reports: reportsError ? 'error' : reportsLoading ? 'loading' : 'ready',
    roles: rolesError ? 'error' : rolesLoading ? 'loading' : 'ready',
    moderation: moderationError ? 'error' : moderationLoading ? 'loading' : 'ready',
    appeals: appealsError ? 'error' : appealsLoading ? 'loading' : 'ready',
  }
  const anyQueueError = Object.values(queueStatus).includes('error')
  const anyQueueLoading = Object.values(queueStatus).includes('loading')
  const pendingContent = pendingModeration + pendingReports + pendingComments + pendingAppeals
  const pendingPeople = pendingClaims + pendingRoles
  const pendingTotal = pendingContent + pendingPeople
  const totalDisplay = anyQueueError ? '—' : anyQueueLoading ? '…' : String(pendingTotal)
  const contentDisplay = anyQueueError ? '—' : anyQueueLoading ? '…' : String(pendingContent)
  const peopleDisplay = anyQueueError ? '—' : anyQueueLoading ? '…' : String(pendingPeople)

  const renderQueue = (item: (typeof CONTENT_QUEUES)[number]) => {
    const count = counts[item.count]
    const status = queueStatus[item.count]
    const showNumber = status === 'ready' && count > 0
    const text = status === 'loading' ? '…' : status === 'error' ? '!' : count > 0 ? count : '—'
    const aria =
      status === 'loading'
        ? '正在加载待办数'
        : status === 'error'
          ? '待办数加载失败'
          : count > 0
            ? `${count} 项待处理`
            : '无待办'
    return (
      <Link
        key={item.title}
        to={item.to}
        search={item.search}
        className="admin-queue-card"
        data-has-count={showNumber ? 'true' : 'false'}
      >
        <span className="admin-queue-icon">
          <item.icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="admin-queue-title">{item.title}</span>
          <span className="admin-queue-desc">{item.desc}</span>
        </span>
        <span
          className="admin-queue-count"
          aria-label={aria}
          title={status === 'error' ? '待办数加载失败' : undefined}
        >
          {text}
        </span>
      </Link>
    )
  }

  return (
    <div className="admin-overview">
      <PageHeader
        title="站点总览"
        description={`${user?.username ?? '站务'}，先看今天要处理的；各域入口就在顶部页签。`}
      />

      <section className="admin-command-board">
        <div className="admin-command-copy">
          <span className="admin-module-eyebrow">今日值班台</span>
          <h2>
            {anyQueueError
              ? '队列计数加载失败'
              : anyQueueLoading
                ? '正在汇总待办'
                : pendingTotal > 0
                  ? `${pendingTotal} 项待处理`
                  : '队列已清空'}
          </h2>
          <p>
            {anyQueueError
              ? '有队列计数没有取到，先别据此判断是否清空；可刷新页面重试。'
              : anyQueueLoading
                ? '正在读取各队列的待办数量…'
                : pendingTotal > 0
                  ? '内容处置与成员申请分开陈列；红点是现在需要动手的，其余可以直接进入各域巡检。'
                  : '当前没有积压申请或队列项，可以巡检站点内容、经验规则与系统健康。'}
          </p>
        </div>
        <div className="admin-command-stats">
          <div>
            <strong>{totalDisplay}</strong>
            <span>全部待办</span>
          </div>
          <div>
            <strong>{contentDisplay}</strong>
            <span>内容处置</span>
          </div>
          <div>
            <strong>{peopleDisplay}</strong>
            <span>成员申请</span>
          </div>
        </div>
      </section>

      <div className="admin-overview-grid">
        <section className="admin-panel admin-panel-queues">
          <header className="admin-panel-head">
            <div>
              <span className="admin-panel-kicker">内容治理</span>
              <h2>待处理队列</h2>
              <p>核验、举报、评论与申诉，按处置类型分卡。</p>
            </div>
            <Link to="/admin/content" className="admin-panel-link">
              进入内容域 <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </header>
          <div className="admin-queue-grid">
            {CONTENT_QUEUES.map(renderQueue)}
          </div>
        </section>

        <section className="admin-panel admin-panel-people">
          <header className="admin-panel-head">
            <div>
              <span className="admin-panel-kicker">成员与权限</span>
              <h2>申请与审批</h2>
              <p>认领与角色申请，确认后即进入对应账号。</p>
            </div>
            <Link to="/admin/people" className="admin-panel-link">
              进入成员域 <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </header>
          <div className="admin-queue-list">
            {PEOPLE_QUEUES.map(renderQueue)}
            <Link
              to="/studio/editorial"
              search={{ tab: 'ops' }}
              className="admin-queue-card admin-queue-card-quiet"
            >
              <span className="admin-queue-icon">
                <ShieldAlert className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="admin-queue-title">社区运营</span>
                <span className="admin-queue-desc">处罚、申诉待办、学术核查与客户端发版</span>
              </span>
              <ArrowUpRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            </Link>
          </div>
        </section>

      </div>

      <div className="mt-8 space-y-6 border-t pt-6">
        <Suspense
          fallback={
            <div
              className="h-[420px] animate-pulse rounded-lg border bg-muted/20"
              aria-label="正在加载站点数据"
            />
          }
        >
          <AdminAnalyticsPanel />
        </Suspense>
        <AdminClientsOverview />
      </div>
    </div>
  )
}
