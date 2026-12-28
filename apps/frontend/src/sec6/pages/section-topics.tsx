import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { ArrowLeft, ChevronDown, PenLine } from 'lucide-react'
import { ErrorState } from '@/components/common/state'
import { useDepartmentLibrary } from '@/hooks/api/use-departments'
import { useLang } from '@/lib/i18n'
import { resolveRouteMeta } from '@/lib/route-meta'
import { count } from '@/sec6/format'
import { kindOf } from '@/sec6/kinds'
import type { StorySection } from '@/sec6/membership'
import { siteName } from '@/sec6/name'
import { sectionName, sectionOf } from '@/sec6/sections'
import { SectionBoard } from '@/sec6/shell/section-board'
import { SampleNote } from '@/sec6/shell/sample-note'
import { StoryLink } from '@/sec6/story'
import { sectionsOfTopic, topicOfWork, topicsOf, type Topic } from '@/sec6/topics'
import { useLatestStories, type Story } from '@/sec6/use-stories'
import { Pager, WorkCards, WorkCardsWaiting } from './work-cards'

const PAGE_SIZE = 12

/** A section's topics, fullest first. A phone shows six and opens the rest in place. */
export function TopicIndex({ section, works, except }: { section: StorySection; works: readonly Story[]; except?: Topic }) {
  const en = useLang() === 'en'
  const [open, setOpen] = useState(false)
  const topics = useMemo(() => topicsOf(works).filter(({ topic }) => topic !== except), [works, except])
  if (topics.length === 0) return null
  return (
    <section className="topic-index" aria-labelledby="topic-index">
      <h2 id="topic-index">{except ? (en ? 'Other topics here' : '这一栏的其他话题') : en ? 'Topics' : '话题'}</h2>
      <ul id="topic-list" data-open={open || undefined}>
        {topics.map(({ topic, count: n }) => (
          <li key={topic.slug}>
            <Link to={sectionOf(section).to} search={{ topic: topic.slug } as never}>
              <strong>{en ? topic.en : topic.zh}</strong>
              <em>{en ? count(n, 'work', 'works') : `${n} 篇`}</em>
              <span>{en ? topic.aboutEn : topic.aboutZh}</span>
            </Link>
          </li>
        ))}
      </ul>
      {topics.length > 6 && (
        <button type="button" className="topic-more" aria-expanded={open} aria-controls="topic-list" onClick={() => setOpen(!open)}>
          {open ? (en ? 'Show fewer' : '收起') : en ? `${topics.length - 6} more topics` : `再看 ${topics.length - 6} 个话题`}<ChevronDown size={17} aria-hidden />
        </button>
      )}
    </section>
  )
}

/** One topic inside a section: its works, newest first, then where else the topic is and what else is here. */
export function TopicPage({ section: key, topic, page = 1 }: { section: StorySection; topic: Topic; page?: number }) {
  const en = useLang() === 'en'
  const navigate = useNavigate()
  const section = sectionOf(key)
  const here = useLatestStories(key)
  const library = useDepartmentLibrary().data
  const works = useMemo(() => here.works.filter((work) => topicOfWork(work) === topic), [here.works, topic])
  const pages = Math.max(1, Math.ceil(works.length / PAGE_SIZE))
  const now = Math.min(page, pages)
  const name = en ? topic.en : topic.zh

  const elsewhere = useMemo(
    () => Object.entries(sectionsOfTopic(topic, library?.works ?? [])).filter(([other]) => other !== key) as [StorySection, number][],
    [library, topic, key],
  )
  // Discussions are placed by the words in them. 'special' is what the rules answer when nothing matched, so those are left out.
  const talk = useMemo(() => (library?.topics ?? []).filter((item) => item.unit === topic.zh && item.department !== 'special').slice(0, 4), [library, topic])

  // The title of the tab follows the topic, and goes back to the section's when the reader does.
  useEffect(() => {
    const timer = window.setTimeout(() => { document.title = `${name} · ${sectionName(section, en)} — ${siteName(en)}` })
    return () => {
      window.clearTimeout(timer)
      const meta = resolveRouteMeta(window.location.pathname)
      if (meta) document.title = (en && meta.titleEn) || meta.title
    }
  }, [name, section, en])

  // A new page of works starts at the list, not back at the top of the section.
  const list = useRef<HTMLElement>(null)
  const goPage = async (next: number) => {
    await navigate({ to: section.to, search: { topic: topic.slug, ...(next > 1 ? { page: next } : {}) } as never, resetScroll: false })
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    list.current?.focus({ preventScroll: true })
    list.current?.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' })
  }

  return (
    <div className="front front-topic" data-front={key} data-i18n-skip>
      <SectionBoard
        section={key}
        title={name}
        lead={en ? topic.aboutEn : topic.aboutZh}
        back={<Link to={section.to}><ArrowLeft size={16} aria-hidden />{en ? `All of ${section.en}` : `回到${section.zh}`}</Link>}
        actions={<Link to="/write" className="act-solid"><PenLine className="h-4 w-4" aria-hidden="true" />{en ? 'Write for this section' : '给这一栏投稿'}</Link>}
      />

      <div className="topic-body">
        <section ref={list} className="topic-works" tabIndex={-1} aria-label={name}>
          <div className="cat-toolbar">
            <div className="cat-toolbar-title">
              <strong>{en ? 'Newest first' : '最新发布'}</strong>
              <span role="status">{here.isLoading ? (en ? 'Loading' : '加载中') : en ? count(works.length, 'work', 'works') : `${works.length} 篇`}</span>
            </div>
          </div>
          {here.isLoading ? <WorkCardsWaiting /> : here.isError ? (
            <ErrorState message={en ? 'This topic did not load' : '这个话题没加载出来'} onRetry={here.refetch} />
          ) : works.length === 0 ? (
            <p className="front-empty">{en ? `Nothing public on this topic in ${section.en} yet.` : `${section.zh}里还没有这个话题的公开作品。`}</p>
          ) : (
            <WorkCards works={works.slice((now - 1) * PAGE_SIZE, now * PAGE_SIZE)} label={(work) => (en ? kindOf(work).en : kindOf(work).zh)} />
          )}
          <Pager page={now} pages={pages} onGo={(next) => void goPage(next)} />
        </section>

        {(elsewhere.length > 0 || talk.length > 0) && (
          <aside className="topic-beside">
            {elsewhere.length > 0 && (
              <section aria-labelledby="topic-elsewhere">
                <h2 id="topic-elsewhere">{en ? 'The same topic in' : '同一话题，还在'}</h2>
                <ul>
                  {elsewhere.map(([other, n]) => (
                    <li key={other} data-hue={other}>
                      <Link to={sectionOf(other).to} search={{ topic: topic.slug } as never}><strong>{sectionName(sectionOf(other), en)}</strong><em>{en ? count(n, 'work', 'works') : `${n} 篇`}</em></Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {talk.length > 0 && (
              <section aria-labelledby="topic-talk">
                <h2 id="topic-talk">{en ? 'Being discussed' : '正在讨论'}</h2>
                <ul>
                  {talk.map((item) => (
                    <li key={item.id}>
                      <StoryLink item={{ kind: 'topic', id: String(item.id) }}><strong>{item.title}</strong><em>{en ? count(item.reply_count, 'reply', 'replies') : `${item.reply_count} 回复`}</em></StoryLink>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </aside>
        )}
      </div>

      <TopicIndex key={topic.slug} section={key} works={here.works} except={topic} />
      <SampleNote
        zh="作品还没有“话题”这个字段。话题沿用站内原有的分类规则，由标题、学科和标签里的词自动判断，编辑还不能改。"
        en="Works have no topic field yet. Topics follow the site’s existing rules, which read the words in a title, subject and tags. Editors cannot change them yet."
      />
    </div>
  )
}
