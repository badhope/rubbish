import { useEffect, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowLeft, ArrowRight, PenLine } from 'lucide-react'
import { useAuth } from '@/hooks/use-auth'
import { isChief } from '@/lib/places'
import { useLang } from '@/lib/i18n'
import { newsStore, newsText, publishedNews } from '@/sec6/local/news'
import { SampleNote } from '@/sec6/shell/sample-note'
import { formatDay } from '@/sec6/format'

/**
 * News, in the editor's order. Slides are links in a scrolling row, so a finger, a trackpad, the Tab key and
 * the two buttons all work the same row. It never moves by itself.
 */
export function NewsCarousel() {
  const en = useLang() === 'en'
  const { isAuthenticated, isAdmin, user } = useAuth()
  const chief = isChief({ isAuthenticated, isAdmin, roles: user?.roles ?? [] })
  const stories = publishedNews(newsStore.use())
  const row = useRef<HTMLUListElement>(null)
  const [at, setAt] = useState(0)

  useEffect(() => {
    const list = row.current
    if (!list) return
    let frame = 0
    const settle = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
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

  // Nothing published: readers go straight on to the quote; the editor-in-chief sees where to start.
  if (stories.length === 0 && !chief) return null
  return (
    <section className="home-news" aria-label={en ? 'News' : '新闻'} aria-roledescription={en ? 'carousel' : '轮播'} data-i18n-skip>
      <header className="home-head">
        <h2>{en ? 'News' : '新闻'}</h2>
        <div className="news-tools">
          {chief && <Link to="/studio/news" className="news-edit"><PenLine className="h-4 w-4" aria-hidden="true" />{en ? 'Edit news' : '编辑新闻'}</Link>}
          {stories.length > 1 && (
            <>
              <span className="news-count" aria-live="polite">{at + 1} / {stories.length}</span>
              <button type="button" onClick={() => go(at - 1)} disabled={at === 0} aria-label={en ? 'Previous story' : '上一条'}><ArrowLeft className="h-5 w-5" /></button>
              <button type="button" onClick={() => go(at + 1)} disabled={at === stories.length - 1} aria-label={en ? 'Next story' : '下一条'}><ArrowRight className="h-5 w-5" /></button>
            </>
          )}
        </div>
      </header>
      {stories.length === 0 ? (
        <p className="home-empty">{en ? 'No news is published. Readers do not see this section until there is.' : '还没有公开的新闻。有了第一条，读者才会看到这一块。'}</p>
      ) : (
        <ul className="news-row" ref={row} tabIndex={-1}>
          {stories.map((story, index) => {
            const words = newsText(story, en)
            return (
              <li key={story.id} data-at={index === at ? '' : undefined}>
                <Link to="/news/$newsId" params={{ newsId: story.id }} className="news-slide">
                  <img src={story.cover} alt="" width={1600} height={900} loading={index === 0 ? 'eager' : 'lazy'} decoding="async" draggable={false} />
                  <span className="news-words">
                    <time dateTime={story.publishedAt ?? undefined}>{formatDay(story.publishedAt, en)}</time>
                    <strong>{words.headline}</strong>
                    <span className="news-dek">{words.dek}</span>
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
      <SampleNote
        zh="新闻还没有后端接口。这几条是示例，改动只存在这个浏览器里。"
        en="News has no backend yet. These stories are examples; edits stay in this browser."
        onReset={chief ? newsStore.reset : undefined}
      />
    </section>
  )
}
