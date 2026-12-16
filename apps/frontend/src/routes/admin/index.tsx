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
  Plug,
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
  {
    title: '社区治理总览',
    desc: '处罚、申诉待办、学术核查与猜想接龙',
    to: '/admin/community-ops',
    icon: ShieldAlert,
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
  const { data: clients } = useQuery<{
    tokens: { total: number; active: number; used: number; owners: number; requests_total: number; revoked: number; expired: number }
    mcp: { tools: number; prompts: number; resources: number; groups: { key: string; label: string; count: number }[] }
    top_tokens: { id: number; name: string; owner: string; request_count: number; status: string }[]
    clients: { key: string; name: string; status: string; note: string }[]
  }>({
    queryKey: ['admin', 'clients-overview'],
    queryFn: async () => (await api.get('/admin/clients/overview')).data,
    enabled: isAuthenticated,
    staleTime: 60_000,
  })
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


      <section className="order-3">
        <div className="mb-3">
          <h2 className="mt-1 text-xl tracking-tight">客户端与接入</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            MCP、CLI、Windows 桌面版、Android 客户端共用同一套账号与令牌体系。
          </p>
        </div>
        <div className="rounded-xl border border-border/70 p-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <div className="text-[11px] text-muted-foreground">工具</div>
              <div className="mt-0.5 font-mono text-lg tabular-nums">{clients?.mcp.tools ?? '—'}</div>
            </div>
            <div>
              <div className="text-[11px] text-muted-foreground">提示词 / 资源</div>
              <div className="mt-0.5 font-mono text-lg tabular-nums">
                {clients ? `${clients.mcp.prompts} / ${clients.mcp.resources}` : '—'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-muted-foreground">有效令牌 / 总数</div>
              <div className="mt-0.5 font-mono text-lg tabular-nums">
                {clients ? `${clients.tokens.active} / ${clients.tokens.total}` : '—'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-muted-foreground">累计调用</div>
              <div className="mt-0.5 font-mono text-lg tabular-nums">{clients?.tokens.requests_total ?? '—'}</div>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-1.5">
            {(clients?.mcp.groups ?? []).map((g) => (
              <span key={g.key} className="rounded-full border border-border px-2.5 py-0.5 text-[11px] text-muted-foreground">
                {g.label} {g.count}
              </span>
            ))}
          </div>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {(clients?.clients ?? []).map((c) => (
              <div key={c.key} className="flex items-start gap-2 rounded-lg bg-muted/40 px-3 py-2">
                <Plug className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-medium">
                    {c.name}
                    <Badge variant="secondary" className="text-[10px]">在线</Badge>
                  </div>
                  <div className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">{c.note}</div>
                </div>
              </div>
            ))}
          </div>
          {(clients?.top_tokens ?? []).length > 0 ? (
            <div className="mt-4 border-t pt-3">
              <div className="mb-2 text-[11px] text-muted-foreground">调用最多的令牌</div>
              <div className="flex flex-wrap gap-2">
                {clients!.top_tokens.map((t) => (
                  <span key={t.id} className="rounded-full border border-border px-2.5 py-0.5 text-[11px]">
                    {t.owner} · {t.name} · {t.request_count} 次
                  </span>
                ))}
              </div>
            </div>
          ) : null}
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
