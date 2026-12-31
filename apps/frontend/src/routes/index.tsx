import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import { usePublicReadAccess } from '@/hooks/use-public-access'
import { AnnouncementChip, AnnouncementDialog, useAnnouncementPortal } from '@/components/common/announcement-dialog'
import { dailyQuotes } from '@/data/daily-quotes'
import { dailyDateLabel, quoteForDay } from '@/lib/daily-home'
import { useLang } from '@/lib/i18n'
import { Opening } from '@/sec6/home/opening'
import { NewsCarousel } from '@/sec6/home/news-carousel'
import { LeadWork, LatestFromSec6 } from '@/sec6/home/latest'
import { GuestGate } from '@/sec6/home/guest-gate'
import { siteName } from '@/sec6/name'
import { Emblem } from '@/sec6/emblem'
import { InlineLoading } from '@/components/common/state'

export const Route = createFileRoute('/')({
  component: HomePage,
})

/**
 * The opening and closing are public. The research lead, news and latest
 * lists mount only once the existing reading gate allows it.
 */
function HomePage() {
  const { isAuthenticated, capabilities, canRead, wallKnown } = usePublicReadAccess()
  const needsAccessCheck = !isAuthenticated && !wallKnown
  return (
    <div className="sec6-home">
      <Opening />
      {needsAccessCheck
        ? <HomeWaiting failed={capabilities.fetchStatus !== 'fetching'} retry={() => void capabilities.refetch()} />
        : canRead ? <HomeReading /> : <GuestGate />}
      <Beyond />
    </div>
  )
}

function HomeWaiting({ failed, retry }: { failed: boolean; retry: () => void }) {
  const en = useLang() === 'en'
  if (failed) {
    return (
      <section className="home-waiting" data-i18n-skip>
        <p role="status">{en ? 'Could not check reading access.' : '暂时无法确认阅读权限。'}</p>
        <div className="gate-actions justify-center">
          <button type="button" className="gate-solid" onClick={retry}>{en ? 'Retry' : '重试'}</button>
          <Link to="/login" search={{ redirect: '/' }} preload={false}>{en ? 'Sign in' : '登录'}</Link>
        </div>
      </section>
    )
  }
  return (
    <div className="home-waiting" role="status">
      <InlineLoading label={en ? 'Loading…' : '正在准备首页内容…'} />
    </div>
  )
}

function HomeReading() {
  const notice = useAnnouncementPortal()
  return (
    <>
      {notice.announcement && <AnnouncementDialog announcement={notice.announcement} open={notice.open} onOpenChange={notice.onOpenChange} />}
      {notice.announcement && (
        <div className="home-notice"><AnnouncementChip announcement={notice.announcement} seen={notice.seen} onOpen={() => notice.setOpen(true)} /></div>
      )}
      <LeadWork />
      <div className="home-edition">
        <NewsCarousel />
        <DailyQuote />
      </div>
      <LatestFromSec6 />
    </>
  )
}

/** A line of verse turns at its punctuation, never inside a clause. */
const clauses = (text: string) => text.match(/[^，。；！？]+[，。；！？”』」]*|[，。；！？]+/g) ?? [text]

function DailyQuote() {
  const en = useLang() === 'en'
  const today = new Date()
  const quote = quoteForDay(dailyQuotes, today)
  return (
    <section className="home-quote-day" aria-labelledby="quote-title" data-i18n-skip>
      <h2 id="quote-title">{en ? 'Daily quote' : '今日一句'}<span>{dailyDateLabel(today, en)}</span></h2>
      <figure>
        <blockquote lang="zh-CN">{clauses(quote.text).map((clause) => <span key={clause}>{clause}</span>)}</blockquote>
        <figcaption lang="zh-CN">{quote.author}《{quote.source}》</figcaption>
      </figure>
    </section>
  )
}

function Beyond() {
  const en = useLang() === 'en'
  return (
    <section className="home-beyond" aria-label="Beyond what we know" data-i18n-skip>
      <div className="beyond-in">
        <div>
          <h2 lang="en">Beyond what we know</h2>
          {!en && <p>探索已知之外。</p>}
          <Link to="/about">{en ? `About ${siteName(true)}` : `关于${siteName(false)}`}<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
        </div>
        <Emblem />
      </div>
    </section>
  )
}
