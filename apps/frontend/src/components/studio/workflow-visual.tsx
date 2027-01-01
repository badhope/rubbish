import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight, PenLine } from 'lucide-react'
import type { MeWorkStats } from '@/hooks/api/use-modules'
import { cn } from '@/lib/utils'

type StatusKey = 'draft' | 'under_review' | 'revision' | 'published' | 'other'

interface StatusMeta {
  key: StatusKey
  label: string
  color: string
  link: '/write' | '/studio/works'
  search?: { status: 'reviewing' | 'needs_revision' | 'accepted' }
}

const STATUS_META: readonly StatusMeta[] = [
  { key: 'published', label: '已公开', color: 'var(--chart-1)', link: '/studio/works', search: { status: 'accepted' } },
  { key: 'under_review', label: '审核中', color: 'var(--chart-4)', link: '/studio/works', search: { status: 'reviewing' } },
  { key: 'revision', label: '待修改', color: 'var(--absurd)', link: '/studio/works', search: { status: 'needs_revision' } },
  { key: 'draft', label: '草稿', color: 'var(--chart-5)', link: '/write' },
  { key: 'other', label: '其他状态', color: 'var(--chart-3)', link: '/studio/works' },
] as const

function buildRows(stats: MeWorkStats) {
  const base: Record<Exclude<StatusKey, 'other'>, number> = {
    draft: Math.max(0, stats.draft),
    under_review: Math.max(0, stats.under_review),
    revision: Math.max(0, stats.revision),
    published: Math.max(0, stats.published),
  }
  const covered = base.draft + base.under_review + base.revision + base.published
  const other = Math.max(0, stats.total - covered)
  const counts: Record<StatusKey, number> = { ...base, other }
  const total = Math.max(1, covered + other)
  return STATUS_META.map((meta) => ({
    ...meta,
    count: counts[meta.key],
    percent: (counts[meta.key] / total) * 100,
  })).filter((row) => row.count > 0 || row.key !== 'other')
}

/**
 * 工作台的稿件分布环图：把“我的稿件”一个总数拆成草稿、审核中、
 * 待修改、已公开与其他状态。移到/聚焦某一项时圆心显示该项数量，
 * 点击图例直接进入对应列表。
 */
export function WorkflowVisual({
  stats,
  loading = false,
  className,
}: {
  stats?: MeWorkStats | null
  loading?: boolean
  className?: string
}) {
  const [activeKey, setActiveKey] = useState<StatusKey | null>(null)

  if (loading) {
    return (
      <section
        className={cn('rounded-xl border bg-card p-4 sm:p-5', className)}
        role="status"
        aria-busy="true"
        aria-label="正在统计稿件分布"
      >
        <div className="skeleton-shimmer h-4 w-32 rounded" />
        <div className="mt-4 grid gap-4 sm:grid-cols-[132px_minmax(0,1fr)] sm:items-center">
          <div className="skeleton-shimmer mx-auto h-[120px] w-[120px] rounded-full" />
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((item) => (
              <div key={item} className="skeleton-shimmer h-12 rounded-lg" />
            ))}
          </div>
        </div>
      </section>
    )
  }

  if (!stats || stats.total <= 0) {
    return (
      <section className={cn('rounded-xl border bg-card p-4 sm:p-5', className)} aria-label="稿件进度分布">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">稿件进度分布</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              写下第一篇后，这里会把草稿、审核、修改与公开的稿件画成一张图。
            </p>
          </div>
          <Link
            to="/write"
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            <PenLine className="h-3.5 w-3.5" aria-hidden="true" />
            开始写
          </Link>
        </div>
      </section>
    )
  }

  const rows = buildRows(stats)
  const visibleRows = rows.filter((row) => row.count > 0)
  const active = rows.find((row) => row.key === activeKey && row.count > 0) ?? null
  const total = rows.reduce((sum, row) => sum + row.count, 0)
  const arcs = rows.map((row, index) => ({
    ...row,
    offset: rows.slice(0, index).reduce((sum, prev) => sum + prev.percent, 0),
  }))

  return (
    <section className={cn('rounded-xl border bg-card p-4 sm:p-5', className)} aria-label="稿件进度分布">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">稿件进度分布</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            共 {stats.total} 篇稿件与草稿；移入或聚焦色块查看占比，点击进入对应列表。
          </p>
        </div>
        <Link
          to="/studio/works"
          className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-primary"
        >
          全部稿件
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      <div className="mt-3 grid gap-4 sm:grid-cols-[132px_minmax(0,1fr)] sm:items-center">
        <div className="relative mx-auto h-[124px] w-[124px]">
          <svg viewBox="0 0 100 100" className="workflow-donut" role="img" aria-label="稿件状态分布环图">
            <circle className="workflow-donut-track" cx="50" cy="50" r="42" strokeWidth="11" />
            {arcs.map((row) =>
              row.count > 0 ? (
                <circle
                  key={row.key}
                  className={cn(
                    'workflow-donut-seg',
                    active && active.key !== row.key && 'is-dimmed',
                  )}
                  cx="50"
                  cy="50"
                  r="42"
                  pathLength={100}
                  strokeWidth="11"
                  stroke={row.color}
                  strokeDasharray={`${Math.max(0.6, row.percent - 0.7)} ${100 - Math.max(0.6, row.percent - 0.7)}`}
                  strokeDashoffset={-row.offset}
                  transform="rotate(-90 50 50)"
                />
              ) : null,
            )}
          </svg>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <strong className="text-2xl leading-none tabular-nums">
              {active ? active.count : total}
            </strong>
            <span className="mt-1 max-w-[84px] text-[12px] leading-tight text-muted-foreground">
              {active ? `${active.label} · ${Math.round(active.percent)}%` : '全部稿件'}
            </span>
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {visibleRows.map((row) => (
            <Link
              key={row.key}
              to={row.link}
              search={row.search as never}
              onMouseEnter={() => setActiveKey(row.key)}
              onMouseLeave={() => setActiveKey(null)}
              onFocus={() => setActiveKey(row.key)}
              onBlur={() => setActiveKey(null)}
              className={cn(
                'group flex min-h-11 items-center gap-2.5 rounded-lg border border-border/70 bg-muted/20 px-2.5 py-2 transition-colors hover:border-primary/35 hover:bg-muted/50 focus-visible:border-ring focus-visible:outline-none',
                active?.key === row.key && 'border-primary/40 bg-muted/60',
              )}
            >
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ background: row.color }}
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium leading-tight">{row.label}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums">
                  {Math.round(row.percent)}%
                </span>
              </span>
              <strong className="text-base leading-none tabular-nums">{row.count}</strong>
              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden="true" />
            </Link>
          ))}
        </div>
      </div>
    </section>
  )
}
