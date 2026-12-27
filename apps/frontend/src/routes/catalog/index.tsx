import { CatalogQuery, RowPlaceholders, scopeSearch, scopes, useScopeCounts, type Scope } from '@/components/catalog/catalog-query'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { createFileRoute, Link, useNavigate, useSearch } from '@tanstack/react-router'
import { ArrowRight, Bookmark, ChevronDown, ChevronLeft, ChevronRight, FileDown, Flame, MessageCircle, RefreshCw, RotateCcw, SlidersHorizontal, X } from 'lucide-react'
import { useCatalogStats, useResources } from '@/hooks/api/use-modules'
import type { ResourceResponse, ResourceStats, ResourceType } from '@/lib/types'
import { formatAuthors, cn } from '@/lib/utils'
import { useLang } from '@/lib/i18n'
import { contentCategoryLabel, displayTypeLabel, isScholarlyContent, issueShortLabel } from '@/lib/resource-labels'
import { ESSAY_GENRES } from '@/lib/essay-genres'
import { ARTICLE_SECTION_OPTIONS } from '@/lib/article-sections'
import { Masthead } from '@/components/layout/masthead'
import { useStructures } from '@/hooks/api/use-structures'
import { EmptyState, ErrorState } from '@/components/common/state'
import { Pagination } from '@/components/common/pagination'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { CatalogIndexRow } from './-catalog-index-row'
import { useDepartmentLibrary, type DepartmentWork } from '@/hooks/api/use-departments'
import { DEPARTMENT_BY_SLUG, DEPARTMENTS, type DepartmentSlug } from '@/lib/departments'
import SceneModel from '@/components/motion/SceneModel'
import { archiveCoverFor } from '@/lib/archive-art'
import { topicImageThumb } from '@/lib/section-images'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

export const Route = createFileRoute('/catalog/')({
  component: CatalogListPage,
})

interface CatalogSearch {
  q?: string
  type?: ResourceType
  /** 轨道切换：paper=研究长文，essay=自由创作。
   *  不写 = 全部。URL 持久化，刷新不丢。 */
  track?: 'paper' | 'essay'
  /** 作品子类型：serious=实证研究 / absurd=荒诞写作。 */
  kind?: 'serious' | 'absurd'
  /** 娱乐轨文体（v1.16）：只在 track=essay 时生效 */
  genre?: 'joke' | 'fiction' | 'review' | 'guide' | 'essay' | 'poetry' | 'rant'
  discipline?: string
  year?: number
  year_from?: number
  year_to?: number
  author?: string
  /** 按账号归属筛选（作者主页“全部作品”入口）。 */
  owner?: string
  doi?: string
  clc?: string
  /** 话题分区 slug（article_section）。 */
  section?: string
  /** 合集分组（旧 volume 字段，仅兼容数据）。 */
  volume?: string
  /** 合集编号（旧 issue 字段，仅兼容数据）。 */
  issue?: string
  /** 旧目录字段：合集 ID。 */
  issue_id?: number
  /** 目录排序；random=随机，issue=合集顺序，latest=最近更新，popular=最多阅读，discussed=最多讨论。 */
  sort?: 'issue' | 'random' | 'latest' | 'popular' | 'discussed'
  page?: number
  view?: 'list' | 'index'
}

// 档案只分“研究 / 创作”，不承载旧报刊分期与分区叙事。
const TYPE_OPTIONS: { value: ResourceType | 'all'; label: string }[] = [
  { value: 'all', label: '全部类型' },
  { value: 'paper', label: '写作' },
  { value: 'book', label: '图书' },
  { value: 'dataset', label: '数据集' },
  { value: 'tutorial', label: '自由创作' },
]


function CatalogListPage() {
  const navigate = useNavigate()
  const search = useSearch({ strict: false }) as CatalogSearch

  // 轨道切换 → 后端 ?track=paper|essay（按 content_track 过滤，与旧 content_category 解耦）。
  // 目录是唯一入口；只有 kind 没有 track 时，按写作处理。
  const effectiveTrack: 'paper' | 'essay' | undefined =
    search.track ?? (search.kind ? 'paper' : undefined)
  // 档案内默认进入「研究长文」；荒诞写作是同页的并列分区。
  const paperKind: 'serious' | 'absurd' = search.kind ?? 'serious'
  const statsTrack = effectiveTrack === 'essay' ? 'essay' : effectiveTrack === 'paper' ? 'paper' : undefined
  // 只有关键词、没有进入旧分面筛选时，仍留在 v2 三栏档案库内检索，不再跳到旧版结果页。
  const showHub = !effectiveTrack && !(
    search.type || search.discipline || search.year || search.year_from || search.year_to ||
    search.author || search.owner || search.doi || search.clc || search.section || search.volume ||
    search.issue || search.issue_id || search.sort || ((search.page ?? 1) > 2 && !search.q)
  )

  // 目录首页采用「可复现随机」：每次进入/点“换一批”换 seed，分页仍稳定；
  // 搜索时回到相关度/新近排序，避免随机打乱检索结果。
  const [feedSeed, setFeedSeed] = useState(() => Math.floor(Math.random() * 2147483646) + 1)
  const randomFeed =
    Boolean(search.track || search.kind) &&
    !search.q &&
    !search.author &&
    !search.owner &&
    search.sort !== 'latest' &&
    search.sort !== 'issue' &&
    search.sort !== 'popular' &&
    search.sort !== 'discussed'

  const params = {
    q: search.q || undefined,
    type: search.type,
    track: effectiveTrack,
    paper_kind: search.volume ? undefined : effectiveTrack === 'paper' ? paperKind : undefined,
    genre: effectiveTrack === 'essay' ? search.genre : undefined,
    discipline: search.discipline || undefined,
    year: search.year,
    year_from: search.year_from,
    year_to: search.year_to,
    author: search.author || undefined,
    owner: search.owner || undefined,
    doi: search.doi || undefined,
    clc: search.clc || undefined,
    section: search.section || undefined,
    volume: search.volume || undefined,
    issue: search.issue || undefined,
    issue_id: search.issue_id,
    page: search.page || 1,
    page_size: 10,
    sort:
      search.sort === 'latest'
        ? ('created_at' as const)
        : search.sort === 'random'
          ? ('random' as const)
          : search.sort === 'issue'
            ? ('issue' as const)
            : search.sort === 'popular'
              ? ('popular' as const)
              : search.sort === 'discussed'
                ? ('discussed' as const)
                : randomFeed
              ? ('random' as const)
              : undefined,
    seed: randomFeed ? feedSeed : undefined,
  }

  const { data, isLoading, isError, isPlaceholderData: changing, refetch } = useResources(params, !showHub)
  const { data: stats } = useCatalogStats(statsTrack, statsTrack === 'paper' ? paperKind : undefined)
  const { data: siteStats } = useCatalogStats()

  const lang = useLang()
  const counts = useScopeCounts(params, changing ? undefined : data?.meta.total)
  const { shapes, ready } = useStructures(showHub ? [] : (data?.data ?? []).filter((item) => !item.cover_image).map((item) => item.id))

  // 默认索引行，不默认九宫格：卡片只作为用户主动切换的展示方式。
  const viewMode: 'list' | 'index' = search.view === 'list' ? 'list' : 'index'

  // 筛选条件写到 URL，replace 避免每次筛选都污染历史。
  const updateSearch = (patch: Partial<CatalogSearch>) => {
    void navigate({
      to: '/catalog',
      search: { ...search, ...patch },
      replace: true,
    } as never)
  }

  const shuffleFeed = () => {
    setFeedSeed(Math.floor(Math.random() * 2147483646) + 1)
    updateSearch({ page: 1, sort: 'random' })
  }

  if (search.q && !showHub) {
    const scope: Scope = effectiveTrack === 'essay' ? 'essay' : effectiveTrack === 'paper' ? paperKind : 'all'
    const setScope = (next: Scope, q: string) => updateSearch({ q: q || undefined, ...scopeSearch(next), genre: next === 'essay' ? search.genre : undefined, page: 1 })
    const scopeLabel = scopes.find((item) => item.key === scope)![lang]
    const noWorks = counts.all === 0 && data?.meta.total === 0
    const alternate = scopes.filter((item) => item.key !== scope && (counts[item.key] ?? 0) > 0)
    return <div className="locator-page">
      <Masthead>
        <h1 className="sr-only">{lang === 'en' ? 'Search results' : '搜索结果'}</h1>
        <CatalogQuery key={search.q} query={search.q} scope={scope} counts={counts} focusEmpty={noWorks}
          onSearch={(q, next) => setScope(next, q)} onScope={setScope} />
      </Masthead>
      <div className="tool result-tools"><div className="locator-filters"><details><summary>{lang === 'en' ? 'More filters' : '更多筛选'}</summary>
        <label>{lang === 'en' ? 'Topic' : '话题'}<input key={search.discipline} defaultValue={search.discipline} onBlur={(event) => {
          const discipline = event.target.value.trim() || undefined
          if (discipline !== search.discipline) updateSearch({ discipline, page: 1 })
        }} onKeyDown={(event) => {
          if (event.key !== 'Enter') return
          event.preventDefault()
          const discipline = event.currentTarget.value.trim() || undefined
          if (discipline !== search.discipline) updateSearch({ discipline, page: 1 })
        }} /></label>
        <AdvancedFilters search={search} updateSearch={updateSearch} />
      </details></div><ResultCount total={data?.meta.total} changing={changing || isLoading} /></div>
        <section className="sheet locator-results result-list" data-testid="catalog-resource-list" data-busy={changing || undefined} aria-busy={changing}>
          {isLoading ? <RowPlaceholders /> : isError ? <ErrorState message="检索结果没加载出来" onRetry={() => void refetch()} />
            : data?.data.length ? data.data.map((item, index) => <CatalogIndexRow key={item.id} index={index} priority={index < 2} resource={item} query={search.q} origin="catalog" total={data.meta.total} structure={shapes[item.id]} ready={ready} />)
            : <div className="locator-empty" role="status"><h2>{noWorks ? (lang === 'en' ? `Nothing matches “${search.q}”` : `没有找到“${search.q}”`) : (lang === 'en' ? `No matches for “${search.q}” in ${scopeLabel}` : `${scopeLabel}里没有“${search.q}”`)}</h2>
                {alternate.length ? <><p>{lang === 'en' ? 'Other scopes with results' : '其他范围里有'}</p>
                  {alternate.map((item) => <button key={item.key} onClick={() => setScope(item.key, search.q!)}>{item[lang]} {counts[item.key]}</button>)}</>
                  : <><p>{lang === 'en' ? 'Try a shorter term. Words separated by spaces match individually.' : '试试更短的词。空格分开的词，命中一个就算。'}</p>
                    {/* 目录只搜作品。搜不到时常被当成「站里没有」，其实论坛与成员
                        是另一套索引：把这次搜不到直接接到全站搜索，别让人从这里离开。 */}
                    <p className="mt-2">
                      <Link to="/search" search={{ q: search.q }}>
                        {lang === 'en'
                          ? `Search “${search.q}” across the Forum and members →`
                          : `在论坛和成员里找「${search.q}」→`}
                      </Link>
                    </p>
                  </>}</div>}
          {data && <Pagination page={data.meta.page} totalPages={data.meta.total_pages} onPageChange={(page) => updateSearch({ page })} />}
        </section>
    </div>
  }

  if (showHub) return <CatalogHub query={search.q ?? ''} onSearch={(q, next) => updateSearch({ q: q || undefined, ...scopeSearch(next), page: 1 })} />

  const en = lang === 'en'
  const scope: Scope = effectiveTrack === 'essay' ? 'essay' : effectiveTrack === 'paper' ? paperKind : 'all'
  const collection = String(search.issue || search.volume || '').padStart(2, '0')
  const narrowed = Boolean(search.owner || search.volume)
  const title = search.owner ? (en ? `Works by @${search.owner}` : `@${search.owner} 的作品`)
    : search.volume ? (en ? `Collection ${collection}` : `合集 ${collection}`)
    : scope === 'all' && search.discipline ? search.discipline
    : scopes.find((item) => item.key === scope)![lang]
  const note = search.owner ? (en ? `${data?.meta.total ?? '…'} public works under this account. Pen names change, accounts don't.` : `共 ${data?.meta.total ?? '…'} 篇已公开的作品。笔名会变，账号不会。`)
    : search.volume ? (en ? `${data?.meta.total ?? '…'} works, in order of publication.` : `共 ${data?.meta.total ?? '…'} 篇，按发布顺序排列。`)
    : narrowed ? null : KIND_NOTES[scope]?.[lang]
  const notices = effectiveTrack === 'essay' ? data?.data.filter(isSiteNotice) ?? [] : []
  const rows = data?.data.filter((item) => !notices.includes(item)) ?? []
  const genreCounts = stats?.by_genre ?? {}
  const genres = effectiveTrack === 'essay' ? ESSAY_GENRES.filter((genre) => (genreCounts[genre.value] ?? 0) > 0) : []

  return (
    <div className="locator-page">
      <Masthead title={title} note={note}>
        {!narrowed && <CatalogQuery scope={scope}
          counts={search.discipline || search.genre ? undefined : siteCounts(siteStats)}
          onSearch={(q, next) => updateSearch({ q: q || undefined, ...scopeSearch(next), page: 1 })}
          onScope={(next, q) => updateSearch({ q: q || undefined, ...scopeSearch(next), genre: undefined, sort: undefined, page: undefined })} />}
      </Masthead>
      <div className="tool result-tools"><Filters
            search={search}
            updateSearch={updateSearch}
            track={statsTrack}
            resultTotal={data?.meta.total}
            onShuffle={shuffleFeed}
            viewMode={viewMode}
            onViewChange={(view) => updateSearch({ view })}
          /><ResultCount total={data?.meta.total} changing={changing || isLoading} /></div>
      <div className="locator-columns">
        <section className="result-list pb-8" data-busy={changing || undefined} aria-busy={changing}>
          {notices.length > 0 && <details className="browse-notices"><summary>公告与说明 · {notices.length} 条</summary>
            {notices.map((item) => <Link key={item.id} to="/catalog/$resourceId" params={{ resourceId: String(item.id) }} data-i18n-skip>{item.short_title?.trim() || item.title}</Link>)}</details>}
          {isLoading ? <RowPlaceholders /> : isError ? (
            <ErrorState message="加载资源失败" onRetry={() => refetch()} />
          ) : !data || data.data.length === 0 ? (
            <EmptyState
              title="这里还空着"
              description={effectiveTrack === 'essay' ? '还没有匹配的自由创作，换个文体或关键词试试。' : '换个话题或分区看看，也可以按合集顺着读。'}
              action={
                <Button asChild variant="outline" size="sm">
                  <Link to="/issues">
                    按合集浏览
                    <ArrowRight className="ml-1 h-3.5 w-3.5" />
                  </Link>
                </Button>
              }
            />
          ) : viewMode === 'index' ? (
            <div data-testid="catalog-resource-list">{rows.map((item, index) => <CatalogIndexRow key={item.id} index={index} priority={index < 2} resource={item} structure={shapes[item.id]} ready={ready} />)}</div>
          ) : (
        <Card>
          <CardContent className="p-0">
            {/* 平板宽度下必须 table-fixed：auto 布局会用 min-content 撑宽，
                truncate/max-w 全部失效，整表又被裁掉。桌面恢复 auto。 */}
            <Table className="table-fixed lg:table-auto">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[45%] lg:w-auto">标题</TableHead>
                  <TableHead className="w-[30%] lg:w-auto">作者</TableHead>
                  {/* 平板（768–1023）放不下 6 列：年份/研究方向先让位，
                      否则整表被裁成「标题 + 作者」两列，读者以为坏了。 */}
                  <TableHead className="hidden w-16 lg:table-cell">年份</TableHead>
                  <TableHead className="hidden lg:table-cell">话题</TableHead>
                  <TableHead className="w-20">类型</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.data.map((r) => {
                  const authors = formatAuthors(r.authors)
                  return (
                    <TableRow key={r.id}>
                      {/* 长文本列约束列宽 + 截断，防止 160 字符标题把整表撑出视口
                          （对齐 shadcn DataTable 长文本列 max-w+truncate 惯例） */}
                      <TableCell className="max-w-[320px] truncate">
                        <Link
                          to="/catalog/$resourceId"
                          params={{ resourceId: String(r.id) }}
                          className="font-medium hover:text-primary"
                        >
                          {r.short_title?.trim() || r.title}
                        </Link>
                      </TableCell>
                      <TableCell className="max-w-[180px] truncate text-muted-foreground">
                        {authors}
                      </TableCell>
                      <TableCell className="hidden lg:table-cell">{r.year}</TableCell>
                      <TableCell className="hidden max-w-[200px] truncate lg:table-cell">
                        {r.discipline}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          {issueShortLabel(r.issue) ? (
                            <Badge variant="outline" className="text-[10px] border-border/80">
                              {issueShortLabel(r.issue)}
                            </Badge>
                          ) : null}
                          <Badge variant="secondary">{displayTypeLabel(r.type, r.content_category, r.content_track, r.track)}</Badge>
                         {isScholarlyContent(r.content_category, r.content_track) && r.content_category ? (
                            <Badge variant="outline" className="text-[10px] bg-primary/10 text-primary border-primary/25">
                              {contentCategoryLabel(r.content_category)}
                            </Badge>
                          ) : null}
                          {r.has_file ? (
                            <span
                              className="inline-flex items-center gap-0.5 text-[10px] text-muted-foreground"
                              title="提供 PDF 全文"
                            >
                              <FileDown className="h-3 w-3" />
                              PDF
                            </span>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
          )}
          {data && <Pagination page={data.meta.page} totalPages={data.meta.total_pages} onPageChange={(p) => updateSearch({ page: p })} />}
        </section>
        {!narrowed && <aside className="browse-aside">
          {genres.length > 0 && <nav className="topic-list" aria-label={en ? 'Genres' : '文体'}><h2>{en ? 'Genres' : '文体'}</h2>
            {genres.map((genre) => <Link key={genre.value} to="/catalog" search={{ track: 'essay', genre: genre.value }} aria-current={search.genre === genre.value || undefined}>
              <span>{genre.label}</span><span className="fig-n">{genreCounts[genre.value]}</span></Link>)}</nav>}
          <TopicList counts={stats?.by_discipline} active={search.discipline}
            to={(discipline) => ({ ...scopeSearch(scope), view: search.view, sort: search.sort, discipline })} />
          {effectiveTrack === 'essay' && <p className="topic-note"><Link to="/guide" search={{ tab: 'policies' }}>格式与版式</Link></p>}
        </aside>}
      </div>
    </div>
  )
}

/** Answers a tap on a filter in words, before and after the list itself has changed. */
function ResultCount({ total, changing }: { total?: number; changing: boolean }) {
  const en = useLang() === 'en'
  return <p className="result-count" role="status" data-i18n-skip>{changing ? (en ? 'Updating…' : '正在更新…')
    : total == null ? '' : en ? <><span className="fig-n">{total}</span> {total === 1 ? 'work' : 'works'}</> : <><span className="fig-n">{total}</span> 篇</>}</p>
}

const KIND_NOTES: Partial<Record<Scope, { zh: string; en: string }>> = {
  serious: { zh: '真实问题、能核对的材料、完整的过程。', en: 'Real questions, sources you can check, the whole process.' },
  absurd: { zh: '一本正经地写不可能的事。设定要立住，推理要能跟上。', en: 'Impossible things, written with a straight face. The premise holds and the reasoning follows.' },
  essay: { zh: '小说、随笔、评论、指南。不计分，不走互评。', en: 'Fiction, essays, criticism, guides. Not scored, not peer reviewed.' },
}

const siteCounts = (stats?: ResourceStats) => stats && ({
  all: stats.total, serious: stats.by_paper_kind?.serious, absurd: stats.by_paper_kind?.absurd, essay: stats.by_track?.essay, topics: undefined,
})

// 站务公告不和作品抢同一屏。
function isSiteNotice(item: ResourceResponse) {
  const tags = (item.tags ?? []).map(String)
  return ['Rubbish 站务组', 'Rubbish 社区'].includes(formatAuthors(item.authors)) && (tags.includes('站务') || tags.includes('社区说明'))
}

/** A link opens exactly the list its number counts. */
function TopicList({ counts, active, to, withImages = false }: { counts?: Record<string, number>; active?: string; to: (discipline?: string) => CatalogSearch; withImages?: boolean }) {
  const en = useLang() === 'en'
  const topics = Object.entries(counts ?? {}).filter(([name]) => name && name !== '未分类').sort((a, b) => b[1] - a[1])
  if (!topics.length) return null
  return (
    <nav className={`topic-list${withImages ? ' topic-wall' : ''}`} aria-label={en ? 'Topics' : '按话题'}>
      <h2>{en ? 'Topics' : '话题'}</h2>
      {active && <Link to="/catalog" search={to()} activeOptions={{ exact: true }} className="topic-clear">{en ? 'Clear topic' : '不限话题'} <span aria-hidden>×</span></Link>}
      {topics.map(([name, count]) => {
        const image = withImages ? topicImageThumb(name) : null
        return <Link key={name} to="/catalog" search={to(name)} aria-current={active === name || undefined} className={withImages ? 'topic-card' : undefined}>
          {image ? <img className="topic-card-image" src={image} alt="" width="64" height="43" loading="lazy" decoding="async" /> : null}
          <span className={withImages ? 'topic-card-body' : undefined}>
            <span className={withImages ? 'topic-card-name' : undefined}>{name}</span><span className="fig-n">{count}</span>
          </span>
        </Link>
      })}
    </nav>
  )
}

// 总目录：对齐设计稿 01 的三栏档案布局——左侧六部索引，中间三列档案卡，右侧热门档案与正在发生。
function CatalogHub({ query = '', onSearch }: { query?: string; onSearch: (q: string, scope: Scope) => void }) {
  const lang = useLang()
  const en = lang === 'en'
  const libraryQ = useDepartmentLibrary()
  const library = libraryQ.data
  const [deptFilter, setDeptFilter] = useState<DepartmentSlug | 'all'>('all')
  const [unitFilter, setUnitFilter] = useState('all')
  const [yearFilter, setYearFilter] = useState<number | 'all'>('all')
  const [page, setPage] = useState(1)

  const works = useMemo(() => library?.works ?? [], [library])
  const currentDept = deptFilter === 'all' ? null : DEPARTMENT_BY_SLUG[deptFilter]
  const years = useMemo(
    () => Array.from(new Set(works.map((work) => work.year).filter((year): year is number => Number.isFinite(year)))).sort((a, b) => b - a).slice(0, 5),
    [works],
  )
  const keyword = query.trim()
  const keywordLower = keyword.toLowerCase()
  const centerRef = useRef<HTMLElement>(null)
  useEffect(() => { setPage(1) }, [keyword])
  const goPage = (next: number) => {
    setPage(next)
    requestAnimationFrame(() => {
      const el = centerRef.current
      if (!el) return
      const top = Math.max(0, el.getBoundingClientRect().top + window.scrollY - 86)
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      window.scrollTo({ top, behavior: reduced ? 'auto' : 'smooth' })
    })
  }
  const matchesKeyword = (work: DepartmentWork) => {
    if (!keywordLower) return true
    const haystack = [
      work.title,
      work.short_title,
      work.abstract,
      work.discipline,
      work.unit,
      DEPARTMENT_BY_SLUG[work.department]?.name,
      ...(work.authors ?? []),
      ...(work.tags ?? []),
    ].filter(Boolean).join(' ').toLowerCase()
    return haystack.includes(keywordLower)
  }
  const filtered = useMemo(
    () => works.filter((work) =>
      (deptFilter === 'all' || work.department === deptFilter) &&
      (unitFilter === 'all' || work.unit === unitFilter) &&
      (yearFilter === 'all' || work.year === yearFilter) &&
      matchesKeyword(work),
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [works, deptFilter, unitFilter, yearFilter, keywordLower],
  )
  const pageSize = 9
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pageWorks = filtered.slice((safePage - 1) * pageSize, safePage * pageSize)
  const hotWorks = useMemo(() => [...works].sort((a, b) => (b.reads ?? 0) - (a.reads ?? 0)).slice(0, 5), [works])
  const latestTopics = useMemo(
    () => (library?.topics ?? []).filter((topic) => deptFilter === 'all' || topic.department === deptFilter).slice(0, 4),
    [library, deptFilter],
  )

  const chooseDept = (next: DepartmentSlug | 'all') => {
    setDeptFilter(next)
    setUnitFilter('all')
    setPage(1)
  }
  const clearFilters = () => {
    setDeptFilter('all')
    setUnitFilter('all')
    setYearFilter('all')
    setPage(1)
    if (keyword) onSearch('', 'all')
  }
  const hasFilters = deptFilter !== 'all' || unitFilter !== 'all' || yearFilter !== 'all' || Boolean(keyword)
  const totalLabel = library ? works.length : '…'
  const activeLabel = keyword
    ? (en ? `Search “${keyword}”` : `检索「${keyword}」`)
    : currentDept ? currentDept.name : (en ? 'All archives' : '全部档案')

  return (
    <div className="locator-page catalog-v2">
      <header className="cat-hero">
        <div className="cat-hero-copy">
          <p className="cat-hero-kicker">SIX ARCHIVES · BRIGHTER MIDNIGHT</p>
          <h1>{en ? 'Works Archive' : '作品档案库'}</h1>
          <p className="cat-hero-sub">
            {en ? `${totalLabel} works · 18 research units · arranged in six archives` : `${totalLabel} 篇作品 · 18 个研究机构 · 按六部档案馆新序列归档`}
          </p>
        </div>
        <div className="scene-model-slot scene-model-slot--catalog" aria-hidden="true">
          <SceneModel variant="archive" />
        </div>
        <p className="cat-hero-note" aria-hidden="true">
          A brighter midnight archive.<br />Knowledge lives on.
        </p>
      </header>

      <div className="cat-v2-grid">
        <aside className="cat-rail cat-rail-left" aria-label={en ? 'Archive filters' : '档案筛选'}>
          <div className="cat-filter-panel">
            <div className="cat-filter-head">
              <h2>{en ? 'Six archives' : '六部索引'}</h2>
              <SlidersHorizontal size={15} aria-hidden />
            </div>
            <div className="cat-filter-list">
              <button type="button" className={cn('cat-filter-item', deptFilter === 'all' && 'is-active')} onClick={() => chooseDept('all')}>
                <span>全部档案</span><em>{library ? works.length : '…'}</em>
              </button>
              {DEPARTMENTS.map((dept) => (
                <button
                  key={dept.slug}
                  type="button"
                  className={cn('cat-filter-item', deptFilter === dept.slug && 'is-active')}
                  onClick={() => chooseDept(dept.slug)}
                >
                  <span><i>{dept.no}</i>{dept.name}</span>
                  <em>{library ? library.byDepartment[dept.slug].works.length : '…'}</em>
                </button>
              ))}
            </div>

            {currentDept && (
              <>
                <div className="cat-filter-divider" />
                <div className="cat-filter-head"><h2>{en ? 'Units' : '下属机构'}</h2></div>
                <div className="cat-filter-list">
                  <button type="button" className={cn('cat-filter-item', unitFilter === 'all' && 'is-active')} onClick={() => { setUnitFilter('all'); setPage(1) }}>
                    <span>全部机构</span><em>{library?.byDepartment[currentDept.slug].works.length ?? '…'}</em>
                  </button>
                  {currentDept.units.map((unit) => {
                    const count = library?.byDepartment[currentDept.slug].works.filter((work) => work.unit === unit).length ?? 0
                    return (
                      <button
                        key={unit}
                        type="button"
                        className={cn('cat-filter-item cat-filter-unit', unitFilter === unit && 'is-active')}
                        onClick={() => { setUnitFilter(unit); setPage(1) }}
                      >
                        <span>{unit}</span><em>{count}</em>
                      </button>
                    )
                  })}
                </div>
              </>
            )}

            {years.length > 0 && (
              <>
                <div className="cat-filter-divider" />
                <div className="cat-filter-head"><h2>{en ? 'Year' : '年份'}</h2></div>
                <div className="cat-year-grid">
                  <button type="button" className={cn(yearFilter === 'all' && 'is-active')} onClick={() => { setYearFilter('all'); setPage(1) }}>全部</button>
                  {years.map((year) => (
                    <button key={year} type="button" className={cn(yearFilter === year && 'is-active')} onClick={() => { setYearFilter(year); setPage(1) }}>{year}</button>
                  ))}
                </div>
              </>
            )}

            <button type="button" className="cat-clear-btn" onClick={clearFilters} disabled={!hasFilters}>
              <RotateCcw size={14} aria-hidden /> {en ? 'Clear filters' : '清空筛选'}
            </button>
          </div>
        </aside>

        <main ref={centerRef} className="cat-center">
          <div className="cat-toolbar">
            <div className="cat-toolbar-title">
              <strong>{activeLabel}</strong>
              <span>{libraryQ.isLoading ? '正在整理馆藏…' : keyword ? `找到 ${filtered.length} 份档案` : `${filtered.length} 份档案`}</span>
            </div>
            <div className="cat-search-slot">
              <CatalogQuery
                key={keyword}
                query={keyword}
                scope="all"
                onSearch={(word) => onSearch(word, 'all')}
                hideScopes
              />
            </div>
          </div>

          {libraryQ.isLoading && !library ? (
            <ul className="cat-archive-grid" aria-hidden="true">
              {Array.from({ length: 6 }).map((_, index) => (
                <li key={index} className="cat-archive-card cat-archive-skeleton">
                  <span className="cat-sk-cover" />
                  <span className="cat-sk-line w-50" />
                  <span className="cat-sk-line w-80" />
                  <span className="cat-sk-line w-60" />
                </li>
              ))}
            </ul>
          ) : libraryQ.isError && !library ? (
            <div className="cat-load-error" role="status">
              <p>档案索引暂时没有加载出来。</p>
              <button type="button" onClick={() => void libraryQ.refetch()}><RefreshCw size={14} aria-hidden /> 重新加载</button>
            </div>
          ) : pageWorks.length === 0 ? (
            <div className="cat-empty">
              <p>{keyword ? (en ? `No archives match “${keyword}”.` : `没有找到与「${keyword}」相关的公开档案。`) : (en ? 'No public archives under these filters yet.' : '这个筛选条件下暂时没有公开档案。')}</p>
              <button type="button" onClick={clearFilters}>{keyword ? (en ? 'Clear search' : '清除检索，回到全部档案') : (en ? 'Clear filters' : '清空筛选，回到全部档案')}</button>
            </div>
          ) : (
            <ul className="cat-archive-grid">
              {pageWorks.map((work, index) => {
                const dept = DEPARTMENT_BY_SLUG[work.department]
                const title = work.short_title?.trim() || work.title
                return (
                  <li key={work.id} className="cat-archive-card" style={{ '--stagger': `${Math.min(index, 5) * 45}ms` } as React.CSSProperties}>
                    <Link to="/catalog/$resourceId" params={{ resourceId: String(work.id) }}>
                      <span className="cat-archive-cover">
                        <img
                          src={archiveCoverFor(work)}
                          alt=""
                          width="720"
                          height="410"
                          loading={index < 3 ? 'eager' : 'lazy'}
                          decoding="async"
                        />
                        <span className="cat-archive-dept" style={{ '--dept-accent': dept.accent } as React.CSSProperties}>{dept.name}</span>
                        <span className="cat-archive-year">{work.year}</span>
                      </span>
                      <span className="cat-archive-body">
                        <span className="cat-archive-meta">
                          <span>{work.unit}</span>
                          <span>{work.reads ?? 0} 阅读</span>
                        </span>
                        <strong className="cat-archive-title">{title}</strong>
                        {work.abstract ? <span className="cat-archive-excerpt">{work.abstract}</span> : null}
                        <span className="cat-archive-foot">
                          <span className="cat-archive-byline">{formatAuthors(work.authors) || '佚名'}</span>
                          <span className="cat-archive-arrow" aria-hidden="true">阅读 <ArrowRight size={13} /></span>
                        </span>
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}

          {totalPages > 1 && (
            <nav className="cat-pager" aria-label={en ? 'Archive pages' : '档案翻页'}>
              <button type="button" onClick={() => goPage(Math.max(1, safePage - 1))} disabled={safePage <= 1} aria-label="上一页">
                <ChevronLeft size={16} aria-hidden />
              </button>
              {Array.from({ length: Math.min(totalPages, 7) }, (_, index) => {
                const start = Math.max(1, Math.min(safePage - 3, totalPages - 6))
                const num = start + index
                if (num > totalPages) return null
                return (
                  <button key={num} type="button" className={num === safePage ? 'is-active' : undefined} aria-current={num === safePage ? 'page' : undefined} onClick={() => goPage(num)}>
                    {num}
                  </button>
                )
              })}
              <button type="button" onClick={() => goPage(Math.min(totalPages, safePage + 1))} disabled={safePage >= totalPages} aria-label="下一页">
                <ChevronRight size={16} aria-hidden />
              </button>
              <span className="cat-pager-info">第 {safePage} / {totalPages} 页 · 共 {filtered.length} 份</span>
            </nav>
          )}
        </main>

        <aside className="cat-rail cat-rail-right" aria-label={en ? 'Highlights' : '热门与讨论'}>
          <section className="cat-side-panel">
            <div className="cat-side-head">
              <h2><Flame size={16} aria-hidden /> {en ? 'Popular files' : '热门档案'}</h2>
            </div>
            <ol className="cat-hot-list">
              {hotWorks.map((work, index) => (
                <li key={work.id}>
                  <Link to="/catalog/$resourceId" params={{ resourceId: String(work.id) }}>
                    <span className="cat-hot-rank">{String(index + 1).padStart(2, '0')}</span>
                    <span className="cat-hot-copy">
                      <strong>{work.short_title?.trim() || work.title}</strong>
                      <em>{DEPARTMENT_BY_SLUG[work.department].name} · {work.unit}</em>
                    </span>
                    <span className="cat-hot-count">{work.reads ?? 0}</span>
                  </Link>
                </li>
              ))}
            </ol>
          </section>

          <section className="cat-side-panel">
            <div className="cat-side-head">
              <h2><MessageCircle size={16} aria-hidden /> {en ? 'Happening' : '正在发生'}</h2>
              <Link to="/forum">更多 →</Link>
            </div>
            <ul className="cat-topic-list">
              {latestTopics.length > 0 ? latestTopics.map((topic) => (
                <li key={topic.id}>
                  <Link to="/forum/$topicId" params={{ topicId: String(topic.id) }}>
                    <strong>{topic.title}</strong>
                    <em>{topic.unit} · {topic.reply_count} 回复</em>
                  </Link>
                </li>
              )) : (
                <li className="cat-topic-empty">这个部门暂时没有近期讨论。</li>
              )}
            </ul>
            <Link to="/departments" className="cat-side-more">探索六部档案馆 <ArrowRight size={14} aria-hidden /></Link>
          </section>

          <section className="cat-side-panel cat-side-quote">
            <Bookmark size={15} aria-hidden />
            <p>让知识在更明亮的午夜继续生长。</p>
          </section>
        </aside>
      </div>
    </div>
  )
}

function ViewSwitcher({
  value,
  onChange,
}: {
  value: 'list' | 'index'
  onChange: (view: 'list' | 'index') => void
}) {
  return (
    <div
      className="inline-flex rounded-lg border p-0.5 text-sm"
      role="group"
      aria-label="切换视图"
    >
      {(['index', 'list'] as const).map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={cn(
            'rounded-md px-3.5 py-1.5 transition-colors',
            value === v
              ? 'bg-primary font-medium text-primary-foreground'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {v === 'index' ? '索引' : '列表'}
        </button>
      ))}
    </div>
  )
}

// 目录搜索：350ms 防抖的「输入即搜」，回车立即提交。
// 为什么防抖而不是每次击键都发请求：目录查询是聚合接口，逐键请求
// 会放大后端压力；比回车触发多的价值是无需学习成本的即时反馈。
// 筛选只露一层：搜索 + 话题快捷筛选；类型、分区、年份、作者收进“更多筛选”。
function Filters({
  search,
  updateSearch,
  track,
  resultTotal,
  onShuffle,
  viewMode,
  onViewChange,
}: {
  search: CatalogSearch
  updateSearch: (patch: Partial<CatalogSearch>) => void
  track?: 'paper' | 'essay'
  resultTotal?: number
  onShuffle?: () => void
  viewMode: 'list' | 'index'
  onViewChange: (view: 'list' | 'index') => void
}) {
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const mobileCommit = useRef<(() => boolean) | null>(null)
  const advancedActive = [
    search.type,
    search.section,
    search.year,
    search.year_from,
    search.year_to,
    search.author,
    search.owner,
  ].filter(Boolean).length
  const mobileActive = advancedActive + (search.discipline ? 1 : 0)

  // 清掉筛选，但保留检索词、轨道与排序：用户点“清除筛选”是想看全量，
  // 不是想丢掉刚才搜的词或正在看的视图。
  const clearFilters = () => {
    updateSearch({
      type: undefined,
      section: undefined,
      year: undefined,
      year_from: undefined,
      year_to: undefined,
      author: undefined,
      owner: undefined,
      discipline: undefined,
      genre: undefined,
      page: 1,
    })
  }

  const activeChips: { key: string; label: string; patch: Partial<CatalogSearch> }[] = []
  if (search.type) {
    activeChips.push({
      key: 'type',
      label: `类型：${TYPE_OPTIONS.find((option) => option.value === search.type)?.label ?? search.type}`,
      patch: { type: undefined },
    })
  }
  if (search.section) {
    activeChips.push({
      key: 'section',
      label: `分区：${ARTICLE_SECTION_OPTIONS.find((option) => option.value === search.section)?.label ?? search.section}`,
      patch: { section: undefined },
    })
  }
  if (search.year) activeChips.push({ key: 'year', label: `年份：${search.year}`, patch: { year: undefined } })
  if (search.year_from || search.year_to) {
    activeChips.push({
      key: 'year-range',
      label: search.year_from && search.year_to
        ? `年份：${search.year_from}–${search.year_to}`
        : search.year_from
          ? `${search.year_from} 年起`
          : `截至 ${search.year_to}`,
      patch: { year_from: undefined, year_to: undefined },
    })
  }
  if (search.author) activeChips.push({ key: 'author', label: `作者：${search.author}`, patch: { author: undefined } })
  if (search.discipline) activeChips.push({ key: 'discipline', label: `话题：${search.discipline}`, patch: { discipline: undefined } })

  return (
    <div className="browse-tools">
      {search.owner ? (
        <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
          <span>
            只看 <span className="font-medium text-foreground">@{search.owner}</span> 名下公开的作品
          </span>
          <button
            type="button"
            onClick={() => updateSearch({ owner: undefined, page: 1 })}
            className="text-primary underline-offset-2 hover:underline"
          >
            清除
          </button>
        </div>
      ) : null}
      {/* 手机只露“最新 + 筛选”；排序、视图、话题和高级条件收进弹层。 */}
      <div className="flex items-center gap-2 sm:hidden">
        <Button
          type="button"
          variant={search.sort === 'latest' ? 'default' : 'outline'}
          size="sm"
          className="h-9 shrink-0 px-3 text-xs"
          onClick={() => updateSearch({ sort: 'latest', page: 1 })}
          aria-label="按最近更新排序"
        >
          最新
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9 shrink-0 gap-1.5 px-3 text-xs"
          onClick={() => setMobileOpen(true)}
          aria-label="打开筛选"
        >
          <SlidersHorizontal className="h-4 w-4" />
          筛选
          {mobileActive > 0 && (
            <span className="rounded-full bg-primary px-1.5 text-[10px] text-primary-foreground">
              {mobileActive}
            </span>
          )}
        </Button>
        {onShuffle && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 shrink-0 gap-1 px-2.5 text-xs"
            onClick={onShuffle}
            aria-label="随机换一批"
            title="随机换一批"
          >
            <RefreshCw className="h-4 w-4" />
            换一批
          </Button>
        )}
      </div>

      <div className="hidden flex-wrap items-center gap-2 sm:flex">
        <Button
          type="button"
          variant={search.sort === 'latest' ? 'default' : 'outline'}
          size="sm"
          className="h-9 shrink-0 px-3 text-xs"
          onClick={() => updateSearch({ sort: 'latest', page: 1 })}
          aria-label="按最近更新排序"
        >
          最新
        </Button>
        <Button
          type="button"
          variant={search.sort === 'popular' ? 'default' : 'outline'}
          size="sm"
          className="h-9 shrink-0 px-3 text-xs"
          onClick={() => updateSearch({ sort: 'popular', page: 1 })}
          aria-label="按阅读量排序"
          title="按有人真读过的次数排序"
        >
          最多阅读
        </Button>
        <Button
          type="button"
          variant={search.sort === 'discussed' ? 'default' : 'outline'}
          size="sm"
          className="h-9 shrink-0 px-3 text-xs"
          onClick={() => updateSearch({ sort: 'discussed', page: 1 })}
          aria-label="按讨论量排序"
          title="按围绕作品发起的讨论与回复排序"
        >
          最多讨论
        </Button>
        {onShuffle && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 shrink-0 gap-1 px-3 text-xs"
            onClick={onShuffle}
            aria-label="随机换一批"
            title="随机换一批"
          >
            <RefreshCw className="h-4 w-4" />
            换一批
          </Button>
        )}
        <ViewSwitcher value={viewMode} onChange={onViewChange} />
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="relative h-9 shrink-0 gap-1.5 px-3 text-xs"
          onClick={() => setAdvancedOpen((v) => !v)}
          aria-expanded={advancedOpen}
        >
          <SlidersHorizontal className="h-4 w-4" />
          更多筛选
          {advancedActive > 0 && (
            <span className="rounded-full bg-primary px-1.5 text-[10px] text-primary-foreground">
              {advancedActive}
            </span>
          )}
        </Button>
      </div>

      {activeChips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="已启用的筛选">
          {activeChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={() => updateSearch({ ...chip.patch, page: 1 })}
              className="inline-flex items-center gap-1 rounded-full border bg-muted/40 px-2.5 py-1 text-xs text-foreground/80 transition-colors hover:border-primary/40 hover:text-foreground"
              aria-label={`移除筛选：${chip.label}`}
            >
              {chip.label}
              <X className="h-3 w-3" />
            </button>
          ))}
          <button
            type="button"
            onClick={clearFilters}
            className="px-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
          >
            清除全部
          </button>
        </div>
      )}

      {advancedOpen && (
        <div className="browse-advanced hidden sm:block">
          <AdvancedFilters search={search} updateSearch={updateSearch} />
        </div>
      )}

      <Dialog open={mobileOpen} onOpenChange={setMobileOpen}>
        <DialogContent className="max-h-[86dvh] max-w-md overflow-y-auto max-sm:top-16 max-sm:max-h-[calc(100dvh-8rem)] max-sm:translate-y-0">
          <DialogHeader>
            <DialogTitle>筛选作品</DialogTitle>
          </DialogHeader>
          <div className="space-y-5">
            <section className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">排序</p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant={search.sort === 'latest' ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => updateSearch({ sort: 'latest', page: 1 })}
                >
                  最近更新
                </Button>
                <Button
                  type="button"
                  variant={search.sort === 'issue' ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => updateSearch({ sort: 'issue', page: 1 })}
                >
                  合集顺序
                </Button>
                <Button
                  type="button"
                  variant={search.sort === 'popular' ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => updateSearch({ sort: 'popular', page: 1 })}
                >
                  最多阅读
                </Button>
                <Button
                  type="button"
                  variant={search.sort === 'discussed' ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => updateSearch({ sort: 'discussed', page: 1 })}
                >
                  最多讨论
                </Button>
                {onShuffle && (
                  <Button type="button" variant="outline" size="sm" onClick={onShuffle}>
                    <RefreshCw className="mr-1 h-4 w-4" />
                    随机换一批
                  </Button>
                )}
              </div>
            </section>

            <section className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">视图</p>
              <ViewSwitcher value={viewMode} onChange={onViewChange} />
            </section>

            <section className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">按话题</p>
              <DisciplineChips search={search} updateSearch={updateSearch} track={track} resultTotal={resultTotal} />
            </section>

            <section className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">更多条件</p>
              <AdvancedFilters
                search={search}
                updateSearch={updateSearch}
                bindCommit={(commit) => {
                  mobileCommit.current = commit
                }}
              />
            </section>
          </div>
          <DialogFooter className="sticky bottom-0 z-10 -mx-6 -mb-6 gap-2 border-t bg-background px-6 py-3">
            {mobileActive > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="shrink-0"
                onPointerDown={(event) => {
                  event.preventDefault()
                  clearFilters()
                  setMobileOpen(false)
                }}
                onClick={() => {
                  clearFilters()
                  setMobileOpen(false)
                }}
              >
                清除筛选
              </Button>
            )}
            <Button
              type="button"
              className="flex-1"
              onPointerDown={(event) => {
                // 先阻止焦点离开再提交：否则 blur 触发的路由更新可能
                // 在 click 之前把弹层重建，看起来像“点了没反应”。
                event.preventDefault()
                if (mobileCommit.current?.() !== false) setMobileOpen(false)
              }}
              onClick={() => {
                if (mobileCommit.current?.() !== false) setMobileOpen(false)
              }}
            >
              看结果
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// 高级筛选：默认收起，避免打开页面先看到一面筛选墙。
function AdvancedFilters({
  search,
  updateSearch,
  bindCommit,
}: {
  search: CatalogSearch
  updateSearch: (patch: Partial<CatalogSearch>) => void
  bindCommit?: (commit: () => boolean) => void
}) {
  const uid = useId()
  const root = useRef<HTMLDivElement>(null)
  const [yearFrom, setYearFrom] = useState(search.year_from != null ? String(search.year_from) : '')
  const [yearTo, setYearTo] = useState(search.year_to != null ? String(search.year_to) : '')
  const [author, setAuthor] = useState(search.author ?? '')
  const [error, setError] = useState('')

  // URL 是唯一事实来源，但光标还在表单里时不要回写：
  // 从起始年份 Tab 到结束年份会先提交一次起始年份，若这时按 URL 重置，
  // 刚输入的结束年份会被抹掉，用户看到“填了却没生效”。离开表单后
  //（点清除筛选、浏览器后退）再同步，既保留草稿也不丢外部变化。
  useEffect(() => {
    if (root.current?.contains(document.activeElement)) return
    setYearFrom(search.year_from != null ? String(search.year_from) : '')
    setYearTo(search.year_to != null ? String(search.year_to) : '')
    setAuthor(search.author ?? '')
    setError('')
  }, [search.year_from, search.year_to, search.author])

  const parseYear = (value: string): number | undefined | null => {
    const text = value.trim()
    if (!text) return undefined
    const parsed = Number(text)
    if (!Number.isInteger(parsed) || parsed < 1000 || parsed > 2100) return null
    return parsed
  }

  const commit = (): boolean => {
    const nextFrom = parseYear(yearFrom)
    const nextTo = parseYear(yearTo)
    if (nextFrom === null) {
      setError('起始年份请填 1000–2100 之间的整数')
      return false
    }
    if (nextTo === null) {
      setError('结束年份请填 1000–2100 之间的整数')
      return false
    }
    if (nextFrom != null && nextTo != null && nextFrom > nextTo) {
      setError('起始年份不能晚于结束年份')
      return false
    }
    const nextAuthor = author.trim() || undefined
    setError('')
    if (
      nextFrom === search.year_from &&
      nextTo === search.year_to &&
      nextAuthor === (search.author || undefined)
    ) {
      return true
    }
    updateSearch({
      year_from: nextFrom,
      year_to: nextTo,
      author: nextAuthor,
      page: 1,
    })
    return true
  }

  useEffect(() => {
    bindCommit?.(commit)
  })

  // Enter 只负责离开输入框；真正的提交统一走 onBlur。这样手机键盘上的
  // “完成”和点弹层底部的“看结果”都会落在同一条路径上，不会出现
  // “填了年份却没生效”的假筛选。
  const onFieldKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    event.currentTarget.blur()
  }

  const yearInvalid = Boolean(error)

  return (
    <div ref={root} className="grid grid-cols-1 gap-3 md:grid-cols-4">
      <div className="space-y-1.5">
        <label htmlFor={`${uid}-type`} className="text-xs text-muted-foreground">类型</label>
        <Select
          value={search.type ?? 'all'}
          onValueChange={(v) =>
            updateSearch({
              type: v === 'all' ? undefined : (v as ResourceType),
              page: 1,
            })
          }
        >
          <SelectTrigger id={`${uid}-type`} className="w-full" aria-label="类型">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TYPE_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`${uid}-section`} className="text-xs text-muted-foreground">分区</label>
        <Select
          value={search.section ?? 'all'}
          onValueChange={(v) =>
            updateSearch({ section: v === 'all' ? undefined : v, page: 1 })
          }
        >
          <SelectTrigger id={`${uid}-section`} className="w-full" aria-label="分区">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部分区</SelectItem>
            {ARTICLE_SECTION_OPTIONS.map((section) => (
              <SelectItem key={section.value} value={section.value}>
                {section.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`${uid}-year-from`} className="text-xs text-muted-foreground">年份区间</label>
        <div className="flex items-center gap-2">
          <Input
            id={`${uid}-year-from`}
            type="number"
            inputMode="numeric"
            min={1000}
            max={2100}
            step={1}
            placeholder="起"
            value={yearFrom}
            onChange={(event) => setYearFrom(event.target.value)}
            onBlur={commit}
            onKeyDown={onFieldKeyDown}
            aria-label="起始年份"
            aria-invalid={yearInvalid || undefined}
            aria-describedby={error ? `${uid}-year-error` : undefined}
          />
          <span className="text-xs text-muted-foreground">—</span>
          <Input
            id={`${uid}-year-to`}
            type="number"
            inputMode="numeric"
            min={1000}
            max={2100}
            step={1}
            placeholder="止"
            value={yearTo}
            onChange={(event) => setYearTo(event.target.value)}
            onBlur={commit}
            onKeyDown={onFieldKeyDown}
            aria-label="结束年份"
            aria-invalid={yearInvalid || undefined}
            aria-describedby={error ? `${uid}-year-error` : undefined}
          />
        </div>
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`${uid}-author`} className="text-xs text-muted-foreground">作者</label>
        <Input
          id={`${uid}-author`}
          placeholder="如 张 / Smith"
          value={author}
          onChange={(event) => setAuthor(event.target.value)}
          onBlur={commit}
          onKeyDown={onFieldKeyDown}
          maxLength={80}
          aria-label="作者"
        />
      </div>
      {error ? (
        <p id={`${uid}-year-error`} className="text-xs text-destructive md:col-span-4" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}

// 话题快捷筛选，
// 带篇数计数，点击即筛。超过 8 个时默认收起一排展开按钮 ——
// 已选中的话题即使排在收起区也会补显出来，不让筛选条件"隐身"。
const CHIP_COLLAPSE_AT = 8

function DisciplineChips({
  search,
  updateSearch,
  track,
  resultTotal,
}: {
  search: CatalogSearch
  updateSearch: (patch: Partial<CatalogSearch>) => void
  track?: 'paper' | 'essay'
  resultTotal?: number
}) {
  const { data: stats } = useCatalogStats(track, track === 'paper' ? search.kind ?? 'serious' : undefined)
  // 叠加了年份、作者等条件时，存量数字对不上点开后的列表，只留话题名。
  const exact = !(search.type || search.genre || search.section || search.year || search.year_from || search.year_to
    || search.author || search.doi || search.clc || search.volume || search.issue_id)
  const [expanded, setExpanded] = useState(false)
  const disciplines = useMemo(
    () => Object.entries(stats?.by_discipline ?? {}).sort((a, b) => b[1] - a[1]),
    [stats],
  )
  // 按作者账号过滤时，话题 chip 的计数来自全站 stats，继续显示会出现
  // “共 251 篇”旁边写着“全部 273”的矛盾。作者页只保留上方筛选条。
  if (search.owner) return null
  // 搜索态下研究方向 chip 的计数是“全站存量”，与命中数无关，
  // 继续展示会让人以为“心理学 38 条”就是搜索结果。这里换成结果概览。
  if (search.q) {
    return (
      <div className="mb-4 flex flex-wrap items-center gap-2" role="group" aria-label="搜索结果概览">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-primary bg-primary px-3 py-1 text-xs text-primary-foreground">
          结果
          <span className="tabular-nums">{resultTotal ?? 0}</span>
        </span>
        <button
          type="button"
          onClick={() => updateSearch({ q: undefined, page: 1 })}
          className="inline-flex items-center gap-1 rounded-full border border-dashed px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
        >
          清除搜索
        </button>
      </div>
    )
  }

  if (disciplines.length === 0) return null

  const collapsed = !expanded && disciplines.length > CHIP_COLLAPSE_AT
  const visible = collapsed ? disciplines.slice(0, CHIP_COLLAPSE_AT) : [...disciplines]
  if (collapsed && search.discipline) {
    const idx = disciplines.findIndex(([name]) => name === search.discipline)
    if (idx >= CHIP_COLLAPSE_AT) visible.push(disciplines[idx])
  }
  const hiddenCount = Math.max(0, disciplines.length - visible.length)

  const chipCls = (active: boolean) =>
    cn(
      'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors',
      active
        ? 'border-primary bg-primary text-primary-foreground'
        : 'bg-card text-foreground/80 hover:border-primary/40 hover:text-foreground',
    )

  return (
    <>
    <div className="mb-4 flex flex-wrap items-center gap-1.5" role="group" aria-label="按话题快速筛选">
      <button
        type="button"
        className={chipCls(!search.discipline)}
        onClick={() => updateSearch({ discipline: undefined, page: 1 })}
      >
        全部
        {exact && <span className="tabular-nums opacity-60">{stats?.total ?? '…'}</span>}
      </button>
      {visible.map(([name, count]) => (
        <button
          key={name}
          type="button"
          className={chipCls(search.discipline === name)}
          onClick={() => updateSearch({ discipline: name, page: 1 })}
        >
          {name}
          {exact && <span className="tabular-nums opacity-60">{count}</span>}
        </button>
      ))}
      {collapsed && (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="inline-flex items-center gap-1 rounded-full border border-dashed px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
          aria-expanded={false}
        >
          更多 {hiddenCount} 个话题
          <ChevronDown className="h-3 w-3" />
        </button>
      )}
      {expanded && disciplines.length > CHIP_COLLAPSE_AT && (
        <button
          type="button"
          onClick={() => setExpanded(false)}
          className="inline-flex items-center gap-1 rounded-full border border-dashed px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
          aria-expanded
        >
          收起
          <ChevronDown className="h-3 w-3 rotate-180" />
        </button>
      )}
    </div>
    </>
  )
}
