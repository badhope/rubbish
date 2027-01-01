import type { CSSProperties } from 'react'
import { cn } from '@/lib/utils'

interface ProgressRingProps {
  /** 0–100 的百分比；越界值会被夹紧。 */
  value: number
  /** 圆环下方的名称，同时作为无障碍名称的一部分。 */
  label: string
  /** 圆心数字下方的短说明，例如“篇共读”或“平均进度”。 */
  caption?: string
  size?: number
  stroke?: number
  tone?: 'primary' | 'chart-4'
  className?: string
}

/**
 * 环形进度可视化：用于“平均共读进度”这类单个比例的摘要。
 * 数值用等比圆环弧长表达，圆心保留大号数字，颜色走主题 token。
 */
export function ProgressRing({
  value,
  label,
  caption,
  size = 112,
  stroke = 10,
  tone = 'primary',
  className,
}: ProgressRingProps) {
  const clamped = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0
  const rounded = Math.round(clamped)
  return (
    <div
      className={cn('progress-ring', className)}
      role="img"
      aria-label={`${label} ${rounded}%`}
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
        <circle className="progress-ring-track" cx="50" cy="50" r="42" strokeWidth={stroke} />
        <circle
          className={cn('progress-ring-value', `progress-ring-tone-${tone}`)}
          cx="50"
          cy="50"
          r="42"
          pathLength={100}
          strokeWidth={stroke}
          strokeDasharray="100"
          transform="rotate(-90 50 50)"
          style={{ '--ring-value': clamped } as CSSProperties}
        />
      </svg>
      <span className="progress-ring-center">
        <strong className="progress-ring-number tabular-nums">
          {rounded}
          <small>%</small>
        </strong>
        <span className="progress-ring-caption">{caption ?? label}</span>
      </span>
    </div>
  )
}
