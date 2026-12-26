import type { CSSProperties } from 'react'
import { Link } from '@tanstack/react-router'
import { WorkLayers } from './layer-stack'
import { ArticleCover } from '@/components/common/article-cover'
import { useStructures } from '@/hooks/api/use-structures'
import { recordNumber } from '@/lib/evidence'
import { useLang } from '@/lib/i18n'
import { departmentBySlug, departmentOfWork, unitOfWork } from '@/lib/departments'
import type { TypedWork } from '@/lib/work-type'

const CARD_STEP_MS = 45
const CARD_DELAY_CAP_MS = 360

/** Several works side by side, closed up, at one scale. */
export function WorkShelf({ works, tilt = false }: { works: Array<TypedWork & { id: number; title: string; discipline?: string | null; cover_image?: string | null; cover_theme?: string | null }>; tilt?: boolean }) {
  const lang = useLang()
  // 只有没有封面的作品才需要层叠图；有封面时不必再请求 structure。
  const { shapes, ready } = useStructures(works.filter((work) => !work.cover_image).map((work) => work.id))
  return (
    <ul className="work-shelf">
      {works.map((work, index) => (
        <li key={work.id} className="motion-reveal" data-reveal="up" data-tilt-cell={tilt ? '' : undefined}
          style={{ '--motion-delay': `${Math.min(index * CARD_STEP_MS, CARD_DELAY_CAP_MS)}ms` } as CSSProperties}>
          <Link to="/catalog/$resourceId" params={{ resourceId: String(work.id) }} data-motion="work-shelf">
            <span className="work-shelf-stand">
              {work.cover_image
                ? <ArticleCover resource={work} priority={index < 4} aspect="aspect-[16/10]" showDiscipline={false} sizes="(max-width: 640px) 45vw, (max-width: 1024px) 25vw, 280px" className="work-shelf-cover" />
                : <WorkLayers id={work.id} structure={shapes[work.id]} ready={ready} />}
            </span>
            <span className="locator-id">{recordNumber(work.id)}</span>
            <span className="work-shelf-title" data-i18n-skip>{work.title}</span>
            <span className="locator-row-meta" data-i18n-skip>{(() => {
              const dept = departmentBySlug(departmentOfWork(work))
              if (!dept) return work.discipline ?? ''
              return lang === 'en' ? `${dept.en} · ${unitOfWork(work, dept.slug)}` : `${dept.name} · ${unitOfWork(work, dept.slug)}`
            })()}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

/** 作品架首屏骨架：与 16:10 封面同形，按左上到右下逐步出现。 */
export function WorkShelfSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div role="status" aria-busy="true" aria-label="正在加载作品">
      {/* 骨架是装饰：让读屏只听到外层状态，不要把 8 个空 <li> 当成列表内容。 */}
      <ul className="work-shelf" aria-hidden="true">
        {Array.from({ length: count }).map((_, index) => (
          <li
            key={index}
            className="skeleton-row"
            style={{ '--skeleton-delay': `${index * 70}ms` } as CSSProperties}
          >
            <span className="work-shelf-stand block">
              <span className="skeleton-shimmer block aspect-[16/10] w-full rounded-md bg-muted" />
            </span>
            <span className="mt-3 block h-3 w-14 rounded skeleton-shimmer bg-muted" />
            <span className="mt-2 block h-3.5 w-4/5 rounded skeleton-shimmer bg-muted" />
            <span className="mt-1.5 block h-3 w-2/3 rounded skeleton-shimmer bg-muted" />
          </li>
        ))}
      </ul>
    </div>
  )
}
