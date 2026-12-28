import type { CSSProperties } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, ChevronRight, LibraryBig } from 'lucide-react'

import { api } from '@/lib/api'
import { bookMetaParts, type BooksResponse, type OnlineBook } from '@/lib/books'
import { useLang } from '@/lib/i18n'
import { Masthead } from '@/components/layout/masthead'
import { BookCover } from '@/components/books/book-cover'
import { EmptyState, ErrorState } from '@/components/common/state'

export const Route = createFileRoute('/books/')({
  component: BooksPage,
})

function splitStat(part: string): { figure: string; unit: string } {
  const match = part.match(/^([\d零一二三四五六七八九十百千]+)\s*(.*)$/)
  if (!match) return { figure: part, unit: '体量' }
  return { figure: match[1], unit: match[2] || '卷' }
}

function BooksSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="书库加载中" className="books-skeleton">
      <div className="skeleton-shimmer books-skeleton-cover" />
      <div className="books-skeleton-lines">
        <span className="skeleton-shimmer h-3 w-24 rounded" />
        <span className="skeleton-shimmer h-12 w-3/4 rounded" />
        <span className="skeleton-shimmer h-4 w-full rounded" />
        <span className="skeleton-shimmer h-4 w-11/12 rounded" />
        <span className="skeleton-shimmer h-4 w-2/3 rounded" />
        <div className="mt-5 flex gap-3">
          <span className="skeleton-shimmer h-11 w-32 rounded" />
          <span className="skeleton-shimmer h-11 w-28 rounded" />
        </div>
      </div>
    </div>
  )
}

function FeaturedBook({ book, en }: { book: OnlineBook; en: boolean }) {
  const stats = bookMetaParts(book.meta)
  return (
    <article className="books-feature" data-testid="books-featured">
      <div className="books-stage">
        <div className="books-stage-card">
          <BookCover book={book} size="hero" />
          <span className="books-stage-shadow" aria-hidden />
        </div>
        <p className="books-stage-caption">RUBBISH BOOKS · VOL. {String(book.sort_order || 1).padStart(2, '0')}</p>
      </div>

      <div className="books-feature-copy">
        <span className="books-kicker">
          {en ? 'First on the shelf' : '首册入藏'} · {book.category}
        </span>
        <h3 className="books-feature-title">
          {book.title}
          {book.subtitle ? <small>{book.subtitle}</small> : null}
        </h3>
        <p className="books-feature-summary">{book.summary}</p>

        {stats.length > 0 ? (
          <div className="books-stats" aria-label={en ? 'Book facts' : '书目体量'}>
            {stats.map((part) => {
              const stat = splitStat(part)
              return (
                <div className="books-stat" key={part}>
                  <strong>{stat.figure}</strong>
                  <span>{stat.unit}</span>
                </div>
              )
            })}
          </div>
        ) : null}

        <div className="books-actions">
          <a href={book.reader_url} className="books-open-btn" data-testid="book-open">
            {en ? 'Open the whole book' : '翻开全书'}
            <ArrowUpRight className="h-4 w-4" aria-hidden />
          </a>
          <Link
            to="/books/$slug"
            params={{ slug: book.slug }}
            className="books-detail-link"
            data-testid="book-detail-link"
          >
            {en ? 'About this book' : '先看书目详情'}
            <ChevronRight className="h-4 w-4" aria-hidden />
          </Link>
        </div>
      </div>
    </article>
  )
}

function BooksPage() {
  const lang = useLang()
  const en = lang === 'en'
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['books'],
    queryFn: async () => (await api.get<BooksResponse>('/books')).data,
    staleTime: 5 * 60_000,
  })

  const items = data?.items ?? []
  const featured = items.find((book) => book.is_featured) ?? items[0]
  const rest = featured ? items.filter((book) => book.slug !== featured.slug) : []

  return (
    <div className="mx-auto w-full max-w-5xl">
      <Masthead
        title={en ? 'Books' : '书库'}
        note={
          en
            ? 'Whole books kept by the site, read from first page to last. Not a digest, not a reading list — open one and stay.'
            : '整本放进来，坐下来读完。不是摘要，不是书单，是能在站内从头翻到尾的在线书。首册《永乐大典 · 数字重刊》已入藏。'
        }
      />

      <section className="sheet books-hall">
        <div className="books-hall-inner">
          {isLoading ? (
            <BooksSkeleton />
          ) : isError ? (
            <ErrorState
              message={en ? 'The shelf did not load' : '书库没加载出来'}
              onRetry={() => void refetch()}
            />
          ) : !featured ? (
            <EmptyState
              title={en ? 'The shelf is still empty' : '书架还是空的'}
              description={
                en
                  ? 'The first online book is being prepared.'
                  : '第一本在线书正在编排；入藏后会摆在这里。'
              }
            />
          ) : (
            <>
              <div className="books-hall-top">
                <div>
                  <span className="books-kicker">
                    <LibraryBig className="h-3.5 w-3.5" aria-hidden />
                    {en ? 'The collection' : '书阁陈设'}
                  </span>
                  <h2>{en ? 'One book, one seat by the window' : '一册一席，坐下便读'}</h2>
                </div>
                <span className="books-hall-count">
                  {en
                    ? `${data?.total ?? items.length} ${(data?.total ?? items.length) === 1 ? 'book' : 'books'} · ${data?.categories.length ?? 0} ${(data?.categories.length ?? 0) === 1 ? 'category' : 'categories'}`
                    : `已入藏 ${data?.total ?? items.length} 册 · ${data?.categories.length ?? 0} 类`}
                </span>
              </div>

              <FeaturedBook book={featured} en={en} />

              {rest.length > 0 ? (
                <div className="books-shelf">
                  <div className="books-hall-top">
                    <div>
                      <span className="books-kicker">{en ? 'More on the shelf' : '续椟'}</span>
                      <h2>{en ? 'Further volumes' : '架上还有'}</h2>
                    </div>
                  </div>
                  <div className="books-shelf-grid">
                    {rest.map((book, index) => (
                      <Link
                        key={book.slug}
                        to="/books/$slug"
                        params={{ slug: book.slug }}
                        className="book-card motion-reveal"
                        style={{ '--motion-delay': `${index * 60}ms` } as CSSProperties}
                      >
                        <div className="book-card-cover">
                          <BookCover book={book} size="shelf" />
                        </div>
                        <div className="book-card-body">
                          <span className="book-card-cat">{book.category}</span>
                          <h3>{book.title}</h3>
                          <p>{book.summary}</p>
                          <span className="book-card-arrow">
                            {en ? 'Open book page →' : '看这本书 →'}
                          </span>
                        </div>
                      </Link>
                    ))}
                  </div>
                </div>
              ) : null}

              <aside className="books-annex" aria-label={en ? 'About the library' : '关于书库'}>
                <div className="books-annex-head">
                  <h3>{en ? 'Editor’s note' : '书库手记'}</h3>
                  <p>{en ? 'HOW THIS SHELF WORKS' : '收书 · 校字 · 开卷'}</p>
                </div>
                <div className="books-annex-grid">
                  <article className="books-annex-item">
                    <span>01</span>
                    <h4>{en ? 'Whole books, not digests' : '整本，不是书单'}</h4>
                    <p>
                      {en
                        ? 'Each entry is a complete book kept inside the site, readable from the opening page to the end.'
                        : '每本都是完整放在站内的书；能从头翻到尾，不是三行摘要，也不拿目录充数。'}
                    </p>
                  </article>
                  <article className="books-annex-item">
                    <span>02</span>
                    <h4>{en ? 'Read here, without detours' : '就在站内读'}</h4>
                    <p>
                      {en
                        ? 'The pages, title slips and leaves are served by this site itself — no redirect to another site.'
                        : '书页、题签与影印叶都由站点自己托管，不必跳去别的网站；打开就是全书。'}
                    </p>
                  </article>
                  <article className="books-annex-item">
                    <span>03</span>
                    <h4>{en ? 'The shelf is still growing' : '书架还在长'}</h4>
                    <p>
                      {en
                        ? 'The next volume is being prepared. Ancient texts, history of science and reference books can all have a place here.'
                        : '下一本正在编。古籍、科学史、工具书都可以有一格，按类归架，常来常新。'}
                    </p>
                  </article>
                </div>
              </aside>
            </>
          )}
        </div>
      </section>
    </div>
  )
}