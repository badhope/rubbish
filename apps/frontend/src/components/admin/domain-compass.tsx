import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import type { LucideIcon } from 'lucide-react'

export interface DomainCompassItem {
  key: string
  short: string
  title: string
  desc: string
  to: string
  icon: LucideIcon
  moduleCount: number
  pending: number
}

const POSITIONS = ['n', 'e', 's', 'w'] as const

function polar(angle: number, radius: number) {
  const rad = ((angle - 90) * Math.PI) / 180
  return [140 + radius * Math.cos(rad), 140 + radius * Math.sin(rad)] as const
}

function wedgePath(centerAngle: number) {
  const start = centerAngle - 41
  const end = centerAngle + 41
  const [x1, y1] = polar(start, 118)
  const [x2, y2] = polar(end, 118)
  const [x3, y3] = polar(end, 72)
  const [x4, y4] = polar(start, 72)
  const large = end - start > 180 ? 1 : 0
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A 118 118 0 ${large} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} L ${x3.toFixed(1)} ${y3.toFixed(1)} A 72 72 0 ${large} 0 ${x4.toFixed(1)} ${y4.toFixed(1)} Z`
}

/** 后台四域罗盘：悬停/聚焦一个方位，中心读出任一域的任务；点击直接进域。 */
export function DomainCompass({ domains }: { domains: DomainCompassItem[] }) {
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const active = domains.find((item) => item.key === activeKey) ?? null
  const totalModules = domains.reduce((sum, item) => sum + item.moduleCount, 0)
  const totalPending = domains.reduce((sum, item) => sum + item.pending, 0)

  return (
    <div
      className="domain-compass"
      onMouseLeave={() => setActiveKey(null)}
      role="group"
      aria-label="四域罗盘"
    >
      <div className="domain-compass-stage">
        <svg className="domain-compass-art" viewBox="0 0 280 280" aria-hidden="true">
          <circle className="compass-rim" cx="140" cy="140" r="132" />
          <circle className="compass-orbit" cx="140" cy="140" r="122" />
          <g className="compass-ticks">
            {Array.from({ length: 24 }).map((_, index) => {
              const [x1, y1] = polar(index * 15, 124)
              const [x2, y2] = polar(index * 15, index % 6 === 0 ? 134 : 130)
              return (
                <line
                  key={index}
                  x1={x1.toFixed(1)}
                  y1={y1.toFixed(1)}
                  x2={x2.toFixed(1)}
                  y2={y2.toFixed(1)}
                />
              )
            })}
          </g>
          {domains.map((item, index) => (
            <path
              key={item.key}
              className="compass-wedge"
              data-active={activeKey === item.key ? 'true' : 'false'}
              d={wedgePath(index * 90)}
            />
          ))}
          <circle className="compass-hub-ring" cx="140" cy="140" r="68" />
        </svg>

        <div className="domain-compass-hub" aria-live="polite">
          <span>{active ? active.title : '四域罗盘'}</span>
          <strong>
            {active
              ? active.pending > 0
                ? `${active.pending} 项待办`
                : `${active.moduleCount} 个模块`
              : totalPending > 0
                ? `${totalPending} 项待办`
                : `${totalModules} 个模块`}
          </strong>
          <small>{active ? active.desc : '移近方位查看，点击进入'}</small>
        </div>

        {domains.map((item, index) => {
          const Icon = item.icon
          return (
            <Link
              key={item.key}
              to={item.to}
              className="domain-compass-node"
              data-pos={POSITIONS[index]}
              data-active={activeKey === item.key ? 'true' : 'false'}
              onMouseEnter={() => setActiveKey(item.key)}
              onFocus={() => setActiveKey(item.key)}
              onBlur={() => setActiveKey(null)}
            >
              <Icon aria-hidden="true" />
              <span>{item.short}</span>
              {item.pending > 0 ? <i>{item.pending}</i> : null}
            </Link>
          )
        })}
      </div>
      <p className="domain-compass-note">
        指向方位看概况，点按直接进入该域；也可以从模块大卡进入。
      </p>
    </div>
  )
}
