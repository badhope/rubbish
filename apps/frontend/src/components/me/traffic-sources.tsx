import { useState, type CSSProperties } from 'react'
import { cn } from '@/lib/utils'

export interface TrafficSourceRow {
  key: string
  label: string
  views: number
  percent: number
}

interface CompletionSummary {
  tracked_reads: number
  completed_reads: number
  rate: number | null
}

const DONUT_RADIUS = 41

/** 近 30 天阅读入口占比与完读率。只展示聚合数，不展示任何读者身份。 */
export function TrafficSources({
  sources,
  total,
  completion,
}: {
  sources: TrafficSourceRow[]
  total: number
  completion?: CompletionSummary
}) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null)
  const active = activeIndex != null ? sources[activeIndex] : null
  const segments = sources.map((item, index) => {
    const percent = Math.max(0, Math.min(100, item.percent))
    const before = sources
      .slice(0, index)
      .reduce((sum, row) => sum + Math.max(0, Math.min(100, row.percent)), 0)
    const gap = percent > 0 ? Math.min(0.55, percent * 0.25) : 0
    const length = Math.max(0, percent - gap)
    return {
      item,
      index,
      length,
      dashOffset: -before,
    }
  })

  return (
    <div className="mt-4 border-t pt-4">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h3 className="text-[14px] font-semibold">读者从哪里来</h3>
          <p className="mt-0.5 text-[12px] text-muted-foreground">
            近 30 天 · 同一会话只计一次，匿名访客也计入
          </p>
        </div>
        <span className="shrink-0 whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground">
          {total} 次打开
        </span>
      </div>

      {sources.length ? (
        <div className="traffic-donut-layout">
          <div className="traffic-donut">
            <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
              <circle cx="50" cy="50" r={DONUT_RADIUS} className="traffic-track" />
              {segments.map(({ item, index, length, dashOffset }) => (
                <circle
                  key={item.key}
                  cx="50"
                  cy="50"
                  r={DONUT_RADIUS}
                  className={cn(
                    `traffic-seg traffic-tone-${index % 4}`,
                    activeIndex === index && 'is-active',
                  )}
                  pathLength={100}
                  strokeDasharray={`${length} ${100 - length}`}
                  strokeDashoffset={dashOffset}
                  transform="rotate(-90 50 50)"
                  style={{ animationDelay: `${index * 65}ms`, '--seg-dash': `${length} ${100 - length}` } as CSSProperties}
                />
              ))}
            </svg>
            <div className="traffic-donut-center" aria-live="polite">
              <span>{active ? active.label : '全部入口'}</span>
              <strong>{active ? `${active.percent}%` : total}</strong>
              <small>{active ? `${active.views} 次` : '次打开'}</small>
            </div>
          </div>

          <div className="traffic-legend">
            {sources.map((item, index) => (
              <button
                key={item.key}
                type="button"
                className={cn(
                  'traffic-legend-row',
                  activeIndex === index && 'is-active',
                )}
                onMouseEnter={() => setActiveIndex(index)}
                onMouseLeave={() => setActiveIndex(null)}
                onFocus={() => setActiveIndex(index)}
                onBlur={() => setActiveIndex(null)}
                onClick={() =>
                  setActiveIndex((current) => (current === index ? null : index))
                }
              >
                <span className={`traffic-swatch traffic-tone-${index % 4}`} />
                <span className="traffic-legend-label">{item.label}</span>
                <span className="traffic-legend-value">
                  {item.percent}% · {item.views}
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <p className="mt-3 rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
          还没有可归类的访问。首页、搜索、关注页或站外链接打开作品后，这里会出现占比。
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2 border-t pt-3">
        <div>
          <span className="text-xs text-muted-foreground">完读率</span>
          <span className="ml-2 font-mono text-lg tabular-nums">
            {completion?.rate != null ? `${completion.rate}%` : '—'}
          </span>
        </div>
        <span className="text-[12px] text-muted-foreground">
          {completion && completion.tracked_reads > 0
            ? `${completion.completed_reads} / ${completion.tracked_reads} 个阅读会话读到文末`
            : '还没有读到文末的会话数据'}
        </span>
      </div>
    </div>
  )
}
