import type { CSSProperties } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  MessageCircle,
  RefreshCw,
  Sparkles,
} from 'lucide-react'
import { ArticleCover } from '@/components/common/article-cover'
import { useDepartmentLibrary, type DepartmentLibrary, type DepartmentTopic, type DepartmentWork } from '@/hooks/api/use-departments'
import { DEPARTMENTS, type DepartmentDef, type DepartmentSlug } from '@/lib/departments'
import { formatAuthors, cn } from '@/lib/utils'
import { translateText, useLang } from '@/lib/i18n'

function deptStyle(dept: DepartmentDef) {
  return { '--dept-accent': dept.accent } as CSSProperties
}

function dateLabel(value?: string | null): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`
}

/** 六部档案馆总览卡：每张卡都带着部门图景、下属机构、真实馆藏数量与最新条目。 */
export function DepartmentDirectory({
  variant = 'overview',
  library: incoming,
}: {
  variant?: 'overview' | 'catalog'
  library?: DepartmentLibrary
}) {
  const query = useDepartmentLibrary()
  const library = incoming ?? query.data
  const mini = variant === 'catalog'

  return (
    <section className={cn('dept-directory', `dept-directory-${variant}`)} aria-label="六部档案馆">
      <div className="dept-directory-head">
        <div>
          <p className="dept-kicker"><Sparkles size={14} aria-hidden /> SIX ARCHIVES · 新分类体系</p>
          <h2>{mini ? '按六部档案馆阅览' : '六部档案馆 · 十八个下属机构'}</h2>
          <p className="dept-directory-note">
            作品与讨论不再按旧学科、旧赛道分栏，而是分散收进六个部门；每个部门下设研究机构，按新的档案序列继续生长。
          </p>
        </div>
        {!mini && (
          <div className="dept-directory-total">
            <strong>{library ? library.works.length : '…'}</strong>
            <span>份公开档案</span>
            <strong>{library ? library.topics.length : '…'}</strong>
            <span>条近期讨论</span>
          </div>
        )}
      </div>
      <div className="dept-directory-grid">
        {DEPARTMENTS.map((dept, index) => {
          const bucket = library?.byDepartment[dept.slug]
          const pickCount = mini ? 2 : 3
          const seenUnits = new Set<string>()
          const diverse = bucket?.works ?? []
          const topWorks = [
            ...diverse.filter((work) => {
              if (seenUnits.has(work.unit)) return false
              seenUnits.add(work.unit)
              return true
            }),
            ...diverse.filter((work) => !seenUnits.has(work.unit)),
          ].slice(0, pickCount)
          return (
            <Link
              key={dept.slug}
              to="/departments/$slug"
              params={{ slug: dept.slug }}
              className={cn('dept-card', mini && 'dept-card-mini')}
              style={{ ...deptStyle(dept), '--dept-delay': `${index * 55}ms` } as CSSProperties}
            >
              <span className="dept-card-glow" aria-hidden />
              <span className="dept-card-art" aria-hidden>
                <img src={dept.art} alt="" loading="lazy" decoding="async" width="320" height="320" />
              </span>
              <span className="dept-card-top">
                <span className="dept-card-no">{dept.no}</span>
                <span className="dept-card-units-count">{dept.units.length} 个下属机构</span>
              </span>
              <span className="dept-card-name">{dept.name}</span>
              <span className="dept-card-en">{dept.en}</span>
              <span className="dept-card-tagline">{dept.tagline}</span>
              <span className="dept-card-blurb">{dept.blurb}</span>
              <span className="dept-card-units">
                {dept.units.slice(0, mini ? 3 : 4).map((unit) => <span key={unit}>{unit}</span>)}
                {dept.units.length > (mini ? 3 : 4) && <span>+{dept.units.length - (mini ? 3 : 4)}</span>}
              </span>
              {!mini && (
                <span className="dept-card-recent">
                  {topWorks.length > 0 ? (
                    topWorks.map((work) => (
                      <span key={work.id} className="dept-card-recent-item">
                        <span>{work.short_title?.trim() || work.title}</span>
                        <em>{work.unit}</em>
                      </span>
                    ))
                  ) : (
                    <span className="dept-card-recent-empty">档案正在整理中，先到部门里看看讨论。</span>
                  )}
                </span>
              )}
              <span className="dept-card-foot">
                <span>{bucket ? `${bucket.works.length} 份档案` : '正在盘点'}</span>
                <span>{bucket ? `${bucket.topics.length} 条讨论` : '…'}</span>
                <span className="dept-card-enter">进入部门 <ArrowUpRight size={14} aria-hidden /></span>
              </span>
            </Link>
          )
        })}
      </div>
      {query.isError && !library && (
        <div className="dept-inline-error" role="status">
          六部馆藏没加载出来。
          <button type="button" onClick={() => void query.refetch()}>
            <RefreshCw size={13} aria-hidden /> 重试
          </button>
        </div>
      )}
    </section>
  )
}

/** 作品库首页：按六部分组的横向馆藏架，替代旧的「按主题看 / 学科墙」。 */
export function DepartmentShelves() {
  const query = useDepartmentLibrary()
  const library = query.data

  if (query.isLoading && !library) {
    return (
      <section className="sheet dept-shelves">
        <div className="sheet-head"><h2>六部馆藏架</h2></div>
        <div className="dept-shelves-loading" role="status" aria-busy="true">
          {DEPARTMENTS.map((dept) => (
            <div key={dept.slug} className="dept-shelf dept-shelf-skeleton">
              <span className="dept-shelf-sk-head" />
              <div className="dept-shelf-works">
                {Array.from({ length: 3 }).map((_, i) => <span key={i} className="dept-shelf-sk-card" />)}
              </div>
            </div>
          ))}
        </div>
      </section>
    )
  }

  if (query.isError && !library) {
    return (
      <section className="sheet dept-shelves">
        <div className="sheet-head"><h2>六部馆藏架</h2></div>
        <p className="dept-inline-error">六部馆藏没加载出来。<button type="button" onClick={() => void query.refetch()}>重试</button></p>
      </section>
    )
  }

  return (
    <section className="sheet dept-shelves">
      <div className="sheet-head">
        <h2>六部馆藏架</h2>
        <Link to="/departments">查看六部总览 →</Link>
      </div>
      <div className="dept-shelves-list">
        {DEPARTMENTS.map((dept) => {
          const works = library?.byDepartment[dept.slug].works.slice(0, 4) ?? []
          return (
            <article key={dept.slug} className="dept-shelf" style={deptStyle(dept)}>
              <header className="dept-shelf-head">
                <div className="dept-shelf-title-row">
                  <span className="dept-shelf-no">{dept.no}</span>
                  <div>
                    <h3><Link to="/departments/$slug" params={{ slug: dept.slug }}>{dept.name}</Link></h3>
                    <p>{dept.en} · {dept.tagline}</p>
                  </div>
                </div>
                <div className="dept-shelf-side">
                  <span>{library?.byDepartment[dept.slug].works.length ?? '…'} 份档案</span>
                  <Link to="/departments/$slug" params={{ slug: dept.slug }} className="dept-shelf-link">
                    进入部门 <ChevronRight size={14} aria-hidden />
                  </Link>
                </div>
              </header>
              <p className="dept-shelf-blurb">{dept.blurb}</p>
              <div className="dept-shelf-units">
                {dept.units.map((unit) => <span key={unit}>{unit}</span>)}
              </div>
              {works.length > 0 ? (
                <div className="dept-shelf-works">
                  {works.map((work, idx) => (
                    <Link
                      key={work.id}
                      to="/catalog/$resourceId"
                      params={{ resourceId: String(work.id) }}
                      className="dept-mini-work"
                    >
                      <span className="dept-mini-cover">
                        <ArticleCover
                          resource={work}
                          showDiscipline={false}
                          priority={false}
                          aspect="aspect-[16/10]"
                          sizes="(max-width: 640px) 45vw, 210px"
                          className="dept-mini-article-cover"
                        />
                      </span>
                      <span className="dept-mini-unit">{work.unit}</span>
                      <span className="dept-mini-title">{work.short_title?.trim() || work.title}</span>
                      <span className="dept-mini-meta">{formatAuthors(work.authors)} · {work.reads ?? 0} 阅读</span>
                      <span className="dept-mini-no" aria-hidden>{String(idx + 1).padStart(2, '0')}</span>
                    </Link>
                  ))}
                </div>
              ) : (
                <p className="dept-shelf-empty">这一层还在归档，先去部门页看看最新讨论。</p>
              )}
            </article>
          )
        })}
      </div>
    </section>
  )
}

/** 部门页的作品档案卡：比通用作品架多出下属机构、作者、摘要与互动数字。 */
export function DepartmentWorkGrid({
  works,
  unit,
}: {
  works: DepartmentWork[]
  unit: string
}) {
  const lang = useLang()
  const filtered = unit === 'all' ? works : works.filter((work) => work.unit === unit)
  if (filtered.length === 0) {
    return (
      <div className="dept-empty">
        <p>这一机构名下暂时还没有公开档案。</p>
        <Link to="/write" className="dept-inline-link">去创作工作台投第一份档案 →</Link>
      </div>
    )
  }
  return (
    <ul className="dept-work-grid">
      {filtered.map((work, index) => {
        const title = work.short_title?.trim() || work.title
        return (
          <li key={work.id} className="dept-work-card" style={{ '--dept-delay': `${Math.min(index, 8) * 45}ms` } as CSSProperties}>
            <Link to="/catalog/$resourceId" params={{ resourceId: String(work.id) }} className="dept-work-link">
              <span className="dept-work-cover">
                <ArticleCover
                  resource={work}
                  showDiscipline={false}
                  priority={index < 3}
                  aspect="aspect-[16/10]"
                  sizes="(max-width: 640px) 92vw, (max-width: 1024px) 45vw, 300px"
                  className="dept-work-article-cover"
                />
                <span className="dept-work-no" aria-hidden>{String(index + 1).padStart(2, '0')}</span>
              </span>
              <span className="dept-work-body">
                <span className="dept-work-topline">
                  <span className="dept-work-unit">{work.unit}</span>
                  <span className="dept-work-date">{dateLabel(work.created_at)}</span>
                </span>
                <span className="dept-work-title">{title}</span>
                <span className="dept-work-byline">{formatAuthors(work.authors)}</span>
                {work.abstract && <span className="dept-work-excerpt">{work.abstract}</span>}
                <span className="dept-work-foot">
                  <span><BookOpen size={13} aria-hidden /> {work.reads ?? 0} 阅读</span>
                  <span>{translateText(work.discipline ?? '', lang) || '综合档案'}</span>
                  <span className="dept-work-enter">阅读 <ArrowUpRight size={13} aria-hidden /></span>
                </span>
              </span>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

export function DepartmentTopicList({ topics, dept }: { topics: DepartmentTopic[]; dept: DepartmentSlug }) {
  if (topics.length === 0) {
    return (
      <div className="dept-topic-empty">
        <p>这个部门的近期讨论还没进入索引。</p>
        <Link to="/forum" className="dept-inline-link">去社区讨论发起话题 →</Link>
      </div>
    )
  }
  const shown = topics.slice(0, 6)
  return (
    <ul className="dept-topic-list">
      {shown.map((topic) => (
        <li key={topic.id}>
          <Link to="/forum/$topicId" params={{ topicId: String(topic.id) }} className="dept-topic-item">
            <span className="dept-topic-icon"><MessageCircle size={15} aria-hidden /></span>
            <span className="dept-topic-main">
              <span className="dept-topic-title">{topic.title}</span>
              <span className="dept-topic-meta">
                <span>{topic.unit}</span>
                {topic.author?.display_name || topic.author?.username ? <span>{topic.author.display_name || topic.author.username}</span> : null}
                <span>{topic.reply_count} 回复</span>
              </span>
            </span>
            <span className="dept-topic-date">{dateLabel(topic.last_reply_at ?? topic.created_at)}</span>
          </Link>
        </li>
      ))}
      <li className="dept-topic-more">
        <Link to="/forum" data-dept={dept}>
          进入社区讨论查看更多 →
        </Link>
      </li>
    </ul>
  )
}
