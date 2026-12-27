import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bot,
  ChevronDown,
  Compass,
  FolderOpen,
  MessageCircle,
  PenLine,
  Sparkles,
} from 'lucide-react'

import { archiveCoverFor } from '@/lib/archive-art'
import { useCatalogStats } from '@/hooks/api/use-modules'
import { useExploreOverview, type ExploreTopicCard } from '@/hooks/api/use-explore'
import { useLang } from '@/lib/i18n'
import type { ResourceResponse } from '@/lib/types'
import { departmentBySlug, departmentOfWork, unitOfWork, type DepartmentSlug } from '@/lib/departments'

const ThreeArchiveScene = lazy(() => import('./three-archive-scene'))

type DeptSearch = {
  track?: 'paper' | 'essay'
  kind?: 'serious' | 'absurd'
  sort?: 'latest'
}

type Department = {
  slug: DepartmentSlug
  no: string
  name: string
  en: string
  tagline: string
  count: number
  blurb: string
  tags: string[]
  art: string
  href: '/catalog' | '/forum' | '/toolbox/academic'
  search?: DeptSearch
  accent: string
}

const DEPARTMENTS: Department[] = [
  {
    slug: 'frontier',
    no: '01',
    name: '前沿情报部',
    en: 'Frontier Intelligence',
    tagline: '感知 · 预警 · 未来',
    count: 2,
    blurb: '未知事物与地外探索，追踪学科边缘的最新动静。',
    tags: ['未知事物研究中心', '地外事务研究部'],
    art: '/home/dept-01.webp',
    href: '/catalog',
    search: { track: 'paper', kind: 'serious', sort: 'latest' },
    accent: '#9ce8c8',
  },
  {
    slug: 'strategy',
    no: '02',
    name: '战略研判部',
    en: 'Strategic Analysis',
    tagline: '研判 · 建模 · 对策',
    count: 3,
    blurb: '未来事务、科学边界与认知偏差，把争论摆上圆桌。',
    tags: ['未来事务办公室', '科学边界委员会', '认知偏差监察室'],
    art: '/home/dept-02.webp',
    href: '/forum',
    accent: '#e8c98a',
  },
  {
    slug: 'field',
    no: '03',
    name: '外勤管理部',
    en: 'Field Operations',
    tagline: '行动 · 调度 · 记录',
    count: 2,
    blurb: '人类行为观察与未解问题登记，把问题留在现场。',
    tags: ['人类行为观察站', '未解决问题登记处'],
    art: '/home/dept-03.webp',
    href: '/forum',
    accent: '#8fdcdf',
  },
  {
    slug: 'paranormal',
    no: '04',
    name: '超自然分部',
    en: 'Paranormal Studies',
    tagline: '异常 · 现象 · 解析',
    count: 6,
    blurb: '异常研究、反常识实验与荒诞创作，让不可能先发生一遍。',
    tags: ['异常现象调查局', '非常规科学研究所', '无用知识管理局', '反常识实验室', '平行假设研究室', '荒诞事务办公室'],
    art: '/home/dept-04.webp',
    href: '/catalog',
    search: { track: 'paper', kind: 'absurd' },
    accent: '#c2b1ff',
  },
  {
    slug: 'special',
    no: '05',
    name: '特别调查部',
    en: 'Case Files',
    tagline: '专案 · 取证 · 溯源',
    count: 4,
    blurb: '学术档案、失效理论与失败项目复盘，替旧问题留档。',
    tags: ['学术档案管理局', '第零号档案室', '失效理论回收站', '失败项目管理处'],
    art: '/home/dept-05.webp',
    href: '/catalog',
    search: { sort: 'latest' },
    accent: '#e8b77e',
  },
  {
    slug: 'machines',
    no: '06',
    name: '机器智能部',
    en: 'Intelligence Machines',
    tagline: '算法 · 训练 · 应用',
    count: 1,
    blurb: '非人类智能研究与学术助手，把工具带进档案馆。',
    tags: ['非人类智能研究所'],
    art: '/home/dept-06.webp',
    href: '/toolbox/academic',
    accent: '#9cf0d3',
  },
]

const STARS = Array.from({ length: 42 }, (_, index) => ({
  left: `${(index * 37 + 11) % 97}%`,
  top: `${(index * 53 + 7) % 94}%`,
  size: index % 6 === 0 ? 3 : index % 4 === 0 ? 2.2 : 1.5,
  delay: `${(index % 9) * -1.4}s`,
  gold: index % 5 === 0,
}))

const PLAQUE_POSITIONS = ['plaque-0', 'plaque-1', 'plaque-2', 'plaque-3', 'plaque-4', 'plaque-5']

type DeptTab = 'system' | 'network' | 'paths'

function DepartmentLink({
  department,
  className,
  children,
  tabIndex,
  style,
}: {
  department: Department
  className?: string
  children: ReactNode
  tabIndex?: number
  style?: CSSProperties
}) {
  return (
    <Link to="/departments/$slug" params={{ slug: department.slug }} className={className} tabIndex={tabIndex} style={style}>
      {children}
    </Link>
  )
}

function ArchiveCard({
  work,
  clone = false,
  priority = false,
  index,
  en,
}: {
  work: ResourceResponse
  clone?: boolean
  priority?: boolean
  index: number
  en: boolean
}) {
  const title = work.short_title?.trim() || work.title
  const deptSlug = departmentOfWork(work)
  const dept = departmentBySlug(deptSlug)
  const archiveLabel = dept
    ? en ? dept.en : `${dept.name} · ${unitOfWork(work, deptSlug)}`
    : work.discipline || (en ? 'Archive' : '研究档案')
  return (
    <Link
      to="/catalog/$resourceId"
      params={{ resourceId: String(work.id) }}
      className="home-archive-card"
      aria-hidden={clone ? true : undefined}
      tabIndex={clone ? -1 : undefined}
      title={title}
    >
      <span className="home-archive-card-art">
        <img
          src={archiveCoverFor(work)}
          alt=""
          loading={clone ? 'lazy' : 'eager'}
          fetchPriority={priority ? 'high' : clone ? 'low' : 'auto'}
          decoding="async"
          className="home-archive-cover home-archive-pic"
        />
        <span className="home-archive-card-no" aria-hidden="true">
          {String((index % 8) + 1).padStart(2, '0')}
        </span>
      </span>
      <span className="home-archive-meta" data-i18n-skip>
        <span className="home-archive-cat">{archiveLabel}</span>
        <span className="home-archive-title">{title}</span>
      </span>
      <span className="home-archive-card-foot" aria-hidden="true">
        <span>{work.authors?.[0] || 'Rubbish'}</span>
        <span className="home-archive-read">
          {en ? 'Read' : '阅读'}
          <ArrowRight className="h-3 w-3" />
        </span>
      </span>
    </Link>
  )
}

function ArchiveMarquee({ works, en }: { works: ResourceResponse[]; en: boolean }) {
  const trackRef = useRef<HTMLDivElement>(null)
  const pauseUntil = useRef(0)
  const hovering = useRef(false)
  const touching = useRef(false)
  const visible = useRef(true)

  const { half, slides } = useMemo(() => {
    const unique = works.slice(0, 8)
    if (unique.length === 0) return { half: [] as ResourceResponse[], slides: [] as ResourceResponse[] }
    const target = Math.max(4, unique.length)
    const filled = Array.from({ length: target }, (_, index) => unique[index % unique.length])
    return { half: filled, slides: [...filled, ...filled] }
  }, [works])

  useEffect(() => {
    const el = trackRef.current
    if (!el || slides.length === 0) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    let raf = 0
    let last = performance.now()
    const io = new IntersectionObserver((entries) => {
      visible.current = entries.some((entry) => entry.isIntersecting)
    }, { threshold: 0.01 })
    io.observe(el)
    const onVisibility = () => {
      last = performance.now()
    }
    document.addEventListener('visibilitychange', onVisibility)

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
      last = now
      if (!visible.current || document.hidden || hovering.current || touching.current || now < pauseUntil.current) return
      const halfWidth = el.scrollWidth / 2
      if (halfWidth <= 0) return
      let next = el.scrollLeft + dt * 30
      if (next >= halfWidth) next -= halfWidth
      el.scrollLeft = next
    }
    raf = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(raf)
      io.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [slides.length])

  function shift(direction: -1 | 1) {
    const el = trackRef.current
    if (!el) return
    const amount = Math.max(246, Math.min(360, el.clientWidth * 0.4)) * direction
    const halfWidth = el.scrollWidth / 2
    if (halfWidth > 0) {
      if (direction < 0 && el.scrollLeft + amount < 0) el.scrollLeft += halfWidth
      if (direction > 0 && el.scrollLeft + amount > halfWidth - 8) el.scrollLeft -= halfWidth
    }
    pauseUntil.current = performance.now() + 1300
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollBy({ left: amount, behavior: reduce ? 'auto' : 'smooth' })
  }

  return (
    <div className="home-archive-block" aria-label={en ? 'Latest archive works' : '今日档案'}>
      <div className="home-archive-head">
        <div className="home-archive-head-copy">
          <span className="home-archive-kicker">TODAY'S ARCHIVE</span>
          <strong>{en ? 'Slide to explore more works' : '今日档案 · 滑动探索更多作品'}</strong>
        </div>
        <div className="home-archive-arrows">
          <button type="button" onClick={() => shift(-1)} aria-label={en ? 'Previous works' : '上一组作品'}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <button type="button" onClick={() => shift(1)} aria-label={en ? 'Next works' : '下一组作品'}>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div
        ref={trackRef}
        className="home-archive-track"
        tabIndex={0}
        role="region"
        aria-label={en ? 'Latest works carousel' : '今日档案作品流'}
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse') hovering.current = true
        }}
        onPointerLeave={() => {
          hovering.current = false
        }}
        onFocus={() => {
          hovering.current = true
        }}
        onBlur={() => {
          hovering.current = false
        }}
        onTouchStart={() => {
          touching.current = true
        }}
        onTouchEnd={() => {
          touching.current = false
          pauseUntil.current = performance.now() + 1200
        }}
        onTouchCancel={() => {
          touching.current = false
        }}
      >
        {slides.length > 0 ? (
          <div className="home-archive-rail">
            {slides.map((work, index) => (
              <ArchiveCard
                key={`${work.id}-${index < half.length ? 'a' : 'b'}-${index}`}
                work={work}
                clone={index >= half.length}
                priority={index < 2}
                index={index}
                en={en}
              />
            ))}
          </div>
        ) : (
          <div className="home-archive-rail home-archive-rail--placeholder" aria-hidden="true">
            {['Frontier', 'Paranormal', 'Strategy', 'Case Files', 'Machines', 'Archive'].map((label, index) => (
              <div key={label} className="home-archive-placeholder">
                <span>{label}</span>
                <small>RUBBISH ARCHIVE · {String(index + 1).padStart(2, '0')}</small>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function ArchiveFallback() {
  return (
    <div className="archive-fallback" aria-hidden="true">
      <span className="fallback-ring fallback-ring--a" />
      <span className="fallback-ring fallback-ring--b" />
      <span className="fallback-ring fallback-ring--c" />
      <div className="fallback-cube">
        <span className="fallback-face fallback-face--front" />
        <span className="fallback-face fallback-face--back" />
        <span className="fallback-face fallback-face--right" />
        <span className="fallback-face fallback-face--left" />
        <span className="fallback-face fallback-face--top" />
        <span className="fallback-face fallback-face--bottom" />
        <span className="fallback-core" />
      </div>
      <span className="fallback-pedestal" />
    </div>
  )
}

function HomeImmersiveHero({
  works,
  total,
  members,
}: {
  works: ResourceResponse[]
  total?: number
  members?: number
}) {
  const en = useLang() === 'en'
  const [sceneReady, setSceneReady] = useState(false)
  const onSceneReady = useCallback(() => setSceneReady(true), [])

  return (
    <section className="home-immersive-hero" aria-labelledby="home-hero-title">
      <div className="home-hero-bg" aria-hidden="true">
        <span className="home-hero-beam home-hero-beam--one" />
        <span className="home-hero-beam home-hero-beam--two" />
        <span className="home-hero-shelf home-hero-shelf--left" />
        <span className="home-hero-shelf home-hero-shelf--right" />
        <span className="home-hero-floor" />
        {STARS.map((star, index) => (
          <span
            key={index}
            className={`home-hero-star${star.gold ? ' home-hero-star--gold' : ''}`}
            style={{
              left: star.left,
              top: star.top,
              width: star.size,
              height: star.size,
              animationDelay: star.delay,
            }}
          />
        ))}
      </div>

      <div className="home-hero-inner">
        <div className="home-hero-copy">
          <p className="home-hero-kicker">
            <span className="home-hero-kicker-dot" aria-hidden="true" />
            {en ? 'RUBBISH · ACADEMIC & KNOWLEDGE COMMONS' : 'RUBBISH · 学术与知识共同体'}
          </p>
          <h1 id="home-hero-title" className="home-hero-title" data-i18n-skip>
            {en ? (
              <>
                At the edge of the absurd,
                <br />
                find your way together.
              </>
            ) : (
              <>
                于荒诞处，
                <br />
                见同路人
              </>
            )}
          </h1>
          <p className="home-hero-sub">
            {en
              ? 'Questions, works and discussions, gathered in one breathing archive.'
              : '把问题、作品与讨论，收进同一座会呼吸的档案馆。'}
          </p>
          <div className="home-hero-actions">
            <Link to="/forum" className="home-hero-btn home-hero-btn--primary">
              {en ? 'Enter community' : '进入社区'}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link to="/catalog" className="home-hero-btn home-hero-btn--ghost">
              {en ? 'Browse works' : '浏览作品'}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
          <dl className="home-hero-stats">
            <div>
              <dd>{total == null ? '…' : total.toLocaleString('zh-CN')}</dd>
              <dt>{en ? 'works' : '篇作品'}</dt>
            </div>
            <span aria-hidden="true">·</span>
            <div>
              <dd>{members == null ? '…' : members.toLocaleString('zh-CN')}</dd>
              <dt>{en ? 'members' : '位成员'}</dt>
            </div>
            <span aria-hidden="true">·</span>
            <div>
              <dd>6</dd>
              <dt>{en ? 'research departments' : '个研究部门'}</dt>
            </div>
          </dl>
        </div>

        <div className="home-hero-scene">
          <div className="archive-stage">
            <div className="archive-orbital-glow" aria-hidden="true" />
            {!sceneReady && <ArchiveFallback />}
            <Suspense fallback={null}>
              <ThreeArchiveScene onReady={onSceneReady} />
            </Suspense>

            {DEPARTMENTS.map((department, index) => (
              <DepartmentLink
                key={department.no}
                department={department}
                className={`home-plaque ${PLAQUE_POSITIONS[index]}`}
              >
                <span className="home-plaque-no">{department.no}</span>
                <span className="home-plaque-dot" aria-hidden="true" />
                <span className="home-plaque-name">{en ? department.en : department.name}</span>
              </DepartmentLink>
            ))}
          </div>

          <div className="home-plaque-mobile" aria-label={en ? 'Six departments' : '六部档案馆'}>
            {DEPARTMENTS.map((department) => (
              <DepartmentLink key={department.no} department={department} className="home-plaque-mobile-item">
                <span>{department.no}</span>
                {en ? department.en : department.name}
              </DepartmentLink>
            ))}
          </div>
        </div>
      </div>

      <ArchiveMarquee works={works} en={en} />

      <a href="#home-departments" className="home-scroll-hint">
        {en ? 'Scroll down to the archive' : '向下滚动，进入档案馆'}
        <ChevronDown className="h-4 w-4" aria-hidden="true" />
      </a>
    </section>
  )
}

function ArchiveCabinet() {
  const folders = [
    ['#d8c08a', '#8bc7aa', '#e8d9b0', '#5fae8e', '#f0e4c5'],
    ['#7fc7b1', '#d9bd7e', '#a7dcc7', '#4d9e83', '#e7d5aa'],
    ['#e2ca98', '#6fb899', '#c6b4dc', '#8bd8bb', '#f3e8cc'],
  ]
  return (
    <div className="dept-cabinet" aria-hidden="true">
      <span className="cabinet-orbit cabinet-orbit--a" />
      <span className="cabinet-orbit cabinet-orbit--b" />
      <span className="cabinet-planet" />
      <span className="cabinet-glow" />
      <div className="cabinet-stack">
        {folders.map((row, rowIndex) => (
          <div className={`cabinet-drawer cabinet-drawer--${rowIndex + 1}`} key={rowIndex}>
            <div className="cabinet-lid" />
            <div className="cabinet-folders">
              {row.map((color, folderIndex) => (
                <span
                  key={`${rowIndex}-${folderIndex}`}
                  className="cabinet-folder"
                  style={{ '--folder': color, '--folder-i': folderIndex } as CSSProperties}
                />
              ))}
            </div>
            <span className="cabinet-handle" />
            <span className="cabinet-edge cabinet-edge--left" />
            <span className="cabinet-edge cabinet-edge--right" />
          </div>
        ))}
        <span className="cabinet-base" />
      </div>
      <span className="cabinet-caption">ARCHIVE · 18 UNITS</span>
    </div>
  )
}

function LiveCard({ topics, en }: { topics: ExploreTopicCard[]; en: boolean }) {
  const list = topics.slice(0, 4)
  return (
    <div className="dept-side-card dept-live-card">
      <div className="dept-side-head">
        <span className="dept-side-title">
          <span className="live-dot" aria-hidden="true" />
          {en ? 'Happening now' : '正在发生'}
        </span>
        <Link to="/forum" className="dept-side-more">
          {en ? 'More' : '更多'}
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>
      {list.length > 0 ? (
        <ul className="dept-live-list">
          {list.map((topic, index) => (
            <li key={topic.id}>
              <Link to="/forum/$topicId" params={{ topicId: String(topic.id) }} className="dept-live-item">
                <span className={`dept-live-avatar dept-live-avatar--${(index % 4) + 1}`} aria-hidden="true">
                  {(topic.author_name || 'R').slice(0, 1)}
                </span>
                <span className="dept-live-body">
                  <span className="dept-live-name" data-i18n-skip>{topic.title}</span>
                  <span className="dept-live-meta" data-i18n-skip>
                    {topic.author_name || 'Rubbish'}
                    <span aria-hidden="true"> · </span>
                    <MessageCircle className="inline h-3 w-3" aria-hidden="true" /> {topic.reply_count}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="dept-side-empty">
          {en ? 'Discussions are waking up in the Forum.' : '讨论区正在醒来，去发一条新话题吧。'}
        </p>
      )}
      <Link to="/forum" className="dept-live-thread">
        <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
        {en ? 'Open the discussion floor' : '进入讨论区，看看大家今天在聊什么'}
        <ArrowRight className="ml-auto h-3.5 w-3.5" aria-hidden="true" />
      </Link>
    </div>
  )
}

function AssistantCard({ en }: { en: boolean }) {
  const chips = en
    ? ['Find recent work on this topic', 'Help me shape a question', 'Turn notes into an outline']
    : ['帮我找这个方向最近的论文', '帮我把问题问清楚', '把零散笔记整理成提纲']
  return (
    <div className="dept-side-card dept-assistant-card">
      <div className="dept-assistant-head">
        <span className="dept-assistant-bot" aria-hidden="true">
          <Bot className="h-5 w-5" />
        </span>
        <div>
          <strong>
            <Sparkles className="inline h-3.5 w-3.5" aria-hidden="true" />
            {en ? 'Academic assistant' : '学术助手'}
          </strong>
          <span>{en ? 'Your research partner, always here' : '你的研究伙伴，随时在线'}</span>
        </div>
      </div>
      <div className="dept-assistant-chips">
        {chips.map((chip) => (
          <Link key={chip} to="/toolbox/academic" className="dept-assistant-chip">
            {chip}
          </Link>
        ))}
      </div>
      <Link to="/toolbox/academic" className="dept-assistant-prompt">
        <span>{en ? 'What can I help you explore?' : '有什么可以帮你的吗？'}</span>
        <span className="dept-assistant-send" aria-hidden="true">
          <ArrowRight className="h-4 w-4" />
        </span>
      </Link>
    </div>
  )
}

function DepartmentCards({ en }: { en: boolean }) {
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== 'mouse') return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const card = (event.target as HTMLElement).closest('.home-dept-card') as HTMLElement | null
    if (!card) return
    const rect = card.getBoundingClientRect()
    const x = (event.clientX - rect.left) / rect.width - 0.5
    const y = (event.clientY - rect.top) / rect.height - 0.5
    card.style.setProperty('--dept-rx', `${(y * -5).toFixed(2)}deg`)
    card.style.setProperty('--dept-ry', `${(x * 7).toFixed(2)}deg`)
  }
  function resetTilt(event: PointerEvent<HTMLDivElement>) {
    const card = (event.target as HTMLElement).closest('.home-dept-card') as HTMLElement | null
    card?.style.removeProperty('--dept-rx')
    card?.style.removeProperty('--dept-ry')
  }

  return (
    <div className="home-dept-grid" onPointerMove={onPointerMove} onPointerLeave={resetTilt}>
      {DEPARTMENTS.map((department) => (
        <DepartmentLink
          key={department.no}
          department={department}
          className="home-dept-card"
          style={{ '--dept-accent': department.accent } as CSSProperties}
        >
          <span className="home-dept-card-glow" aria-hidden="true" />
          <span className="home-dept-card-top">
            <span className="home-dept-no">{department.no}</span>
            <span className="home-dept-count">
              {department.count} {en ? 'units' : '个下属机构'}
            </span>
          </span>
          <span className="home-dept-card-main">
            <span className="home-dept-copy">
              <span className="home-dept-en">{department.en}</span>
              <strong className="home-dept-name">{en ? department.en : department.name}</strong>
              <span className="home-dept-tagline">{department.tagline}</span>
              <span className="home-dept-blurb">{department.blurb}</span>
            </span>
            <span className={`home-dept-art${department.no === '04' ? ' home-dept-art--solid' : ''}`}>
              <img
                src={department.art}
                alt=""
                loading="lazy"
                decoding="async"
                draggable={false}
              />
            </span>
          </span>
          <span className="home-dept-units" data-i18n-skip>
            {department.tags.join(' · ')}
          </span>
          <span className="home-dept-foot">
            <span className="home-dept-enter">
              {en ? 'Open the archive' : '进入档案'}
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="home-dept-arrow" aria-hidden="true">
              <ArrowRight className="h-4 w-4" />
            </span>
          </span>
        </DepartmentLink>
      ))}
    </div>
  )
}

function NetworkPanel({ en }: { en: boolean }) {
  return (
    <div className="home-network-panel" role="tabpanel" id="home-dept-panel-network" aria-labelledby="home-dept-tab-network">
      <div className="home-network-head">
        <span className="home-network-kicker">
          <FolderOpen className="h-4 w-4" aria-hidden="true" />
          {en ? 'Institution network' : '机构网络'}
        </span>
        <p>
          {en
            ? 'Six departments, eighteen units — each one is a door into the same field of knowledge.'
            : '六部彼此关联，十八个下属机构共同构成一张关于世界的知识网络。'}
        </p>
      </div>
      <div className="home-network-grid">
        {DEPARTMENTS.map((department) => (
          <DepartmentLink key={department.no} department={department} className="home-network-node">
            <span className="home-network-node-head">
              <span className="home-network-no">{department.no}</span>
              <strong>{en ? department.en : department.name}</strong>
              <span className="home-network-count">{department.count}</span>
            </span>
            <span className="home-network-units">
              {department.tags.map((tag) => (
                <span key={tag}>{tag}</span>
              ))}
            </span>
          </DepartmentLink>
        ))}
      </div>
    </div>
  )
}

function PathsPanel({ en }: { en: boolean }) {
  const paths = [
    {
      no: '01',
      title: en ? 'First time here' : '第一次来到这里',
      body: en
        ? 'Start with the latest works and a short guide to how this place reads, writes and talks.'
        : '先读最近的作品和新手三步指南，找到同路人，再决定从哪里留下第一句话。',
      icon: <Compass className="h-5 w-5" aria-hidden="true" />,
      links: [
        { label: en ? 'Browse works' : '浏览作品', to: '/catalog' as const },
        { label: en ? 'Start guide' : '新手三步', to: '/guide' as const, search: { tab: 'start' } },
      ],
    },
    {
      no: '02',
      title: en ? 'Carrying a question' : '带着问题来',
      body: en
        ? 'Ask the discussion floor, or let the academic assistant search literature and organise your question.'
        : '把问题丢进讨论区，或者让学术助手陪你查文献、把问题问得更清楚。',
      icon: <MessageCircle className="h-5 w-5" aria-hidden="true" />,
      links: [
        { label: en ? 'Open Forum' : '去讨论区', to: '/forum' as const },
        { label: en ? 'Academic assistant' : '问学术助手', to: '/toolbox/academic' as const },
      ],
    },
    {
      no: '03',
      title: en ? 'Ready to write' : '想把思考留下来',
      body: en
        ? 'Turn a finished thought into a work, or leave a short note in the thoughts stream.'
        : '把成形的思考写成作品，或先发一条短想，让一个念头在社区里继续生长。',
      icon: <PenLine className="h-5 w-5" aria-hidden="true" />,
      links: [
        { label: en ? 'Write a work' : '开始创作', to: '/write' as const },
        { label: en ? 'Short thoughts' : '发一条短想', to: '/thoughts' as const },
      ],
    },
  ]

  return (
    <div className="home-paths-panel" role="tabpanel" id="home-dept-panel-paths" aria-labelledby="home-dept-tab-paths">
      {paths.map((path) => (
        <div className="home-path-card" key={path.no}>
          <span className="home-path-no">{path.no}</span>
          <span className="home-path-icon">{path.icon}</span>
          <strong>{path.title}</strong>
          <p>{path.body}</p>
          <span className="home-path-links">
            {path.links.map((link) =>
              'search' in link ? (
                <Link key={link.label} to={link.to} search={link.search as never}>
                  {link.label}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              ) : (
                <Link key={link.label} to={link.to}>
                  {link.label}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              ),
            )}
          </span>
        </div>
      ))}
    </div>
  )
}

function DepartmentsArchive({ topics }: { topics: ExploreTopicCard[] }) {
  const en = useLang() === 'en'
  const [tab, setTab] = useState<DeptTab>('system')
  const totalUnits = DEPARTMENTS.reduce((sum, department) => sum + department.count, 0)

  const tabs: { key: DeptTab; label: string }[] = [
    { key: 'system', label: en ? 'Knowledge system' : '知识体系' },
    { key: 'network', label: en ? 'Institution network' : '机构网络' },
    { key: 'paths', label: en ? 'Explore paths' : '探索路径' },
  ]

  return (
    <section id="home-departments" className="home-departments" aria-labelledby="home-departments-title">
      <div className="home-departments-bg" aria-hidden="true" />
      <div className="home-departments-inner">
        <header className="home-dept-head">
          <div className="home-dept-head-copy">
            <p className="home-section-kicker">RUBBISH · SIX ARCHIVES</p>
            <h2 id="home-departments-title" className="home-dept-title">
              {en ? 'Six Departments' : '六部档案馆'}
            </h2>
            <p className="home-dept-sub">
              {en
                ? 'From intelligence to machine minds, six doors into the same living field of knowledge.'
                : '从情报到机器智能，六个入口通往同一座知识现场。'}
            </p>
          </div>
          <div className="home-dept-head-side">
            <div className="home-dept-tabs" role="tablist" aria-label={en ? 'Department views' : '六部视图'}>
              {tabs.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  id={`home-dept-tab-${item.key}`}
                  aria-selected={tab === item.key}
                  aria-controls={tab === item.key ? `home-dept-panel-${item.key}` : undefined}
                  className={`home-dept-tab${tab === item.key ? ' is-active' : ''}`}
                  onClick={() => setTab(item.key)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <p className="home-dept-head-note">
              {en ? 'Six linked departments, one map of the world.' : '六部之间彼此关联，共同构成一张关于世界的知识网络。'}
            </p>
            <p className="home-dept-tally">
              <span>6</span> {en ? 'departments' : '个部门'}
              <i aria-hidden="true" />
              <span>{totalUnits}</span> {en ? 'units' : '个下属机构'}
            </p>
          </div>
        </header>

        {tab === 'system' && (
          <div
            className="home-dept-layout"
            role="tabpanel"
            id="home-dept-panel-system"
            aria-labelledby="home-dept-tab-system"
          >
            <DepartmentCards en={en} />
            <aside className="home-dept-rail" aria-label={en ? 'Live archive' : '档案馆现场'}>
              <ArchiveCabinet />
              <LiveCard topics={topics} en={en} />
              <AssistantCard en={en} />
            </aside>
          </div>
        )}
        {tab === 'network' && <NetworkPanel en={en} />}
        {tab === 'paths' && <PathsPanel en={en} />}
      </div>
    </section>
  )
}

/** The redesigned homepage: 3D archive hero + six-department archive stage. */
export function HomeImmersive({ works }: { works: ResourceResponse[] }) {
  const stats = useCatalogStats()
  const explore = useExploreOverview()
  return (
    <>
      <HomeImmersiveHero
        works={works}
        total={stats.data?.total}
        members={explore.data?.stats.members}
      />
      <DepartmentsArchive topics={explore.data?.top_topics ?? []} />
    </>
  )
}