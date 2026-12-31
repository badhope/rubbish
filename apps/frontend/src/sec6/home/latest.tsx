import { PendingLinks } from '@/sec6/pending-links'
import { usePublicReadAccess } from '@/hooks/use-public-access'
import { useFeed } from '@/sec6/inquiry/api'
import { Link } from '@tanstack/react-router'
import { ArrowRight, RotateCcw } from 'lucide-react'
import { useLang } from '@/lib/i18n'
import { siteName } from '@/sec6/name'
import { SECTIONS, type Section } from '@/sec6/sections'
import { StoryLink, StoryPicture } from '@/sec6/story'
import { concernItem, topicItem, useHeadlinePage, useHomeHeadlines, useLatestTopics, type LatestItem } from '@/sec6/use-stories'
import { sectionOfWork, type StorySection } from '@/sec6/membership'
import { useNear } from '@/sec6/use-near'
import { formatDay } from '@/sec6/format'
import { RingGlyph } from '@/sec6/sphere/ring-glyph'

interface Feed { locked?: boolean; items: LatestItem[]; isLoading: boolean; isError: boolean; refetch?: () => void }
type FeedKey = Exclude<Section['key'], 'ailab'>

/** The discussion feed stays usable even if the headline index is temporarily down. */
function useFeeds(): Record<FeedKey, Feed> {
  const headlines = useHomeHeadlines()
  const topics = useLatestTopics()
  const { isAuthenticated, capabilities } = usePublicReadAccess()
  const canReadConcerns = isAuthenticated || capabilities.data?.auth_wall_enabled === false
  const concerns = useFeed({}, 3, canReadConcerns)
  const works = (section: StorySection): Feed => ({
    items: headlines.data?.[section] ?? [],
    isLoading: headlines.isLoading,
    isError: headlines.isError,
    refetch: () => void headlines.refetch(),
  })
  return {
    advances: works('advances'),
    perspectives: works('perspectives'),
    open: { ...topics, items: topics.topics.slice(0, 3).map(topicItem) },
    rubbish: works('rubbish'),
    inquiry: {
      locked: !canReadConcerns,
      items: concerns.isError ? [] : concerns.data?.items.map(concernItem) ?? [],
      isLoading: concerns.isLoading, isError: concerns.isError, refetch: () => void concerns.refetch(),
    },
  }
}

/** A direct path to one recent research paper. No article body is fetched here. */
export function LeadWork() {
  const en = useLang() === 'en'
  const page = useHeadlinePage()
  const paper = page.data?.data.find(row => row.track === 'serious' && row.content_track === 'paper')
  const row = paper ?? page.data?.data[0]
  if (page.isPending) return (
    <div className="lead-work lead-wait">
      <PendingLinks kind="work" />
    </div>
  )
  if (page.isError || !row) return null
  const section = sectionOfWork(row)
  return (
    <div className="lead-work" data-i18n-skip>
      <Link to="/catalog/$resourceId" params={{ resourceId: String(row.id) }} data-hue={section} preload={false}>
        <span><RingGlyph section={section} />{paper ? (en ? 'New paper' : '最新论文') : (en ? 'Latest' : '新作')}</span>
        <strong>{row.title}</strong>
        <time dateTime={row.created_at}>{formatDay(row.created_at, en)}</time>
        <ArrowRight className="h-5 w-5" aria-hidden="true" />
      </Link>
    </div>
  )
}

function Heading({ section }: { section: Section }) {
  const en = useLang() === 'en'
  return (
    <header className="latest-head">
      <h3 id={`latest-${section.key}`}>
        <Link to={section.to}>
          <RingGlyph section={section.key} />
          <span>{en ? section.en : section.zh}</span>
          <ArrowRight className="h-5 w-5" aria-hidden="true" />
        </Link>
      </h3>
      <p>{en ? section.purposeEn : section.purposeZh}</p>
    </header>
  )
}

function Waiting() {
  const en = useLang() === 'en'
  return <div className="latest-wait" role="status"><span className="sr-only">{en ? 'Loading' : '加载中'}</span><i /><i /><i /></div>
}

function Column({ section, feed }: { section: Section; feed: Feed }) {
  const en = useLang() === 'en'
  const [first, ...rest] = feed.items
  return (
    <section className="latest-section" aria-labelledby={`latest-${section.key}`}>
      <Heading section={section} />
      {feed.locked ? <p className="latest-note"><Link to="/login" search={{ redirect: '/inquiry' }}>{en ? 'Sign in to see concerns' : '登录后查看质疑记录'} →</Link></p>
        : feed.isLoading ? <Waiting /> : feed.isError ? (
        <div className="latest-note" role="alert">
          <p>{en ? 'This list did not load.' : '这一栏没加载出来。'}</p>
          <button type="button" onClick={feed.refetch}><RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />{en ? 'Retry' : '重试'}</button>
        </div>
      ) : !first ? (
        <p className="latest-note">{en ? 'Nothing public here yet.' : '这一栏还没有公开的内容。'}</p>
      ) : (
        <ol>
          <li className="latest-first">
            <StoryLink item={first}>
              <StoryPicture src={first.image} section={section.key} />
              <span className="latest-words"><strong>{first.title}</strong><time dateTime={first.at}>{formatDay(first.at, en)}</time></span>
            </StoryLink>
          </li>
          {rest.map((item) => (
            <li key={item.key}><StoryLink item={item}><span>{item.title}</span><time dateTime={item.at}>{formatDay(item.at, en)}</time></StoryLink></li>
          ))}
        </ol>
      )}
    </section>
  )
}

/**
 * MISSING API: a public AI Lab feed. The assistant's conversations are private, so there is nothing the site may
 * list; until editors publish something here, the section's place in the overview is the way in to the assistant.
 */
function AssistantColumn({ section }: { section: Section }) {
  const en = useLang() === 'en'
  return (
    <section className="latest-section" aria-labelledby="latest-ailab">
      <Heading section={section} />
      <div className="latest-first latest-tool">
        <Link to="/toolbox/academic">
          <StoryPicture src={null} section="ailab" />
          <span className="latest-words">
            <strong>{en ? <>Open <span lang="zh-CN">奶龙的助手</span>, the research assistant</> : '打开奶龙的助手'}</strong>
            <span>{en ? 'Conversations are private, so there is no public list here.' : '对话只属于你自己，所以这里没有公开列表。'}</span>
          </span>
        </Link>
      </div>
    </section>
  )
}

function Lists() {
  const feeds = useFeeds()
  return SECTIONS.map((section) => section.key === 'ailab'
    ? <AssistantColumn key={section.key} section={section} />
    : <Column key={section.key} section={section} feed={feeds[section.key]} />)
}

const WAITING: Feed = { items: [], isLoading: true, isError: false }

/** The three newest items this visitor may see in each section: one with a picture, two as titles. */
export function LatestFromSec6() {
  const en = useLang() === 'en'
  const { ref, near } = useNear<HTMLElement>()
  return (
    <section ref={ref} className="home-latest" aria-labelledby="latest-title" data-i18n-skip>
      <header className="home-head">
        <h2 id="latest-title">{en ? `Latest from ${siteName(true)}` : `${siteName(false)}最新动态`}</h2>
        <p>{en ? 'The three newest in each section, by publication time.' : '每个栏目最新的三条，按发布时间排。'}</p>
      </header>
      <div className="latest-rows">
        {near ? <Lists /> : SECTIONS.map((section) => <Column key={section.key} section={section} feed={WAITING} />)}
      </div>
    </section>
  )
}
