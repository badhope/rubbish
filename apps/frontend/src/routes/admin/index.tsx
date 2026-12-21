import { createFileRoute, Link } from '@tanstack/react-router'
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Coins,
  FileSignature,
  Gavel,
  Layers,
  MessageSquare,
  Plug,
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
import { DomainCompass } from '@/components/admin/domain-compass'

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
    to: '/admin/content',
    search: { section: 'moderation' },
    icon: ShieldAlert,
    count: 'moderation',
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
    title: '评论处理',
    desc: '待看评论的通过与否',
    to: '/admin/content',
    search: { section: 'comments' },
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

const DOMAINS: {
  key: string
  short: string
  title: string
  desc: string
  modules: string[]
  to: string
  icon: typeof Gavel
}[] = [
  {
    key: 'people',
    short: '成员',
    title: '成员与权限',
    desc: '账号、角色、认领与申请审批',
    modules: ['成员', '认领', '角色申请'],
    to: '/admin/people',
    icon: Users,
  },
  {
    key: 'content',
    short: '内容',
    title: '内容与讨论',
    desc: '处置队列、站点内容与文档资产',
    modules: ['核验', '举报', '评论', '申诉', '公告', '分区', '工具库', '预览'],
    to: '/admin/content',
    icon: Layers,
  },
  {
    key: 'economy',
    short: '经验',
    title: '经验规则',
    desc: '发放口径、兑换目录与人工履约',
    modules: ['发放规则', '兑换目录', '履约记录'],
    to: '/admin/economy',
    icon: Coins,
  },
  {
    key: 'system',
    short: '系统',
    title: '系统与安全',
    desc: '访问门禁、运行健康、审计与周期报告',
    modules: ['访问设置', '运行数据', '审计日志', '周期报告'],
    to: '/admin/system',
    icon: Activity,
  },
]

function AdminDashboard() {
  const { user, isAuthenticated, isAdmin } = useAuth()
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
    // 接入看板的端点只给平台管理员（require_admin）。主编也能打开总览，但不能先请求再弹 403。
    enabled: isAuthenticated && isAdmin,
    staleTime: 60_000,
  })

  const counts: Record<QueueCountKey, number> = {
    claims: pendingClaims,
    comments: pendingComments,
    reports: pendingReports,
    roles: pendingRoles,
    moderation: pendingModeration,
    appeals: pendingAppeals,
  }
  const pendingContent = pendingModeration + pendingReports + pendingComments + pendingAppeals
  const pendingPeople = pendingClaims + pendingRoles
  const pendingTotal = pendingContent + pendingPeople

  const renderQueue = (item: (typeof CONTENT_QUEUES)[number]) => {
    const count = counts[item.count]
    return (
      <Link
        key={item.title}
        to={item.to}
        search={item.search}
        className="admin-queue-card"
        data-has-count={count > 0 ? 'true' : 'false'}
      >
        <span className="admin-queue-icon">
          <item.icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="admin-queue-title">{item.title}</span>
          <span className="admin-queue-desc">{item.desc}</span>
        </span>
        <span className="admin-queue-count" aria-label={count > 0 ? `${count} 项待处理` : '无待办'}>
          {count > 0 ? count : '—'}
        </span>
      </Link>
    )
  }

  return (
    <div className="admin-overview">
      <PageHeader
        title="站点总览"
        description={`${user?.username ?? '站务'}，先看今天要处理的，再按模块进入各域。`}
      />

      <section className="admin-command-board">
        <div className="admin-command-copy">
          <span className="admin-module-eyebrow">今日值班台</span>
          <h2>{pendingTotal > 0 ? `${pendingTotal} 项待处理` : '队列已清空'}</h2>
          <p>
            {pendingTotal > 0
              ? '内容处置与成员申请分开陈列；红点是现在需要动手的，其余可以直接进入各域巡检。'
              : '当前没有积压申请或队列项，可以巡检站点内容、经验规则与系统健康。'}
          </p>
        </div>
        <div className="admin-command-stats">
          <div>
            <strong>{pendingTotal}</strong>
            <span>全部待办</span>
          </div>
          <div>
            <strong>{pendingContent}</strong>
            <span>内容处置</span>
          </div>
          <div>
            <strong>{pendingPeople}</strong>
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
            <Link to="/admin/community-ops" className="admin-queue-card admin-queue-card-quiet">
              <span className="admin-queue-icon">
                <ShieldAlert className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="admin-queue-title">社区治理总览</span>
                <span className="admin-queue-desc">处罚、申诉待办、学术核查与猜想接龙</span>
              </span>
              <ArrowUpRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            </Link>
          </div>
        </section>

        <section className="admin-panel admin-panel-domains">
          <header className="admin-panel-head">
            <div>
              <span className="admin-panel-kicker">工作域地图</span>
              <h2>四个管理模块</h2>
              <p>每个域有自己的模块目录，进去后只处理当前模块，不再把页签摊成一条。</p>
            </div>
          </header>
          <div className="admin-domain-layout">
            <DomainCompass
              domains={DOMAINS.map((item) => ({
                key: item.key,
                short: item.short,
                title: item.title,
                desc: item.desc,
                to: item.to,
                icon: item.icon,
                moduleCount: item.modules.length,
                pending:
                  item.key === 'people'
                    ? pendingPeople
                    : item.key === 'content'
                      ? pendingContent
                      : 0,
              }))}
            />
            <div className="admin-domain-grid">
              {DOMAINS.map((item, index) => {
                const pending =
                  item.key === 'people'
                    ? pendingPeople
                    : item.key === 'content'
                      ? pendingContent
                      : 0
                const Icon = item.icon
                return (
                  <Link
                    key={item.key}
                    to={item.to}
                    className="admin-domain-card"
                    data-domain={item.key}
                  >
                    <span className="admin-domain-card-top">
                      <span className="admin-domain-icon">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <span className="admin-domain-index">0{index + 1}</span>
                    </span>
                    <span className="admin-domain-title">{item.title}</span>
                    <span className="admin-domain-desc">{item.desc}</span>
                    <span className="admin-domain-tags">
                      {item.modules.map((module) => (
                        <span key={module}>{module}</span>
                      ))}
                    </span>
                    <span className="admin-domain-foot">
                      <span>
                        {item.modules.length} 个模块
                        {pending > 0 ? ` · ${pending} 项待办` : ' · 运行平稳'}
                      </span>
                      <span className="admin-domain-go">
                        进入此域 <ArrowRight className="h-4 w-4" />
                      </span>
                    </span>
                  </Link>
                )
              })}
            </div>
          </div>
        </section>

        {isAdmin && (
        <section className="admin-panel admin-panel-clients">
          <header className="admin-panel-head">
            <div>
              <span className="admin-panel-kicker">客户端与接入</span>
              <h2>令牌与客户端</h2>
              <p>MCP、CLI、Windows 桌面版、Android 客户端共用同一套账号与令牌体系。</p>
            </div>
          </header>

          <div className="admin-metric-grid">
            <div>
              <span>工具</span>
              <strong>{clients?.mcp.tools ?? '—'}</strong>
            </div>
            <div>
              <span>提示词 / 资源</span>
              <strong>{clients ? `${clients.mcp.prompts} / ${clients.mcp.resources}` : '—'}</strong>
            </div>
            <div>
              <span>有效令牌 / 总数</span>
              <strong>{clients ? `${clients.tokens.active} / ${clients.tokens.total}` : '—'}</strong>
            </div>
            <div>
              <span>累计调用</span>
              <strong>{clients?.tokens.requests_total ?? '—'}</strong>
            </div>
          </div>

          <div className="admin-chip-row">
            {(clients?.mcp.groups ?? []).map((g) => (
              <span key={g.key} className="admin-chip">
                {g.label} {g.count}
              </span>
            ))}
          </div>

          <div className="admin-client-grid">
            {(clients?.clients ?? []).map((c) => (
              <div key={c.key} className="admin-client-card">
                <Plug className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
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
            <div className="admin-token-block">
              <span className="admin-token-label">调用最多的令牌</span>
              <div className="admin-chip-row">
                {clients!.top_tokens.map((t) => (
                  <span key={t.id} className="admin-chip admin-chip-quiet">
                    {t.owner} · {t.name} · {t.request_count} 次
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </section>
        )}
      </div>
    </div>
  )
}
