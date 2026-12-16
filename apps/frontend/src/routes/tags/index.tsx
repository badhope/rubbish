import { useMemo, useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { useDisciplines, useCatalogStats, useResources } from '@/hooks/api/use-modules'
import type { FacetBucket } from '@/lib/types'
import { PageHeader } from '@/components/common/page-header'
import { SectionHeading } from '@/components/common/section-heading'
import { BrowseHubTabs } from '@/components/catalog/browse-hub-tabs'
import { ErrorState } from '@/components/common/state'
import { CountUp } from '@/components/motion/count-up'
import { Reveal } from '@/components/motion/reveal'
import { EdgeBoard } from '@/components/layers/paper-board'
import { useStructures } from '@/hooks/api/use-structures'
import { useIsMobile } from '@/hooks/use-is-mobile'
import { useCatalogFacets } from '@/hooks/api/use-modules'

export const Route = createFileRoute('/tags/')({
  component: TagsPage,
})

/** 标签页首屏是同形胶囊，不是一组文本行。 */
function TagCloudSkeleton() {
  const widths = [74, 106, 92, 64, 132, 88, 116, 70, 98, 148, 82, 120, 76, 102, 94, 136, 68, 86]
  return (
    <div className="flex flex-wrap gap-2 py-1" role="status" aria-label="加载中">
      {widths.map((width, index) => (
        <span
          key={index}
          className="skeleton-row block"
          style={{ '--skeleton-delay': `${Math.min(index * 35, 500)}ms` } as React.CSSProperties}
        >
          <span className="skeleton-shimmer block h-9 rounded-full bg-muted" style={{ width }} />
        </span>
      ))}
    </div>
  )
}

function FacetCloud({
  buckets,
  to,
  search,
  empty,
  tags,
}: {
  buckets: FacetBucket[]
  to: '/search' | '/catalog'
  search: (value: string) => Record<string, string | number>
  empty: string
  /** 标签云点进去是标签专页，不是全站搜索：搜索会把标题里恰好同字的也算上。 */
  tags?: boolean
}) {
  if (buckets.length === 0) {
    return <p className="text-sm text-muted-foreground">{empty}</p>
  }
  return (
    <div className="flex flex-wrap gap-2">
      {buckets.map((b, index) => (
        <Reveal asChild key={b.value} direction="up" delay={Math.min(index * 30, 300)}>
          {tags ? (
            <Link
              to="/tags/$tag"
              params={{ tag: b.value }}
              className="inline-flex max-w-[18rem] items-center gap-1.5 rounded-full border px-3.5 py-2 text-[13px] transition-colors hover:border-primary/40 hover:text-primary"
            >
              <span className="min-w-0 truncate" title={b.value}>{b.value}</span>
              <span className="shrink-0 font-mono text-[11px] text-muted-foreground"><CountUp value={b.count} /></span>
            </Link>
          ) : (
          <Link
            to={to}
            search={search(b.value)}
            className="inline-flex max-w-[18rem] items-center gap-1.5 rounded-full border px-3.5 py-2 text-[13px] transition-colors hover:border-primary/40 hover:text-primary"
          >
          <span className="min-w-0 truncate" title={b.value}>
            {b.value}
          </span>
            <span className="shrink-0 font-mono text-[11px] text-muted-foreground"><CountUp value={b.count} /></span>
          </Link>
          )}
        </Reveal>
      ))}
    </div>
  )
}

function TagsPage() {
  const facets = useCatalogFacets()
  const disciplines = useDisciplines()
  const stats = useCatalogStats()
  const latest = useResources({ page: 1, page_size: 1, sort: 'created_at', order: 'desc' })
  const first = latest.data?.data[0]
  const small = useIsMobile()
  const { shapes } = useStructures(first && !small ? [first.id] : [])
  const [showAllTags, setShowAllTags] = useState(false)
  const sortedTags = useMemo(
    () =>
      [...(facets.data?.tags ?? [])].sort(
        (a, b) => b.count - a.count || a.value.localeCompare(b.value, 'zh-CN'),
      ),
    [facets.data?.tags],
  )

  if (facets.isPending)
    return (
      <div>
        <PageHeader
          title="标签与归档"
          description="按标签、话题分区和年份找作品；合集是一条按主题串起来的阅读线。"
          back={<BrowseHubTabs />}
        />
        <section className="sheet" aria-busy="true">
          <div className="h-7 w-24 rounded skeleton-shimmer bg-muted" />
          <div className="mt-6"><TagCloudSkeleton /></div>
        </section>
      </div>
    )
  if (facets.isError) {
    return <ErrorState message="标签与年份没加载出来" onRetry={() => void facets.refetch()} />
  }

  const years = facets.data?.years ?? []
  const disciplineRows = disciplines.data ?? []
  const disciplineCounts = stats.data?.by_discipline ?? {}
  const visibleTags = showAllTags ? sortedTags : sortedTags.slice(0, 24)
  const hiddenTagCount = sortedTags.length - visibleTags.length

  return (
    <div>
      <PageHeader
        title="标签与归档"
        description="按标签、话题分区和年份找作品；合集是一条按主题串起来的阅读线。"
        back={<BrowseHubTabs />}
        tabs={first && !small && shapes[first.id] ? <EdgeBoard structure={shapes[first.id]} small={false} className="tags-edge-board" /> : undefined}
      />

      <section className="sheet">
        <SectionHeading
          title="标签"
          description="从具体的词进去，看同一件事被不同人怎么写。"
          action={
            <span className="font-mono text-[1.45rem] leading-none tabular-nums text-foreground sm:text-[1.7rem]">
              {sortedTags.length}
              <span className="ml-1 text-[11px] font-normal tracking-normal text-muted-foreground">个</span>
            </span>
          }
        />
        <div className="mt-6">
          <FacetCloud
            buckets={visibleTags}
            to="/search"
            tags
            search={(value) => ({ q: value })}
            empty="还没有标签。作品公开后，标签会出现在这里。"
          />
        </div>
        {hiddenTagCount > 0 || showAllTags ? (
          <div className="mt-5 flex flex-wrap items-center gap-3 border-t pt-4">
            {hiddenTagCount > 0 ? (
              <button
                type="button"
                onClick={() => setShowAllTags(true)}
                className="text-[13px] font-medium text-primary hover:underline"
              >
                展开全部 {sortedTags.length} 个标签
              </button>
            ) : null}
            {showAllTags && sortedTags.length > 24 ? (
              <button
                type="button"
                onClick={() => setShowAllTags(false)}
                className="text-[13px] text-muted-foreground hover:text-foreground hover:underline"
              >
                收起，只看常用
              </button>
            ) : null}
            <span className="font-mono text-[11px] text-muted-foreground">
              当前显示 {visibleTags.length} / {sortedTags.length}
            </span>
          </div>
        ) : null}
      </section>

      <section className="sheet">
        <SectionHeading
          title="话题分区"
          description="按学科和题目的位置走；看这一块长期在收什么。"
          action={
            <span className="font-mono text-[1.45rem] leading-none tabular-nums text-foreground sm:text-[1.7rem]">
              {disciplineRows.length}
              <span className="ml-1 text-[11px] font-normal tracking-normal text-muted-foreground">个</span>
            </span>
          }
        />
        <div className="mt-6">
          {disciplineRows.length === 0 ? (
            <p className="text-sm text-muted-foreground">还没有分区。</p>
          ) : (
            <div className="flex flex-wrap gap-2.5">
              {disciplineRows.map((d) => (
                <Link
                  key={d.slug}
                  to="/fields/$slug"
                  params={{ slug: d.slug }}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-full border px-3.5 py-2 text-[13px] transition-colors hover:border-primary/40 hover:text-primary"
                >
                  <span className="min-w-0 truncate">{d.name}</span>
                  {disciplineCounts[d.name] != null ? (
                    <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                      {disciplineCounts[d.name]}
                    </span>
                  ) : null}
                </Link>
              ))}
            </div>
          )}
          <Link
            to="/fields"
            className="mt-5 inline-flex items-center gap-1.5 text-[12px] text-muted-foreground transition-colors hover:text-primary"
          >
            按学科翻全部方向
            <span aria-hidden="true">→</span>
          </Link>
        </div>
      </section>

      <section className="sheet">
        <SectionHeading
          title="年份归档"
          description="按年份往回翻；旧文不删，只按时间排好。"
        />
        <div className="mt-6">
          {years.length === 0 ? (
            <p className="text-sm text-muted-foreground">还没有按年份归档的作品。</p>
          ) : (
            <div className="flex flex-wrap gap-2.5">
              {years.map((y) => (
                <Link
                  key={y.value}
                  to="/catalog"
                  search={{ year: Number(y.value) as number }}
                  className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-[13px] transition-colors hover:border-primary/40 hover:text-primary"
                >
                  <span className="font-mono text-[14px]">{y.value}</span>
                  <span className="font-mono text-[11px] text-muted-foreground">{y.count}</span>
                </Link>
              ))}
            </div>
          )}
        </div>
        <p className="mt-6 border-t pt-4 text-[13px] leading-6 text-muted-foreground">
          合集按主题串起一组阅读顺序，见
          <Link to="/issues" className="mx-1 text-primary hover:underline">
            合集索引
          </Link>
          。
        </p>
      </section>
    </div>
  )

}
