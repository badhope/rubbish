import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  Database,
  Gauge,
  RefreshCw,
  XCircle,
} from 'lucide-react'
import { api } from '@/lib/api'
import { PageHeader } from '@/components/common/page-header'
import { Button } from '@/components/ui/button'

type ProbeState = 'ok' | 'fail' | 'unknown'
type ProbeId = 'service' | 'database' | 'rateLimit'

interface HealthBody {
  status: string
  version?: string
}

interface ReadyBody {
  status: string
  database: 'connected' | 'unavailable'
  rate_limit?: 'redis' | 'memory'
  rate_limit_ok?: boolean
}

interface Probe {
  id: ProbeId
  label: string
  state: ProbeState
  detail: string
}

const PEAK_X = [120, 320, 520]

function stateWord(state: ProbeState) {
  return state === 'ok' ? '正常' : state === 'fail' ? '异常' : '检查中'
}

function StatusBoard({
  probes,
  overall,
  version,
  loading,
  lastChecked,
  pulse,
}: {
  probes: Probe[]
  overall: ProbeState
  version: string
  loading: boolean
  lastChecked: Date | null
  pulse: number
}) {
  const [selectedId, setSelectedId] = useState<ProbeId>('service')
  const selectedIndex = Math.max(
    0,
    probes.findIndex((probe) => probe.id === selectedId),
  )
  const selected = probes[selectedIndex] ?? probes[0]
  const okCount = probes.filter((probe) => probe.state === 'ok').length
  const SelectedIcon =
    selected.state === 'ok' ? CheckCircle2 : selected.state === 'fail' ? XCircle : CircleDashed
  const OverallIcon =
    overall === 'ok' ? CheckCircle2 : overall === 'fail' ? AlertTriangle : CircleDashed

  const tracePath = useMemo(() => {
    const centers = PEAK_X.map(
      (x) =>
        `L${x - 48} 84 L${x - 36} 64 L${x - 24} 108 L${x} 26 L${x + 24} 108 L${x + 36} 64 L${x + 48} 84`,
    )
    return `M0 84 H72 ${centers[0]} H272 ${centers[1]} H472 ${centers[2]} H640`
  }, [])

  const timeText = lastChecked
    ? lastChecked.toLocaleTimeString('zh-CN', { hour12: false })
    : '—'

  return (
    <section
      className="status-board"
      data-state={overall}
      data-loading={loading || undefined}
      aria-label="站点探针脉搏"
      aria-busy={loading || undefined}
    >
      <div className="status-board-head">
        <div className="status-board-title">
          <span className="status-board-mark" data-state={overall}>
            <OverallIcon aria-hidden="true" />
          </span>
          <div>
            <p className="status-board-kicker">SITE PULSE · 站点脉搏</p>
            <h2>
              {overall === 'ok'
                ? '服务正常'
                : overall === 'fail'
                  ? '部分服务不可用'
                  : '正在检查'}
            </h2>
          </div>
        </div>
        <div className="status-board-meta">
          <span className="status-board-count">
            {okCount} / {probes.length} 项探针正常
          </span>
          {version ? <span className="status-board-version">v{version}</span> : null}
          <span className="status-board-time" aria-live="polite">
            {loading ? '检查中…' : `最近检查 ${timeText}`}
          </span>
        </div>
      </div>

      <div className="status-pulse" key={pulse}>
        <svg
          className="status-pulse-svg"
          viewBox="0 0 640 132"
          role="img"
          aria-label={`三项探针当前状态：${probes.map((probe) => `${probe.label}${stateWord(probe.state)}`).join('，')}`}
        >
          <defs>
            <linearGradient id="status-pulse-fade" x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" stopColor="currentColor" stopOpacity="0" />
              <stop offset="0.08" stopColor="currentColor" stopOpacity="1" />
              <stop offset="0.92" stopColor="currentColor" stopOpacity="1" />
              <stop offset="1" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>
          <line className="status-pulse-axis" x1="0" y1="84" x2="640" y2="84" />
          <path className="status-pulse-glow" d={tracePath} pathLength="1" />
          <path className="status-pulse-trace" d={tracePath} pathLength="1" />
          {probes.map((probe, index) => (
            <g
              key={probe.id}
              className="status-pulse-point"
              data-state={probe.state}
              data-selected={index === selectedIndex || undefined}
            >
              <circle cx={PEAK_X[index]} cy="26" r="15" className="status-pulse-halo" />
              <circle cx={PEAK_X[index]} cy="26" r="4.5" className="status-pulse-core" />
            </g>
          ))}
          <line
            className="status-pulse-cursor"
            x1={PEAK_X[selectedIndex]}
            y1="10"
            x2={PEAK_X[selectedIndex]}
            y2="116"
          />
        </svg>

        <div
          className="status-probe-tabs"
          role="group"
          aria-label="选择探针查看详情"
        >
          {probes.map((probe, index) => {
            const Icon = index === 0 ? Activity : index === 1 ? Database : Gauge
            const active = probe.id === selected.id
            return (
              <button
                key={probe.id}
                type="button"
                className="status-probe-tab"
                data-active={active || undefined}
                data-state={probe.state}
                aria-pressed={active}
                onClick={() => setSelectedId(probe.id)}
              >
                <span className="status-probe-tab-dot" data-state={probe.state} aria-hidden="true" />
                <span className="status-probe-tab-copy">
                  <span className="status-probe-tab-label">
                    <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {probe.label}
                  </span>
                  <span className="status-probe-tab-state">{stateWord(probe.state)}</span>
                </span>
              </button>
            )
          })}
        </div>
      </div>

      <div
        className="status-probe-detail"
        data-state={selected.state}
        role="region"
        aria-live="polite"
      >
        <div key={selected.id} className="status-probe-detail-inner">
          <div className="status-probe-detail-head">
            <span className="status-probe-detail-icon" data-state={selected.state}>
              <SelectedIcon aria-hidden="true" />
            </span>
            <div>
              <p className="status-probe-detail-kicker">
                探针 {String(selectedIndex + 1).padStart(2, '0')} / {String(probes.length).padStart(2, '0')}
              </p>
              <h3>{selected.label}</h3>
            </div>
            <span className="status-probe-detail-chip" data-state={selected.state}>
              {stateWord(selected.state)}
            </span>
          </div>
          <p className="status-probe-detail-copy">{selected.detail}</p>
        </div>
      </div>

      <p className="status-board-foot">
        只检查对外的三项探针；队列、邮件与调度属于站内运维，不把内部拓扑摆到公开页面。
      </p>
    </section>
  )
}

function StatusPage() {
  const [service, setService] = useState<ProbeState>('unknown')
  const [database, setDatabase] = useState<ProbeState>('unknown')
  const [rateLimit, setRateLimit] = useState<ProbeState>('unknown')
  const [rateLimitBackend, setRateLimitBackend] = useState<'redis' | 'memory' | null>(null)
  const [version, setVersion] = useState('')
  const [loading, setLoading] = useState(true)
  const [lastChecked, setLastChecked] = useState<Date | null>(null)
  const [pulse, setPulse] = useState(0)

  const load = useCallback(async () => {
    setLoading(true)
    const [serviceRes, readyRes] = await Promise.allSettled([
      api.get<HealthBody>('/health'),
      api.get<ReadyBody>('/health/ready'),
    ])

    if (serviceRes.status === 'fulfilled' && serviceRes.value.data.status === 'ok') {
      setService('ok')
      setVersion(serviceRes.value.data.version ?? '')
    } else {
      setService('fail')
    }

    if (readyRes.status === 'fulfilled' && readyRes.value.data.database === 'connected') {
      setDatabase('ok')
    } else {
      setDatabase('fail')
    }
    if (readyRes.status === 'fulfilled') {
      setRateLimitBackend(readyRes.value.data.rate_limit ?? 'memory')
      setRateLimit(readyRes.value.data.rate_limit_ok === false ? 'fail' : 'ok')
    } else {
      setRateLimit('fail')
    }
    setLoading(false)
    setLastChecked(new Date())
    setPulse((value) => value + 1)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const overall: ProbeState =
    service === 'fail' || database === 'fail' || rateLimit === 'fail'
      ? 'fail'
      : service === 'ok' && database === 'ok' && rateLimit === 'ok'
        ? 'ok'
        : 'unknown'

  const probes: Probe[] = [
    {
      id: 'service',
      label: '站点服务',
      state: service,
      detail:
        service === 'ok'
          ? '进程响应正常。'
          : service === 'fail'
            ? '没有收到响应，可能正在维护或网络不通。'
            : '等待检查结果。',
    },
    {
      id: 'database',
      label: '数据库连通',
      state: database,
      detail:
        database === 'ok'
          ? '数据库可以连接。'
          : database === 'fail'
            ? '数据库暂时不可达；读到的内容可能不是最新。'
            : '等待检查结果。',
    },
    {
      id: 'rateLimit',
      label: '限流存储',
      state: rateLimit,
      detail:
        rateLimit === 'ok'
          ? rateLimitBackend === 'redis'
            ? 'Redis 共享桶正常，多进程部署也能统一计数。'
            : '进程内计数；单进程可用，重启后计数清零。'
          : rateLimit === 'fail'
            ? rateLimitBackend === 'memory'
              ? 'Redis 不可达，已退回进程内计数；多进程会重复计数。'
              : '限流存储不可用，登录与接口保护可能失效。'
            : '等待检查结果。',
    },
  ]

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      <PageHeader
        title="站点状态"
        description="只反映服务是否在线；内容审核、互评进度不在本页展示。"
        actions={
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            重新检查
          </Button>
        }
      />

      <StatusBoard
        probes={probes}
        overall={overall}
        version={version}
        loading={loading}
        lastChecked={lastChecked}
        pulse={pulse}
      />

      <p className="text-xs leading-relaxed text-muted-foreground">
        页面打不开时可以先刷新一次。持续异常，可在
        <Link
          to="/forum"
          search={{ view: 'feedback' }}
          className="mx-1 text-primary underline underline-offset-2 hover:underline"
        >
          反馈墙
        </Link>{' '}
        留言，或写信到 info@rubbishasci.cn。
      </p>
    </div>
  )
}

export const Route = createFileRoute('/status')({
  component: StatusPage,
})