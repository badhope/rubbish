import type { CSSProperties } from 'react'
import { cn } from '@/lib/utils'

interface ProgressMeterProps {
  /** 0–100 的百分比；越界值会被夹紧，保证进度条与 aria 数值一致。 */
  value: number
  /** 可读名称，同时作为 progressbar 的无障碍名称。 */
  label: string
  /** 读屏和右侧数值使用的文案；默认显示 `NN%`。 */
  valueText?: string
  showValue?: boolean
  height?: 'sm' | 'md'
  tone?: 'primary' | 'muted'
  index?: number
  className?: string
}

/** 统一的进度可视化：薄轨道 + 从左侧长出的填充条，带 progressbar 语义。 */
export function ProgressMeter({
  value,
  label,
  valueText,
  showValue = true,
  height = 'md',
  tone = 'primary',
  index = 0,
  className,
}: ProgressMeterProps) {
  const clamped = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0
  const rounded = Math.round(clamped)
  const display = valueText ?? `${rounded}%`
  return (
    <div className={cn('progress-meter', className)}>
      {showValue && (
        <div className="progress-meter-head">
          <span className="progress-meter-label">{label}</span>
          <span className="progress-meter-value tabular-nums">{display}</span>
        </div>
      )}
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={rounded}
        aria-valuetext={display}
        className={cn('progress-meter-track', `progress-meter-track-${height}`)}
      >
        <span
          className={cn('progress-meter-fill', `progress-meter-tone-${tone}`)}
          style={{ width: `${clamped}%`, '--progress-delay': `${Math.min(index, 8) * 70}ms` } as CSSProperties}
        />
      </div>
    </div>
  )
}
