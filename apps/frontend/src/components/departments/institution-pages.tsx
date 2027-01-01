import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Building2,
  ChevronRight,
  FlaskConical,
  MessageCircle,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { useDepartmentLibrary, type DepartmentLibrary, type DepartmentTopic, type DepartmentWork } from '@/hooks/api/use-departments'
import { archiveCoverFor } from '@/lib/archive-art'
import {
  DEPARTMENTS,
  SPECIAL_ACADEMY,
  departmentBySlug,
  institutionBySlug,
  isDepartment,
  type DepartmentDef,
  type DepartmentSlug,
  type InstitutionDef,
} from '@/lib/departments'
import { useLang } from '@/lib/i18n'
import { formatAuthors } from '@/lib/utils'
import { formatDay } from '@/sec6/format'

const numberLabel = (value: number) => value.toLocaleString('zh-CN')

const ORBIT_POSITIONS: Record<DepartmentSlug, { x: number; y: number }> = {
  frontier: { x: 27, y: 15 },
  strategy: { x: 73, y: 15 },
  machines: { x: 88, y: 50 },
  paranormal: { x: 73, y: 85 },
  special: { x: 27, y: 85 },
  field: { x: 12, y: 50 },
}

function InstSearch({ value, onChange, placeholder, label }: { value: string; onChange: (value: string) => void; placeholder: string; label: string }) {
  return (
    <label className="inst-search-field">
      <Search size={16} aria-hidden="true" />
      <span className="sr-only">{label}</span>
      <input type="search" value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} />
      {value && <button type="button" onClick={() => onChange('')} aria-label={`${label} · 清除`}>×</button>}
    </label>
  )
}

export function InstitutionBreadcrumb({ current }: { current?: string }) {
  const en = useLang() === 'en'
  return (
    <nav className="inst-crumbs" aria-label={en ? 'Breadcrumb' : '面包屑'} data-i18n-skip>
      <Link to="/">{en ? 'Home' : '首页'}</Link>
      <ChevronRight size={14} aria-hidden="true" />
      {current ? (
        <>
          <Link to="/departments">{en ? 'Institutions' : '下属机构'}</Link>
          <ChevronRight size={14} aria-hidden="true" />
          <span aria-current="page">{current}</span>
        </>
      ) : (
        <span aria-current="page">{en ? 'Institutions' : '下属机构'}</span>
      )}
    </nav>
  )
}

function InstitutionNav({ active, light = false }: { active?: string; light?: boolean }) {
  const en = useLang() === 'en'
  const items: Array<{ slug: string; name: string; no: string }> = [
    ...DEPARTMENTS.map((dept) => ({ slug: dept.slug, name: dept.name, no: dept.no })),
    { slug: SPECIAL_ACADEMY.slug, name: SPECIAL_ACADEMY.name, no: SPECIAL_ACADEMY.no },
  ]
  return (
    <nav className={light ? 'inst-nav inst-nav-light' : 'inst-nav'} aria-label={en ? 'Switch institution' : '切换机构'} data-i18n-skip>
      <Link to="/departments" className={!active ? 'is-active' : undefined} aria-current={!active ? 'page' : undefined}>
        {en ? 'All' : '全部机构'}
      </Link>
      {items.map((item) => (
        <Link
          key={item.slug}
          to="/departments/$slug"
          params={{ slug: item.slug }}
          className={active === item.slug ? 'is-active' : undefined}
          aria-current={active === item.slug ? 'page' : undefined}
        >
          <span className="inst-nav-no" aria-hidden="true">{item.no}</span>
          {en && item.slug === SPECIAL_ACADEMY.slug ? SPECIAL_ACADEMY.en : en ? departmentBySlug(item.slug)?.en ?? item.name : item.name}
        </Link>
      ))}
    </nav>
  )
}

function unitCounts(dept: DepartmentDef, works: DepartmentWork[], topics: DepartmentTopic[]) {
  return dept.units.map((unit) => ({
    unit,
    works: works.filter((work) => work.unit === unit).length,
    topics: topics.filter((topic) => topic.unit === unit).length,
  }))
}

function latestEntry(works: DepartmentWork[], topics: DepartmentTopic[]): string | null {
  const dates = [
    ...works.map((work) => work.created_at),
    ...topics.map((topic) => topic.last_reply_at ?? topic.created_at),
  ].filter((value): value is string => Boolean(value))
  if (dates.length === 0) return null
  return dates.sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null
}

/** Interactive map of the six departments around the directly attached academy core. */
function InstitutionConstellation({ library, en }: { library: DepartmentLibrary; en: boolean }) {
  const [activeSlug, setActiveSlug] = useState<DepartmentSlug>('frontier')
  const active = DEPARTMENTS.find((dept) => dept.slug === activeSlug) ?? DEPARTMENTS[0]
  const bucket = library.byDepartment[active.slug]
  const counts = unitCounts(active, bucket.works, bucket.topics)
  const activeStyle = { '--inst-accent': active.accent } as CSSProperties

  return (
    <div className="inst-orbit-layout" style={activeStyle}>
      <div className="inst-orbit-mobile-nav" role="group" aria-label={en ? 'Choose a department' : '选择部门'}>
        {DEPARTMENTS.map((dept) => (
          <button key={dept.slug} type="button" aria-pressed={activeSlug === dept.slug} style={{ '--inst-accent': dept.accent } as CSSProperties} onClick={() => setActiveSlug(dept.slug)}>
            <span>{dept.no}</span>{en ? dept.en : dept.name}
          </button>
        ))}
      </div>
      <div className="inst-orbit-map">
        <svg className="inst-orbit-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <ellipse cx="50" cy="50" rx="38" ry="35" />
          <ellipse cx="50" cy="50" rx="25" ry="23" className="inst-orbit-ring-inner" />
          {DEPARTMENTS.map((dept) => {
            const pos = ORBIT_POSITIONS[dept.slug]
            return <line key={dept.slug} x1="50" y1="50" x2={pos.x} y2={pos.y} className={activeSlug === dept.slug ? 'is-active' : undefined} style={{ stroke: activeSlug === dept.slug ? dept.accent : undefined }} />
          })}
        </svg>
        <div className="inst-orbit-core" aria-hidden="true">
          <span>SI6</span>
          <strong>{en ? 'Six + One' : '六部一院'}</strong>
          <small>{en ? 'Archive constellation' : '档案星图'}</small>
        </div>
        {DEPARTMENTS.map((dept) => {
          const pos = ORBIT_POSITIONS[dept.slug]
          const deptBucket = library.byDepartment[dept.slug]
          const isActive = activeSlug === dept.slug
          return (
            <Link
              key={dept.slug}
              to="/departments/$slug"
              params={{ slug: dept.slug }}
              className={isActive ? 'inst-orbit-node is-active' : 'inst-orbit-node'}
              style={{ '--inst-accent': dept.accent, left: `${pos.x}%`, top: `${pos.y}%` } as CSSProperties}
              onMouseEnter={() => setActiveSlug(dept.slug)}
              onFocus={() => setActiveSlug(dept.slug)}
              aria-label={en ? `${dept.en}, ${deptBucket.works.length} works and ${deptBucket.topics.length} recent topics` : `${dept.name}，${deptBucket.works.length} 份公开档案，${deptBucket.topics.length} 条近期讨论`}
            >
              <span className="inst-orbit-node-no" aria-hidden="true">{dept.no}</span>
              <span className="inst-orbit-node-copy">
                <strong>{en ? dept.en : dept.name}</strong>
                <small>{numberLabel(deptBucket.works.length)} {en ? 'works' : '份'} · {numberLabel(deptBucket.topics.length)} {en ? 'topics' : '讨论'}</small>
              </span>
            </Link>
          )
        })}
      </div>

      <div className="inst-orbit-panel" style={activeStyle}>
        <div className="inst-orbit-panel-in" key={active.slug}>
          <div className="inst-orbit-panel-top">
            <span className="inst-card-no">{active.no}</span>
            <span className="inst-card-count">{numberLabel(bucket.works.length)} {en ? 'works' : '份档案'}</span>
          </div>
          <p className="inst-orbit-en">{en ? active.name : active.en}</p>
          <h3>{en ? active.en : active.name}</h3>
          <p className="inst-orbit-tagline">{active.tagline}</p>
          <p className="inst-orbit-blurb">{active.blurb}</p>
          <dl className="inst-orbit-stats">
            <div><dt>{en ? 'Units' : '下属机构'}</dt><dd>{active.units.length}</dd></div>
            <div><dt>{en ? 'Works' : '公开档案'}</dt><dd>{numberLabel(bucket.works.length)}</dd></div>
            <div><dt>{en ? 'Topics' : '近期讨论'}</dt><dd>{numberLabel(bucket.topics.length)}</dd></div>
            <div><dt>{en ? 'Latest' : '最近动态'}</dt><dd className="is-date">{latestEntry(bucket.works, bucket.topics) ? formatDay(latestEntry(bucket.works, bucket.topics), en) : '—'}</dd></div>
          </dl>
          <div className="inst-orbit-units">
            {counts.map((item) => (
              <span key={item.unit}>{item.unit}<em>{item.works}</em></span>
            ))}
          </div>
          <div className="inst-orbit-actions">
            <Link to="/departments/$slug" params={{ slug: active.slug }} className="act-solid">
              {en ? `Enter ${active.en}` : `进入${active.name}`} <ArrowRight size={15} aria-hidden="true" />
            </Link>
            <Link to="/departments/$slug" params={{ slug: SPECIAL_ACADEMY.slug }} className="inst-orbit-academy-link">
              <FlaskConical size={15} aria-hidden="true" />{en ? 'Special Academy' : '特别科学院'}
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Directory: six departments plus the directly attached Special Academy. */
export function InstitutionDirectoryPage() {
  const en = useLang() === 'en'
  const query = useDepartmentLibrary()
  const library = query.data
  const [search, setSearch] = useState('')
  const unitTotal = DEPARTMENTS.reduce((sum, dept) => sum + dept.units.length, 0)
  const needle = search.trim().toLowerCase()
  const filteredDepartments = useMemo(() => DEPARTMENTS.filter((dept) => {
    if (!needle) return true
    return [dept.no, dept.name, dept.en, dept.tagline, dept.blurb, dept.mission, ...dept.units].join(' ').toLowerCase().includes(needle)
  }), [needle])

  return (
    <div className="inst-page inst-directory" data-i18n-skip>
      <PageHeader
        title={en ? 'Six Departments and One Academy' : '六部一院'}
        description={en
          ? 'Six research departments and the directly attached Special Academy. Works, discussions and projects come from real public records.'
          : '六个研究部门与直属的特别科学院。作品、讨论与专题全部来自真实的公开档案。'}
        back={<InstitutionBreadcrumb />}
      />

      <section className="inst-overview" aria-label={en ? 'Organisation overview' : '机构概览'}>
        <div className="inst-overview-copy">
          <p className="inst-kicker"><Sparkles size={14} aria-hidden="true" /> SI6 · ORGANISATION</p>
          <h2>{en ? 'An archive in seven houses' : '一座档案馆，七个落点'}</h2>
          <p>
            {en
              ? 'Every public work and forum topic is routed into one of the six departments by its real subject and form. The Special Academy sits outside that routing and records cross-department programmes.'
              : '每一份公开作品与论坛话题按真实学科和文体归入六个部门之一；特别科学院不在六部分派序列内，只承接跨部门专题与长期研究。'}
          </p>
        </div>
        <dl className="inst-overview-stats">
          <div><dt>{en ? 'Departments' : '六部'}</dt><dd>6</dd></div>
          <div><dt>{en ? 'Units' : '下属机构'}</dt><dd>{unitTotal}</dd></div>
          <div><dt>{en ? 'Academy' : '直属研究院'}</dt><dd>1</dd></div>
          <div>
            <dt>{en ? 'Public works' : '公开档案'}</dt>
            <dd>{library ? numberLabel(library.works.length) : '…'}</dd>
          </div>
        </dl>
      </section>

      {query.isError && !library && (
        <div className="inst-load-note" role="alert">
          <p>{en ? 'The department index could not be loaded.' : '机构目录暂时没有加载出来。'}</p>
          <button type="button" onClick={() => void query.refetch()}>
            <RefreshCw size={14} aria-hidden="true" /> {en ? 'Try again' : '重试'}
          </button>
        </div>
      )}

      {library && (
        <section className="inst-map-section" aria-labelledby="inst-map-heading">
          <div className="inst-section-head">
            <h2 id="inst-map-heading">{en ? 'Research constellation' : '研究星图'}</h2>
            <span>{en ? 'Hover or focus a department to inspect its real records; click through to enter.' : '悬停或聚焦部门查看公开档案概况，点击节点直接进入。'}</span>
          </div>
          <InstitutionConstellation library={library} en={en} />
        </section>
      )}

      <section aria-labelledby="inst-dept-heading">
        <div className="inst-section-head">
          <h2 id="inst-dept-heading">{en ? 'Six departments' : '六部'}</h2>
          <span>{needle ? (en ? `${filteredDepartments.length} of 6 departments` : `显示 ${filteredDepartments.length} / 6 个部门`) : (en ? '18 units · public works and recent discussions' : '18 个下属机构 · 真实公开档案与近期讨论')}</span>
        </div>
        <div className="inst-directory-tools">
          <InstSearch value={search} onChange={setSearch} placeholder={en ? 'Search department, direction or unit' : '搜索部门、研究方向或下属机构'} label={en ? 'Search departments' : '搜索部门'} />
          {needle && <button type="button" className="inst-clear-filter" onClick={() => setSearch('')}>{en ? 'Clear search' : '清除搜索'}</button>}
        </div>
        {!library && query.isPending ? (
          <div className="inst-grid" aria-busy="true" aria-label={en ? 'Loading departments' : '正在加载机构'}>
            {DEPARTMENTS.map((dept) => (
              <div key={dept.slug} className="inst-card inst-card-skeleton">
                <span className="inst-sk inst-sk-art" /><span className="inst-sk inst-sk-title" /><span className="inst-sk inst-sk-line" /><span className="inst-sk inst-sk-line short" />
              </div>
            ))}
          </div>
        ) : filteredDepartments.length === 0 ? (
          <div className="inst-filter-empty">
            <p>{en ? `No department or unit matches “${search.trim()}”.` : `没有匹配“${search.trim()}”的部门、方向或下属机构。`}</p>
            <button type="button" onClick={() => setSearch('')}>{en ? 'Clear search' : '清除搜索'}</button>
          </div>
        ) : (
          <div className="inst-grid">
            {filteredDepartments.map((dept, index) => {
              const bucket = library?.byDepartment[dept.slug]
              const counts = bucket ? unitCounts(dept, bucket.works, bucket.topics) : null
              return (
                <Link
                  key={dept.slug}
                  to="/departments/$slug"
                  params={{ slug: dept.slug }}
                  className="inst-card"
                  style={{ '--inst-accent': dept.accent, '--inst-delay': `${index * 45}ms` } as CSSProperties}
                >
                  <span className="inst-card-art" aria-hidden="true">
                    <img src={dept.art} alt="" loading="lazy" decoding="async" width="320" height="320" />
                  </span>
                  <span className="inst-card-top">
                    <span className="inst-card-no">{dept.no}</span>
                    <span className="inst-card-count">{bucket ? `${numberLabel(bucket.works.length)} ${en ? 'works' : '份档案'}` : (en ? 'Counting…' : '正在盘点')}</span>
                  </span>
                  <span className="inst-card-name">{dept.name}</span>
                  <span className="inst-card-en">{dept.en}</span>
                  <span className="inst-card-tagline">{dept.tagline}</span>
                  <span className="inst-card-blurb">{dept.blurb}</span>
                  <span className="inst-card-units">
                    {counts ? counts.slice(0, 3).map((item) => (
                      <span key={item.unit}>{item.unit}<em>{item.works}</em></span>
                    )) : dept.units.slice(0, 3).map((unit) => <span key={unit}>{unit}</span>)}
                    {dept.units.length > 3 && <span className="inst-card-more">+{dept.units.length - 3}</span>}
                  </span>
                  <span className="inst-card-foot">
                    <span>{bucket ? `${numberLabel(bucket.topics.length)} ${en ? 'recent topics' : '条近期讨论'}` : '…'}</span>
                    <span className="inst-card-enter">{en ? 'Enter department' : '进入部门'} <ArrowUpRight size={15} aria-hidden="true" /></span>
                  </span>
                </Link>
              )
            })}
          </div>
        )}
      </section>

      <section className="inst-academy-band" aria-labelledby="inst-academy-heading">
        <div className="inst-academy-mark" aria-hidden="true"><FlaskConical size={26} /></div>
        <div className="inst-academy-copy">
          <p className="inst-kicker"><Building2 size={14} aria-hidden="true" /> {en ? 'DIRECTLY ATTACHED' : '直属研究院'}</p>
          <h2 id="inst-academy-heading">{en ? SPECIAL_ACADEMY.en : SPECIAL_ACADEMY.name}</h2>
          <p>{en ? 'Cross-department special studies and long-term research programmes.' : SPECIAL_ACADEMY.blurb}</p>
          <span className="inst-academy-duties">
            {SPECIAL_ACADEMY.duties.map((duty) => <span key={duty}>{duty}</span>)}
          </span>
        </div>
        <Link to="/departments/$slug" params={{ slug: SPECIAL_ACADEMY.slug }} className="inst-academy-link">
          {en ? 'Open the academy' : '查看特别科学院'} <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </section>
    </div>
  )
}

function WorkCard({ work, index }: { work: DepartmentWork; index: number }) {
  const en = useLang() === 'en'
  const title = work.short_title?.trim() || work.title
  return (
    <li className="inst-work-card" style={{ '--inst-delay': `${Math.min(index, 8) * 40}ms` } as CSSProperties}>
      <Link to="/catalog/$resourceId" params={{ resourceId: String(work.id) }} className="inst-work-link">
        <span className="inst-work-cover">
          <img src={archiveCoverFor(work)} alt="" width="720" height="410" loading={index < 3 ? 'eager' : 'lazy'} decoding="async" />
        </span>
        <span className="inst-work-body">
          <span className="inst-work-topline">
            <span className="inst-work-unit">{work.unit}</span>
            <time dateTime={work.created_at}>{formatDay(work.created_at, en)}</time>
          </span>
          <strong className="inst-work-title">{title}</strong>
          <span className="inst-work-byline">{formatAuthors(work.authors)}</span>
          {work.abstract && <span className="inst-work-excerpt">{work.abstract}</span>}
          <span className="inst-work-foot">
            <span><BookOpen size={14} aria-hidden="true" /> {numberLabel(work.reads ?? 0)} {en ? 'reads' : '阅读'}</span>
            <span className="inst-work-enter">{en ? 'Read' : '阅读'} <ArrowUpRight size={14} aria-hidden="true" /></span>
          </span>
        </span>
      </Link>
    </li>
  )
}

function TopicRow({ topic }: { topic: DepartmentTopic }) {
  const en = useLang() === 'en'
  return (
    <li>
      <Link to="/forum/$topicId" params={{ topicId: String(topic.id) }} className="inst-topic-row">
        <span className="inst-topic-icon"><MessageCircle size={16} aria-hidden="true" /></span>
        <span className="inst-topic-main">
          <strong>{topic.title}</strong>
          <span>
            {topic.unit}
            {topic.author?.display_name || topic.author?.username ? ` · ${topic.author.display_name || topic.author.username}` : ''}
            {` · ${topic.reply_count} ${en ? 'replies' : '回复'}`}
          </span>
        </span>
        <time dateTime={topic.last_reply_at ?? topic.created_at ?? undefined}>{formatDay(topic.last_reply_at ?? topic.created_at, en)}</time>
      </Link>
    </li>
  )
}

type WorkSort = 'newest' | 'reads' | 'title'

function DepartmentDetail({ dept }: { dept: DepartmentDef }) {
  const en = useLang() === 'en'
  const query = useDepartmentLibrary()
  const library = query.data
  const bucket = library?.byDepartment[dept.slug]
  const [unitFilter, setUnitFilter] = useState<string>('all')
  const [workQuery, setWorkQuery] = useState('')
  const [sort, setSort] = useState<WorkSort>('newest')
  const [visible, setVisible] = useState(9)

  useEffect(() => {
    setUnitFilter('all')
    setWorkQuery('')
    setSort('newest')
    setVisible(9)
  }, [dept.slug])

  const works = bucket?.works ?? []
  const topics = bucket?.topics ?? []
  const counts = unitCounts(dept, works, topics)
  const needle = workQuery.trim().toLowerCase()
  const inUnit = unitFilter === 'all' ? works : works.filter((work) => work.unit === unitFilter)
  const filtered = useMemo(() => {
    const matched = needle
      ? inUnit.filter((work) => `${work.title} ${work.short_title ?? ''} ${work.abstract ?? ''} ${work.unit} ${formatAuthors(work.authors)}`.toLowerCase().includes(needle))
      : inUnit
    return [...matched].sort((a, b) => {
      if (sort === 'reads') return (b.reads ?? 0) - (a.reads ?? 0)
      if (sort === 'title') return (a.short_title?.trim() || a.title).localeCompare(b.short_title?.trim() || b.title, en ? 'en' : 'zh-CN')
      return (Date.parse(b.created_at ?? '') || 0) - (Date.parse(a.created_at ?? '') || 0)
    })
  }, [inUnit, needle, sort, en])
  const shown = filtered.slice(0, visible)
  const unitTopics = unitFilter === 'all' ? topics : topics.filter((topic) => topic.unit === unitFilter)
  const visibleTopics = unitTopics.slice(0, 6)
  const latest = latestEntry(works, topics)
  const empty = !query.isPending && works.length === 0 && topics.length === 0 && !query.isError
  const style = { '--inst-accent': dept.accent } as CSSProperties
  const totalUnitWorks = counts.reduce((sum, item) => sum + item.works, 0)
  const distItems = counts
    .filter((item) => item.works > 0)
    .map((item, index) => ({ ...item, op: 0.48 + Math.min(index, 4) * 0.12, pct: Math.round((item.works / totalUnitWorks) * 100) }))
  const hasFilter = Boolean(needle) || unitFilter !== 'all'

  const resetWorkFilters = () => { setUnitFilter('all'); setWorkQuery(''); setSort('newest'); setVisible(9) }

  return (
    <div className="inst-page inst-detail" style={style} data-i18n-skip>
      <PageHeader
        title={dept.name}
        description={`${dept.en} · ${dept.tagline}`}
        back={<InstitutionBreadcrumb current={dept.name} />}
        actions={<Link to="/departments" className="inst-back-link"><ArrowLeft size={15} aria-hidden="true" />{en ? 'All institutions' : '全部机构'}</Link>}
      />

      <InstitutionNav active={dept.slug} />

      <section className="inst-hero" aria-labelledby="inst-hero-title">
        <div className="inst-hero-copy">
          <p className="inst-kicker"><Sparkles size={14} aria-hidden="true" /> {dept.no} · {dept.en}</p>
          <h2 id="inst-hero-title">{dept.name}</h2>
          <p className="inst-hero-tagline">{dept.tagline}</p>
          <p className="inst-hero-blurb">{dept.blurb}</p>
          <p className="inst-hero-mission">{dept.mission}</p>
          <div className="inst-hero-meta">
            <span><strong>{query.isPending && !library ? '…' : numberLabel(works.length)}</strong>{en ? ' public works' : ' 份公开档案'}</span>
            <span><strong>{query.isPending && !library ? '…' : numberLabel(topics.length)}</strong>{en ? ' recent discussions' : ' 条近期讨论'}</span>
            <span><strong>{dept.units.length}</strong>{en ? ' units' : ' 个下属机构'}</span>
            {latest && <span>{en ? 'Latest' : '最近动态'} <strong>{formatDay(latest, en)}</strong></span>}
          </div>
        </div>
        <div className="inst-hero-art" aria-hidden="true">
          <img src={dept.art} alt="" width="360" height="360" decoding="async" />
        </div>
      </section>

      {query.isError && !library && (
        <div className="inst-load-note" role="alert">
          <p>{en ? 'The department archive could not be loaded.' : '部门档案暂时没有加载出来。'}</p>
          <button type="button" onClick={() => void query.refetch()}><RefreshCw size={14} aria-hidden="true" /> {en ? 'Try again' : '重试'}</button>
        </div>
      )}

      {empty ? (
        <section className="inst-empty" aria-labelledby="inst-empty-title">
          <div className="inst-empty-mark" aria-hidden="true"><Building2 size={24} /></div>
          <h2 id="inst-empty-title">{en ? 'This department has no public records yet' : '这个部门还没有公开档案'}</h2>
          <p>{en ? 'Works and discussions will appear here as soon as they are published.' : '作品或讨论公开发布后，会按真实内容自动出现在这里。'}</p>
          <div className="inst-empty-actions">
            <Link to="/write" className="act-solid">{en ? 'Submit a work' : '投稿第一份档案'}</Link>
            <Link to="/forum">{en ? 'Start a discussion' : '去论坛发起讨论'}</Link>
          </div>
        </section>
      ) : (
        <>
          <section aria-labelledby="inst-units-title">
            <div className="inst-section-head">
              <h2 id="inst-units-title">{en ? 'Units and research directions' : '下属机构与方向'}</h2>
              <span>{en ? 'Counts come from real public works and recent topics; click a unit to filter' : '数量来自真实公开作品与近期讨论；点击下属机构可同步筛选档案与讨论'}</span>
            </div>
            {totalUnitWorks > 0 && (
              <div className="inst-dist-wrap">
                <div className="inst-dist-head">
                  <span>{en ? 'Works by unit' : '档案按下属机构分布'}</span>
                  <span>{unitFilter === 'all' ? (en ? 'All units' : '全部下属机构') : unitFilter}</span>
                </div>
                <div
                  className="inst-dist"
                  role="group"
                  aria-label={en
                    ? `Public works by unit: ${distItems.map((item) => `${item.unit} ${item.works}`).join(', ')}`
                    : `各下属机构公开档案分布：${distItems.map((item) => `${item.unit} ${item.works} 份`).join('，')}`}
                >
                  {distItems.map((item) => (
                    <button
                      key={item.unit}
                      type="button"
                      className={unitFilter === item.unit ? 'inst-dist-seg is-active' : 'inst-dist-seg'}
                      style={{ flexGrow: item.works, '--seg-op': item.op } as CSSProperties}
                      aria-pressed={unitFilter === item.unit}
                      aria-label={`${item.unit} · ${numberLabel(item.works)} ${en ? 'works' : '份档案'} · ${item.pct}%`}
                      title={`${item.unit} · ${en ? `${item.works} works` : `${item.works} 份档案`} · ${item.pct}%`}
                      onClick={() => { setUnitFilter(unitFilter === item.unit ? 'all' : item.unit); setVisible(9) }}
                    />
                  ))}
                </div>
                <div className="inst-dist-legend" aria-hidden="true">
                  {distItems.map((item) => (
                    <span key={item.unit} className={unitFilter === item.unit ? 'is-active' : ''}>
                      <i style={{ '--seg-op': item.op } as CSSProperties} />
                      <span className="inst-dist-legend-name">{item.unit}</span>
                      <b>{numberLabel(item.works)}</b>
                      <em>{item.pct}%</em>
                    </span>
                  ))}
                </div>
              </div>
            )}
            <div className="inst-unit-grid">
              {counts.map((item) => (
                <button
                  key={item.unit}
                  type="button"
                  className={unitFilter === item.unit ? 'inst-unit is-active' : 'inst-unit'}
                  aria-pressed={unitFilter === item.unit}
                  onClick={() => { setUnitFilter(unitFilter === item.unit ? 'all' : item.unit); setVisible(9) }}
                >
                  <span className="inst-unit-name">{item.unit}</span>
                  <span className="inst-unit-count">
                    {numberLabel(item.works)} {en ? 'works' : '份档案'}
                    <em>{numberLabel(item.topics)} {en ? 'topics' : '条讨论'}</em>
                  </span>
                </button>
              ))}
            </div>
          </section>

          <section aria-labelledby="inst-works-title">
            <div className="inst-section-head">
              <h2 id="inst-works-title">{en ? 'Public works' : '公开档案'}</h2>
              <span>
                {query.isPending && !library
                  ? (en ? 'Loading…' : '正在盘点…')
                  : hasFilter
                    ? (en ? `${numberLabel(filtered.length)} of ${numberLabel(works.length)} works${unitFilter !== 'all' ? ` · ${unitFilter}` : ''}` : `筛出 ${numberLabel(filtered.length)} / 共 ${numberLabel(works.length)} 份${unitFilter !== 'all' ? ` · ${unitFilter}` : ''}`)
                    : (en ? `${numberLabel(filtered.length)} works` : `共 ${numberLabel(filtered.length)} 份`)}
              </span>
            </div>
            {works.length > 0 && !(query.isPending && !library) && (
              <div className="inst-work-tools">
                <InstSearch
                  value={workQuery}
                  onChange={(value) => { setWorkQuery(value); setVisible(9) }}
                  placeholder={en ? 'Search title, abstract or author' : '搜索标题、摘要或作者'}
                  label={en ? 'Search works' : '搜索档案'}
                />
                <label className="inst-sort-select">
                  <span className="sr-only">{en ? 'Sort works' : '档案排序'}</span>
                  <select value={sort} onChange={(event) => { setSort(event.target.value as WorkSort); setVisible(9) }} aria-label={en ? 'Sort works' : '档案排序'}>
                    <option value="newest">{en ? 'Newest first' : '最新发布'}</option>
                    <option value="reads">{en ? 'Most read' : '阅读最多'}</option>
                    <option value="title">{en ? 'Title A–Z' : '按标题排序'}</option>
                  </select>
                </label>
                {(needle || unitFilter !== 'all') && (
                  <button type="button" className="inst-clear-filter" onClick={resetWorkFilters}>{en ? 'Clear filters' : '清除筛选'}</button>
                )}
              </div>
            )}
            {query.isPending && !library ? (
              <div className="inst-work-grid" aria-busy="true" aria-label={en ? 'Loading works' : '正在加载作品'}>
                {Array.from({ length: 3 }).map((_, index) => (
                  <div key={index} className="inst-work-card inst-card-skeleton">
                    <span className="inst-sk inst-sk-cover" /><span className="inst-sk inst-sk-title" /><span className="inst-sk inst-sk-line" />
                  </div>
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <div className="inst-filter-empty">
                <p>{needle
                  ? (en ? `No public works match “${workQuery.trim()}”.` : `没有匹配“${workQuery.trim()}”的公开档案。`)
                  : (en ? `No public works under ${unitFilter} yet.` : `${unitFilter}名下暂时还没有公开档案。`)}</p>
                <button type="button" onClick={resetWorkFilters}>{hasFilter ? (en ? 'Clear filters' : '清除筛选') : (en ? 'Show all works' : '查看全部档案')}</button>
              </div>
            ) : (
              <>
                <ul className="inst-work-grid">
                  {shown.map((work, index) => <WorkCard key={work.id} work={work} index={index} />)}
                </ul>
                {filtered.length > visible && (
                  <div className="inst-more-row">
                    <button type="button" onClick={() => setVisible((count) => count + 9)}>
                      {en ? `Show more (${filtered.length - visible} left)` : `显示更多（还有 ${filtered.length - visible} 份）`}
                    </button>
                  </div>
                )}
              </>
            )}
          </section>

          {topics.length > 0 && (
            <section aria-labelledby="inst-topics-title">
              <div className="inst-section-head">
                <h2 id="inst-topics-title">{en ? 'Recent discussions' : '近期讨论'}</h2>
                <div className="inst-section-meta">
                  <span>{unitFilter === 'all' ? (en ? 'Latest 6' : '最近 6 条') : (en ? `${unitFilter} · ${unitTopics.length} topics` : `${unitFilter} · ${unitTopics.length} 条`)}</span>
                  <Link to="/forum" className="inst-section-link">{en ? 'All discussions' : '全部讨论'} <ArrowRight size={14} aria-hidden="true" /></Link>
                </div>
              </div>
              {visibleTopics.length > 0 ? (
                <ul className="inst-topic-list">
                  {visibleTopics.map((topic) => <TopicRow key={topic.id} topic={topic} />)}
                </ul>
              ) : (
                <div className="inst-filter-empty">
                  <p>{en ? `No recent discussions under ${unitFilter}.` : `${unitFilter}下暂无近期讨论。`}</p>
                  <button type="button" onClick={() => setUnitFilter('all')}>{en ? 'Show all discussions' : '查看全部讨论'}</button>
                </div>
              )}
            </section>
          )}
          {topics.length === 0 && library?.topicsFailed && (
            <p className="inst-load-note" role="status">
              {en ? 'Recent discussions could not be loaded; works above are unaffected.' : '近期讨论暂时没有加载出来，上方档案不受影响。'}
            </p>
          )}
        </>
      )}

      <footer className="inst-footer-nav">
        <InstitutionNav active={dept.slug} light />
      </footer>
    </div>
  )
}

function AcademyDetail() {
  const en = useLang() === 'en'
  const query = useDepartmentLibrary()
  const library = query.data
  const style = { '--inst-accent': '#476B7A' } as CSSProperties
  const recentWorks = useMemo(() => {
    if (!library) return []
    return Object.values(library.byDepartment)
      .flatMap((bucket) => bucket.works)
      .sort((a, b) => (Date.parse(b.created_at ?? '') || 0) - (Date.parse(a.created_at ?? '') || 0))
      .slice(0, 6)
  }, [library])
  return (
    <div className="inst-page inst-detail inst-academy" style={style} data-i18n-skip>
      <PageHeader
        title={en ? SPECIAL_ACADEMY.en : SPECIAL_ACADEMY.name}
        description={`${en ? SPECIAL_ACADEMY.name : SPECIAL_ACADEMY.en} · ${SPECIAL_ACADEMY.tagline}`}
        back={<InstitutionBreadcrumb current={en ? SPECIAL_ACADEMY.en : SPECIAL_ACADEMY.name} />}
        actions={<Link to="/departments" className="inst-back-link"><ArrowLeft size={15} aria-hidden="true" />{en ? 'All institutions' : '全部机构'}</Link>}
      />

      <InstitutionNav active={SPECIAL_ACADEMY.slug} />

      <section className="inst-academy-hero" aria-labelledby="inst-academy-title">
        <div className="inst-academy-hero-mark" aria-hidden="true"><FlaskConical size={34} /></div>
        <div>
          <p className="inst-kicker"><Sparkles size={14} aria-hidden="true" /> {en ? 'SPECIAL ACADEMY · DIRECTLY ATTACHED' : '直属研究院 · 不属六部序列'}</p>
          <h2 id="inst-academy-title">{en ? SPECIAL_ACADEMY.en : SPECIAL_ACADEMY.name}</h2>
          <p className="inst-hero-tagline">{SPECIAL_ACADEMY.tagline}</p>
          <p className="inst-hero-mission">{en
            ? 'The Special Academy sits outside the six departments and convenes cross-department research programmes, long-term projects and joint studies. Only real public projects are recorded here; no staff rosters or outcomes are invented.'
            : SPECIAL_ACADEMY.mission}</p>
        </div>
      </section>

      <section aria-labelledby="inst-academy-duties">
        <div className="inst-section-head">
          <h2 id="inst-academy-duties">{en ? 'Responsibilities' : '职责'}</h2>
          <span>{en ? 'Established remit' : '成立与职责说明'}</span>
        </div>
        <ul className="inst-duty-list">
          {SPECIAL_ACADEMY.duties.map((duty, index) => (
            <li key={duty}>
              <span aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
              <strong>{en ? (index === 0 ? 'Cross-department special studies' : index === 1 ? 'Long-term research programmes' : 'Joint studies and public outcomes') : duty}</strong>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="inst-academy-projects">
        <div className="inst-section-head">
          <h2 id="inst-academy-projects">{en ? 'Public programmes' : '公开研究项目'}</h2>
          <span>{en ? 'Only real records appear here' : '只展示真实公开记录'}</span>
        </div>
        <div className="inst-empty inst-empty-inline">
          <div className="inst-empty-mark" aria-hidden="true"><BookOpen size={22} /></div>
          <h3>{en ? 'No public academy programmes yet' : '暂无公开的科学院项目'}</h3>
          <p>{en ? 'The academy has been established, but no cross-department programme has been published yet.' : '特别科学院已成立，目前还没有公开发布的跨部门专题或长期研究记录。'}</p>
        </div>
      </section>

      {recentWorks.length > 0 && (
        <section aria-labelledby="inst-academy-recent">
          <div className="inst-section-head">
            <h2 id="inst-academy-recent">{en ? 'Recent public works across the six departments' : '六部近期公开档案'}</h2>
            <span>{en ? 'From the six departments, not academy programmes' : '来自六部公开档案，不代表特别科学院立项'}</span>
          </div>
          <ul className="inst-work-grid">
            {recentWorks.map((work, index) => <WorkCard key={work.id} work={work} index={index} />)}
          </ul>
          <div className="inst-more-row">
            <Link to="/departments" className="inst-section-link">{en ? 'Browse all six departments' : '浏览六部全部档案'} <ArrowRight size={14} aria-hidden="true" /></Link>
          </div>
        </section>
      )}

      <section aria-labelledby="inst-academy-departments">
        <div className="inst-section-head">
          <h2 id="inst-academy-departments">{en ? 'Enter the six departments' : '从六部进入'}</h2>
          <span>{en ? 'Public works and discussions live in the six departments' : '公开作品与讨论仍归口六部'}</span>
        </div>
        <div className="inst-mini-grid">
          {DEPARTMENTS.map((dept) => {
            const bucket = library?.byDepartment[dept.slug]
            return (
              <Link key={dept.slug} to="/departments/$slug" params={{ slug: dept.slug }} className="inst-mini-card">
                <span className="inst-mini-no">{dept.no}</span>
                <strong>{dept.name}</strong>
                <small>{bucket ? `${numberLabel(bucket.works.length)} ${en ? 'works' : '份档案'}` : '…'}</small>
              </Link>
            )
          })}
        </div>
      </section>
    </div>
  )
}

/** Department or academy detail page. Unknown slugs are rejected by the route before this renders. */
export function InstitutionDetailPage({ slug }: { slug: string }) {
  const def: InstitutionDef | undefined = institutionBySlug(slug)
  if (!def) return null
  return isDepartment(def) ? <DepartmentDetail dept={def} /> : <AcademyDetail />
}
