import { useEffect, useState, type CSSProperties } from 'react'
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
  Sparkles,
} from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { useDepartmentLibrary, type DepartmentTopic, type DepartmentWork } from '@/hooks/api/use-departments'
import { archiveCoverFor } from '@/lib/archive-art'
import {
  DEPARTMENTS,
  SPECIAL_ACADEMY,
  departmentBySlug,
  institutionBySlug,
  isDepartment,
  type DepartmentDef,
  type InstitutionDef,
} from '@/lib/departments'
import { useLang } from '@/lib/i18n'
import { formatAuthors } from '@/lib/utils'
import { formatDay } from '@/sec6/format'

const numberLabel = (value: number) => value.toLocaleString('zh-CN')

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

/** Directory: six departments plus the directly attached Special Academy. */
export function InstitutionDirectoryPage() {
  const en = useLang() === 'en'
  const query = useDepartmentLibrary()
  const library = query.data
  const unitTotal = DEPARTMENTS.reduce((sum, dept) => sum + dept.units.length, 0)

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

      <section aria-labelledby="inst-dept-heading">
        <div className="inst-section-head">
          <h2 id="inst-dept-heading">{en ? 'Six departments' : '六部'}</h2>
          <span>{en ? '18 units · public works and recent discussions' : '18 个下属机构 · 真实公开档案与近期讨论'}</span>
        </div>
        {!library && query.isPending ? (
          <div className="inst-grid" aria-busy="true" aria-label={en ? 'Loading departments' : '正在加载机构'}>
            {DEPARTMENTS.map((dept) => (
              <div key={dept.slug} className="inst-card inst-card-skeleton">
                <span className="inst-sk inst-sk-art" /><span className="inst-sk inst-sk-title" /><span className="inst-sk inst-sk-line" /><span className="inst-sk inst-sk-line short" />
              </div>
            ))}
          </div>
        ) : (
          <div className="inst-grid">
            {DEPARTMENTS.map((dept, index) => {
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
                    <span className="inst-card-count">{bucket ? `${numberLabel(bucket.works.length)} 份档案` : '正在盘点'}</span>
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
                    <span>{bucket ? `${numberLabel(bucket.topics.length)} 条近期讨论` : '…'}</span>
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

function DepartmentDetail({ dept }: { dept: DepartmentDef }) {
  const en = useLang() === 'en'
  const query = useDepartmentLibrary()
  const library = query.data
  const bucket = library?.byDepartment[dept.slug]
  const [unitFilter, setUnitFilter] = useState<string>('all')
  const [visible, setVisible] = useState(9)

  useEffect(() => {
    setUnitFilter('all')
    setVisible(9)
  }, [dept.slug])

  const works = bucket?.works ?? []
  const topics = bucket?.topics ?? []
  const counts = unitCounts(dept, works, topics)
  const filtered = unitFilter === 'all' ? works : works.filter((work) => work.unit === unitFilter)
  const shown = filtered.slice(0, visible)
  const latest = latestEntry(works, topics)
  const empty = !query.isPending && works.length === 0 && topics.length === 0 && !query.isError
  const style = { '--inst-accent': dept.accent } as CSSProperties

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
              <span>{en ? 'Counts come from real public works and recent topics' : '数量来自真实公开作品与近期讨论'}</span>
            </div>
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
                  : unitFilter === 'all'
                    ? (en ? `${numberLabel(filtered.length)} works` : `共 ${numberLabel(filtered.length)} 份`)
                    : (en ? `${numberLabel(filtered.length)} works in ${unitFilter}` : `${unitFilter} · ${numberLabel(filtered.length)} 份`)}
              </span>
            </div>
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
                <p>{en ? `No public works under ${unitFilter} yet.` : `${unitFilter}名下暂时还没有公开档案。`}</p>
                <button type="button" onClick={() => setUnitFilter('all')}>{en ? 'Show all works' : '查看全部档案'}</button>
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
                <Link to="/forum" className="inst-section-link">{en ? 'All discussions' : '全部讨论'} <ArrowRight size={14} aria-hidden="true" /></Link>
              </div>
              <ul className="inst-topic-list">
                {topics.slice(0, 6).map((topic) => <TopicRow key={topic.id} topic={topic} />)}
              </ul>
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

