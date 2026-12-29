import { DEPARTMENTS, type DepartmentSlug } from '@/lib/departments'

export type AtlasNodeKind = 'department' | 'discipline' | 'tag' | 'work'

export interface AtlasWorkInput {
  id: number
  title: string
  short_title?: string | null
  authors?: string[] | null
  year?: number | null
  discipline?: string | null
  tags?: string[] | null
  department: DepartmentSlug
  unit?: string
  abstract?: string | null
  reads?: number | null
  downloads?: number | null
  saves?: number | null
}

export interface AtlasNode {
  id: string
  name: string
  title: string
  nodeKind: AtlasNodeKind
  category: number
  value: number
  symbolSize: number
  itemStyle: { color: string; borderColor?: string; borderWidth?: number }
  label: { show: boolean; position?: 'right' | 'inside'; fontSize?: number; fontWeight?: number | string }
  emphasis: { label: { show: boolean; fontSize?: number }; scale?: number }
  refId?: number
  refKey?: string
  department?: DepartmentSlug
  unit?: string
  year?: number
  authors?: string[]
  discipline?: string
  tags?: string[]
  abstract?: string | null
}

export interface AtlasLink {
  source: string
  target: string
  value: number
  lineStyle?: { width?: number; opacity?: number }
}

export interface AtlasGraph {
  nodes: AtlasNode[]
  links: AtlasLink[]
}

export interface AtlasGraphOptions {
  mode: 'full' | 'skeleton'
  maxWorks: number
  maxTags: number
  maxDisciplines: number
}

/** 节点类别：与 ECharts legend/categories 一一对应。 */
export const ATLAS_CATEGORIES = [
  { name: '部门', zh: '部门', en: 'Department' },
  { name: '方向', zh: '方向', en: 'Field' },
  { name: '标签', zh: '标签', en: 'Tag' },
  { name: '作品', zh: '作品', en: 'Work' },
] as const

// 部门主题色与部门页保持一致；标签用淡金、方向用主色，作品继承部门色。
const DEPARTMENT_COLOR: Record<DepartmentSlug, string> = Object.fromEntries(
  DEPARTMENTS.map((item) => [item.slug, item.accent]),
) as Record<DepartmentSlug, string>

const TAG_COLOR = '#b88d46'
const DISCIPLINE_COLOR = '#254fa6'

function cleanDiscipline(value: string | null | undefined): string {
  return (value ?? '').trim()
}

function cleanTags(value: string[] | null | undefined): string[] {
  return Array.from(new Set((value ?? []).map((tag) => tag.trim()).filter(Boolean)))
}

function popularity(work: AtlasWorkInput): number {
  return (work.reads ?? 0) + (work.downloads ?? 0) * 3 + (work.saves ?? 0) * 2
}

function truncate(value: string, max = 18): string {
  const clean = value.trim()
  return clean.length > max ? `${clean.slice(0, max)}…` : clean
}

function edgeKey(source: string, target: string): string {
  return `${source}\u0000${target}`
}

function addLink(links: AtlasLink[], seen: Set<string>, source: string, target: string, value: number): void {
  if (source === target) return
  const key = edgeKey(source, target)
  if (seen.has(key)) return
  seen.add(key)
  links.push({ source, target, value })
}

function keepConnected(graph: AtlasGraph): AtlasGraph {
  if (graph.nodes.length === 0) return graph
  const degree = new Map<string, number>()
  for (const link of graph.links) {
    degree.set(link.source, (degree.get(link.source) ?? 0) + 1)
    degree.set(link.target, (degree.get(link.target) ?? 0) + 1)
  }
  const nodes = graph.nodes.filter((node) => (degree.get(node.id) ?? 0) > 0)
  const ids = new Set(nodes.map((node) => node.id))
  return { nodes, links: graph.links.filter((link) => ids.has(link.source) && ids.has(link.target)) }
}

/**
 * 把六部档案馆的公开作品聚成关系图：
 * - full：部门 → 作品 → 方向/标签（默认展示，工作节点取阅读/下载/收藏加权最高的一批）
 * - skeleton：部门 → 方向 → 标签（看主题结构，不铺作品节点）
 * 纯函数，方便单测与后续复用到其他图谱入口。
 */
export function buildAtlasGraph(works: AtlasWorkInput[], options: AtlasGraphOptions): AtlasGraph {
  if (works.length === 0) return { nodes: [], links: [] }

  const departmentCounts = new Map<DepartmentSlug, number>()
  const disciplineCounts = new Map<string, number>()
  const tagCounts = new Map<string, number>()
  for (const work of works) {
    departmentCounts.set(work.department, (departmentCounts.get(work.department) ?? 0) + 1)
    const discipline = cleanDiscipline(work.discipline)
    if (discipline) disciplineCounts.set(discipline, (disciplineCounts.get(discipline) ?? 0) + 1)
    for (const tag of cleanTags(work.tags)) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1)
  }

  const topDisciplines = Array.from(disciplineCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
    .slice(0, options.maxDisciplines)
  const disciplineSet = new Set(topDisciplines.map(([name]) => name))
  const topTags = Array.from(tagCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
    .slice(0, options.maxTags)
  const tagSet = new Set(topTags.map(([tag]) => tag))
  const departmentSet = new Set(Array.from(departmentCounts.keys()))

  const nodes: AtlasNode[] = []
  const links: AtlasLink[] = []
  const seenEdges = new Set<string>()
  const nodeIds = new Set<string>()

  const addNode = (node: AtlasNode): void => {
    if (nodeIds.has(node.id)) return
    nodeIds.add(node.id)
    nodes.push(node)
  }
  const nodeId = {
    department: (slug: DepartmentSlug) => `department:${slug}`,
    discipline: (name: string) => `discipline:${name}`,
    tag: (tag: string) => `tag:${tag}`,
    work: (id: number) => `work:${id}`,
  }

  for (const department of DEPARTMENTS) {
    const count = departmentCounts.get(department.slug) ?? 0
    if (!departmentSet.has(department.slug) || count === 0) continue
    addNode({
      id: nodeId.department(department.slug),
      name: department.name,
      title: department.name,
      nodeKind: 'department',
      category: 0,
      value: count,
      symbolSize: 30 + Math.min(18, Math.sqrt(count) * 2.2),
      itemStyle: { color: DEPARTMENT_COLOR[department.slug], borderColor: 'rgba(255,255,255,.55)', borderWidth: 1 },
      label: { show: true, position: 'right', fontSize: 12, fontWeight: 600 },
      emphasis: { label: { show: true, fontSize: 12 }, scale: 1.15 },
      refKey: department.slug,
      department: department.slug,
      unit: department.name,
    })
  }

  for (const [name, count] of topDisciplines) {
    addNode({
      id: nodeId.discipline(name),
      name: name,
      title: name,
      nodeKind: 'discipline',
      category: 1,
      value: count,
      symbolSize: 18 + Math.min(18, Math.sqrt(count) * 3),
      itemStyle: { color: DISCIPLINE_COLOR, borderColor: 'rgba(255,255,255,.5)', borderWidth: 1 },
      label: { show: true, position: 'right', fontSize: 11, fontWeight: 500 },
      emphasis: { label: { show: true, fontSize: 11 }, scale: 1.15 },
      refKey: name,
      discipline: name,
    })
  }

  for (const [tag, count] of topTags) {
    addNode({
      id: nodeId.tag(tag),
      name: tag,
      title: tag,
      nodeKind: 'tag',
      category: 2,
      value: count,
      symbolSize: 9 + Math.min(15, Math.sqrt(count) * 2.4),
      itemStyle: { color: TAG_COLOR, borderColor: 'rgba(255,255,255,.55)', borderWidth: 1 },
      label: { show: true, position: 'right', fontSize: 10 },
      emphasis: { label: { show: true, fontSize: 10 }, scale: 1.15 },
      refKey: tag,
      tags: [tag],
    })
  }

  if (options.mode === 'skeleton') {
    const deptDisc = new Map<string, number>()
    const discTag = new Map<string, number>()
    for (const work of works) {
      const discipline = cleanDiscipline(work.discipline)
      const dept = work.department
      if (departmentSet.has(dept) && disciplineSet.has(discipline)) {
        const key = `${dept}\u0000${discipline}`
        deptDisc.set(key, (deptDisc.get(key) ?? 0) + 1)
      }
      if (!discipline || !disciplineSet.has(discipline)) continue
      for (const tag of cleanTags(work.tags)) {
        if (!tagSet.has(tag)) continue
        const key = `${discipline}\u0000${tag}`
        discTag.set(key, (discTag.get(key) ?? 0) + 1)
      }
    }
    for (const [key, count] of deptDisc) {
      const [dept, discipline] = key.split('\u0000')
      addLink(links, seenEdges, nodeId.department(dept as DepartmentSlug), nodeId.discipline(discipline), count)
    }
    // 每个方向只保留共现最多的 5 个标签，避免骨架图变成一团毛线。
    const perDiscipline = new Map<string, { tag: string; count: number }[]>()
    for (const [key, count] of discTag) {
      const [discipline, tag] = key.split('\u0000')
      const list = perDiscipline.get(discipline) ?? []
      list.push({ tag, count })
      perDiscipline.set(discipline, list)
    }
    for (const [discipline, list] of perDiscipline) {
      list.sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh-CN'))
      for (const { tag, count } of list.slice(0, 5)) {
        addLink(links, seenEdges, nodeId.discipline(discipline), nodeId.tag(tag), count)
      }
    }
    return keepConnected({ nodes, links })
  }

  const selectedWorks = [...works]
    .sort((a, b) => popularity(b) - popularity(a) || (b.year ?? 0) - (a.year ?? 0) || b.id - a.id)
    .slice(0, options.maxWorks)

  for (const work of selectedWorks) {
    const id = nodeId.work(work.id)
    const title = work.short_title?.trim() || work.title
    const deptColor = DEPARTMENT_COLOR[work.department] ?? DISCIPLINE_COLOR
    addNode({
      id,
      name: truncate(title, 16),
      title: work.title,
      nodeKind: 'work',
      category: 3,
      value: popularity(work) + 1,
      symbolSize: 7 + Math.min(10, Math.sqrt(popularity(work) + 1) * 0.8),
      itemStyle: { color: deptColor, borderColor: 'rgba(255,255,255,.7)', borderWidth: 1 },
      label: { show: false, position: 'right', fontSize: 10 },
      emphasis: { label: { show: true, fontSize: 10 }, scale: 1.2 },
      refId: work.id,
      refKey: String(work.id),
      department: work.department,
      unit: work.unit,
      year: work.year ?? undefined,
      authors: work.authors ?? [],
      discipline: cleanDiscipline(work.discipline) || undefined,
      tags: cleanTags(work.tags),
      abstract: work.abstract ?? null,
    })
    if (departmentSet.has(work.department)) {
      addLink(links, seenEdges, id, nodeId.department(work.department), 1)
    }
    const discipline = cleanDiscipline(work.discipline)
    if (discipline && disciplineSet.has(discipline)) {
      addLink(links, seenEdges, id, nodeId.discipline(discipline), 1)
    }
    for (const tag of cleanTags(work.tags).slice(0, 4)) {
      if (tagSet.has(tag)) addLink(links, seenEdges, id, nodeId.tag(tag), 1)
    }
  }
  return keepConnected({ nodes, links })
}

/** 关键词过滤：保留命中节点和它们的一跳邻居，让搜索不再打断全图上下文。 */
export function filterAtlasGraph(graph: AtlasGraph, query: string): AtlasGraph {
  const needle = query.trim().toLowerCase()
  if (!needle) return graph
  const matched = new Set(
    graph.nodes
      .filter((node) => `${node.title} ${node.name}`.toLowerCase().includes(needle))
      .map((node) => node.id),
  )
  if (matched.size === 0) return { nodes: [], links: [] }
  const keep = new Set(matched)
  for (const link of graph.links) {
    if (matched.has(link.source)) keep.add(link.target)
    if (matched.has(link.target)) keep.add(link.source)
  }
  return {
    nodes: graph.nodes.filter((node) => keep.has(node.id)),
    links: graph.links.filter((link) => keep.has(link.source) && keep.has(link.target)),
  }
}
