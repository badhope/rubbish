import { Link } from '@tanstack/react-router'
import type { ResourceResponse } from '@/lib/types'
import { formatAuthors, cn } from '@/lib/utils'
import { displayTypeLabel, isScholarlyContent, issueShortLabel } from '@/lib/resource-labels'
import { essayGenreLabel } from '@/lib/essay-genres'
import { Highlight } from '@/components/common/highlight'

// 研究档案的“索引行”：没有封面、没有摘要碎句、没有阴影。
// 一行只承担三件事：编号、标题、出处；摘要只留给模块里的头条。
export function CollectionIndexRow({
  resource,
  query,
  index,
}: {
  resource: ResourceResponse
  query?: string
  index: number
}) {
  const scholarly = isScholarlyContent(resource.content_category, resource.content_track)
  const essay = resource.content_track === 'essay'
  const label = essay
    ? essayGenreLabel(resource.content_genre)
    : displayTypeLabel(resource.type, resource.content_category, resource.content_track, resource.track)
  const meta = [
    issueShortLabel(resource.issue),
    label,
    resource.discipline,
    resource.year ? String(resource.year) : null,
  ]
    .filter(Boolean)
    .join(' · ')
  const displayTitle = resource.short_title?.trim() || resource.title

  return (
    <Link
      to="/catalog/$resourceId"
      params={{ resourceId: String(resource.id) }}
      className="group grid grid-cols-[2.25rem_minmax(0,1fr)_auto] items-start gap-x-3 py-5 transition-colors hover:text-primary sm:gap-x-4 sm:py-6"
    >
      <span className="pt-1 font-mono text-xs tabular-nums tracking-[0.06em] text-muted-foreground">
        {String(index).padStart(2, '0')}
      </span>
      <span className="min-w-0">
        <span className="line-clamp-2 text-[17px] font-semibold leading-[1.4] tracking-[-0.01em] sm:text-[18px]">
          <Highlight text={displayTitle} query={query} />
        </span>
        <span
          data-i18n-allow
          className="mt-2 block text-xs leading-6 text-muted-foreground sm:text-[14px]"
        >
          {meta}
        </span>
        <span className="mt-1 block text-xs leading-5 text-muted-foreground/80">
          {formatAuthors(resource.authors) || '佚名'}
        </span>
      </span>
      <span
        aria-hidden
        className={cn(
          'hidden self-center pt-1 text-base text-muted-foreground transition-colors group-hover:text-primary sm:block',
          scholarly ? '' : 'text-absurd/70',
        )}
      >
        →
      </span>
    </Link>
  )
}
