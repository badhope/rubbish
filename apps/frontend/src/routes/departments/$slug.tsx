import { useEffect, useState, type CSSProperties } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Bot,
  FileText,
  MessageCircle,
  PenLine,
  RefreshCw,
  Sparkles,
  Wrench,
} from 'lucide-react'
import { Masthead } from '@/components/layout/masthead'
import {
  DepartmentTopicList,
  DepartmentWorkGrid,
} from '@/components/departments/department-sections'
import { useDepartmentLibrary } from '@/hooks/api/use-departments'
import { DEPARTMENTS, departmentBySlug } from '@/lib/departments'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/departments/$slug')({
  component: DepartmentPage,
})

function DepartmentPage() {
  const { slug } = Route.useParams()
  const dept = departmentBySlug(slug)
  const query = useDepartmentLibrary()
  const [unit, setUnit] = useState('all')
  const [page, setPage] = useState(1)
  const [sideTab, setSideTab] = useState<'topics' | 'desk' | 'others'>('topics')

  useEffect(() => {
    setUnit('all')
    setPage(1)
    setSideTab('topics')
  }, [slug])

  useEffect(() => {
    const ground = document.querySelector<HTMLElement>('.app-ground')
    if (!dept) return
    ground?.style.setProperty('--dept-art', `url(${dept.art})`)
    return () => {
      ground?.style.removeProperty('--dept-art')
    }
  }, [dept])

  if (!dept) {
    return (
      <div className="department-page dept-missing">
        <Masthead title="未找到这个部门" note="六部档案馆里没有这个编号，可能已经并入了相邻部门。" />
        <section className="sheet">
          <p className="dept-empty">返回六部总览重新选择。</p>
          <Link to="/departments" className="dept-cta dept-cta-primary"><ArrowLeft size={16} aria-hidden /> 回到六部档案馆</Link>
        </section>
      </div>
    )
  }

  const bucket = query.data?.byDepartment[dept.slug]
  const works = bucket?.works ?? []
  const topics = bucket?.topics ?? []
  const unitCount = (name: string) => works.filter((work) => work.unit === name).length
  const filteredWorks = unit === 'all' ? works : works.filter((work) => work.unit === unit)
  const visibleCount = filteredWorks.length
  const PAGE_SIZE = 12
  const totalPages = Math.max(1, Math.ceil(visibleCount / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pagedWorks = filteredWorks.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)
  const others = DEPARTMENTS.filter((item) => item.slug !== dept.slug)

  return (
    <div
      className={cn('department-page', `dept-${dept.slug}`)}
      style={{ '--dept-accent': dept.accent, '--dept-art': `url(${dept.art})` } as CSSProperties}
      data-department={dept.slug}
    >
      <Masthead
        className="dept-masthead"
        title={
          <span className="dept-masthead-title">
            <span className="dept-masthead-no">{dept.no}</span>
            {dept.name}
          </span>
        }
        note={`${dept.en} · ${dept.tagline} — ${dept.blurb}`}
        actions={
          <Link to="/departments" className="dept-back-link">
            <ArrowLeft size={15} aria-hidden /> 六部档案馆
          </Link>
        }
      />

      <section className="dept-dossier sheet">
        <div className="dept-dossier-main">
          <div className="dept-dossier-art" aria-hidden>
            <span className="dept-dossier-orbit" />
            <img src={dept.art} alt="" width="420" height="420" decoding="async" />
          </div>
          <div className="dept-dossier-copy">
            <p className="dept-kicker"><Sparkles size={14} aria-hidden /> {dept.en}</p>
            <h2>{dept.tagline}</h2>
            <p>{dept.mission}</p>
            <div className="dept-dossier-functions">
              {dept.functions.map((item) => <span key={item}>{item}</span>)}
            </div>
          </div>
        </div>
        <aside className="dept-dossier-stats" aria-label="部门概况">
          <div className="dept-stat">
            <strong>{query.isLoading ? '…' : works.length}</strong>
            <span>公开档案</span>
          </div>
          <div className="dept-stat">
            <strong>{query.isLoading ? '…' : topics.length}</strong>
            <span>近期讨论</span>
          </div>
          <div className="dept-stat">
            <strong>{dept.units.length}</strong>
            <span>下属机构</span>
          </div>
          <div className="dept-dossier-actions">
            <Link to="/write" className="dept-cta dept-cta-primary"><PenLine size={15} aria-hidden /> 投一份档案</Link>
            <Link to="/forum" className="dept-cta"><MessageCircle size={15} aria-hidden /> 发起讨论</Link>
          </div>
        </aside>
      </section>

      <nav className="dept-unit-tabs" aria-label="下属机构筛选">
        <button
          type="button"
          className={cn('dept-unit-tab', unit === 'all' && 'is-active')}
          aria-pressed={unit === 'all'}
          onClick={() => { setUnit('all'); setPage(1) }}
        >
          <span>全部档案</span>
          <em>{query.isLoading ? '…' : works.length}</em>
        </button>
        {dept.units.map((name) => (
          <button
            key={name}
            type="button"
            className={cn('dept-unit-tab', unit === name && 'is-active')}
            aria-pressed={unit === name}
            onClick={() => { setUnit(name); setPage(1) }}
          >
            <span>{name}</span>
            <em>{query.isLoading ? '…' : unitCount(name)}</em>
          </button>
        ))}
      </nav>

      <div className="dept-body-grid">
        <aside className="dept-side-col">
          <section className="sheet dept-side-panel dept-tab-panel">
            <div className="dept-tabs" role="tablist" aria-label="部门侧栏">
              <button
                type="button"
                role="tab"
                aria-selected={sideTab === 'topics'}
                className={cn('dept-tab', sideTab === 'topics' && 'is-active')}
                onClick={() => setSideTab('topics')}
              >
                <MessageCircle size={15} aria-hidden /> 部门正在发生 <em>{query.isLoading ? '…' : topics.length}</em>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={sideTab === 'desk'}
                className={cn('dept-tab', sideTab === 'desk' && 'is-active')}
                onClick={() => setSideTab('desk')}
              >
                <Wrench size={15} aria-hidden /> 部门工作台
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={sideTab === 'others'}
                className={cn('dept-tab', sideTab === 'others' && 'is-active')}
                onClick={() => setSideTab('others')}
              >
                <BookOpen size={15} aria-hidden /> 相邻部门
              </button>
              <Link to="/forum" className="dept-tab-more">全部讨论 →</Link>
            </div>

            {sideTab === 'topics' && (
              <div className="dept-tab-panel" role="tabpanel">
                {query.isLoading && !query.data
                  ? <p className="dept-panel-loading">正在同步讨论……</p>
                  : <DepartmentTopicList topics={topics} dept={dept.slug} />}
              </div>
            )}

            {sideTab === 'desk' && (
              <div className="dept-tab-panel dept-links-panel" role="tabpanel">
                <ul>
                  <li><Link to="/write"><PenLine size={16} aria-hidden /><span><strong>创作工作台</strong><em>把新材料写进部门档案</em></span><ArrowUpRight size={14} aria-hidden /></Link></li>
                  <li><Link to="/forum"><MessageCircle size={16} aria-hidden /><span><strong>社区讨论</strong><em>提问、求证或补充现场记录</em></span><ArrowUpRight size={14} aria-hidden /></Link></li>
                  <li><Link to="/toolbox/academic"><Bot size={16} aria-hidden /><span><strong>学术助手</strong><em>检索文献、整理线索与对话研究</em></span><ArrowUpRight size={14} aria-hidden /></Link></li>
                  <li><Link to="/toolbox"><Wrench size={16} aria-hidden /><span><strong>资料工具</strong><em>检索、写作与数据处理工具清单</em></span><ArrowUpRight size={14} aria-hidden /></Link></li>
                  <li><Link to="/catalog"><FileText size={16} aria-hidden /><span><strong>作品档案馆</strong><em>跨部门检索全部公开作品</em></span><ArrowUpRight size={14} aria-hidden /></Link></li>
                </ul>
              </div>
            )}

            {sideTab === 'others' && (
              <div className="dept-tab-panel dept-other-panel" role="tabpanel">
                <ul className="dept-other-list">
                  {others.map((item) => (
                    <li key={item.slug} style={{ '--other-accent': item.accent } as CSSProperties}>
                      <Link to="/departments/$slug" params={{ slug: item.slug }}>
                        <img src={item.art} alt="" width="52" height="52" loading="lazy" decoding="async" />
                        <span>
                          <strong>{item.no} {item.name}</strong>
                          <em>{item.tagline}</em>
                        </span>
                        <ArrowUpRight size={14} aria-hidden />
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </aside>

        <section className="dept-works-col">
          <div className="sheet-head dept-section-head">
            <h2>档案序列</h2>
            <span className="dept-section-meta">
              {unit === 'all' ? '全部下属机构' : unit} · {query.isLoading ? '正在盘点' : `${visibleCount} 份`}
            </span>
          </div>
          {query.isLoading && !query.data ? (
            <ul className="dept-work-grid" aria-hidden="true">
              {Array.from({ length: 6 }).map((_, index) => (
                <li key={index} className="dept-work-card dept-work-skeleton">
                  <span className="dept-sk-cover" />
                  <span className="dept-sk-line w-70" />
                  <span className="dept-sk-line w-45" />
                  <span className="dept-sk-line w-90" />
                </li>
              ))}
            </ul>
          ) : query.isError && !query.data ? (
            <div className="dept-inline-error" role="status">
              部门档案没加载出来。
              <button type="button" onClick={() => void query.refetch()}>
                <RefreshCw size={13} aria-hidden /> 重试
              </button>
            </div>
          ) : (
            <>
              <DepartmentWorkGrid works={pagedWorks} unit="all" />
              {totalPages > 1 && (
                <nav className="dept-pager" aria-label="部门档案翻页">
                  <button type="button" onClick={() => setPage(Math.max(1, safePage - 1))} disabled={safePage <= 1}>上一页</button>
                  <span className="dept-pager-pages">
                    {Array.from({ length: Math.min(totalPages, 7) }, (_, index) => {
                      const start = Math.max(1, Math.min(safePage - 3, totalPages - 6))
                      const num = start + index
                      if (num > totalPages) return null
                      return (
                        <button
                          key={num}
                          type="button"
                          className={num === safePage ? 'is-active' : undefined}
                          aria-current={num === safePage ? 'page' : undefined}
                          onClick={() => setPage(num)}
                        >
                          {num}
                        </button>
                      )
                    })}
                  </span>
                  <span className="dept-pager-meta">第 {safePage} / {totalPages} 页 · 共 {visibleCount} 份</span>
                  <button type="button" onClick={() => setPage(Math.min(totalPages, safePage + 1))} disabled={safePage >= totalPages}>下一页</button>
                </nav>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  )
}
