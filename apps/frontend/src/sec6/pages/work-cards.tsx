import type { ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useLang } from '@/lib/i18n'
import { formatAuthors } from '@/lib/utils'
import { sectionOfWork } from '@/sec6/membership'
import { StoryPicture } from '@/sec6/story'
import type { Story } from '@/sec6/use-stories'

/** Works as cards: the archive and every topic draw the same list. Each keeps the colour of its own section. */
export function WorkCards({ works, label }: { works: readonly Story[]; label: (work: Story) => ReactNode }) {
  const en = useLang() === 'en'
  return (
    <ul className="cat-archive-grid">
      {works.map((work, index) => {
        const section = sectionOfWork(work)
        return (
          <li key={work.id} className="cat-archive-card" data-hue={section}>
            <Link to="/catalog/$resourceId" params={{ resourceId: String(work.id) }}>
              <StoryPicture src={work.cover_image} section={section} sizes="(max-width: 767px) 34vw, (max-width: 1100px) 40vw, 300px" priority={index < 3} />
              <span className="cat-archive-body">
                <span className="cat-archive-meta"><b>{label(work)}</b>{work.year}</span>
                <strong className="cat-archive-title">{work.short_title?.trim() || work.title}</strong>
                {work.abstract ? <span className="cat-archive-excerpt">{work.abstract}</span> : null}
                <span className="cat-archive-foot">
                  <span className="cat-archive-byline">{formatAuthors(work.authors) || (en ? 'Anonymous' : '佚名')}</span>
                  <span>{en ? `${work.reads ?? 0} reads` : `${work.reads ?? 0} 阅读`}</span>
                </span>
              </span>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

export function WorkCardsWaiting() {
  return (
    <ul className="cat-archive-grid" aria-hidden="true">
      {Array.from({ length: 6 }).map((_, index) => (
        <li key={index} className="cat-archive-card cat-archive-skeleton">
          <span className="cat-sk-cover" />
          <span className="cat-sk-line w-50" />
          <span className="cat-sk-line w-80" />
          <span className="cat-sk-line w-60" />
        </li>
      ))}
    </ul>
  )
}

/** Up to seven page numbers around the one you are on. Nothing is drawn for a single page. */
export function Pager({ page, pages, onGo }: { page: number; pages: number; onGo: (page: number) => void }) {
  const en = useLang() === 'en'
  if (pages < 2) return null
  const first = Math.max(1, Math.min(page - 3, pages - 6))
  return (
    <nav className="cat-pager" aria-label={en ? 'Pages' : '翻页'}>
      <button type="button" onClick={() => onGo(page - 1)} disabled={page <= 1} aria-label={en ? 'Previous page' : '上一页'}><ChevronLeft size={16} aria-hidden /></button>
      {Array.from({ length: Math.min(pages, 7) }, (_, index) => first + index).map((number) => (
        <button key={number} type="button" aria-current={number === page ? 'page' : undefined} onClick={() => onGo(number)}>{number}</button>
      ))}
      <button type="button" onClick={() => onGo(page + 1)} disabled={page >= pages} aria-label={en ? 'Next page' : '下一页'}><ChevronRight size={16} aria-hidden /></button>
      <span className="cat-pager-info">{en ? `Page ${page} of ${pages}` : `第 ${page} / ${pages} 页`}</span>
    </nav>
  )
}
