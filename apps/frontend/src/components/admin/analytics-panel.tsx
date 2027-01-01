import { useState } from 'react'
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Check,
  ChevronDown,
  ClipboardCopy,
  Download,
  Eye,
  Route,
} from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { useAdminAnalytics, useCatalogStats, useEditorBrief } from '@/hooks/api/use-modules'
import {
  FunnelBars,
  PageViewTrend,
  ReferrerBar,
  TopPathsBar,
} from '@/components/charts/admin-overview'

function fmt(n: number | null | undefined) {
  return (n ?? 0).toLocaleString('zh-CN')
}

export function AdminAnalyticsPanel() {
  const { data: stats, isLoading: statsLoading } = useCatalogStats()
  const { data: analytics, isLoading: analyticsLoading } = useAdminAnalytics(7)
  const { data: brief, isLoading: briefLoading } = useEditorBrief(7)
  const [showCharts, setShowCharts] = useState(false)
  const [copiedBrief, setCopiedBrief] = useState(false)

  const copyBrief = async () => {
    if (!brief) return
    try {
      await navigator.clipboard.writeText(brief.summary_markdown)
      setCopiedBrief(true)
      window.setTimeout(() => setCopiedBrief(false), 2000)
    } catch {
      // 剪贴板被浏览器拒绝时保留页面原文，不假装复制成功。
    }
  }

  const records = stats?.total ?? 0
  const drafts = stats?.draft_total ?? 0
  const reads = stats?.reads_total ?? 0
  const downloads = stats?.downloads_total ?? 0
  const views = analytics?.total ?? 0
  const paths = analytics?.unique_paths ?? 0

  const cards = [
    {
      label: '已公开文章',
      value: fmt(records),
      sub: drafts > 0 ? `另有 ${drafts} 篇草稿，不计入公开` : '研究文章与自由创作',
      icon: BookOpen,
    },
    {
      label: '总阅读次数',
      value: fmt(reads),
      sub: records > 0 ? `每条平均 ${(reads / records).toFixed(1)} 次` : '暂无公开内容',
      icon: Eye,
    },
    {
      label: '总下载次数',
      value: fmt(downloads),
      sub: records > 0 ? `每条平均 ${(downloads / records).toFixed(1)} 次` : '暂无下载',
      icon: Download,
    },
    {
      label: '近 7 天页面访问',
      value: fmt(views),
      sub: `${fmt(paths)} 个页面有访问 · 按会话去重`,
      icon: Route,
    },
  ]

  const briefStats = [
    { label: '本周新投稿', value: brief?.metrics.submissions ?? 0 },
    { label: '当前待初审', value: brief?.metrics.pending_submissions ?? 0 },
    { label: '本周新留言', value: brief?.metrics.comments ?? 0 },
    { label: '待作者回应', value: brief?.metrics.unanswered_comments ?? 0 },
  ]

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-medium">
            <BarChart3 className="h-5 w-5 text-primary" />
            站点数据总览
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            文章、阅读、下载与页面访问都来自运行数据；页面访问只记路径与来源，不采 IP / UA / 用户 ID，因此不称 UV。
          </p>
        </div>
        <p className="text-xs text-muted-foreground">
          {statsLoading || analyticsLoading ? '数据加载中…' : '每 60 秒自动刷新'}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map(({ label, value, sub, icon: Icon }) => (
          <Card key={label} data-motion="admin-stat">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs text-muted-foreground">{label}</p>
                <Icon className="h-4 w-4 text-primary" />
              </div>
              <p className="mt-2 text-3xl font-semibold tabular-nums">{value}</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{sub}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-3 pb-2">
          <div>
            <CardTitle className="text-sm">本周编辑简报</CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              {brief
                ? `${brief.period.start} 至 ${brief.period.end} · 只列需要你决定或提醒的事`
                : briefLoading
                  ? '正在读取本周数据…'
                  : '本周数据暂时没加载出来'}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void copyBrief()}
            disabled={!brief}
            className="shrink-0"
          >
            {copiedBrief ? <Check className="mr-1 h-3.5 w-3.5" /> : <ClipboardCopy className="mr-1 h-3.5 w-3.5" />}
            {copiedBrief ? '已复制' : '复制简报'}
          </Button>
        </CardHeader>
        <CardContent className="space-y-4 pt-1">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {briefStats.map((item) => (
              <div key={item.label} className="rounded-lg border bg-muted/20 px-3 py-2">
                <p className="text-xs text-muted-foreground">{item.label}</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{fmt(item.value)}</p>
              </div>
            ))}
          </div>

          <div className="space-y-2">
            {brief?.actions.map((action, index) => (
              <div
                key={`${action.level}-${index}`}
                className={cn(
                  'flex items-start gap-2 rounded-lg border px-3 py-2 text-xs leading-relaxed',
                  action.level === 'urgent' && 'border-rose-200 bg-rose-50 text-rose-950 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200',
                  action.level === 'watch' && 'border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200',
                  action.level === 'info' && 'border-border bg-muted/30 text-muted-foreground',
                )}
              >
                {action.level === 'urgent' ? (
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                ) : (
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-60" />
                )}
                <span>{action.text}</span>
              </div>
            ))}
            {!brief && !briefLoading ? (
              <p className="text-xs text-muted-foreground">没有读到本周简报，稍后刷新试试。</p>
            ) : null}
          </div>

          {brief && brief.top_works.length > 0 ? (
            <div>
              <p className="mb-1.5 text-xs font-medium text-muted-foreground">本周最多阅读</p>
              <div className="space-y-1">
                {brief.top_works.map((work) => (
                  <a
                    key={work.id}
                    href={`/catalog/${work.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-baseline justify-between gap-3 text-xs hover:text-primary"
                  >
                    <span className="truncate">{work.title}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">{fmt(work.views)} 次</span>
                  </a>
                ))}
              </div>
            </div>
          ) : null}

          <p className="text-xs leading-relaxed text-muted-foreground">
            简报按中国时区自然周窗口统计。待初审和待回应是当前存量，不只看本周新增；漏斗仍按匿名会话去重。
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-1">
          <CardTitle className="text-sm">近 7 天读者漏斗</CardTitle>
          <p className="text-xs leading-relaxed text-muted-foreground">
            访问 → 阅读作品 → 主动搜索 → 开始投稿 → 提交成功。按匿名会话去重，
            不采集账号、IP 或搜索原文；它回答“人在哪一步停了”，不冒充 UV。
          </p>
        </CardHeader>
        <CardContent className="pt-2">
          <FunnelBars data={analytics?.funnel ?? []} />
        </CardContent>
      </Card>

      <button
        type="button"
        onClick={() => setShowCharts((value) => !value)}
        className="flex w-full items-center justify-between rounded-lg border bg-card px-4 py-3 text-sm text-muted-foreground lg:hidden"
      >
        <span>{showCharts ? '收起趋势与来源' : '展开趋势与来源'}</span>
        <ChevronDown className={cn('h-4 w-4 transition-transform', showCharts && 'rotate-180')} />
      </button>

      <div className={cn('space-y-4', !showCharts && 'hidden lg:block')}>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-sm">近 7 天页面访问趋势</CardTitle>
          </CardHeader>
          <CardContent className="pt-2">
            <PageViewTrend data={analytics?.daily ?? []} />
          </CardContent>
        </Card>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader className="pb-1">
              <CardTitle className="text-sm">热门页面 Top 8</CardTitle>
            </CardHeader>
            <CardContent className="pt-2">
              <TopPathsBar data={analytics?.paths ?? []} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-1">
              <CardTitle className="text-sm">访问来源 Top 6</CardTitle>
            </CardHeader>
            <CardContent className="pt-2">
              <ReferrerBar data={analytics?.referrers ?? []} />
            </CardContent>
          </Card>
        </div>

        <p className="text-xs leading-relaxed text-muted-foreground">
          口径：阅读/下载为站内累计；页面访问为同一会话内同一路径只记一次，近 7 天按中国时区自然日切分。
        </p>
      </div>
    </section>
  )
}
