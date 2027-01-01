import { useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ChevronLeft,
  ChevronRight,
  BookOpen,
  ClipboardList,
  Download,
  Eye,
  FileUp,
  Gavel,
  MessageSquare,
  Minus,
  MousePointerClick,
  Printer,
  RefreshCw,
  Sparkles,
  TrendingDown,
  TrendingUp,
  UserPlus,
  Users,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  exportPeriodicOpsReport,
  usePeriodicOpsReport,
} from '@/hooks/api/use-modules'
import { PageHeader } from '@/components/common/page-header'
import { ErrorState, Loading } from '@/components/common/state'
import { EChart } from '@/components/charts/echart'
import { ProgressMeter } from '@/components/common/progress-meter'
import { useChartTheme } from '@/hooks/use-chart-theme'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { auditActionLabel } from '@/lib/audit-labels'
import type { OpsPeriodKind, PeriodicOpsComparison, PeriodicOpsReport } from '@/lib/types'
import { downloadBlob, extractError } from '@/lib/utils'

const PERIODS: Array<{ key: OpsPeriodKind; label: string; short: string }> = [
  { key: 'week', label: '周报', short: '看这一周的节奏' },
  { key: 'month', label: '月报', short: '看这个月的结构' },
  { key: 'year', label: '年报', short: '看这一年的趋势' },
]

const MODERATION_LABELS: Record<string, string> = {
  approve: '通过并公开',
  reject: '不通过',
  changes: '要求作者调整',
  feedback: '规则误判反馈',
}

const BACKLOG_ITEMS: Array<{
  key: 'open_reports' | 'manual_review_topics' | 'pending_comments' | 'pending_submissions'
  label: string
  href: string
}> = [
  { key: 'open_reports', label: '待处理举报', href: '/studio/editorial?tab=moderation&sub=reports' },
  { key: 'manual_review_topics', label: '待人工核验主题', href: '/studio/editorial?tab=moderation&sub=queue' },
  { key: 'pending_comments', label: '待看评论', href: '/studio/editorial?tab=moderation&sub=comments' },
  { key: 'pending_submissions', label: '在审投稿', href: '/studio/editorial' },
]

function todayLocal(): string {
  return new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }).slice(0, 10)
}

function currentMonth(): string {
  return todayLocal().slice(0, 7)
}

function currentYear(): number {
  return Number(todayLocal().slice(0, 4))
}

function weekStart(dateText: string): string {
  const day = new Date(`${dateText}T00:00:00Z`)
  const weekday = (day.getUTCDay() + 6) % 7
  day.setUTCDate(day.getUTCDate() - weekday)
  return day.toISOString().slice(0, 10)
}

function shiftAnchor(kind: OpsPeriodKind, anchor: string, delta: number): string {
  if (kind === 'year') return String(Number(anchor) + delta)
  if (kind === 'month') {
    const [year, month] = anchor.split('-').map(Number)
    const day = new Date(Date.UTC(year, month - 1 + delta, 1))
    return `${day.getUTCFullYear()}-${String(day.getUTCMonth() + 1).padStart(2, '0')}`
  }
  const day = new Date(`${anchor}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() + delta * 7)
  return day.toISOString().slice(0, 10)
}

function defaultAnchor(kind: OpsPeriodKind): string {
  if (kind === 'year') return String(currentYear())
  if (kind === 'month') return currentMonth()
  return todayLocal()
}

function monthOptions(): string[] {
  const values: string[] = []
  let year = currentYear()
  let month = Number(currentMonth().slice(5))
  while (year >= 2000) {
    values.push(`${year}-${String(month).padStart(2, '0')}`)
    month -= 1
    if (month === 0) {
      month = 12
      year -= 1
    }
  }
  return values
}

function inclusiveEnd(iso: string): string {
  const day = new Date(`${iso.slice(0, 10)}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() - 1)
  return day.toISOString().slice(0, 10)
}

function fmt(value: number | null | undefined): string {
  return (value ?? 0).toLocaleString('zh-CN')
}

function pct(value: number): string {
  return `${value > 0 ? '+' : ''}${value.toFixed(1)}%`
}

function DeltaLine({ row }: { row?: PeriodicOpsComparison }) {
  if (!row) return null
  if (row.current === 0 && row.previous === 0) {
    return <span className="text-[11px] text-muted-foreground">与上期持平</span>
  }
  if (row.previous === 0) {
    return <span className="text-[11px] text-muted-foreground">上期无数据</span>
  }
  if (row.delta === 0) {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
        <Minus className="h-3 w-3" />
        与上期持平
      </span>
    )
  }
  const up = row.delta > 0
  const Icon = up ? TrendingUp : TrendingDown
  return (
    <span
      className={`inline-flex items-center gap-1 text-[11px] tabular-nums ${
        up ? 'text-emerald-700' : 'text-rose-700'
      }`}
    >
      <Icon className="h-3 w-3" />
      较上期 {up ? '+' : ''}
      {fmt(row.delta)}
      {row.delta_pct !== null ? ` · ${pct(row.delta_pct)}` : ''}
    </span>
  )
}

export function buildNarrative(data: PeriodicOpsReport): string {
  const totals = data.totals
  const parts = [
    `本期新增成员 ${fmt(totals.new_users)} 人，页面访问 ${fmt(totals.page_views)} 次，阅读事件 ${fmt(
      totals.read_work,
    )} 次。`,
  ]
  if (totals.read_work > 0) {
    const finishRate = Math.round((totals.read_complete / totals.read_work) * 100)
    parts.push(`其中 ${fmt(totals.read_complete)} 次读到文末，约 ${finishRate}%。`)
  }
  parts.push(
    `社区新增主题帖 ${fmt(totals.forum_topics)} 个、回帖 ${fmt(totals.forum_replies)} 条、评论 ${fmt(
      totals.comments,
    )} 条；后台处置 ${fmt(totals.moderation_events)} 次，审计动作 ${fmt(totals.admin_actions)} 次。`,
  )
  const top = data.top_resources[0]
  if (top) parts.push(`被读得最多的是《${top.title}》，本期 ${fmt(top.reads)} 次阅读。`)
  const pending =
    data.backlog.open_reports +
    data.backlog.manual_review_topics +
    data.backlog.pending_comments +
    data.backlog.pending_submissions
  if (pending > 0) parts.push(`截至生成时仍有 ${fmt(pending)} 条待办，建议先清举报与在审投稿。`)
  if (data.is_partial) parts.push('本期尚未结束，数字只统计到生成时，和完整上一周期对比时留一分余地。')
  return parts.join('')
}

export default function OpsReportPage() {
  const chartTheme = useChartTheme()
  const [kind, setKind] = useState<OpsPeriodKind>('month')
  const [anchors, setAnchors] = useState<Record<OpsPeriodKind, string>>({
    week: defaultAnchor('week'),
    month: defaultAnchor('month'),
    year: defaultAnchor('year'),
  })
  const [exporting, setExporting] = useState(false)
  const anchor = anchors[kind]
  const months = useMemo(() => monthOptions(), [])
  const { data, isLoading, isError, isFetching, refetch } = usePeriodicOpsReport(kind, anchor)

  const activePeriod = PERIODS.find((item) => item.key === kind) ?? PERIODS[1]
  const canPrev =
    kind === 'year'
      ? Number(anchor) > 2000
      : anchor > (kind === 'month' ? '2000-01' : '2000-01-03')
  const canNext =
    kind === 'year'
      ? Number(anchor) < currentYear()
      : kind === 'month'
        ? anchor < currentMonth()
        : weekStart(anchor) < weekStart(todayLocal())

  const setAnchor = (value: string) => {
    setAnchors((previous) => ({ ...previous, [kind]: value }))
  }

  const shift = (delta: number) => {
    const base = data?.kind === kind ? data.anchor : anchor
    setAnchor(shiftAnchor(kind, base, delta))
  }

  const handleExport = async () => {
    setExporting(true)
    try {
      const { blob, disposition } = await exportPeriodicOpsReport(kind, anchor)
      downloadBlob(blob, disposition, `${activePeriod.label}-${anchor}.csv`)
      toast.success(`${activePeriod.label}已导出`)
    } catch (err) {
      toast.error(extractError(err, '导出失败，可重试。'))
    } finally {
      setExporting(false)
    }
  }

  const handlePrint = () => {
    const query = new URLSearchParams({
      kind,
      anchor,
      auto: '1',
    })
    const opened = window.open(`/ops-print?${query.toString()}`, '_blank')
    if (!opened) {
      toast.error('浏览器拦截了新窗口，请允许弹窗后重试。')
    }
  }

  const pendingTotal = data
    ? data.backlog.open_reports +
      data.backlog.manual_review_topics +
      data.backlog.pending_comments +
      data.backlog.pending_submissions
    : 0

  const decisionTotal = data
    ? Object.values(data.moderation_breakdown).reduce((sum, value) => sum + value, 0)
    : 0

  const cards = data
    ? [
        {
          key: 'new_users',
          label: '新增成员',
          value: data.totals.new_users,
          icon: UserPlus,
          sub: '本期注册',
        },
        {
          key: 'submissions',
          label: '新增投稿',
          value: data.totals.submissions,
          icon: FileUp,
          sub: '含重投新版本',
        },
        {
          key: 'resources',
          label: '入库作品',
          value: data.totals.resources,
          icon: BookOpen,
          sub: '进入内容库的记录',
        },
        {
          key: 'page_views',
          label: '页面访问',
          value: data.totals.page_views,
          icon: Eye,
          sub: '第一方访问统计',
        },
        {
          key: 'read_work',
          label: '阅读作品',
          value: data.totals.read_work,
          icon: MousePointerClick,
          sub: '打开作品详情',
        },
        {
          key: 'forum_topics',
          label: '新增主题帖',
          value: data.totals.forum_topics,
          icon: MessageSquare,
          sub: '不含已删除',
        },
        {
          key: 'comments',
          label: '新增评论',
          value: data.totals.comments,
          icon: ClipboardList,
          sub: '作品页读者评论',
        },
        {
          key: 'admin_actions',
          label: '后台动作',
          value: data.totals.admin_actions,
          icon: Gavel,
          sub: '审计日志条数',
        },
      ]
    : []

  const trendLabels = useMemo(
    () =>
      data?.trend.map((row) =>
        data.trend_granularity === 'month' ? `${row.date.slice(5)}月` : row.date.slice(5),
      ) ?? [],
    [data],
  )

  return (
    <div className="ops-report-print">
      <PageHeader
        title="周期报告"
        description="周报看节奏，月报看结构，年报看趋势。成员、内容、阅读、社区与后台处置用同一套口径，按 Asia/Shanghai 自然周期切分；导出 CSV 或直接打印成 PDF。"
        actions={
          <div className="ops-no-print flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
              <RefreshCw className={`mr-1.5 h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
              刷新
            </Button>
            <Button variant="outline" size="sm" onClick={handlePrint} disabled={!data}>
              <Printer className="mr-1.5 h-4 w-4" />
              打印 / 存 PDF
            </Button>
            <Button variant="outline" size="sm" onClick={handleExport} disabled={exporting || !data}>
              <Download className="mr-1.5 h-4 w-4" />
              {exporting ? '导出中…' : '导出 CSV'}
            </Button>
          </div>
        }
      />

      <div className="ops-no-print mb-5 flex flex-col gap-3 rounded-xl border bg-muted/20 p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex w-fit rounded-lg bg-muted p-1" role="tablist" aria-label="报告周期">
          {PERIODS.map((item) => {
            const active = item.key === kind
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setKind(item.key)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {item.label}
              </button>
            )
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            aria-label="上一期"
            onClick={() => shift(-1)}
            disabled={!canPrev}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          {kind === 'week' && (
            <Input
              type="date"
              aria-label="选择周内任意一天"
              value={anchor}
              max={todayLocal()}
              onChange={(event) => setAnchor(event.target.value || defaultAnchor('week'))}
              className="h-9 w-[160px]"
            />
          )}
          {kind === 'month' && (
            <select
              aria-label="选择月份"
              value={anchor}
              onChange={(event) => setAnchor(event.target.value || defaultAnchor('month'))}
              className="h-9 min-w-[132px] rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              {months.map((value) => {
                const [year, month] = value.split('-')
                return (
                  <option key={value} value={value}>
                    {year} 年 {Number(month)} 月
                  </option>
                )
              })}
            </select>
          )}
          {kind === 'year' && (
            <select
              aria-label="选择年份"
              value={anchor}
              onChange={(event) => setAnchor(event.target.value)}
              className="h-9 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              {Array.from({ length: currentYear() - 1999 }, (_, index) => currentYear() - index).map(
                (year) => (
                  <option key={year} value={year}>
                    {year} 年
                  </option>
                ),
              )}
            </select>
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label="下一期"
            onClick={() => shift(1)}
            disabled={!canNext}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
          <span className="text-xs text-muted-foreground">
            {activePeriod.short}
            {data ? ` · ${data.label}` : ''}
          </span>
          <Link
            to="/admin/system"
            search={{ section: 'health' }}
            className="text-xs text-primary underline-offset-4 hover:underline"
          >
            实时指标 →
          </Link>
        </div>
      </div>

      {isLoading ? (
        <Loading />
      ) : isError || !data ? (
        <ErrorState message={`${activePeriod.label}加载失败，可重试。`} onRetry={() => refetch()} />
      ) : (
        <div className="space-y-5">
          <Card className="overflow-hidden border-primary/15 bg-gradient-to-br from-primary/[0.06] via-background to-background">
            <CardContent className="p-5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
                  <Sparkles className="h-4 w-4 text-primary" />
                  本期摘要
                </span>
                <Badge variant={data.is_partial ? 'secondary' : 'outline'}>
                  {data.is_partial ? '进行中' : '已结束'}
                </Badge>
                <span className="text-xs text-muted-foreground">
                  {data.period.start.slice(0, 10)} 至 {inclusiveEnd(data.period.end)}
                  {data.is_partial ? '（截至现在）' : ''}
                </span>
              </div>
              <p className="mt-3 max-w-4xl text-sm leading-7 text-foreground/85">
                {buildNarrative(data)}
              </p>
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-muted-foreground">
                <span>
                  读完 <b className="tabular-nums text-foreground">{fmt(data.totals.read_complete)}</b>
                </span>
                <span>
                  搜索 <b className="tabular-nums text-foreground">{fmt(data.totals.searches)}</b>
                </span>
                <span>
                  投稿提交成功{' '}
                  <b className="tabular-nums text-foreground">{fmt(data.totals.submit_success)}</b>
                </span>
                <span>
                  活跃管理员{' '}
                  <b className="tabular-nums text-foreground">{fmt(data.totals.active_admins)}</b>
                </span>
                <span>
                  活跃版主{' '}
                  <b className="tabular-nums text-foreground">{fmt(data.totals.active_moderators)}</b>
                </span>
                <span>
                  生成于{' '}
                  {new Date(data.generated_at).toLocaleString('zh-CN', {
                    timeZone: 'Asia/Shanghai',
                  })}
                </span>
              </div>
            </CardContent>
          </Card>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {cards.map(({ key, label, value, icon: Icon, sub }) => (
              <Card key={key}>
                <CardContent className="p-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">{label}</p>
                    <Icon className="h-4 w-4 text-primary" />
                  </div>
                  <p className="mt-2 text-3xl font-semibold tabular-nums">{fmt(value)}</p>
                  <div className="mt-2 space-y-0.5">
                    <p className="text-[11px] text-muted-foreground">{sub}</p>
                    <DeltaLine row={data.comparison[key]} />
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader className="pb-1">
                <CardTitle className="text-sm">流量与阅读</CardTitle>
                <p className="text-[11px] text-muted-foreground">
                  页面访问、打开作品、读到文末；按{data.trend_granularity === 'month' ? '月' : '日'}汇总。
                </p>
              </CardHeader>
              <CardContent className="pt-2">
                <EChart
                  height={280}
                  ariaLabel={`${data.label} 流量与阅读趋势`}
                  option={{
                    grid: { left: 8, right: 16, top: 44, bottom: 8, containLabel: true },
                    legend: {
                      top: 0,
                      left: 0,
                      itemWidth: 12,
                      itemHeight: 8,
                      textStyle: { fontSize: 10, color: chartTheme.muted },
                    },
                    xAxis: {
                      type: 'category',
                      boundaryGap: false,
                      data: trendLabels,
                      axisTick: { show: false },
                      axisLabel: { color: chartTheme.muted, fontSize: 9 },
                    },
                    yAxis: {
                      type: 'value',
                      minInterval: 1,
                      splitLine: { lineStyle: { color: chartTheme.border, opacity: 0.65 } },
                      axisLabel: { color: chartTheme.muted, fontSize: 10 },
                    },
                    tooltip: { trigger: 'axis', confine: true },
                    series: [
                      {
                        name: '页面访问',
                        type: 'line',
                        smooth: true,
                        symbol: 'none',
                        areaStyle: { opacity: 0.08 },
                        data: data.trend.map((row) => row.page_views),
                      },
                      {
                        name: '阅读作品',
                        type: 'line',
                        smooth: true,
                        symbol: 'none',
                        data: data.trend.map((row) => row.read_work),
                      },
                      {
                        name: '读到文末',
                        type: 'line',
                        smooth: true,
                        symbol: 'none',
                        data: data.trend.map((row) => row.read_complete),
                      },
                    ],
                  }}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">读者漏斗</CardTitle>
                <p className="text-[11px] text-muted-foreground">同一随机会话只计一次，观察人走到哪一步。</p>
              </CardHeader>
              <CardContent className="space-y-4 py-2">
                {data.funnel.every((step) => step.sessions === 0 && step.total === 0) ? (
                  <p className="py-8 text-center text-xs text-muted-foreground">
                    还没有漏斗数据。有人访问、阅读、搜索或投稿后，这里会按会话显示每一步的留存。
                  </p>
                ) : (
                  data.funnel.map((step, index) => {
                    const previous = index === 0 ? null : (data.funnel[index - 1]?.sessions ?? 0)
                    const rate =
                      previous && previous > 0
                        ? Math.round((step.sessions / previous) * 100)
                        : null
                    const first = data.funnel[0]?.sessions ?? 0
                    const width =
                      step.sessions > 0 ? Math.max(3, (step.sessions / Math.max(first, 1)) * 100) : 0
                    return (
                      <div key={step.key} className="space-y-1.5">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-xs font-medium">{step.label}</span>
                          <span className="text-[10px] tabular-nums text-muted-foreground">
                            {fmt(step.sessions)} 会话 · {fmt(step.total)} 次
                            {rate !== null ? ` · ${rate}%` : ''}
                          </span>
                        </div>
                        <ProgressMeter
                          value={width}
                          label={`${step.label}会话占比`}
                          valueText={`${fmt(step.sessions)} 会话`}
                          showValue={false}
                          height="sm"
                          index={index}
                        />
                      </div>
                    )
                  })
                )}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader className="pb-1">
                <CardTitle className="text-sm">社区与内容</CardTitle>
                <p className="text-[11px] text-muted-foreground">
                  新增成员、投稿、入库作品与社区发言的同期节奏。
                </p>
              </CardHeader>
              <CardContent className="pt-2">
                <EChart
                  height={260}
                  ariaLabel={`${data.label} 社区与内容趋势`}
                  option={{
                    grid: { left: 8, right: 16, top: 44, bottom: 8, containLabel: true },
                    legend: {
                      top: 0,
                      left: 0,
                      itemWidth: 12,
                      itemHeight: 8,
                      textStyle: { fontSize: 10, color: chartTheme.muted },
                    },
                    xAxis: {
                      type: 'category',
                      data: trendLabels,
                      axisTick: { show: false },
                      axisLabel: { color: chartTheme.muted, fontSize: 9 },
                    },
                    yAxis: {
                      type: 'value',
                      minInterval: 1,
                      splitLine: { lineStyle: { color: chartTheme.border, opacity: 0.65 } },
                      axisLabel: { color: chartTheme.muted, fontSize: 10 },
                    },
                    tooltip: { trigger: 'axis', confine: true },
                    series: [
                      {
                        name: '新增成员',
                        type: 'line',
                        smooth: true,
                        symbol: 'none',
                        data: data.trend.map((row) => row.new_users),
                      },
                      {
                        name: '投稿',
                        type: 'line',
                        smooth: true,
                        symbol: 'none',
                        data: data.trend.map((row) => row.submissions),
                      },
                      {
                        name: '入库作品',
                        type: 'line',
                        smooth: true,
                        symbol: 'none',
                        data: data.trend.map((row) => row.resources),
                      },
                      {
                        name: '社区发言',
                        type: 'line',
                        smooth: true,
                        symbol: 'none',
                        data: data.trend.map(
                          (row) => row.forum_topics + row.forum_replies + row.comments,
                        ),
                      },
                    ],
                  }}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">待办余量</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5">
                <p className="text-xs text-muted-foreground">
                  截止查看时，四个队列合计 <b className="text-foreground">{fmt(pendingTotal)}</b> 条。
                </p>
                {BACKLOG_ITEMS.map((item) => (
                  <a
                    key={item.key}
                    href={item.href}
                    className="flex items-center justify-between rounded-md border px-2.5 py-2 text-xs transition-colors hover:bg-muted/40"
                  >
                    <span>{item.label}</span>
                    <Badge variant={data.backlog[item.key] > 0 ? 'secondary' : 'outline'}>
                      {fmt(data.backlog[item.key])}
                    </Badge>
                  </a>
                ))}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">热门作品</CardTitle>
                <p className="text-[11px] text-muted-foreground">按本期「阅读作品」事件排序。</p>
              </CardHeader>
              <CardContent className="space-y-2">
                {data.top_resources.length === 0 ? (
                  <p className="text-xs text-muted-foreground">本期还没有作品阅读事件。</p>
                ) : (
                  data.top_resources.map((item, index) => (
                    <a
                      key={item.resource_id}
                      href={`/catalog/${item.resource_id}`}
                      className="flex items-start justify-between gap-3 rounded-md px-1 py-1 text-xs transition-colors hover:bg-muted/40"
                    >
                      <span className="min-w-0">
                        <span className="mr-1.5 tabular-nums text-muted-foreground">{index + 1}.</span>
                        <span className="line-clamp-2">{item.title}</span>
                      </span>
                      <b className="shrink-0 tabular-nums">{fmt(item.reads)}</b>
                    </a>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">热门入口</CardTitle>
                <p className="text-[11px] text-muted-foreground">读者实际落到的站内路径。</p>
              </CardHeader>
              <CardContent className="space-y-2">
                {data.top_pages.length === 0 ? (
                  <p className="text-xs text-muted-foreground">本期还没有页面访问记录。</p>
                ) : (
                  data.top_pages.map((item) => (
                    <div key={item.path} className="flex items-center justify-between gap-3 text-xs">
                      <span className="min-w-0 truncate text-muted-foreground" title={item.path}>
                        {item.path}
                      </span>
                      <b className="shrink-0 tabular-nums">{fmt(item.views)}</b>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">处置结果</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {Object.entries(MODERATION_LABELS).map(([key, label]) => (
                  <div key={key} className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">{label}</span>
                    <b className="tabular-nums">{fmt(data.moderation_breakdown[key])}</b>
                  </div>
                ))}
                <div className="mt-3 border-t pt-3 text-xs text-muted-foreground">
                  本期处置事件 <b className="text-foreground">{fmt(data.totals.moderation_events)}</b> 条，
                  其中四类核验结果 <b className="text-foreground">{fmt(decisionTotal)}</b> 条；
                  活跃版主 <b className="text-foreground">{fmt(data.totals.active_moderators)}</b> 人。
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">后台高频动作</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {data.top_actions.length === 0 ? (
                  <p className="text-xs text-muted-foreground">本期没有后台审计动作。</p>
                ) : (
                  data.top_actions.map((item) => (
                    <div key={item.action} className="flex items-center justify-between gap-3 text-xs">
                      <span className="min-w-0 truncate text-muted-foreground">
                        {auditActionLabel(item.action)}
                      </span>
                      <b className="shrink-0 tabular-nums">{fmt(item.count)}</b>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">处置最多的人</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {data.top_moderators.length === 0 ? (
                  <p className="text-xs text-muted-foreground">本期没有人工核验处置。</p>
                ) : (
                  data.top_moderators.map((item) => (
                    <div key={item.user_id} className="flex items-center justify-between gap-3 text-xs">
                      <span className="inline-flex min-w-0 items-center gap-1.5 text-muted-foreground">
                        <Users className="h-3.5 w-3.5" />
                        <span className="truncate">{item.name}</span>
                      </span>
                      <b className="shrink-0 tabular-nums">{fmt(item.count)}</b>
                    </div>
                  ))
                )}
                <div className="mt-3 border-t pt-3 text-xs text-muted-foreground">
                  活跃管理员 <b className="text-foreground">{fmt(data.totals.active_admins)}</b> 人。
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            {[
              {
                label: '读到文末率',
                value:
                  data.totals.read_work > 0
                    ? `${Math.round((data.totals.read_complete / data.totals.read_work) * 100)}%`
                    : '—',
                note: '读完事件 / 阅读事件',
              },
              {
                label: '投稿提交成功率',
                value:
                  data.totals.submit_start > 0
                    ? `${Math.round((data.totals.submit_success / data.totals.submit_start) * 100)}%`
                    : '—',
                note: '提交成功 / 开始投稿',
              },
              {
                label: '每篇平均阅读',
                value:
                  data.totals.resources > 0
                    ? (data.totals.read_work / data.totals.resources).toFixed(1)
                    : '—',
                note: '阅读事件 / 本期入库作品',
              },
            ].map((item) => (
              <div key={item.label} className="rounded-lg border bg-muted/20 px-3 py-2.5">
                <p className="text-[11px] text-muted-foreground">{item.label}</p>
                <p className="mt-0.5 text-lg font-semibold tabular-nums">{item.value}</p>
                <p className="text-[10px] text-muted-foreground">{item.note}</p>
              </div>
            ))}
          </div>

          <p className="text-[11px] leading-relaxed text-muted-foreground">
            口径：周按周一至周日、月按自然月、年按自然年，统一在 Asia/Shanghai 时区切分；新增作品按资源入库时间统计，
            新增投稿按首次提交时间统计；“后台动作”来自审计日志，“处置结果”只统计论坛人工核验事件；页面访问与阅读事件来自第一方匿名统计，
            不采集 IP、UA 或账号身份。已软删除的帖子与回帖不计入新增。实时服务器指标在“运行与数据”页查看。
          </p>
        </div>
      )}
    </div>
  )
}