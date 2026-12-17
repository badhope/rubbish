import { useEffect, useRef, useState, type MouseEvent } from 'react'

export interface TopicWheelItem {
  id: string
  label: string
  short: string
}

function polar(angle: number, radius: number) {
  const rad = (angle * Math.PI) / 180
  return [110 + radius * Math.sin(rad), 110 - radius * Math.cos(rad)] as const
}

function wedgePath(index: number) {
  const start = index * 90 - 43
  const end = index * 90 + 43
  const [x1, y1] = polar(start, 98)
  const [x2, y2] = polar(end, 98)
  return `M 110 110 L ${x1.toFixed(1)} ${y1.toFixed(1)} A 98 98 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z`
}

/** 创作入口转盘：可直接点扇区，也可以让它转起来随机落一个入口。 */
export function TopicWheel({
  items,
  activeId,
  onSelect,
}: {
  items: TopicWheelItem[]
  activeId: string
  onSelect: (id: string) => void
}) {
  const initialIndex = Math.max(0, items.findIndex((item) => item.id === activeId))
  const [rotation, setRotation] = useState(() => (360 - initialIndex * 90) % 360)
  const [spinning, setSpinning] = useState(false)
  const timer = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timer.current) window.clearTimeout(timer.current)
    }
  }, [])

  const spin = () => {
    if (spinning || !items.length) return
    const targetIndex = Math.floor(Math.random() * items.length)
    const current = ((rotation % 360) + 360) % 360
    const desired = ((360 - targetIndex * 90) % 360 + 360) % 360
    const delta = (desired - current + 360) % 360
    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduceMotion) {
      setRotation((value) => value + delta)
      onSelect(items[targetIndex].id)
      return
    }
    setSpinning(true)
    setRotation((value) => value + 720 + delta)
    timer.current = window.setTimeout(() => {
      setSpinning(false)
      onSelect(items[targetIndex].id)
    }, 900)
  }

  const selectByClick = (event: MouseEvent<HTMLDivElement>) => {
    if (spinning) return
    const rect = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - rect.left - rect.width / 2
    const y = event.clientY - rect.top - rect.height / 2
    const distance = Math.hypot(x, y)
    const radius = rect.width / 2
    if (distance < radius * 0.28) return
    const pointAngle = ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360
    const relative = ((pointAngle - rotation) % 360 + 360) % 360
    const index = Math.round(relative / 90) % items.length
    onSelect(items[index].id)
  }

  return (
    <div className="topic-wheel-wrap">
      <div
        className="topic-wheel"
        role="group"
        aria-label="创作灵感转盘"
        onClick={selectByClick}
      >
        <span className="topic-wheel-pointer" aria-hidden="true" />
        <div
          className="topic-wheel-disc"
          style={{ transform: `rotate(${rotation}deg)` }}
        >
          <svg viewBox="0 0 220 220" aria-hidden="true" focusable="false">
            <circle cx="110" cy="110" r="102" className="topic-wheel-ring" />
            {items.map((item, index) => {
              const [tx, ty] = polar(index * 90, 66)
              return (
                <g key={item.id}>
                  <path
                    d={wedgePath(index)}
                    className={`topic-wedge topic-wedge-${index}`}
                    data-active={activeId === item.id ? 'true' : 'false'}
                  />
                  <text
                    x={tx}
                    y={ty}
                    textAnchor="middle"
                    dominantBaseline="central"
                    className="topic-wedge-label"
                  >
                    {item.short}
                  </text>
                </g>
              )
            })}
          </svg>
        </div>
        <button
          type="button"
          className="topic-wheel-hub"
          onClick={(event) => {
            event.stopPropagation()
            spin()
          }}
          disabled={spinning}
          aria-label="转动灵感转盘，随机选择创作类型"
        >
          <span>{spinning ? '转…' : '转一下'}</span>
        </button>
      </div>
      <p className="topic-wheel-note">点扇区直接选，或让转盘替你落一个入口。</p>
    </div>
  )
}
