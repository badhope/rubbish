import { createFileRoute, Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ArrowUpRight, ExternalLink, Info } from 'lucide-react'

import { api } from '@/lib/api'
import {
  bookAccentLabel,
  bookHighlightLines,
  bookMetaParts,
  bookParagraphs,
  type BookDetailResponse,
} from '@/lib/books'
import { useLang } from '@/lib/i18n'
import { Masthead } from '@/components/layout/masthead'
import { BookCover } from '@/components/books/book-cover'
import { EmptyState, ErrorState } from '@/components/common/state'

export const Route = createFileRoute('/books/$slug')({
  component: BookDetailPage,
})

function DetailSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="书目加载中" className="books-detail-grid">
      <div className="books-skeleton-cover skeleton-shimmer" />
      <div className="books-skeleton-lines">
        <span className="skeleton-shimmer h-3 w-24 rounded" />
        <span className="skeleton-shimmer h-11 w-2/3 rounded" />
        <span className="skeleton-shimmer h-4 w-full rounded" />
        <span className="skeleton-shimmer h-4 w-11/12 rounded" />
        <span className="skeleton-shimmer h-24 w-full rounded" />
      </div>
    </div>
  )
}

function BookDetailPage() {
  const { slug } = Route.useParams()
  const lang = useLang()
  const en = lang === 'en'
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['books', slug],
    queryFn: async () => (await api.get<BookDetailResponse>(`/books/${slug}`)).data,
    staleTime: 5 * 60_000,
  })
  const status = (error as { response?: { status?: number } } | null)?.response?.status
  const book = data?.item
  const highlights = bookHighlightLines(book?.highlights)
  const paragraphs = bookParagraphs(book?.description)
  const metaParts = bookMetaParts(book?.meta)

  const back = (
    <Link to="/books" className="masthead-back">
      <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden />
      {en ? 'Back to the shelf' : '返回书库'}
    </Link>
  )

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-5xl">
        <Masthead
          className="books-board-loading"
          title={en ? 'Books' : '书库'}
          note={en ? 'Taking the book down from the shelf…' : '正在从书架上取书……'}
          back={back}
          actions={<span className="books-board-loading-action skeleton-shimmer" aria-hidden="true" />}
        />
        <section className="sheet books-detail">
          <DetailSkeleton />
        </section>
      </div>
    )
  }

  if (isError || !book) {
    return (
      <div className="mx-auto w-full max-w-5xl">
        <Masthead title={en ? 'Books' : '书库'} note={en ? 'A quiet shelf, a missing title.' : '书架上没有找到这一册。'} back={back} />
        <section className="sheet books-detail">
          {status === 404 ? (
            <EmptyState
              title={en ? 'This book is not in the library' : '书库里没有这本书'}
              description={
                en
                  ? 'It may have been taken off the shelf, or the address has a typo.'
                  : '可能已经撤架，或者地址里的书名写错了。'
              }
              action={
                <Link to="/books" className="books-detail-link">
                  {en ? 'See all books' : '回书库看看'}
                </Link>
              }
            />
          ) : (
            <ErrorState
              message={en ? 'This book did not load' : '这本书没加载出来'}
              onRetry={() => void refetch()}
            />
          )}
        </section>
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-5xl">
      <Masthead
        back={back}
        title={
          <>
            {book.title}
            {book.subtitle ? (
              <small className="mt-1 block text-[0.46em] font-medium tracking-[0.12em] text-[var(--board-dim)]">
                {book.subtitle}
              </small>
            ) : null}
          </>
        }
        note={book.summary}
        actions={
          <a href={book.reader_url} className="books-board-link books-board-link--primary" data-testid="book-read-detail">
            {en ? 'Open the whole book' : '翻开全书'}
            <ArrowUpRight className="h-4 w-4" aria-hidden />
          </a>
        }
      />

      <section className="sheet books-detail">
        <div className="books-detail-grid">
          <figure className="books-detail-cover">
            <BookCover book={book} size="hero" />
            <figcaption>
              RUBBISH BOOKS · {book.category} · {bookAccentLabel(book.accent)}
            </figcaption>
          </figure>

          <div className="books-detail-copy">
            <span className="books-kicker">
              {en ? 'In the collection' : '入藏书目'} · {book.category}
            </span>
            <h2 className="books-detail-title">
              {book.title}
              {book.subtitle ? <small>{book.subtitle}</small> : null}
            </h2>
            <p className="books-detail-byline">
              {book.author}
              {book.meta ? ` · ${book.meta}` : ''}
            </p>
            <p className="books-detail-summary">{book.summary}</p>

            <div className="books-detail-actions">
              <a href={book.reader_url} className="books-open-btn" data-testid="book-open-detail">
                {en ? 'Open the whole book' : '翻开全书'}
                <ArrowUpRight className="h-4 w-4" aria-hidden />
              </a>
              {book.source_url ? (
                <a
                  href={book.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="books-detail-link"
                >
                  {en ? 'Source repository' : '来源仓库'}
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                </a>
              ) : null}
            </div>

            {paragraphs.length > 0 ? (
              <section className="books-detail-section">
                <h3>{en ? 'About this book' : '关于这本书'}</h3>
                <div className="books-prose">
                  {paragraphs.map((paragraph) => (
                    <p key={paragraph.slice(0, 24)}>{paragraph}</p>
                  ))}
                </div>
              </section>
            ) : null}

            {highlights.length > 0 ? (
              <section className="books-detail-section">
                <h3>{en ? 'What is inside' : '书里有什么'}</h3>
                <ul className="books-highlights">
                  {highlights.map((line, index) => (
                    <li key={`${index}-${line}`}>
                      <span>{String(index + 1).padStart(2, '0')}</span>
                      {line}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section className="books-detail-section">
              <h3>{en ? 'Edition and access' : '版本与入口'}</h3>
              <dl className="books-info-grid">
                <div>
                  <dt>{en ? 'Category' : '分类'}</dt>
                  <dd>{book.category}</dd>
                </div>
                <div>
                  <dt>{en ? 'Author / press' : '作者 / 刊印'}</dt>
                  <dd>{book.author}</dd>
                </div>
                <div>
                  <dt>{en ? 'Extent' : '体量'}</dt>
                  <dd>{book.meta || (en ? 'Online edition' : '在线全本')}</dd>
                </div>
                <div>
                  <dt>{en ? 'Reading entry' : '阅读入口'}</dt>
                  <dd>
                    <a href={book.reader_url}>
                      {book.reader_url.startsWith('/') ? book.reader_url : '外部书页'}
                    </a>
                  </dd>
                </div>
                {metaParts.length > 0 ? (
                  <div>
                    <dt>{en ? 'Parts' : '构成'}</dt>
                    <dd>{metaParts.join(' / ')}</dd>
                  </div>
                ) : null}
                <div>
                  <dt>{en ? 'Binding' : '书衣'}</dt>
                  <dd>{bookAccentLabel(book.accent)}</dd>
                </div>
              </dl>
            </section>

            <div className="books-reading-note">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--muted-foreground)]" aria-hidden />
              <p>
                {en
                  ? 'The reading page is a complete book hosted by this site. Use your browser’s back button to return to this card; layout controls live inside the book.'
                  : '打开后是完整的在线书页，浏览器返回即可回到这里。书页内的排版、竖排与横排切换都在全书里，不另开账号，也不跳去别站。'}
              </p>
            </div>

            {data?.related?.length ? (
              <section className="books-related">
                <h3>{en ? 'More from the library' : '同架书目'}</h3>
                <div className="books-related-grid">
                  {data.related.map((other) => (
                    <Link
                      key={other.slug}
                      to="/books/$slug"
                      params={{ slug: other.slug }}
                      className="books-related-card"
                    >
                      <BookCover book={{ ...other, author: '' }} size="mini" />
                      <span className="min-w-0">
                        <strong>{other.title}</strong>
                        <small>{other.subtitle || other.category}</small>
                      </span>
                    </Link>
                  ))}
                </div>
              </section>
            ) : null}
          </div>
        </div>
      </section>
    </div>
  )
}