import type { AdminAnalytics } from '@/lib/types'
import { ProgressMeter } from '@/components/common/progress-meter'
import { useChartTheme } from '@/hooks/use-chart-theme'
import { EChart } from './echart'

// 后台看板的三张图：流量趋势、热门页面、来源。
// 数字全部来自 /admin/analytics/summary，不在前端二次估算，
// 也不把“页面访问”冒充成“独立访客”。颜色全部走当前主题的 CSS token，
// 深色模式和四套色板下坐标轴与标签都保持可读。

function EmptyChart({ text }: { text: string }) {
  return (
    <div className="flex h-[180px] flex-col items-center justify-center gap-2 rounded-lg border border-dashed text-center">
      <span className="text-2xl font-semibold text-muted-foreground">—</span>
      <p className="max-w-[16rem] text-xs leading-relaxed text-muted-foreground">{text}</p>
    </div>
  )
}

export function PageViewTrend({ data }: { data: AdminAnalytics['daily'] }) {
  const theme = useChartTheme()
  if (data.length === 0) return <EmptyChart text="暂无页面访问数据。站点有公开访问后，这里会按自然日累计。" />
  const labels = data.map((d) => d.date.slice(5))
  return (
    <EChart
      height={230}
      ariaLabel="近七天页面访问趋势"
      option={{
        grid: { left: 8, right: 16, top: 28, bottom: 8, containLabel: true },
        xAxis: {
          type: 'category',
          data: labels,
          axisLine: { lineStyle: { color: theme.border } },
          axisTick: { show: false },
          axisLabel: { color: theme.muted, fontSize: 10 },
        },
        yAxis: {
          type: 'value',
          minInterval: 1,
          splitLine: { lineStyle: { color: theme.border, opacity: 0.65 } },
          axisLabel: { color: theme.muted, fontSize: 10 },
        },
        tooltip: {
          trigger: 'axis',
          formatter: (p: unknown) => {
            const row = (p as { name?: string; value?: number }[])[0]
            return `${row?.name ?? ''}：${row?.value ?? 0} 次页面访问`
          },
        },
        series: [
          {
            type: 'bar',
            data: data.map((d) => d.views),
            barWidth: '42%',
            itemStyle: { color: theme.chart1, borderRadius: [4, 4, 0, 0] },
            label: { show: true, position: 'top', color: theme.muted, fontSize: 10 },
            animationDelay: (index: number) => index * 45,
          },
        ],
      }}
    />
  )
}

export function TopPathsBar({ data }: { data: AdminAnalytics['paths'] }) {
  const theme = useChartTheme()
  const entries = data.slice(0, 8)
  if (entries.length === 0) return <EmptyChart text="暂无热门页面。等公开页面产生访问后，这里会显示路径排行。" />
  return (
    <EChart
      height={280}
      ariaLabel="热门页面访问排行"
      option={{
        grid: { left: 8, right: 48, top: 8, bottom: 8, containLabel: true },
        xAxis: {
          type: 'value',
          minInterval: 1,
          splitLine: { lineStyle: { color: theme.border, opacity: 0.65 } },
          axisLabel: { color: theme.muted, fontSize: 10 },
        },
        yAxis: {
          type: 'category',
          inverse: true,
          data: entries.map((e) => e.path),
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: { color: theme.muted, fontSize: 10, width: 150, overflow: 'truncate' },
        },
        tooltip: {
          trigger: 'item',
          formatter: (p: unknown) => {
            const row = p as { name?: string; value?: number }
            return `${row.name ?? ''}：${row.value ?? 0} 次`
          },
        },
        series: [
          {
            type: 'bar',
            data: entries.map((e) => e.views),
            barWidth: 14,
            itemStyle: { color: theme.chart2, borderRadius: [0, 4, 4, 0] },
            label: { show: true, position: 'right', color: theme.muted, fontSize: 10 },
            animationDelay: (index: number) => index * 40,
          },
        ],
      }}
    />
  )
}

export function ReferrerBar({ data }: { data: AdminAnalytics['referrers'] }) {
  const theme = useChartTheme()
  const entries = data.slice(0, 6).map((e) => ({
    label: e.referrer ? e.referrer.replace(/^https?:\/\//, '').slice(0, 42) : '直接访问',
    views: e.views,
  }))
  if (entries.length === 0) return <EmptyChart text="暂无来源数据。访客从站外链接进入后，这里会显示来源排行。" />
  return (
    <EChart
      height={230}
      ariaLabel="访问来源排行"
      option={{
        grid: { left: 8, right: 40, top: 8, bottom: 8, containLabel: true },
        xAxis: {
          type: 'value',
          minInterval: 1,
          splitLine: { lineStyle: { color: theme.border, opacity: 0.65 } },
          axisLabel: { color: theme.muted, fontSize: 10 },
        },
        yAxis: {
          type: 'category',
          inverse: true,
          data: entries.map((e) => e.label),
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: { color: theme.muted, fontSize: 10, width: 150, overflow: 'truncate' },
        },
        tooltip: {
          trigger: 'item',
          formatter: (p: unknown) => {
            const row = p as { name?: string; value?: number }
            return `${row.name ?? ''}：${row.value ?? 0} 次`
          },
        },
        series: [
          {
            type: 'bar',
            data: entries.map((e) => e.views),
            barWidth: 14,
            itemStyle: { color: theme.chart4, borderRadius: [0, 4, 4, 0] },
            label: { show: true, position: 'right', color: theme.muted, fontSize: 10 },
            animationDelay: (index: number) => index * 40,
          },
        ],
      }}
    />
  )
}

export function FunnelBars({ data }: { data: AdminAnalytics['funnel'] }) {
  if (data.length === 0 || data.every((step) => step.sessions === 0 && step.total === 0)) {
    return <EmptyChart text="还没有漏斗数据。有人访问、阅读、搜索或投稿后，这里会按会话显示每一步的留存。" />
  }
  const first = data[0]?.sessions ?? 0
  const max = Math.max(first, 1)
  return (
    <div className="space-y-4 py-1">
      {data.map((step, index) => {
        const previous = index === 0 ? null : (data[index - 1]?.sessions ?? 0)
        const rate = previous && previous > 0
          ? Math.round((step.sessions / previous) * 100)
          : null
        const width = step.sessions > 0 ? Math.max(3, (step.sessions / max) * 100) : 0
        return (
          <div key={step.key} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm font-medium">{step.label}</span>
              <span className="text-[11px] tabular-nums text-muted-foreground">
                {step.sessions.toLocaleString('zh-CN')} 个会话 · {step.total.toLocaleString('zh-CN')} 次
                {rate !== null ? ` · 较上一步 ${rate}%` : ''}
              </span>
            </div>
            <ProgressMeter
              value={width}
              label={`${step.label}会话占比`}
              valueText={`${step.sessions.toLocaleString('zh-CN')} 个会话`}
              showValue={false}
              index={index}
            />
          </div>
        )
      })}
    </div>
  )
}
