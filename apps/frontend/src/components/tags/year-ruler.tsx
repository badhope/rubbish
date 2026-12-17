import type { CSSProperties } from 'react'
import { Link } from '@tanstack/react-router'
import type { FacetBucket } from '@/lib/types'

/**
 * 年份归档从一排胶囊改成一把可以横着翻的刻度尺：
 * 柱子的高低就是那一年的作品数，从左到右按时间走；
 * 点哪一年，就进入这一年的作品列表。
 */
export function YearRuler({ years }: { years: FacetBucket[] }) {
  if (!years.length) return null
  const ordered = [...years].sort((a, b) => Number(a.value) - Number(b.value))
  const max = Math.max(1, ...ordered.map((year) => year.count))

  if (ordered.length === 1) {
    const year = ordered[0]
    return (
      <Link
        to="/catalog"
        search={{ year: Number(year.value) }}
        className="year-ruler-single"
      >
        <span className="year-ruler-single-kicker">目前归档</span>
        <strong className="year-ruler-single-year">{year.value}</strong>
        <span className="year-ruler-single-count">{year.count} 篇作品</span>
        <span className="year-ruler-single-go">
          进入这一年的作品 <span aria-hidden="true">→</span>
        </span>
      </Link>
    )
  }

  return (
    <div className="year-ruler">
      <div className="year-ruler-head">
        <span>从旧到新</span>
        <span>柱高 = 那一年的作品数</span>
      </div>
      <div className="year-ruler-scroll">
        <div className="year-ruler-track">
          {ordered.map((year) => {
            const ratio = year.count / max
            const style = {
              '--year-height': `${26 + Math.round(ratio * 66)}px`,
            } as CSSProperties
            return (
              <Link
                key={year.value}
                to="/catalog"
                search={{ year: Number(year.value) }}
                className="year-ruler-year"
                title={`${year.value} 年 · ${year.count} 篇`}
              >
                <span className="year-ruler-count">{year.count}</span>
                <span className="year-ruler-stem" style={style} aria-hidden="true" />
                <span className="year-ruler-label">{year.value}</span>
              </Link>
            )
          })}
        </div>
      </div>
    </div>
  )
}
