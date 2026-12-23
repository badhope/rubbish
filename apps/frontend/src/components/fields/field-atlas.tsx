import { useMemo, useState, type CSSProperties } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight, Bell, BookOpen, Compass, Layers, Users } from 'lucide-react'
import type { DisciplineOption } from '@/lib/types'

interface AtlasPoint {
  x: number
  y: number
  flip: boolean
}

/**
 * 方向不是一格一格的分类柜，而是一片可以顺着走的星丛。
 * 每个方向落在一条缓慢外旋的星轨上，连线从中心散开；
 * 指向或聚焦某颗星，右侧卷轴展开它的说明与细分方向，点击直接进入。
 */
function buildPoints(count: number): AtlasPoint[] {
  if (count <= 0) return []
  if (count === 1) return [{ x: 50, y: 50, flip: false }]
  // 两条椭圆星轨：内轨少而稳，外轨顺着椭圆均匀铺开。
  // 标签上下交错，密集时也不会在顶部撞成一团。
  if (count <= 8) {
    return Array.from({ length: count }, (_, index) => {
      const angle = (index / count) * Math.PI * 2 - Math.PI / 2
      return {
        x: 50 + Math.cos(angle) * 32,
        y: 50 + Math.sin(angle) * 34,
        flip: index % 2 === 1,
      }
    })
  }
  const innerCount = Math.min(8, Math.max(5, Math.round(count * 0.3)))
  const outerCount = count - innerCount
  const points: AtlasPoint[] = []
  for (let index = 0; index < innerCount; index += 1) {
    const angle = (index / innerCount) * Math.PI * 2 - Math.PI / 2 + 0.35
    points.push({
      x: 50 + Math.cos(angle) * 18.5,
      y: 50 + Math.sin(angle) * 19.5,
      flip: index % 2 === 1,
    })
  }
  for (let index = 0; index < outerCount; index += 1) {
    const angle = (index / outerCount) * Math.PI * 2 - Math.PI / 2
    points.push({
      x: 50 + Math.cos(angle) * 36,
      y: 50 + Math.sin(angle) * 37,
      flip: index % 2 === 1,
    })
  }
  return points
}

export function FieldAtlas({ disciplines, workCounts }: { disciplines: DisciplineOption[]; workCounts?: Record<string, number> }) {
  const [active, setActive] = useState(0)
  const points = useMemo(() => buildPoints(disciplines.length), [disciplines.length])
  const current = disciplines[active] ?? disciplines[0]

  if (!current) return null

  return (
    <div className="field-atlas">
      <div className="field-atlas-stage-wrap">
        <div className="field-atlas-stage-head">
          <span className="field-atlas-kicker"><Compass aria-hidden="true" />方向星丛</span>
          <span className="field-atlas-hint">移动指针或按 Tab 逐颗浏览，点星进入方向</span>
        </div>
        <div className="field-atlas-stage" role="group" aria-label="方向星丛，可逐个聚焦查看">
          <svg className="field-atlas-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {points.map((point, index) => {
              const cx = 50 + (point.x - 50) * 0.55 + (point.y - 50) * 0.1
              const cy = 50 + (point.y - 50) * 0.55 - (point.x - 50) * 0.08
              return (
                <path
                  key={disciplines[index]?.slug ?? index}
                  className="field-atlas-line"
                  data-active={index === active || undefined}
                  d={`M 50 50 Q ${cx.toFixed(2)} ${cy.toFixed(2)} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`}
                />
              )
            })}
          </svg>
          <span className="field-atlas-core" aria-hidden="true">
            <span>方向</span>
            <strong>{disciplines.length}</strong>
          </span>
          {disciplines.map((discipline, index) => {
            const point = points[index]
            const isActive = index === active
            const dotSize = 10 + Math.min(discipline.subdisciplines.length, 7) * 1.4
            const style = {
              left: `${point.x}%`,
              top: `${point.y}%`,
              '--atlas-dot': `${dotSize}px`,
              '--atlas-delay': `${index * -2.7}s`,
            } as CSSProperties
            return (
              <Link
                key={discipline.slug}
                to="/fields/$slug"
                params={{ slug: discipline.slug }}
                className="field-atlas-node"
                data-active={isActive || undefined}
                data-flip={point.flip || undefined}
                style={style}
                onMouseEnter={() => setActive(index)}
                onFocus={() => setActive(index)}
                aria-label={`${discipline.name}${
                  discipline.subdisciplines.length > 0
                    ? `，${discipline.subdisciplines.length} 个细分方向`
                    : ''
                }`}
              >
                <span className="field-atlas-dot" aria-hidden="true" />
                <span className="field-atlas-node-name">{discipline.name}</span>
              </Link>
            )
          })}
        </div>
      </div>

      <aside className="field-atlas-detail" aria-live="polite">
        <div className="field-atlas-detail-top" key={current.slug}>
          <span className="field-atlas-index">
            {String(active + 1).padStart(2, '0')}
            <i>/</i>
            {String(disciplines.length).padStart(2, '0')}
          </span>
          <h2 className="field-atlas-title">{current.name}</h2>
          <p className="field-atlas-desc">
            {current.description?.trim() || '从这里进去，看看这个方向正在被怎样讨论、怎样写。'}
          </p>
          {workCounts?.[current.name] != null ? (
            <p className="mt-2 text-[11px] text-muted-foreground">{workCounts[current.name]} 篇公开作品</p>
          ) : null}
        </div>
        {current.subdisciplines.length > 0 ? (
          <div className="field-atlas-subs">
            <span className="field-atlas-subs-label">
              <Layers aria-hidden="true" />
              细分方向 · {current.subdisciplines.length}
            </span>
            <div className="field-atlas-chips">
              {current.subdisciplines.slice(0, 8).map((sub) => (
                <span key={sub.id} className="field-atlas-chip">{sub.name}</span>
              ))}
              {current.subdisciplines.length > 8 ? (
                <span className="field-atlas-chip field-atlas-chip-more">
                  +{current.subdisciplines.length - 8}
                </span>
              ) : null}
            </div>
          </div>
        ) : (
          <p className="field-atlas-subs-empty">这个方向还在长，进去是先到的人。</p>
        )}
        <ul className="field-atlas-detail-notes">
          <li><BookOpen aria-hidden="true" />读这一方向的作品与讨论</li>
          <li><Users aria-hidden="true" />看看正在同方向研究的人</li>
          <li><Bell aria-hidden="true" />进入后可订阅方向更新</li>
        </ul>
        <Link
          to="/fields/$slug"
          params={{ slug: current.slug }}
          className="field-atlas-enter"
        >
          沿这个方向读
          <ArrowRight aria-hidden="true" />
        </Link>
      </aside>

      <ul className="field-atlas-mobile-list" aria-label="全部学科方向">
        {disciplines.map((discipline) => (
          <li key={discipline.slug}>
            <Link to="/fields/$slug" params={{ slug: discipline.slug }} className="field-atlas-mobile-card">
              <span className="min-w-0 flex-1">
                <span className="field-atlas-mobile-name">{discipline.name}</span>
                {discipline.description?.trim() ? (
                  <span className="field-atlas-mobile-desc">{discipline.description}</span>
                ) : null}
                <span className="field-atlas-mobile-meta">
                  {discipline.subdisciplines.length > 0
                    ? `${discipline.subdisciplines.length} 个细分方向`
                    : '从这里进去'}
                  {workCounts?.[discipline.name] != null ? ` · ${workCounts[discipline.name]} 篇作品` : ''}
                </span>
              </span>
              <ArrowRight className="field-atlas-mobile-arrow" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
