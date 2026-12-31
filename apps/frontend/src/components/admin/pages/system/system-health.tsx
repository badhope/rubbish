import { Link } from '@tanstack/react-router'
import { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Gauge,
  KeyRound,
  Mail,
  MemoryStick,
  RefreshCw,
  Server,
  Timer,
  XCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { useAuth } from '@/hooks/use-auth'
import { PageHeader } from '@/components/common/page-header'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { summarizeEmailHealth } from '@/lib/email-health'

const AdminAnalyticsPanel = lazy(() =>
  import('@/components/admin/analytics-panel').then((m) => ({ default: m.AdminAnalyticsPanel })),
)


type Check = {
  key: string
  label: string
  status: 'ok' | 'warn' | 'fail'
  detail: string
}

type SecurityStatus = {
  signing_key_count: number
  previous_key_count: number
  signing_key_kid: string | null
  rotation_window_open: boolean
  auth_wall_enabled?: boolean
  mainland_gate_enabled?: boolean
  region_access_enabled?: boolean
  registration_invite_required?: boolean
  registration_email_code_required?: boolean
  require_2fa_for_admin?: boolean
  admin_total?: number
  admin_without_2fa?: number
}

type EmailStatus = {
  configured: boolean
  reachable: boolean
  detail: string
  backend: string
  outbound_enabled: boolean
  from_address: string
  accounts: { from_address: string; host: string; port: number; probe_ok?: boolean | null }[]
  pool?: {
    from_address: string
    host: string
    inflight: number
    max_inflight: number
    failures: number
    cooldown_seconds: number
    available: boolean
  }[]
  guard: Record<string, unknown>
}

type RuntimeMetrics = {
  cpu_count: number
  cpu_percent: number | null
  load_1m: number | null
  load_5m: number | null
  load_15m: number | null
  memory_total_mb: number | null
  memory_used_mb: number | null
  memory_used_percent: number | null
  process_rss_mb: number | null
  process_threads: number | null
  process_open_fds: number | null
  system_uptime_seconds: number | null
  process_uptime_seconds: number | null
}

const routeLabels = {
  departments: '栏目索引', catalog: '文库列表', paper: '论文详情',
  news: '新闻', inquiry: '质疑', profile: '个人资料', session: '会话续期',
}

type ReadingMetric = {
  key: keyof typeof routeLabels
  requests_total: number
  requests_5xx: number
  observations: number
  over_1s: number | null
  latency_p95_ms: number | null
}

type HttpMetrics = {
  reading_routes?: ReadingMetric[]
  requests_total: number
  static_requests_total: number
  status: Record<string, number>
  requests_4xx: number
  requests_5xx: number
  error_rate_percent: number
  client_error_rate_percent: number
  latency_avg_ms: number | null
  latency_p95_ms: number | null
  in_progress: number
  rate_limit_rejections: number
}

type Health = {
  status: 'ok' | 'warn' | 'fail'
  version: string
  db_revision: string | null
  code_revision: string | null
  db_latency_ms: number | null
  counts: Record<string, number>
  disk_free_gb: number | null
  disk_used_pct: number | null
  load_1m: number | null
  uptime_seconds: number | null
  system?: RuntimeMetrics
  http?: HttpMetrics
  db_pool?: { size: number; checked_out: number; overflow: number }
  checks: Check[]
}

function fmt(value: number | null | undefined): string {
  return (value ?? 0).toLocaleString('zh-CN')
}

function duration(seconds: number | null | undefined): string {
  if (seconds == null) return '—'
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (days > 0) return `${days} 天 ${hours} 小时`
  if (hours > 0) return `${hours} 小时 ${minutes} 分`
  return `${minutes} 分钟`
}

function usageTone(percent: number | null | undefined): string {
  if (percent == null) return 'bg-muted-foreground/30'
  if (percent >= 90) return 'bg-destructive'
  if (percent >= 75) return 'bg-amber-500'
  return 'bg-emerald-500'
}

function MetricCard({
  label,
  value,
  unit,
  hint,
  icon: Icon,
  progress,
}: {
  label: string
  value: string
  unit?: string
  hint: string
  icon: typeof Cpu
  progress?: number | null
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-1">
        <CardTitle className="text-xs text-muted-foreground">{label}</CardTitle>
        <Icon className="h-4 w-4 text-primary" aria-hidden />
      </CardHeader>
      <CardContent>
        <p className="text-2xl font-semibold tabular-nums">
          {value}
          {unit ? <span className="ml-1 text-xs font-normal text-muted-foreground">{unit}</span> : null}
        </p>
        <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{hint}</p>
        {progress != null ? (
          <div
            className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuenow={Math.round(progress)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`${label}使用率`}
          >
            <div
              className={cn('h-full rounded-full transition-[width] duration-700 ease-out', usageTone(progress))}
              style={{ width: `${Math.max(0, Math.min(100, progress))}%` }}
            />
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

function StatusIcon({ status }: { status: Check['status'] }) {
  if (status === 'ok') return <CheckCircle2 className="h-4 w-4 text-emerald-600" />
  if (status === 'warn') return <AlertTriangle className="h-4 w-4 text-amber-600" />
  return <XCircle className="h-4 w-4 text-destructive" />
}

export default function SystemHealthPage() {
  const { isAdmin } = useAuth()
  const [data, setData] = useState<Health | null>(null)
  const [security, setSecurity] = useState<SecurityStatus | null>(null)
  const [email, setEmail] = useState<EmailStatus | null>(null)
  const [opsBusy, setOpsBusy] = useState(false)
  const [reloadOpen, setReloadOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [securityLoading, setSecurityLoading] = useState(true)
  const [emailLoading, setEmailLoading] = useState(true)
  const [showWarningsOnly, setShowWarningsOnly] = useState(false)
  const [autoRefresh, setAutoRefresh] = useState(true)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const res = await api.get<Health>('/admin/system/health')
      setData(res.data)
      setLastUpdated(new Date())
    } catch {
      // 自动刷新失败不打断当前读数，也不连弹 toast；手动刷新才提示。
      if (!silent) toast.error('系统健康数据加载失败，可重试。')
    } finally {
      if (!silent) setLoading(false)
    }
  }, [])

  async function loadSecurity() {
    setSecurityLoading(true)
    try {
      const res = await api.get<SecurityStatus>('/admin/security/status')
      setSecurity(res.data)
    } catch {
      toast.error('安全状态读取失败')
    } finally {
      setSecurityLoading(false)
    }
  }

  async function loadEmail() {
    setEmailLoading(true)
    try {
      const res = await api.get<EmailStatus>('/admin/maintenance/email-status')
      setEmail(res.data)
    } catch {
      toast.error('邮件通道状态读取失败')
    } finally {
      setEmailLoading(false)
    }
  }

  async function reloadSecurity() {
    setOpsBusy(true)
    try {
      await api.post('/admin/security/reload')
      toast.success('已重新加载安全配置')
      await loadSecurity()
    } catch {
      toast.error('安全配置重载失败')
    } finally {
      setOpsBusy(false)
    }
  }

  // 健康接口只检查 SMTP 配置存在，不逐个账号建连；邮件状态接口会探测每个
  // 发件账号并返回逐账号结果。两处口径合起来，且只根据真正的失败账号报错，
  // 不再「见到一个失败就误报主账号认证失败」。
  const emailSummary = email ? summarizeEmailHealth(email) : null
  const checks = (data?.checks ?? []).map((check) =>
    check.key === 'email' && emailSummary?.problem
      ? { ...check, status: emailSummary.status, detail: emailSummary.detail }
      : check,
  )
  const attentions = checks.filter((check) => check.status !== 'ok')
  const hasFail = attentions.some((check) => check.status === 'fail')

  useEffect(() => {
    void load()
    // 邮件状态会逐个 SMTP 服务器建连，可能十几秒；拆开请求，别拖住安全卡。
    void loadSecurity()
    void loadEmail()
  }, [load])

  useEffect(() => {
    if (!autoRefresh) return
    const timer = window.setInterval(() => {
      // 后台标签页不轮询，回到前台再刷新，避免无意义的运维请求。
      if (document.visibilityState === 'visible') void load(true)
    }, 60_000)
    return () => window.clearInterval(timer)
  }, [autoRefresh, load])

  return (
    <div>
      <PageHeader
        title="运行与数据"
        description="服务器、请求、数据库、内容积压、站点流量与安全状态都在这一页。只读，不露连接串和密钥。"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={autoRefresh ? 'secondary' : 'outline'}
              size="sm"
              onClick={() => setAutoRefresh((value) => !value)}
              aria-pressed={autoRefresh}
            >
              <Timer className="mr-1.5 h-4 w-4" />
              {autoRefresh ? '自动刷新 60s' : '自动刷新已关'}
            </Button>
            <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={cn('mr-1.5 h-4 w-4', loading && 'animate-spin')} />
              刷新
            </Button>
          </div>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
        <span>
          最近更新{' '}
          {lastUpdated
            ? lastUpdated.toLocaleTimeString('zh-CN', { hour12: false })
            : '读取中…'}
        </span>
        <span aria-hidden>·</span>
        <span>请求计数自本次进程启动，部署后会归零</span>
      </div>

      {!data ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            {loading ? '加载中…' : '暂无运行数据'}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Card>
              <CardHeader className="pb-1">
                <CardTitle className="text-xs text-muted-foreground">总体状态</CardTitle>
              </CardHeader>
              <CardContent>
                <Badge variant={hasFail ? 'destructive' : attentions.length ? 'outline' : 'secondary'}>
                  {hasFail ? '出问题了' : attentions.length ? `${attentions.length} 项需留意` : '正常'}
                </Badge>
                <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
                  {attentions.length
                    ? attentions.slice(0, 2).map((c) => c.label).join('、') +
                      (attentions.length > 2 ? ` 等 ${attentions.length} 项` : '')
                    : '所有检查项通过'}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardTitle className="text-xs text-muted-foreground">数据库延迟</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-semibold tabular-nums">
                  {data.db_latency_ms ?? '—'} <span className="text-xs font-normal">ms</span>
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  连接池 {data.db_pool?.checked_out ?? '—'}/{data.db_pool?.size ?? '—'}
                  {data.db_pool?.overflow ? ` · 溢出 ${data.db_pool.overflow}` : ''}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardTitle className="text-xs text-muted-foreground">磁盘剩余</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-semibold tabular-nums">
                  {data.disk_free_gb ?? '—'} <span className="text-xs font-normal">GB</span>
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  已用 {data.disk_used_pct ?? '—'}% · 系统已运行 {duration(data.system?.system_uptime_seconds)}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardTitle className="text-xs text-muted-foreground">版本</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm font-medium">{data.version}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  进程已运行 {duration(data.system?.process_uptime_seconds ?? data.uptime_seconds)}
                </p>
              </CardContent>
            </Card>
          </div>

          <section aria-labelledby="runtime-heading" className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 id="runtime-heading" className="flex items-center gap-2 text-base font-medium">
                  <Server className="h-4 w-4 text-primary" />
                  服务器
                </h2>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Linux 运行时采样；CPU 为最近 120ms 的增量，内存按 MemAvailable 口径。
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <MetricCard
                label="CPU 使用率"
                value={data.system?.cpu_percent != null ? String(data.system.cpu_percent) : '—'}
                unit="%"
                hint={`${data.system?.cpu_count ?? '—'} 核 · 1m 负载 ${data.system?.load_1m ?? '—'}`}
                icon={Cpu}
                progress={data.system?.cpu_percent}
              />
              <MetricCard
                label="内存"
                value={data.system?.memory_used_mb != null ? fmt(data.system.memory_used_mb) : '—'}
                unit="MB"
                hint={
                  data.system?.memory_total_mb != null
                    ? `共 ${fmt(data.system.memory_total_mb)} MB · 已用 ${data.system.memory_used_percent ?? '—'}%`
                    : '内存信息不可读'
                }
                icon={MemoryStick}
                progress={data.system?.memory_used_percent}
              />
              <MetricCard
                label="系统负载"
                value={data.system?.load_1m != null ? String(data.system.load_1m) : '—'}
                hint={`5m ${data.system?.load_5m ?? '—'} · 15m ${data.system?.load_15m ?? '—'}`}
                icon={Gauge}
              />
              <MetricCard
                label="应用进程"
                value={data.system?.process_rss_mb != null ? String(data.system.process_rss_mb) : '—'}
                unit="MB"
                hint={`${data.system?.process_threads ?? '—'} 线程 · ${data.system?.process_open_fds ?? '—'} 打开文件 · 已运行 ${duration(data.system?.process_uptime_seconds)}`}
                icon={Activity}
              />
            </div>
          </section>

          <section aria-labelledby="http-heading" className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 id="http-heading" className="flex items-center gap-2 text-base font-medium">
                  <Activity className="h-4 w-4 text-primary" />
                  请求与延迟
                </h2>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  当前进程启动以来的请求，不含静态资源。P95 按耗时分布估算，样本少时波动较大。
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <MetricCard
                label="请求总量"
                value={data.http ? fmt(data.http.requests_total) : '—'}
                hint={`2xx ${data.http ? fmt(data.http.status['2xx']) : '—'} · 3xx ${data.http ? fmt(data.http.status['3xx']) : '—'} · 静态 ${data.http ? fmt(data.http.static_requests_total) : '—'}`}
                icon={Activity}
              />
              <MetricCard
                label="5xx 错误率"
                value={data.http ? String(data.http.error_rate_percent) : '—'}
                unit="%"
                hint={`4xx ${data.http?.client_error_rate_percent ?? '—'}% · 5xx ${data.http ? fmt(data.http.requests_5xx) : '—'} 次`}
                icon={AlertTriangle}
              />
              <MetricCard
                label="P95 延迟"
                value={data.http?.latency_p95_ms != null ? String(data.http.latency_p95_ms) : '—'}
                unit="ms"
                hint={`平均 ${data.http?.latency_avg_ms ?? '—'} ms`}
                icon={Timer}
              />
              <MetricCard
                label="并发与限流"
                value={data.http ? fmt(data.http.in_progress) : '—'}
                unit="进行中"
                hint={`累计限流拒绝 ${data.http ? fmt(data.http.rate_limit_rejections) : '—'} 次`}
                icon={Gauge}
              />
            </div>
            {data.http?.reading_routes?.length ? (
              <details className="rounded-xl border bg-card text-sm">
                <summary className="cursor-pointer px-4 py-3 font-medium">按功能查看接口耗时</summary>
                <div className="overflow-x-auto px-3 pb-3">
                  <table className="w-full text-right text-xs tabular-nums">
                    <caption className="pb-2 text-left text-muted-foreground">
                      仅列有请求的接口。耗时包括后端处理，不含浏览器下载与渲染。
                    </caption>
                    <thead>
                      <tr className="border-b text-muted-foreground">
                        <th className="py-2 text-left" scope="col">功能</th>
                        <th scope="col">请求</th>
                        <th scope="col">超过 1 秒</th>
                        <th scope="col">5xx</th>
                        <th scope="col">P95</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.http.reading_routes.map((row) => (
                        <tr className="border-b last:border-0" key={row.key}>
                          <th className="whitespace-nowrap py-2 pr-2 text-left font-medium" scope="row">{routeLabels[row.key] ?? row.key}</th>
                          <td>{fmt(row.requests_total)}</td>
                          <td>{row.over_1s == null ? '—' : fmt(row.over_1s)}</td>
                          <td className={row.requests_5xx ? 'font-semibold text-destructive' : ''}>{fmt(row.requests_5xx)}</td>
                          <td className="whitespace-nowrap pl-2">
                            {row.latency_p95_ms != null ? fmt(row.latency_p95_ms) + ' ms' : row.observations ? '> 10 s' : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            ) : null}
          </section>

          <Card>
            <CardHeader className="flex-row items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Activity className="h-4 w-4" />
                检查项
              </CardTitle>
              {attentions.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setShowWarningsOnly((v) => !v)}
                  className="rounded-md border px-2 py-1 text-xs text-muted-foreground transition-colors hover:border-primary hover:text-primary"
                >
                  {showWarningsOnly ? '显示全部' : `只看需留意（${attentions.length}）`}
                </button>
              ) : null}
            </CardHeader>
            <CardContent className="grid gap-2 md:grid-cols-2">
              {(showWarningsOnly ? attentions : checks).map((c) => (
                <div key={c.key} className="flex items-start gap-3 rounded-md border p-3">
                  <StatusIcon status={c.status} />
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{c.label}</p>
                    <p className="mt-0.5 break-words text-xs text-muted-foreground">{c.detail}</p>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">数据与迁移</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm sm:grid-cols-3">
              <div>
                <p className="text-xs text-muted-foreground">用户</p>
                <p className="font-medium tabular-nums">{data.counts.users ?? '—'}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">资源</p>
                <p className="font-medium tabular-nums">{data.counts.resources ?? '—'}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">24h 新用户</p>
                <p className="font-medium tabular-nums">{data.counts.new_users_24h ?? '—'}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">24h 发放经验</p>
                <p className="font-medium tabular-nums">{data.counts.coin_issued_24h ?? '—'}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">库迁移版本</p>
                <p className="font-medium">{data.db_revision ?? '—'}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">代码迁移版本</p>
                <p className="font-medium">{data.code_revision ?? '—'}</p>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <KeyRound className="h-4 w-4" />
                  安全与密钥
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                {securityLoading && !security ? (
                  <p className="text-muted-foreground">正在读取安全状态…</p>
                ) : security ? (
                  <>
                    <p className="text-muted-foreground">
                      当前签名密钥 {security.signing_key_count} 把，历史密钥{' '}
                      {security.previous_key_count} 把；轮换窗口{' '}
                      {security.rotation_window_open ? '开启' : '关闭'}。
                    </p>
                    <p className="break-all font-mono text-xs text-muted-foreground">
                      kid={security.signing_key_kid ?? '—'}
                    </p>
                    <p className="text-muted-foreground">
                      访问控制：{security.auth_wall_enabled ? '全站登录墙已开启' : '站点公开访问'}；
                      {security.mainland_gate_enabled ? '大陆密码闸门开启' : '大陆密码闸门已关闭'}。
                    </p>
                    <p className="text-muted-foreground">
                      地区策略：{security.region_access_enabled ? '大陆/港澳台匿名只看封面，海外匿名只读文章与论坛' : '未启用'}；
                      注册：{security.registration_invite_required ? '仅邀请码' : '未设邀请码'}，
                      {security.registration_email_code_required ? '需邮箱验证码' : '不需邮箱验证码'}。
                    </p>
                    <p className={security.admin_without_2fa && security.admin_without_2fa > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-muted-foreground'}>
                      管理员 2FA：{security.require_2fa_for_admin ? '已强制' : '未强制'}；
                      {security.admin_total === -1
                        ? '统计失败'
                        : `${security.admin_total ?? 0} 个管理员，${security.admin_without_2fa ?? 0} 个未绑定`}
                      {(security.admin_without_2fa ?? 0) > 0 ? (
                        <>
                          。先到{' '}
                          <Link className="underline underline-offset-2" to="/me" search={{ tab: 'settings', section: 'security' }}>
                            个人设置
                          </Link>{' '}
                          绑定，全部绑完再打开强制开关，避免把管理员锁在后台外。
                        </>
                      ) : null}
                    </p>
                  </>
                ) : (
                  <p className="text-muted-foreground">安全状态读取失败，可重试。</p>
                )}
                {isAdmin ? (
                  <Button variant="outline" size="sm" onClick={() => setReloadOpen(true)} disabled={opsBusy || securityLoading}>
                    <RefreshCw className="mr-1.5 h-4 w-4" />
                    重载安全配置
                  </Button>
                ) : null}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Mail className="h-4 w-4" />
                  邮件通道
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                {emailLoading && !email ? (
                  <p className="text-muted-foreground">正在连接邮件服务器…（首次可能要十几秒）</p>
                ) : email ? (
                  <>
                    <p className="text-muted-foreground">
                      后端 {email.backend}；配置{' '}
                      {email.configured ? '已开启' : '未开启'}；连通{' '}
                      {email.reachable ? '正常' : '失败'}；发件 {email.from_address || '—'}
                    </p>
                    <p className="break-words text-xs text-muted-foreground">{email.detail}</p>
                    {email.pool && email.pool.length > 1 ? (
                      <div className="space-y-1 rounded-md border bg-muted/30 p-2 text-xs">
                        <p className="font-medium">
                          发件池：主账号 1 个，备用 {email.pool.length - 1} 个
                          {email.pool.filter(
                            (a, i) => i > 0 && a.available && email.accounts?.[i]?.probe_ok !== false,
                          ).length > 0
                            ? '，当前有备用账号待命'
                            : '，备用账号均在冷却或认证失败'}
                        </p>
                        {email.pool.map((a, i) => {
                          const probe = email.accounts?.[i]?.probe_ok
                          return (
                            <p key={`${a.from_address}-${i}`} className="text-muted-foreground">
                              {i === 0 ? '主' : '备'} {a.from_address} · 在途 {a.inflight}/
                              {a.max_inflight}
                              {a.failures > 0 ? ` · 连续失败 ${a.failures}` : ''}
                              {a.cooldown_seconds > 0 ? ` · 冷却 ${a.cooldown_seconds}s` : ' · 可用'}
                              {probe === false ? ' · 探测失败' : probe === true ? ' · 探测正常' : ''}
                            </p>
                          )
                        })}
                      </div>
                    ) : null}
                  </>
                ) : (
                  <p className="text-muted-foreground">邮件状态读取失败，可重试。</p>
                )}
                {emailSummary?.note ? (
                  <p
                    className={
                      emailSummary.status === 'fail'
                        ? 'text-xs text-destructive'
                        : 'text-xs text-amber-700 dark:text-amber-300'
                    }
                  >
                    {emailSummary.note}
                  </p>
                ) : null}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      <div className="border-t pt-6">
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
      </div>

      <ConfirmDialog
        open={reloadOpen}
        title="重新读取安全配置？"
        description="会重新加载科情六处的签名密钥与访问策略；正在签发的令牌仍按旧密钥校验。"
        confirmText="重新读取"
        onConfirm={() => {
          setReloadOpen(false)
          void reloadSecurity()
        }}
        onOpenChange={setReloadOpen}
      />
    </div>
  )
}
