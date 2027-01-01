import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft, ArrowRight, ExternalLink, PenLine } from 'lucide-react'
import { Masthead } from '@/components/layout/masthead'
import { usePublicReadAccess } from '@/hooks/use-public-access'
import { useLang } from '@/lib/i18n'
import { formatDay } from '@/sec6/format'
import { GuestGate } from '@/sec6/home/guest-gate'
import { httpStatus, useStory } from '@/sec6/news/api'
import { newsLink, newsText, validSlug } from '@/sec6/news/story'
import { NewsImage } from '@/sec6/news/news-image'
import { InlineLoading } from '@/components/common/state'

export const Route = createFileRoute('/news/$newsId')({ component: NewsPage })

function NewsPage() {
  const en = useLang() === 'en'
  const { newsId } = Route.useParams()
  const { isAuthenticated, isAdmin, canRead, wallKnown, capabilities } = usePublicReadAccess()
  const canManage = isAuthenticated && isAdmin
  const query = useStory(newsId, false, canRead)
  const back = <Link to="/" className="masthead-back"><ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />{en ? 'Home' : '首页'}</Link>
  if (!canRead) {
    return !wallKnown && capabilities.isLoading
      ? <div className="front-empty" role="status"><InlineLoading label={en ? 'Checking access…' : '正在确认阅读权限…'} /></div>
      : <GuestGate />
  }
  if (!validSlug(newsId) || httpStatus(query.error) === 404) {
    return (
      <div data-i18n-skip>
        <Masthead className="page-board" placeRow={false} back={back} title={en ? 'This story is not published' : '这条新闻没有公开'} />
        <p className="front-empty">{en ? 'It may have been taken down, or it was never published.' : '它可能已经撤下，或者还没有发布过。'}</p>
      </div>
    )
  }
  if (query.isError) {
    return <div className="latest-note" data-i18n-skip>{back}<p role="alert">{en ? 'This story could not be loaded.' : '新闻暂时加载失败。'}</p>
      <button type="button" onClick={() => void query.refetch()}>{en ? 'Try again' : '重试'}</button></div>
  }
  if (query.isPending) return <div className="front-empty" role="status"><InlineLoading label={en ? 'Loading story…' : '正在加载新闻…'} /></div>
  const story = query.data
  const words = newsText(story, en)
  const next = story.next
  const destination = newsLink(story.destination)
  const sourceUrl = /^https?:\/\//i.test(story.sourceUrl?.trim() ?? '') ? story.sourceUrl!.trim() : ''
  let sourceLabel = story.sourceLabel?.trim() ?? ''
  if (sourceUrl && !sourceLabel) {
    try { sourceLabel = new URL(sourceUrl).hostname.replace(/^www\./, '') } catch { sourceLabel = sourceUrl }
  }
  return (
    <article className="news-story" data-i18n-skip>
      <Masthead className="page-board news-board" placeRow={false} back={back} title={words.headline} note={words.dek}
        actions={canManage ? <Link to="/studio/news" search={{ edit: story.id }} className="news-edit"><PenLine className="h-4 w-4" aria-hidden="true" />{en ? 'Edit' : '编辑'}</Link> : undefined}>
        <p className="news-byline">{story.isSample ? (en ? 'Example story' : '示例新闻') : story.by} · <time dateTime={story.publishedAt ?? undefined}>{formatDay(story.publishedAt, en)}</time></p>
        {sourceUrl && (
          <p className="news-source">
            {en ? 'Source: ' : '来源：'}<a href={sourceUrl} target="_blank" rel="noopener noreferrer">{sourceLabel || sourceUrl}<ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /><span className="sr-only">{en ? ' (opens in a new tab)' : '（新窗口打开）'}</span></a>
          </p>
        )}
      </Masthead>
      {story.cover && <NewsImage className="news-cover" src={story.cover} alt={story.coverAlt} width={1600} height={900} />}
      <div className="news-text">{words.body.split(/\n{2,}/).map((paragraph, index) => <p key={index}>{paragraph}</p>)}</div>
      {destination && (
        <p className="news-related">
          <Link className="more-link" to={destination[1]}>{en ? destination[3] : destination[2]}<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
        </p>
      )}
      {next && next.id !== story.id && (
        <Link to="/news/$newsId" params={{ newsId: next.id }} className="news-next"><small>{en ? 'Next story' : '下一条'}{next.isSample && (en ? ' · Example' : ' · 示例')}</small><strong>{newsText(next, en).headline}</strong><ArrowRight className="h-5 w-5" aria-hidden="true" /></Link>
      )}
    </article>
  )
}
