import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import { Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bot,
  LibraryBig,
  MessageCircle,
  Pause,
  Play,
  Sparkles,
} from 'lucide-react'

import { HeroParticles } from './hero-particles'
import { Reveal } from '@/components/motion/reveal'
import { archiveCoverFor } from '@/lib/archive-art'
import { dailyQuotes } from '@/data/daily-quotes'
import { dailyDateLabel, quoteForDay } from '@/lib/daily-home'
import {
  DEPARTMENTS as DEPARTMENT_DEFS,
  departmentBySlug,
  departmentOfWork,
  unitOfWork,
  type DepartmentSlug,
} from '@/lib/departments'
import { useCatalogStats } from '@/hooks/api/use-modules'
import { useExploreOverview } from '@/hooks/api/use-explore'
import { useLang } from '@/lib/i18n'
import { prefersReducedMotion } from '@/lib/motion'
import type { ResourceResponse } from '@/lib/types'

const EDITORIAL_DEPARTMENTS: {
  slug: DepartmentSlug
  code: string
  cover: string
  accent: string
  soft: string
}[] = [
  {
    slug: 'frontier',
    code: '01 · FRONTIER',
    cover: '/editorial/cover-frontier.webp',
    accent: '#254FA6',
    soft: '#e9eefb',
  },
  {
    slug: 'strategy',
    code: '02 · STRATEGY',
    cover: '/editorial/cover-strategy.webp',
    accent: '#876746',
    soft: '#f2ece4',
  },
  {
    slug: 'field',
    code: '03 · FIELD',
    cover: '/editorial/cover-field.webp',
    accent: '#42745C',
    soft: '#e8f0eb',
  },
  {
    slug: 'paranormal',
    code: '04 · PARANORMAL',
    cover: '/editorial/cover-paranormal.webp',
    accent: '#9B6E17',
    soft: '#f5ecda',
  },
  {
    slug: 'special',
    code: '05 · SPECIAL',
    cover: '/editorial/cover-special.webp',
    accent: '#576B80',
    soft: '#eaeef2',
  },
  {
    slug: 'machines',
    code: '06 · MACHINES',
    cover: '/editorial/cover-machines.webp',
    accent: '#68528D',
    soft: '#eee9f5',
  },
]

const QUICK_LINKS: {
  key: string
  to: '/forum' | '/toolbox/academic' | '/toolbox'
  zh: string
  en: string
  zhDesc: string
  enDesc: string
  icon: typeof MessageCircle
}[] = [
  {
    key: 'forum',
    to: '/forum',
    zh: '讨论社区',
    en: 'Community',
    zhDesc: '提问、回答、复盘与关注',
    enDesc: 'Questions, answers, reviews and following',
    icon: MessageCircle,
  },
  {
    key: 'academic',
    to: '/toolbox/academic',
    zh: '学术助手',
    en: 'Academic assistant',
    zhDesc: '联网检索、深度研究、论文写作',
    enDesc: 'Search, deep research and academic writing',
    icon: Bot,
  },
  {
    key: 'toolbox',
    to: '/toolbox',
    zh: '工具库',
    en: 'Toolbox',
    zhDesc: '书库、刷题、客户端与工具',
    enDesc: 'Books, practice, clients and tools',
    icon: LibraryBig,
  },
]

function useNarrowViewport(): boolean {
  const [narrow, setNarrow] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
    return window.matchMedia('(max-width: 760px)').matches
  })
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const media = window.matchMedia('(max-width: 760px)')
    const sync = () => setNarrow(media.matches)
    sync()
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])
  return narrow
}

function trackLabel(work: ResourceResponse, en: boolean): string {
  const track = String(work.track ?? '').toLowerCase()
  const contentTrack = String(work.content_track ?? '').toLowerCase()
  const genre = String(work.content_genre ?? '').toLowerCase()
  if (track === 'absurd' || genre === 'joke' || genre === 'fiction') {
    return en ? 'Absurd writing' : '荒诞写作'
  }
  if (track === 'essay' || contentTrack === 'essay' || work.content_category === 'fun' || work.content_category === 'rant') {
    return en ? 'Free writing' : '自由创作'
  }
  return en ? 'Research essay' : '研究长文'
}

function yearOf(work: ResourceResponse): string {
  if (work.year) return String(work.year)
  const date = new Date(work.created_at)
  return Number.isNaN(date.getTime()) ? '' : String(date.getFullYear())
}

/** 主视觉标语：逐字写出、短暂停留、轻轻擦去，再写下一句。 */
function HeroTypewriter({ en, playing }: { en: boolean; playing: boolean }) {
  const [text, setText] = useState('')
  const reduced = useMemo(() => prefersReducedMotion(), [])
  const phrases = useMemo(
    () =>
      en
        ? [
            'At the edge of the absurd, find your way together.',
            'Questions, works and discussions, gathered in one breathing archive.',
            'Ask carefully. Answer honestly. Write something that lasts.',
          ]
        : [
            '于荒诞处，见同路人。',
            '把问题、作品与讨论，收进同一座会呼吸的档案馆。',
            '认真提问，认真回答，认真写一篇。',
          ],
    [en],
  )

  useEffect(() => {
    if (reduced) {
      setText(phrases[0] ?? '')
      return
    }
    let timer = 0
    let phraseIndex = 0
    let charIndex = 0
    let deleting = false
    let cancelled = false

    const schedule = (delay: number) => {
      timer = window.setTimeout(step, delay)
    }
    const step = () => {
      if (cancelled) return
      const phrase = phrases[phraseIndex] ?? ''
      if (!deleting) {
        charIndex += 1
        setText(phrase.slice(0, charIndex))
        if (charIndex >= phrase.length) {
          deleting = true
          schedule(2100)
          return
        }
        schedule(62)
      } else {
        charIndex -= 1
        setText(phrase.slice(0, Math.max(0, charIndex)))
        if (charIndex <= 0) {
          deleting = false
          phraseIndex = (phraseIndex + 1) % phrases.length
          schedule(380)
          return
        }
        schedule(24)
      }
    }
    setText('')
    charIndex = 0
    schedule(520)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [phrases, reduced])

  return (
    <p className="ed-hero-type" data-paused={!playing || reduced ? 'true' : 'false'}>
      <span className="sr-only">{phrases[0]}</span>
      <span aria-hidden="true">{text}</span>
      <span className="ed-type-caret" aria-hidden="true" />
    </p>
  )
}

function ArchiveCard({
  work,
  en,
  priority = false,
}: {
  work: ResourceResponse
  en: boolean
  priority?: boolean
}) {
  const title = work.short_title?.trim() || work.title
  const deptSlug = departmentOfWork(work)
  const dept = departmentBySlug(deptSlug)
  const label = dept ? `${en ? dept.en : dept.name} · ${unitOfWork(work, deptSlug)}` : en ? 'Archive' : '研究档案'
  const author = work.authors?.[0] || (en ? 'Rubbish editors' : 'Rubbish 编辑部')
  return (
    <Link
      to="/catalog/$resourceId"
      params={{ resourceId: String(work.id) }}
      className="ed-news-card"
      title={title}
    >
      <img
        src={archiveCoverFor(work)}
        alt=""
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : 'auto'}
        decoding="async"
        className="ed-news-img"
      />
      <span className="ed-news-shade" aria-hidden="true" />
      <span className="ed-news-copy" data-i18n-skip>
        <span className="ed-news-label">{label}</span>
        <strong className="ed-news-title">{title}</strong>
        <span className="ed-news-meta">
          <span>{author}</span>
          <span aria-hidden="true"> · </span>
          <span>{trackLabel(work, en)}</span>
          {yearOf(work) ? (
            <>
              <span aria-hidden="true"> · </span>
              <span>{yearOf(work)}</span>
            </>
          ) : null}
        </span>
      </span>
      <span className="ed-news-go" aria-hidden="true">
        <ArrowUpRight className="h-4 w-4" />
      </span>
    </Link>
  )
}

function LatestArchives({ works, en }: { works: ResourceResponse[]; en: boolean }) {
  const narrow = useNarrowViewport()
  const slides = useMemo(() => works.slice(0, 6), [works])
  const perPage = narrow ? 1 : 2
  const maxPage = Math.max(0, slides.length - perPage)
  const [page, setPage] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [hovering, setHovering] = useState(false)
  const reduced = useMemo(() => prefersReducedMotion(), [])

  useEffect(() => {
    setPage((current) => Math.min(current, maxPage))
  }, [maxPage])

  useEffect(() => {
    if (!playing || hovering || reduced || maxPage === 0) return
    const timer = window.setInterval(() => {
      setPage((current) => (current >= maxPage ? 0 : current + 1))
    }, 5600)
    return () => window.clearInterval(timer)
  }, [playing, hovering, reduced, maxPage])

  const step = useCallback(
    (direction: -1 | 1) => {
      if (maxPage === 0) return
      setPage((current) => {
        if (direction === 1) return current >= maxPage ? 0 : current + 1
        return current <= 0 ? maxPage : current - 1
      })
    },
    [maxPage],
  )

  return (
    <section id="ed-news" className="ed-section ed-news" aria-labelledby="ed-news-title">
      <div className="ed-wrap">
        <Reveal className="ed-section-head ed-news-head">
          <div>
            <p className="ed-kicker">LATEST FROM RUBBISH</p>
            <h2 id="ed-news-title" className="ed-title">
              {en ? 'Latest archive' : '最新档案'}
            </h2>
            <p className="ed-sub">
              {en
                ? 'Works, questions and discussions unfold across six departments. Slide to browse, or open the archive to search everything.'
                : '作品、问题与讨论沿着六个部门展开。滚动阅读，或直接进入档案馆检索全部内容。'}
            </p>
          </div>
          <div className="ed-news-controls">
            <button
              type="button"
              className="ed-round-btn"
              onClick={() => step(-1)}
              disabled={maxPage === 0}
              aria-label={en ? 'Previous archives' : '上一组档案'}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="ed-round-btn ed-round-btn--solid"
              onClick={() => setPlaying((value) => !value)}
              disabled={maxPage === 0 || reduced}
              aria-label={
                playing
                  ? en ? 'Pause automatic rotation' : '暂停自动轮播'
                  : en ? 'Resume automatic rotation' : '继续自动轮播'
              }
              aria-pressed={playing}
            >
              {playing && !reduced ? (
                <Pause className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              className="ed-round-btn"
              onClick={() => step(1)}
              disabled={maxPage === 0}
              aria-label={en ? 'Next archives' : '下一组档案'}
            >
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </Reveal>

        <div
          className="ed-news-viewport"
          onPointerEnter={(event) => {
            if (event.pointerType === 'mouse') setHovering(true)
          }}
          onPointerLeave={() => setHovering(false)}
          onFocus={() => setHovering(true)}
          onBlur={() => setHovering(false)}
          onTouchStart={() => setHovering(true)}
          onTouchEnd={() => setHovering(false)}
          onTouchCancel={() => setHovering(false)}
        >
          {slides.length > 0 ? (
            <div
              className="ed-news-track"
              style={{
                transform: narrow
                  ? `translate3d(calc(${-page * 100}% - ${page * 22}px), 0, 0)`
                  : `translate3d(calc(${-page * 50}% - ${page * 11}px), 0, 0)`,
              }}
              aria-live={playing && !hovering ? 'polite' : 'off'}
            >
              {slides.map((work, index) => (
                <ArchiveCard key={work.id} work={work} en={en} priority={index < 2} />
              ))}
            </div>
          ) : (
            <div className="ed-news-skeletons" aria-hidden="true">
              <span className="ed-news-skeleton" />
              <span className="ed-news-skeleton" />
            </div>
          )}
        </div>

        {slides.length > 0 && maxPage > 0 ? (
          <div className="ed-news-progress" aria-hidden="true">
            <span
              key={`${page}-${playing}-${hovering}`}
              className="ed-news-progress-fill"
              data-paused={!playing || hovering || reduced ? 'true' : 'false'}
            />
          </div>
        ) : null}
      </div>
    </section>
  )
}

function DailyQuote({ en }: { en: boolean }) {
  const today = useMemo(() => new Date(), [])
  const initialIndex = useMemo(() => {
    const q = quoteForDay(dailyQuotes, today)
    return Math.max(0, dailyQuotes.indexOf(q))
  }, [today])
  const [index, setIndex] = useState(initialIndex)
  const quote = dailyQuotes[index] ?? dailyQuotes[0]
  if (!quote) return null

  return (
    <section className="ed-quote-band" aria-label={en ? 'Daily quote' : '每日一句'}>
      <div className="ed-wrap ed-quote-inner">
        <span className="ed-quote-mark" aria-hidden="true">
          “
        </span>
        <blockquote key={index} className="ed-quote-text" lang="zh-CN">
          {quote.text}
        </blockquote>
        <p className="ed-quote-by">
          {quote.author}
          <span aria-hidden="true"> · </span>
          {quote.source}
        </p>
        <p className="ed-quote-caption">
          Rubbish · {en ? 'Six archives' : '六部档案馆'}
          <span aria-hidden="true"> · </span>
          {dailyDateLabel(today, en)}
        </p>
        <div className="ed-quote-actions">
          <button type="button" className="ed-ghost-btn" onClick={() => setIndex((i) => (i + 1) % dailyQuotes.length)}>
            {en ? 'Another line' : '换一句'}
          </button>
          <Link to="/guide" search={{ tab: 'start' }} className="ed-ghost-btn">
            {en ? 'How to read here' : '新手怎么读'}
          </Link>
        </div>
      </div>
    </section>
  )
}

function DepartmentsSection({ en }: { en: boolean }) {
  const cards = EDITORIAL_DEPARTMENTS.map((item) => {
    const def = DEPARTMENT_DEFS.find((d) => d.slug === item.slug)
    return def ? { ...item, def } : null
  }).filter((item): item is NonNullable<typeof item> => item !== null)

  return (
    <section id="ed-departments" className="ed-section ed-departments" aria-labelledby="ed-depts-title">
      <div className="ed-wrap">
        <Reveal className="ed-section-head ed-depts-head">
          <div>
            <p className="ed-kicker">SIX ARCHIVES</p>
            <h2 id="ed-depts-title" className="ed-title">
              {en ? 'Six archives' : '六部档案馆'}
            </h2>
            <p className="ed-sub">
              {en
                ? 'Content categories and six departments lead into each other: every department has its own research direction, units and featured work.'
                : '内容栏目与六个部门彼此可达：每个部门有独立的研究方向、下属单位与专题动态。'}
            </p>
          </div>
          <Link to="/departments" className="ed-outline-btn">
            {en ? 'All departments' : '全部机构'}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </Reveal>

        <div className="ed-dept-grid">
          {cards.map((card, index) => {
            const { def } = card
            return (
              <Reveal
                key={card.slug}
                asChild
                direction={index % 2 === 0 ? 'left' : 'right'}
                delay={Math.min(index * 70, 380)}
              >
                <Link
                  to="/departments/$slug"
                  params={{ slug: card.slug }}
                  className="ed-dept-card"
                  style={{ '--ed-accent': card.accent, '--ed-accent-soft': card.soft } as CSSProperties}
                >
                  <span className="ed-dept-top">
                    <span className="ed-dept-code">{card.code}</span>
                    <span className="ed-dept-name-zh">{en ? def.en : def.name}</span>
                  </span>
                  <span className="ed-dept-cover">
                    <img
                      src={card.cover}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      width="1024"
                      height="640"
                    />
                  </span>
                  <span className="ed-dept-body">
                    <strong className="ed-dept-name">
                      {en ? def.en : def.name}
                      <em>{en ? def.name : def.en}</em>
                    </strong>
                    <span className="ed-dept-blurb">{en ? `${def.tagline.split('·').join('/')} — a subject archive within Rubbish.` : def.blurb}</span>
                    <span className="ed-dept-units" data-i18n-skip>
                      {def.units.join(' · ')}
                    </span>
                    <span className="ed-dept-enter">
                      {en ? 'Enter department' : '进入部门'}
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </span>
                  </span>
                </Link>
              </Reveal>
            )
          })}
        </div>
      </div>
    </section>
  )
}

function QuickLinks({ en }: { en: boolean }) {
  return (
    <section className="ed-quick" aria-label={en ? 'Quick links' : '快捷入口'}>
      <div className="ed-wrap ed-quick-grid">
        {QUICK_LINKS.map((item, index) => {
          const Icon = item.icon
          return (
            <Reveal key={item.key} asChild direction="up" delay={index * 80}>
              <Link to={item.to} className="ed-quick-card">
                <span className="ed-quick-icon" aria-hidden="true">
                  <Icon className="h-5 w-5" />
                </span>
                <span className="ed-quick-copy">
                  <strong>{en ? item.en : item.zh}</strong>
                  <span>{en ? item.enDesc : item.zhDesc}</span>
                </span>
                <ArrowRight className="ed-quick-arrow h-5 w-5" aria-hidden="true" />
              </Link>
            </Reveal>
          )
        })}
      </div>
    </section>
  )
}

function HeroSection({
  works,
  total,
  members,
  en,
}: {
  works: ResourceResponse[]
  total?: number
  members?: number
  en: boolean
}) {
  const [playing, setPlaying] = useState(() => !prefersReducedMotion())
  const [compactHero, setCompactHero] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches,
  )
  const videoRef = useRef<HTMLVideoElement>(null)
  const latest = works[0]
  const heroVideo = compactHero ? '/editorial/hero-mobius-mobile.mp4' : '/editorial/hero-mobius.mp4'
  const heroPoster = compactHero ? '/editorial/hero-mobius-mobile.webp' : '/editorial/hero-mobius.webp'

  useEffect(() => {
    const media = window.matchMedia('(max-width: 760px)')
    const sync = () => setCompactHero(media.matches)
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    if (!playing) {
      video.pause()
      return
    }
    const promise = video.play()
    if (promise) void promise.catch(() => {})
  }, [playing, heroVideo])

  return (
    <section className="home-editorial-hero" data-playing={playing ? 'true' : 'false'} data-i18n-skip>
      <div className="ed-hero-media" aria-hidden="true">
        <img className="ed-hero-poster" src={heroPoster} alt="" fetchPriority="high" decoding="async" />
        <video
          key={heroVideo}
          ref={videoRef}
          className="ed-hero-video"
          muted
          loop
          playsInline
          preload="metadata"
          poster={heroPoster}
          autoPlay={playing}
          tabIndex={-1}
        >
          <source src={heroVideo} type="video/mp4" />
        </video>
        <span className="ed-hero-vignette" />
        <span className="ed-hero-scan" />
      </div>
      <HeroParticles active={playing} />

      <div className="ed-hero-inner">
        <p className="ed-hero-kicker">RUBBISH · SIX ARCHIVES</p>
        <h1 className="ed-hero-title">Rubbish</h1>
        <p className="ed-hero-tagline">
          {en ? 'Academic & Knowledge Commons · Six Archives' : '学术与知识社区 · 六部档案馆'}
        </p>
        <HeroTypewriter en={en} playing={playing} />
        <div className="ed-hero-actions">
          <Link to="/forum" className="ed-hero-btn ed-hero-btn--primary">
            {en ? 'Enter community' : '进入社区'}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Link to="/catalog" className="ed-hero-btn ed-hero-btn--ghost">
            {en ? 'Browse archives' : '浏览档案'}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div className="ed-hero-foot">
        <dl className="ed-hero-stats">
          <div>
            <dt>{en ? 'works' : '篇作品'}</dt>
            <dd>{total == null ? '…' : total.toLocaleString('zh-CN')}</dd>
          </div>
          <span aria-hidden="true">·</span>
          <div>
            <dt>{en ? 'members' : '位成员'}</dt>
            <dd>{members == null ? '…' : members.toLocaleString('zh-CN')}</dd>
          </div>
          <span aria-hidden="true">·</span>
          <div>
            <dt>{en ? 'research departments' : '个研究部门'}</dt>
            <dd>6</dd>
          </div>
        </dl>
        <button
          type="button"
          className="ed-hero-pause"
          onClick={() => setPlaying((value) => !value)}
          aria-label={
            playing
              ? en ? 'Pause motion' : '暂停主视觉动态'
              : en ? 'Play motion' : '播放主视觉动态'
          }
          aria-pressed={playing}
        >
          {playing ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
        </button>
      </div>

      {latest ? (
        <span className="ed-hero-latest" aria-hidden="true">
          <Sparkles className="h-3 w-3" /> {en ? 'Latest' : '最新'} · {latest.short_title?.trim() || latest.title}
        </span>
      ) : null}
    </section>
  )
}

/** The editorial homepage: purple Möbius hero, looping archive carousel, daily line, six departments. */
export function HomeImmersive({ works }: { works: ResourceResponse[] }) {
  const stats = useCatalogStats()
  const explore = useExploreOverview()
  const en = useLang() === 'en'
  return (
    <div className="home-editorial">
      <HeroSection
        works={works}
        total={stats.data?.total}
        members={explore.data?.stats.members}
        en={en}
      />
      <LatestArchives works={works} en={en} />
      <DailyQuote en={en} />
      <DepartmentsSection en={en} />
      <QuickLinks en={en} />
    </div>
  )
}