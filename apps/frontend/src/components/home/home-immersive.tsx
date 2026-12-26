import { type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight, ArrowUpRight, ChevronDown, Sparkles } from 'lucide-react'

import { ArticleCover } from '@/components/common/article-cover'
import { useCatalogStats } from '@/hooks/api/use-modules'
import { useLang } from '@/lib/i18n'
import type { ResourceResponse } from '@/lib/types'

type DeptSearch = {
  track?: 'paper' | 'essay'
  kind?: 'serious' | 'absurd'
  sort?: 'latest'
}

type Department = {
  no: string
  name: string
  en: string
  count: number
  span: number
  blurb: string
  tags: string[]
  href: '/catalog' | '/forum' | '/toolbox/academic'
  search?: DeptSearch
  feature?: boolean
}

const DEPARTMENTS: Department[] = [
  {
    no: '01',
    name: '前沿情报部',
    en: 'Frontier Intelligence',
    count: 2,
    span: 8,
    blurb: '未知事物与地外探索，追踪学科边缘的最新动静。',
    tags: ['未知事物研究中心', '地外事务研究部'],
    href: '/catalog',
    search: { track: 'paper', kind: 'serious', sort: 'latest' },
  },
  {
    no: '02',
    name: '战略研判部',
    en: 'Strategic Analysis',
    count: 3,
    span: 8,
    blurb: '未来事务、科学边界与认知偏差，把争论摆上圆桌。',
    tags: ['未来事务办公室', '科学边界委员会', '认知偏差监察室'],
    href: '/forum',
  },
  {
    no: '03',
    name: '外勤管理部',
    en: 'Field Operations',
    count: 2,
    span: 8,
    blurb: '人类行为观察与未解问题登记，把问题留在现场。',
    tags: ['人类行为观察站', '未解决问题登记处'],
    href: '/forum',
  },
  {
    no: '04',
    name: '超自然分部',
    en: 'Paranormal Division',
    count: 6,
    span: 10,
    blurb: '异常研究、反常识实验与荒诞创作，让不可能先发生一遍。',
    tags: ['异常现象调查局', '非常规科学研究所', '无用知识管理局', '反常识实验室', '平行假设研究室', '荒诞事务办公室'],
    href: '/catalog',
    search: { track: 'paper', kind: 'absurd' },
    feature: true,
  },
  {
    no: '05',
    name: '特别调查部',
    en: 'Special Investigations',
    count: 4,
    span: 7,
    blurb: '学术档案、失效理论与失败项目复盘，替旧问题留档。',
    tags: ['学术档案管理局', '第零号档案室', '失效理论回收站', '失败项目管理处'],
    href: '/catalog',
    search: { sort: 'latest' },
  },
  {
    no: '06',
    name: '机器智能部',
    en: 'Machine Intelligence',
    count: 1,
    span: 7,
    blurb: '非人类智能研究与学术助手，把工具带进档案馆。',
    tags: ['非人类智能研究所'],
    href: '/toolbox/academic',
  },
]

const STARS = Array.from({ length: 26 }, (_, index) => ({
  left: `${(index * 37 + 11) % 96}%`,
  top: `${(index * 53 + 7) % 92}%`,
  size: index % 5 === 0 ? 2.5 : index % 3 === 0 ? 2 : 1.5,
  delay: `${(index % 7) * -1.7}s`,
}))

const PLAQUE_POSITIONS = ['plaque-0', 'plaque-1', 'plaque-2', 'plaque-3', 'plaque-4', 'plaque-5']

function DepartmentLink({
  department,
  className,
  children,
  tabIndex,
}: {
  department: Department
  className?: string
  children: ReactNode
  tabIndex?: number
}) {
  if (department.href === '/forum') {
    return (
      <Link to="/forum" className={className} tabIndex={tabIndex}>
        {children}
      </Link>
    )
  }
  if (department.href === '/toolbox/academic') {
    return (
      <Link to="/toolbox/academic" className={className} tabIndex={tabIndex}>
        {children}
      </Link>
    )
  }
  return (
    <Link to="/catalog" search={department.search} className={className} tabIndex={tabIndex}>
      {children}
    </Link>
  )
}

function ArchiveCover({
  work,
  clone = false,
  priority = false,
}: {
  work: ResourceResponse
  clone?: boolean
  priority?: boolean
}) {
  const title = work.short_title?.trim() || work.title
  return (
    <Link
      to="/catalog/$resourceId"
      params={{ resourceId: String(work.id) }}
      className="home-archive-card"
      aria-hidden={clone ? true : undefined}
      tabIndex={clone ? -1 : undefined}
      title={title}
    >
      <ArticleCover
        resource={work}
        showDiscipline={false}
        overlay
        priority={priority}
        sizes="(max-width: 640px) 220px, 280px"
        className="home-archive-cover"
        aspect="aspect-[16/10]"
      />
      <span className="home-archive-meta" data-i18n-skip>
        <span className="home-archive-cat">{work.discipline || '研究档案'}</span>
        <span className="home-archive-title" data-i18n-skip>{title}</span>
      </span>
    </Link>
  )
}

function HomeImmersiveHero({ works }: { works: ResourceResponse[] }) {
  const en = useLang() === 'en'
  const stats = useCatalogStats()
  const total = stats.data?.total
  const reads = stats.data?.reads_total

  const uniqueWorks = works.slice(0, 8)
  let half: ResourceResponse[] = []
  if (uniqueWorks.length > 0) {
    const target = Math.max(4, uniqueWorks.length)
    half = Array.from({ length: target }, (_, index) => uniqueWorks[index % uniqueWorks.length])
  }
  const slides = half.length ? [...half, ...half] : []

  function onPointerMove(event: PointerEvent<HTMLElement>) {
    if (event.pointerType !== 'mouse') return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const rect = event.currentTarget.getBoundingClientRect()
    const x = (event.clientX - rect.left) / rect.width - 0.5
    const y = (event.clientY - rect.top) / rect.height - 0.5
    event.currentTarget.style.setProperty('--hero-x', x.toFixed(3))
    event.currentTarget.style.setProperty('--hero-y', y.toFixed(3))
  }
  function onPointerLeave(event: PointerEvent<HTMLElement>) {
    event.currentTarget.style.removeProperty('--hero-x')
    event.currentTarget.style.removeProperty('--hero-y')
  }

  return (
    <section
      className="home-immersive-hero"
      aria-labelledby="home-hero-title"
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
    >
      <div className="home-hero-bg" aria-hidden="true">
        {STARS.map((star, index) => (
          <span
            key={index}
            className="home-hero-star"
            style={{
              left: star.left,
              top: star.top,
              width: star.size,
              height: star.size,
              animationDelay: star.delay,
            } as CSSProperties}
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
                在荒诞处，
                <br />
                见同路人
              </>
            )}
          </h1>
          <p className="home-hero-sub">
            {en
              ? 'Questions, works and discussions, gathered in a living archive.'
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
              <dt>{en ? 'Works' : '篇作品'}</dt>
              <dd>{total == null ? '…' : total.toLocaleString('zh-CN')}</dd>
            </div>
            <div>
              <dt>{en ? 'Reads' : '次阅读'}</dt>
              <dd>{reads == null ? '…' : reads.toLocaleString('zh-CN')}</dd>
            </div>
            <div>
              <dt>{en ? 'Departments' : '个研究部门'}</dt>
              <dd>6</dd>
            </div>
          </dl>
        </div>

        <div className="home-hero-scene">
          <div className="archive-stage">
            <div className="archive-aura" aria-hidden="true" />
            <svg className="archive-rings" viewBox="0 0 600 600" aria-hidden="true">
              <defs>
                <linearGradient id="archive-ring-gold" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#e4c98c" stopOpacity="0.85" />
                  <stop offset="55%" stopColor="#a8874e" stopOpacity="0.32" />
                  <stop offset="100%" stopColor="#8fe0b7" stopOpacity="0.42" />
                </linearGradient>
                <linearGradient id="archive-ring-mint" x1="1" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#b9f0d4" stopOpacity="0.5" />
                  <stop offset="100%" stopColor="#4a9c77" stopOpacity="0.08" />
                </linearGradient>
              </defs>
              <g className="archive-ring-group">
                <ellipse cx="300" cy="300" rx="262" ry="108" fill="none" stroke="url(#archive-ring-gold)" strokeWidth="1.6" />
                <ellipse cx="300" cy="300" rx="244" ry="86" transform="rotate(57 300 300)" fill="none" stroke="url(#archive-ring-mint)" strokeWidth="1.2" strokeDasharray="2 9" />
                <ellipse cx="300" cy="300" rx="222" ry="78" transform="rotate(-47 300 300)" fill="none" stroke="url(#archive-ring-gold)" strokeWidth="1.3" />
                <circle cx="534" cy="250" r="4" fill="#e6cc90" opacity="0.9" />
                <circle cx="112" cy="376" r="3" fill="#a5e4c1" opacity="0.8" />
                <circle cx="404" cy="108" r="2.5" fill="#e6cc90" opacity="0.8" />
              </g>
            </svg>

            <div className="archive-core" aria-hidden="true">
              <span className="archive-shard archive-shard--one" />
              <span className="archive-shard archive-shard--two" />
              <span className="archive-shard archive-shard--three" />
              <div className="archive-cube">
                <span className="archive-face archive-face--front" />
                <span className="archive-face archive-face--back" />
                <span className="archive-face archive-face--right" />
                <span className="archive-face archive-face--left" />
                <span className="archive-face archive-face--top" />
                <span className="archive-face archive-face--bottom" />
                <span className="archive-cube-core" />
              </div>
              <div className="archive-cube archive-cube--inner">
                <span className="archive-face archive-face--front" />
                <span className="archive-face archive-face--back" />
                <span className="archive-face archive-face--right" />
                <span className="archive-face archive-face--left" />
                <span className="archive-face archive-face--top" />
                <span className="archive-face archive-face--bottom" />
              </div>
            </div>

            {DEPARTMENTS.map((department, index) => (
              <DepartmentLink
                key={department.no}
                department={department}
                className={`home-plaque ${PLAQUE_POSITIONS[index]}`}
              >
                <span className="home-plaque-dot" aria-hidden="true" />
                {en ? department.en : department.name}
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

      <div className="home-archive-marquee" aria-label={en ? 'Latest archive works' : '今日档案'}>
        {slides.length > 0 ? (
          <div className="home-archive-track">
            {slides.map((work, index) => (
              <ArchiveCover
                key={`${work.id}-${index < half.length ? 'a' : 'b'}-${index}`}
                work={work}
                clone={index >= half.length}
                priority={index < 2 && index < half.length}
              />
            ))}
          </div>
        ) : (
          <div className="home-archive-track home-archive-track--placeholder" aria-hidden="true">
            {['前沿情报', '超自然档案', '战略研判', '特别调查', '机器智能', '今日档案'].map((label) => (
              <div key={label} className="home-archive-placeholder">
                <span>{label}</span>
                <small>RUBBISH ARCHIVE</small>
              </div>
            ))}
          </div>
        )}
        <div className="home-archive-marquee-fade" aria-hidden="true" />
      </div>

      <a href="#home-departments" className="home-scroll-hint">
        {en ? 'Scroll down to the archive' : '向下滚动，进入档案馆'}
        <ChevronDown className="h-4 w-4" aria-hidden="true" />
      </a>
    </section>
  )
}

function DepartmentsArchive() {
  const en = useLang() === 'en'
  const totalUnits = DEPARTMENTS.reduce((sum, department) => sum + department.count, 0)

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== 'mouse') return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const card = (event.target as HTMLElement).closest('.home-dept-card') as HTMLElement | null
    if (!card) return
    const rect = card.getBoundingClientRect()
    const x = (event.clientX - rect.left) / rect.width - 0.5
    const y = (event.clientY - rect.top) / rect.height - 0.5
    card.style.setProperty('--dept-rx', `${(y * -7).toFixed(2)}deg`)
    card.style.setProperty('--dept-ry', `${(x * 9).toFixed(2)}deg`)
  }
  function onPointerLeave(event: PointerEvent<HTMLDivElement>) {
    const card = (event.target as HTMLElement).closest('.home-dept-card') as HTMLElement | null
    card?.style.removeProperty('--dept-rx')
    card?.style.removeProperty('--dept-ry')
  }

  return (
    <section id="home-departments" className="home-departments" aria-labelledby="home-departments-title">
      <div className="home-departments-decor" aria-hidden="true" />
      <div className="home-departments-inner">
        <header className="home-dept-head">
          <div>
            <p className="home-section-kicker">RUBBISH ARCHIVE · SIX DEPARTMENTS</p>
            <h2 id="home-departments-title" className="home-dept-title">
              {en ? 'Six Departments' : '六部档案馆'}
            </h2>
            <p className="home-dept-sub">
              {en
                ? 'From intelligence to machine minds, six doors into the same living field of knowledge.'
                : '从情报到机器智能，六个入口通往同一座知识现场。'}
            </p>
          </div>
          <p className="home-dept-tally">
            <span>6</span> {en ? 'departments' : '个部门'}
            <i aria-hidden="true" />
            <span>{totalUnits}</span> {en ? 'units' : '个下属机构'}
          </p>
        </header>

        <div
          className="home-dept-grid"
          onPointerMove={onPointerMove}
          onPointerLeave={onPointerLeave}
        >
          {DEPARTMENTS.map((department) => (
            <div
              key={department.no}
              className="home-dept-cell"
              data-feature={department.feature ? 'true' : undefined}
              style={{ '--span': department.span } as CSSProperties}
            >
              <DepartmentLink
                department={department}
                className="home-dept-card"
              >
                <span className="home-dept-card-top">
                  <span className="home-dept-no">{department.no}</span>
                  <span className="home-dept-count">
                    {department.count} {en ? 'units' : '个下属机构'}
                  </span>
                </span>
                <span className="home-dept-en">{department.en}</span>
                <strong className="home-dept-name">{en ? department.en : department.name}</strong>
                <span className="home-dept-blurb">{department.blurb}</span>
                <span className="home-dept-tags">
                  {department.tags.map((tag) => (
                    <span key={tag}>{tag}</span>
                  ))}
                </span>
                <span className="home-dept-enter">
                  {en ? 'Open the archive' : '进入档案'}
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </span>
              </DepartmentLink>
            </div>
          ))}
        </div>

        <div className="home-dept-foot">
          <Link to="/forum" className="home-dept-foot-card">
            <span className="home-dept-foot-kicker">
              <span className="home-dept-foot-dot" aria-hidden="true" />
              {en ? 'Happening now' : '正在发生'}
            </span>
            <strong>{en ? 'See what everyone is discussing today' : '去讨论区，看看今天大家在聊什么'}</strong>
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Link to="/toolbox/academic" className="home-dept-foot-card">
            <span className="home-dept-foot-kicker">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {en ? 'Academic assistant' : '学术助手'}
            </span>
            <strong>{en ? 'Bring a question and keep digging with the research desk' : '把问题交给研究台，继续往下挖'}</strong>
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  )
}

/** The new homepage stage: immersive 3D archive hero + six-department archive. */
export function HomeImmersive({ works }: { works: ResourceResponse[] }) {
  return (
    <>
      <HomeImmersiveHero works={works} />
      <DepartmentsArchive />
    </>
  )
}
