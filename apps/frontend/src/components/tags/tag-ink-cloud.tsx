import type { CSSProperties } from 'react'
import { Link } from '@tanstack/react-router'
import type { FacetBucket } from '@/lib/types'

/**
 * 标签不再是一排同样大小的胶囊，而是一面按使用热度起落的墨迹词云：
 * 字越大、墨色越沉，说明写这个标签的人越多；悬停或聚焦会浮起并显出篇数。
 */
export function TagInkCloud({ buckets }: { buckets: FacetBucket[] }) {
  if (!buckets.length) return null
  const counts = buckets.map((bucket) => bucket.count)
  const max = Math.max(1, ...counts)
  const min = Math.min(...counts)

  return (
    <div className="tag-ink-cloud" role="list" aria-label="标签词云，按使用篇数排列">
      {buckets.map((bucket, index) => {
        const ratio = max === min ? 0.55 : (bucket.count - min) / (max - min)
        const size = Math.round(13 + ratio * 13)
        const tier = Math.min(4, Math.floor(ratio * 5))
        const style = {
          '--tag-size': `${size}px`,
          '--tag-delay': `${Math.min(index * 22, 330)}ms`,
        } as CSSProperties
        return (
          <Link
            key={bucket.value}
            to="/tags/$tag"
            params={{ tag: bucket.value }}
            role="listitem"
            className="tag-ink-item"
            data-tier={tier}
            style={style}
            title={`${bucket.value} · ${bucket.count} 篇`}
          >
            <span className="tag-ink-word">{bucket.value}</span>
            <span className="tag-ink-count">{bucket.count}</span>
          </Link>
        )
      })}
    </div>
  )
}
