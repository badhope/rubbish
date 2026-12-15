import { createFileRoute, Link } from '@tanstack/react-router'
import {
  Activity,
  ArrowRight,
  Coins,
  FileSignature,
  Gavel,
  Layers,
  MessageSquare,
  ShieldAlert,
  UserRoundCheck,
  Users,
} from 'lucide-react'

import { requireChiefGuard } from '@/lib/route-guards'
import { useAuth } from '@/hooks/use-auth'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { usePendingClaimsCount } from '@/hooks/api/use-modules'
import type { AdminRoleApplications } from '@/lib/types'
import { useAdminCommentCounts } from '@/hooks/api/use-comments'
import { PageHeader } from '@/components/common/page-header'
import { Badge } from '@/components/ui/badge'

export const Route = createFileRoute('/admin/')({
  beforeLoad: () => {
    requireChiefGuard()
  },
  component: AdminDashboard,
})

// 总览只回答两件事：社区现在有什么要处理、管理域分别在哪。
// 站点分析、服务器指标统一收在“系统 → 运行与数据”，这里不再重复一份。
const PENDING_QUEUE: {
  title: string
  desc: string
  to: string
  search?: Record<string, string>
  icon: typeof Gavel
  count?: 'claims' | 'comments' | 'reports' | 'roles' | 'moderation' | 'appeals'
}[] = [
  {
    title: '认领处理',
    desc: '作者认领存量作品',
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
  {
    title: '评论处理',
    desc: '待看、通过、不通过',
    to: '/admin/content',
    search: { section: 'comments' },
    icon: MessageSquare,
    count: 'comments',
  },
  {
    title: '举报处理',
    desc: '讨论、评论与发布举报',
    to: '/admin/content',
    search: { section: 'reports' },
    icon: ShieldAlert,
    count: 'reports',
  },
  {
    title: '主题核验',
    desc: '规则引擎拦下的帖子，等人工判断',
    to: '/admin/content',
    search: { section: 'moderation' },
    icon: ShieldAlert,
    count: 'moderation',
  },
  {
    title: '申诉',
    desc: '撤回作品、重新核对分数与分区',
    to: '/admin/content',
    search: { section: 'appeals' },
    icon: Gavel,
    count: 'appeals',
  },
]

const DOMAINS: {
  title: string
  desc: string
  to: string
  icon: typeof Gavel
}[] = [
  {
    title: '内容与讨论',
    desc: '公告、分区、评论处理、举报',
    to: '/admin/content',
    icon: Layers,
  },
  {
    title: '成员与权限',
    desc: '成员、角色、认领与封禁',
    to: '/admin/people',
    icon: Users,
  },
  {
    title: '经验规则',
    desc: '发放口径、每个动作的经验',
    to: '/admin/economy',
    icon: Coins,
  },
  {
    title: '系统与安全',
    desc: '运行数据、服务器健康、审计、周期报告',
    to: '/admin/system',
    icon: Activity,
  },
]

function AdminDashboard() {
  const { user, isAuthenticated } = useAuth()
  const { data: claimsCount } = usePendingClaimsCount(isAuthenticated)
  const pendingClaims = claimsCount?.count ?? 0
  const { data: commentCounts } = useAdminCommentCounts(isAuthenticated)
  const pendingComments = commentCounts?.pending ?? 0
  const { data: roleApplications } = useQuery<AdminRoleApplications>({
    queryKey: ['admin', 'role-applications', 'pending-count'],
    queryFn: async () =>
      (await api.get('/gamification/admin/applications', {
        params: { status: 'pending', page_size: 1 },
      })).data,
    enabled: isAuthenticated,
    staleTime: 60_000,
  })
  const pendingRoles = roleApplications?.meta.total ?? 0
  const { data: moderationStats } = useQuery<{ manual_review: number }>({
    queryKey: ['admin', 'forum-moderation', 'pending-count'],
    queryFn: async () => (await api.get('/forum/moderation/stats')).data,
    enabled: isAuthenticated,
    staleTime: 60_000,
  })
  const pendingModeration = moderationStats?.manual_review ?? 0
  const { data: appealsPage } = useQuery<{ meta: { total: number } }>({
    queryKey: ['admin', 'appeals', 'pending-count'],
    queryFn: async () =>
      (await api.get('/catalog/admin/appeals', {
        params: { status: 'pending', page: 1, page_size: 1 },
      })).data,
    enabled: isAuthenticated,
    staleTime: 60_000,
  })
  const pendingAppeals = appealsPage?.meta.total ?? 0
  const { data: openReports } = useQuery({
    queryKey: ['admin', 'reports', 'open', 'count'],
    queryFn: async () =>
      (await api.get('/forum/reports', { params: { status_filter: 'open' } })).data as unknown[],
    enabled: isAuthenticated,
    staleTime: 60_000,
  })
  const pendingReports = openReports?.length ?? 0
  const pendingTotal =
    pendingClaims + pendingComments + pendingReports + pendingRoles + pendingModeration + pendingAppeals

  return (
    <div className="flex w-full max-w-6xl flex-col gap-8">
      <PageHeader
        title="站点总览"
        description={`${user?.username ?? '站务'}，先看要处理的，再进各域。`}
      />

      <section className="order-1">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h2 className="mt-1 text-xl tracking-tight">待处理</h2>
          </div>
          <span className="font-mono text-xs text-muted-foreground">
            {pendingTotal > 0 ? `共 ${pendingTotal} 项待处理` : '暂无待处理'}
          </span>
        </div>
        <div className="divide-y border-y">
          {PENDING_QUEUE.map((item) => {
            const count =
              item.count === 'claims'
                ? pendingClaims
                : item.count === 'comments'
                  ? pendingComments
                  : item.count === 'reports'
                    ? pendingReports
                    : item.count === 'roles'
                      ? pendingRoles
                      : null
            return (
              <Link
                key={item.title}
                to={item.to}
                search={item.search}
                className="group flex items-center gap-3 py-3.5 transition-colors hover:bg-primary/[0.03]"
              >
                <item.icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{item.title}</span>
                  <span className="mt-0.5 block text-[11px] text-muted-foreground">
                    {item.desc}
                  </span>
                </span>
                {count !== null && count > 0 ? (
                  <Badge variant="destructive">{count}</Badge>
                ) : null}
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </Link>
            )
          })}
        </div>
      </section>

      <section className="order-2">
        <div className="mb-3">
          <h2 className="mt-1 text-xl tracking-tight">四个管理域</h2>
        </div>
        <div className="divide-y border-y">
          {DOMAINS.map((item) => (
            <Link
              key={item.title}
              to={item.to}
              className="group flex items-center gap-3 py-4 transition-colors hover:bg-primary/[0.03]"
            >
              <item.icon className="h-4 w-4 shrink-0 text-primary" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{item.title}</span>
                <span className="mt-0.5 block text-[11px] text-muted-foreground">
                  {item.desc}
                </span>
              </span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
            </Link>
          ))}
        </div>
      </section>
    </div>
  )
}
