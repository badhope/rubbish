import { PendingLinks } from '@/sec6/pending-links'
import { useEffect, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowLeft, ArrowRight, PenLine } from 'lucide-react'
import { useAuth } from '@/hooks/use-auth'
import { useLang } from '@/lib/i18n'
import { newsText } from '@/sec6/news/story'
import { useHeadlines } from '@/sec6/news/api'
import { NewsImage } from '@/sec6/news/news-image'
import { formatDay } from '@/sec6/format'

/**
 * News, in the editor's order. Slides are links in a scrolling row, so a finger, a trackpad, the Tab key and
 * the two buttons all work the same row. It never moves by itself.
 */
export function NewsCarousel() {
  const en = useLang() === 'en'
  const { isAuthenticated, isAdmin } = useAuth()
  const canManage = isAuthenticated && isAdmin
  const headlines = useHeadlines()
  const stories = headlines.isError ? [] : headlines.data ?? []
  const row = useRef<HTMLUListElement>(null)
  const [index, setAt] = useState(0)
  const at = Math.max(0, Math.min(index, stories.length - 1))

  useEffect(() => {
    const list = row.current
    if (!list) return
    let frame = 0
    const settle = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (list.scrollLeft <= 1) { setAt(0); return }
        const start = list.scrollLeft + parseFloat(getComputedStyle(list).scrollPaddingLeft || '0')
        // At the far end the last slide cannot reach the start line, so the end itself means the last slide.
        if (list.scrollLeft + list.clientWidth >= list.scrollWidth - 4) { setAt(list.children.length - 1); return }
        let best = 0
        let gap = Infinity
        Array.from(list.children).forEach((slide, index) => {
          const el = slide as HTMLElement
          const distance = Math.abs(el.offsetLeft - start)
          if (distance < gap) { gap = distance; best = index }
        })
        setAt(best)
      })
    }
    settle()
    list.addEventListener('scroll', settle, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      list.removeEventListener('scroll', settle)
    }
  }, [stories.length])

  const go = (index: number) => {
    const list = row.current
    const slide = list?.children[index] as HTMLElement | undefined
    if (!list || !slide) return
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    list.scrollTo({ left: slide.offsetLeft - parseFloat(getComputedStyle(list).scrollPaddingLeft || '0'), behavior: smooth ? 'smooth' : 'instant' })
  }

  // Nothing published: readers go straight on to the quote; the administrator sees where to start.
  if (!headlines.isPending && !headlines.isError && stories.length === 0 && !canManage) return null
  return (
    <section className="home-news" aria-label={en ? 'News' : '新闻'} aria-roledescription={en ? 'carousel' : '轮播'} data-i18n-skip>
      <header className="home-head">
        <h2>{en ? 'News' : '新闻'}</h2>
        <div className="news-tools">
          {canManage && <Link to="/studio/news" className="news-edit"><PenLine className="h-4 w-4" aria-hidden="true" />{en ? 'Edit news' : '编辑新闻'}</Link>}
          {stories.length > 1 && (
            <>
              <span className="news-count" aria-live="polite">{at + 1} / {stories.length}</span>
              <button type="button" onClick={() => go(at - 1)} disabled={at === 0} aria-label={en ? 'Previous story' : '上一条'}><ArrowLeft className="h-5 w-5" /></button>
              <button type="button" onClick={() => go(at + 1)} disabled={at === stories.length - 1} aria-label={en ? 'Next story' : '下一条'}><ArrowRight className="h-5 w-5" /></button>
            </>
          )}
        </div>
      </header>
      {headlines.isPending ? (
        <div className="news-row"><div className="news-wait">
          <PendingLinks kind="news"><span role="status">{en ? 'Loading news…' : '正在加载新闻…'}</span></PendingLinks>
        </div></div>
      ) : headlines.isError ? (
        <div className="latest-note"><p role="status">{en ? 'News could not be loaded.' : '新闻暂时加载失败。'}</p>
          <button type="button" onClick={() => void headlines.refetch()}>{en ? 'Try again' : '重试'}</button></div>
      ) : stories.length === 0 ? (
        <p className="home-empty">{en ? 'No news is published. Readers do not see this section until there is.' : '还没有公开的新闻。有了第一条，读者才会看到这一块。'}</p>
      ) : (
        <ul className="news-row" ref={row} tabIndex={-1}>
          {stories.map((story, index) => {
            const words = newsText(story, en)
            return (
              <li key={story.id} data-at={index === at ? '' : undefined}>
                <Link to="/news/$newsId" params={{ newsId: story.id }} className="news-slide">
                  <NewsImage src={story.cover} alt="" width={1600} height={900} loading={index === 0 ? 'eager' : 'lazy'} decoding="async" draggable={false} />
                  <span className="news-words">
                    <time dateTime={story.publishedAt ?? undefined}>{story.isSample && (en ? 'Example · ' : '示例 · ')}{formatDay(story.publishedAt, en)}</time>
                    <strong>{words.headline}</strong>
                    <span className="news-dek">{words.dek}</span>
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
