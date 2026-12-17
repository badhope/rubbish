/**
 * 热榜每行的“火候表”：半圆刻度从 0 到 100，
 * 指针移入或键盘聚焦一行时，弧线会再亮一档。
 */
export function HotGauge({ score, label }: { score: number; label: string }) {
  const clamped = Math.max(0, Math.min(100, score))
  return (
    <div className="hot-gauge" role="img" aria-label={`${label} ${Math.round(clamped)}`}>
      <svg viewBox="0 0 64 40" aria-hidden="true">
        <path className="hot-gauge-track" d="M 8 36 A 24 24 0 0 1 56 36" pathLength="100" />
        <path
          className="hot-gauge-arc"
          d="M 8 36 A 24 24 0 0 1 56 36"
          pathLength="100"
          style={{ strokeDasharray: `${clamped} 100` }}
        />
        <circle className="hot-gauge-pin" cx="8" cy="36" r="1.6" />
        <circle className="hot-gauge-pin" cx="56" cy="36" r="1.6" />
      </svg>
      <strong>{Math.round(clamped)}</strong>
      <span>{label}</span>
    </div>
  )
}
