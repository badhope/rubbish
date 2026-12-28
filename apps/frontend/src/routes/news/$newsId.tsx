import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft, ArrowRight, PenLine } from 'lucide-react'
import { Masthead } from '@/components/layout/masthead'
import { useAuth } from '@/hooks/use-auth'
import { isChief } from '@/lib/places'
import { useLang } from '@/lib/i18n'
import { formatDay } from '@/sec6/format'
import { newsStore, newsText, publishedNews } from '@/sec6/local/news'
import { SampleNote } from '@/sec6/shell/sample-note'

export const Route = createFileRoute('/news/$newsId')({ component: NewsPage })

function NewsPage() {
  const en = useLang() === 'en'
  const { newsId } = Route.useParams()
  const { isAuthenticated, isAdmin, user } = useAuth()
  const chief = isChief({ isAuthenticated, isAdmin, roles: user?.roles ?? [] })
  const all = newsStore.use()
  const published = publishedNews(all)
  const story = all.find((item) => item.id === newsId && (item.status === 'published' || chief))
  const back = <Link to="/" className="masthead-back"><ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />{en ? 'Home' : '首页'}</Link>
  if (!story) {
    return (
      <div data-i18n-skip>
        <Masthead className="page-board" placeRow={false} back={back} title={en ? 'This story is not published' : '这条新闻没有公开'} />
        <p className="front-empty">{en ? 'It may have been taken down, or it was never published.' : '它可能已经撤下，或者还没有发布过。'}</p>
      </div>
    )
  }
  const words = newsText(story, en)
  const next = published[(published.findIndex((item) => item.id === story.id) + 1) % Math.max(1, published.length)]
  return (
    <article className="news-story" data-i18n-skip>
      <Masthead className="page-board news-board" placeRow={false} back={back} title={words.headline} note={words.dek}
        actions={chief ? <Link to="/studio/news" search={{ edit: story.id }} className="news-edit"><PenLine className="h-4 w-4" aria-hidden="true" />{en ? 'Edit' : '编辑'}</Link> : undefined}>
        <p className="news-byline">{story.by} · {story.status === 'draft' ? (en ? 'Draft, not public' : '草稿，未公开') : <time dateTime={story.publishedAt ?? undefined}>{formatDay(story.publishedAt, en)}</time>}</p>
      </Masthead>
      {story.cover && <img className="news-cover" src={story.cover} alt={story.coverAlt} width={1600} height={900} />}
      <div className="news-text">{words.body.split(/\n{2,}/).map((paragraph, index) => <p key={index}>{paragraph}</p>)}</div>
      {next && next.id !== story.id && (
        <Link to="/news/$newsId" params={{ newsId: next.id }} className="news-next"><small>{en ? 'Next story' : '下一条'}</small><strong>{newsText(next, en).headline}</strong><ArrowRight className="h-5 w-5" aria-hidden="true" /></Link>
      )}
      <SampleNote zh="这是示例新闻，只存在这个浏览器里。" en="This is an example story, kept in this browser only." />
    </article>
  )
}
