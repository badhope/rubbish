import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight, BookOpen, Building2, Compass, Hash, RotateCcw, Search, X } from 'lucide-react'
import { EChart, type EChartOption } from '@/components/charts/echart'
import { useDisciplines } from '@/hooks/api/use-submissions'
import { useIsMobile } from '@/hooks/use-is-mobile'
import { departmentBySlug } from '@/lib/departments'
import { useLang } from '@/lib/i18n'
import { useSceneTheme } from '@/components/theme-provider'
import { cn } from '@/lib/utils'
import type { DepartmentWork } from '@/hooks/api/use-departments'
import {
  ATLAS_CATEGORIES,
  buildAtlasGraph,
  filterAtlasGraph,
  type AtlasNode,
  type AtlasNodeKind,
} from '@/components/atlas/knowledge-graph-data'

function cssVar(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
}

/** 读取当前主题 token 给 canvas 用；显式带上主题参数让调用方依赖可被 lint 理解。 */
function readChartColors(resolvedTheme: string, palette: string, tick: number) {
  void resolvedTheme
  void palette
  void tick
  return {
    foreground: cssVar('--foreground', '#17191d'),
    muted: cssVar('--muted-foreground', '#60636d'),
    border: cssVar('--border', '#dedfe2'),
    primary: cssVar('--primary', '#254fa6'),
    absurd: cssVar('--absurd', '#9b6e17'),
    chart5: cssVar('--chart-5', '#576b80'),
  }
}

const KIND_ICON: Record<AtlasNodeKind, typeof Building2> = {
  department: Building2,
  discipline: Compass,
  tag: Hash,
  work: BookOpen,
}

export function KnowledgeGraph({ works }: { works: DepartmentWork[] }) {
  const en = useLang() === 'en'
  const isMobile = useIsMobile()
  const { resolvedTheme, palette } = useSceneTheme()
  const disciplinesQ = useDisciplines()
  const [mode, setMode] = useState<'full' | 'skeleton'>('full')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [layoutNonce, setLayoutNonce] = useState(0)

  const disciplineSlug = useMemo(
    () => new Map((disciplinesQ.data ?? []).map((item) => [item.name, item.slug])),
    [disciplinesQ.data],
  )

  const baseGraph = useMemo(
    () =>
      buildAtlasGraph(works, {
        mode,
        maxWorks: isMobile ? 44 : 72,
        maxTags: isMobile ? 24 : 32,
        maxDisciplines: 18,
      }),
    [works, mode, isMobile],
  )
  const graph = useMemo(() => filterAtlasGraph(baseGraph, query), [baseGraph, query])
  const selectedNode = useMemo(
    () => (selectedId ? graph.nodes.find((node) => node.id === selectedId) ?? null : null),
    [graph.nodes, selectedId],
  )

  const labels = useMemo(
    () =>
      en
        ? {
            search: 'Search nodes',
            placeholder: 'Search a work, tag, field or department…',
            full: 'Full map',
            skeleton: 'Topic skeleton',
            relayout: 'Relayout',
            nodes: 'nodes',
            links: 'links',
            emptySearch: 'No node matches that word. Try a shorter term.',
            emptyWorks: 'No public works yet. The graph appears once works are published.',
            hint: 'Drag to pan · scroll to zoom · click a node for details',
            pick: 'Click a node to see what it is connected to.',
            graphAria: 'Knowledge graph of departments, fields, tags and works',
            work: 'Work',
            department: 'Department',
            discipline: 'Field',
            tag: 'Tag',
            worksCount: 'works',
          }
        : {
            search: '搜索图谱',
            placeholder: '搜作品、标签、方向或部门…',
            full: '全景关联',
            skeleton: '主题骨架',
            relayout: '重新聚拢',
            nodes: '个节点',
            links: '条关联',
            emptySearch: '没有匹配的节点，换个短一点的词试试。',
            emptyWorks: '还没有公开作品，图谱会在作品发表后长出来。',
            hint: '拖动平移 · 滚轮缩放 · 点节点看详情',
            pick: '点一个节点，看看它和什么连在一起。',
            graphAria: '主题图谱：部门、方向、标签和作品的关系图',
            work: '作品',
            department: '部门',
            discipline: '方向',
            tag: '标签',
            worksCount: '篇作品',
          },
    [en],
  )

  const handleClick = useCallback((params: unknown) => {
    const data = (params as { data?: { id?: unknown } } | null)?.data
    if (data && typeof data.id === 'string') setSelectedId(data.id)
  }, [])

  // ThemeProvider 在 effect 里写 class/data-palette；等下一帧再读 CSS 变量，避免图表拿旧色。
  const [themeTick, setThemeTick] = useState(0)
  useEffect(() => {
    const frame = requestAnimationFrame(() => setThemeTick((value) => value + 1))
    return () => cancelAnimationFrame(frame)
  }, [resolvedTheme, palette])
  const colors = useMemo(
    () => readChartColors(resolvedTheme, palette, themeTick),
    [resolvedTheme, palette, themeTick],
  )

  const option = useMemo<EChartOption>(() => {
    const { foreground, muted, border, primary, absurd, chart5 } = colors
    const categories = ATLAS_CATEGORIES.map((item, index) => ({
      name: en ? item.en : item.zh,
      itemStyle: { color: [primary, primary, absurd, chart5][index] },
    }))
    const lines = graph.links.map((link) => ({
      ...link,
      lineStyle: { width: 0.8 + Math.min(3, Math.log2(link.value + 1) * 0.7), opacity: 0.32 },
    }))
    return {
      animationDuration: 600,
      animationDurationUpdate: 350,
      tooltip: {
        trigger: 'item',
        confine: true,
        renderMode: 'richText',
        textStyle: { color: foreground, fontSize: 12 },
        formatter: (params: unknown) => {
          const raw = (params as { data?: AtlasNode } | null)?.data
          if (!raw) return ''
          const kind = raw.nodeKind === 'work' ? labels.work : raw.nodeKind === 'department' ? labels.department : raw.nodeKind === 'discipline' ? labels.discipline : labels.tag
          const count = raw.nodeKind === 'work' ? `${raw.value - 1} 热度` : `${raw.value} ${labels.worksCount}`
          const extra = raw.nodeKind === 'work' && raw.authors?.length ? `\n${raw.authors.slice(0, 3).join('、')}${raw.authors.length > 3 ? ' 等' : ''}` : ''
          return `${kind} · ${raw.title}\n${count}${extra}`
        },
      },
      legend: {
        show: true,
        bottom: 2,
        left: 'center',
        icon: 'circle',
        itemWidth: 9,
        itemHeight: 9,
        itemGap: isMobile ? 10 : 18,
        textStyle: { color: muted, fontSize: 11 },
        data: categories.map((item) => item.name),
      },
      series: [
        {
          type: 'graph',
          layout: 'force',
          roam: true,
          draggable: true,
          data: graph.nodes,
          links: lines,
          categories,
          top: 18,
          bottom: 38,
          left: 10,
          right: 10,
          force: {
            repulsion: isMobile ? 150 : 250,
            edgeLength: isMobile ? [38, 86] : [50, 125],
            gravity: 0.075,
            friction: 0.22,
          },
          scaleLimit: { min: 0.45, max: 3.2 },
          label: {
            show: true,
            color: foreground,
            fontSize: isMobile ? 10 : 11,
            formatter: (params: unknown) => {
              const node = (params as { data?: AtlasNode } | null)?.data
              if (!node) return ''
              return node.nodeKind === 'work' ? node.title : node.name
            },
          },
          labelLayout: { hideOverlap: true },
          lineStyle: { color: border, curveness: 0.12 },
          emphasis: {
            focus: 'adjacency',
            lineStyle: { width: 2, opacity: 0.7, color: primary },
          },
          blur: {
            itemStyle: { opacity: 0.18 },
            lineStyle: { opacity: 0.04 },
          },
          itemStyle: { borderWidth: 1 },
          selectedMode: 'single',
        },
      ],
    }
  }, [graph, en, isMobile, labels, colors]);

  const selectedWork = selectedNode?.nodeKind === 'work' ? works.find((item) => item.id === selectedNode.refId) : undefined
  const SelectedIcon = selectedNode ? KIND_ICON[selectedNode.nodeKind] : null
  const disciplineSlugValue = selectedNode?.nodeKind === 'discipline' ? disciplineSlug.get(selectedNode.refKey ?? '') : undefined
  const department = selectedNode?.nodeKind === 'department' ? departmentBySlug(selectedNode.refKey ?? '') : undefined

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative w-full min-w-0 sm:w-64 sm:flex-none">
            <span className="sr-only">{labels.search}</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={labels.placeholder}
              className="h-9 w-full rounded-md border bg-background pl-8 pr-8 text-[13px] outline-none placeholder:text-muted-foreground focus:border-primary/60"
            />
            {query ? (
              <button type="button" onClick={() => setQuery('')} aria-label={en ? 'Clear search' : '清空搜索'} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground">
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </label>
          <div className="inline-flex rounded-md border bg-muted/40 p-0.5" role="group" aria-label={en ? 'Graph scope' : '图谱范围'}>
            {([
              ['full', labels.full],
              ['skeleton', labels.skeleton],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={mode === key}
                onClick={() => { setMode(key); setSelectedId(null) }}
                className={cn(
                  'min-h-8 rounded px-3 text-[12px] font-medium transition-colors',
                  mode === key ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setLayoutNonce((value) => value + 1)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-md border px-3 text-[12px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            {labels.relayout}
          </button>
        </div>
        <p className="text-[11px] text-muted-foreground">
          {graph.nodes.length} {labels.nodes} · {graph.links.length} {labels.links}
          <span className="mx-1.5 opacity-40">|</span>
          {labels.hint}
        </p>
      </div>

      {works.length === 0 ? (
        <p className="rounded-lg border border-dashed px-4 py-12 text-center text-sm text-muted-foreground">{labels.emptyWorks}</p>
      ) : graph.nodes.length === 0 ? (
        <p className="rounded-lg border border-dashed px-4 py-12 text-center text-sm text-muted-foreground">{labels.emptySearch}</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="overflow-hidden rounded-lg border bg-background/60">
            <EChart
              key={layoutNonce}
              option={option}
              height={isMobile ? 430 : 620}
              ariaLabel={labels.graphAria}
              onClick={handleClick}
            />
          </div>
          <aside className="rounded-lg border bg-card p-4" aria-live="polite">
            {selectedNode && SelectedIcon ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                  <SelectedIcon className="h-3.5 w-3.5" aria-hidden="true" />
                  {selectedNode.nodeKind === 'work' ? labels.work : selectedNode.nodeKind === 'department' ? labels.department : selectedNode.nodeKind === 'discipline' ? labels.discipline : labels.tag}
                </div>
                <h2 className="break-words font-heading text-lg font-semibold leading-snug" data-i18n-skip>
                  {selectedNode.title}
                </h2>
                {selectedNode.nodeKind === 'work' ? (
                  <>
                    <p className="text-[12px] leading-6 text-muted-foreground">
                      {[selectedNode.year, selectedNode.discipline, selectedWork?.department && (en ? selectedWork.department : departmentBySlug(selectedWork.department)?.name)].filter(Boolean).join(' · ')}
                    </p>
                    {selectedNode.authors?.length ? <p className="text-[12px] leading-6 text-muted-foreground" data-i18n-skip>{selectedNode.authors.slice(0, 4).join('、')}{selectedNode.authors.length > 4 ? ' 等' : ''}</p> : null}
                    {selectedNode.abstract ? <p className="line-clamp-4 text-[12px] leading-6 text-muted-foreground" data-i18n-skip>{selectedNode.abstract}</p> : null}
                    {selectedNode.tags?.length ? (
                      <div className="flex flex-wrap gap-1.5">
                        {selectedNode.tags.slice(0, 5).map((tag) => (
                          <Link key={tag} to="/tags/$tag" params={{ tag }} className="rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground hover:border-primary/40 hover:text-primary" data-i18n-skip>
                            {tag}
                          </Link>
                        ))}
                      </div>
                    ) : null}
                    <Link to="/catalog/$resourceId" params={{ resourceId: String(selectedNode.refId) }} className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-[13px] font-medium text-primary-foreground hover:opacity-90">
                      {en ? 'Read this work' : '阅读这篇作品'}
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </>
                ) : selectedNode.nodeKind === 'department' && department ? (
                  <>
                    <p className="text-[12px] leading-6 text-muted-foreground" data-i18n-skip>{en ? selectedNode.unit : department.tagline}</p>
                    <p className="text-[12px] leading-6 text-muted-foreground" data-i18n-skip>{en ? department.blurb : department.mission}</p>
                    <p className="text-[12px] text-muted-foreground">{selectedNode.value} {labels.worksCount}</p>
                    <Link to="/departments/$slug" params={{ slug: department.slug }} className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-[13px] font-medium text-primary-foreground hover:opacity-90">
                      {en ? 'Open department' : '进入这个部门'}
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </>
                ) : selectedNode.nodeKind === 'discipline' ? (
                  <>
                    <p className="text-[12px] text-muted-foreground">{selectedNode.value} {labels.worksCount}</p>
                    {disciplineSlugValue ? (
                      <Link to="/fields/$slug" params={{ slug: disciplineSlugValue }} className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-[13px] font-medium text-primary-foreground hover:opacity-90">
                        {en ? 'Browse field' : '进入方向页'}
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    ) : (
                      <Link to="/catalog" search={{ discipline: selectedNode.refKey } as never} className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-[13px] font-medium text-primary-foreground hover:opacity-90">
                        {en ? 'Browse works' : '按方向看作品'}
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    )}
                  </>
                ) : (
                  <>
                    <p className="text-[12px] text-muted-foreground">{selectedNode.value} {labels.worksCount}</p>
                    <Link to="/tags/$tag" params={{ tag: selectedNode.refKey ?? selectedNode.title }} className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-[13px] font-medium text-primary-foreground hover:opacity-90">
                      {en ? 'Browse tag' : '看这个标签'}
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </>
                )}
              </div>
            ) : (
              <div className="flex h-full min-h-40 flex-col justify-center gap-2 text-sm leading-6 text-muted-foreground">
                <p>{labels.pick}</p>
                <p className="text-[12px]">{labels.hint}</p>
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  )
}
