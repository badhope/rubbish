import { describe, expect, it } from 'vitest'
import { buildAtlasGraph, filterAtlasGraph, type AtlasWorkInput } from '@/components/atlas/knowledge-graph-data'

const works: AtlasWorkInput[] = [
  { id: 1, title: '大模型推理优化', discipline: '计算机科学', tags: ['人工智能', '系统'], department: 'machines', reads: 30, downloads: 5 },
  { id: 2, title: '大学生情绪来源观察', discipline: '心理学', tags: ['心理学', '调查'], department: 'field', reads: 12 },
  { id: 3, title: '古籍中的胡椒考', discipline: '历史学', tags: ['文化'], department: 'special', reads: 8 },
]

describe('buildAtlasGraph', () => {
  it('builds work nodes wired to departments, disciplines and tags', () => {
    const graph = buildAtlasGraph(works, { mode: 'full', maxWorks: 10, maxTags: 10, maxDisciplines: 10 })
    expect(graph.nodes.some((node) => node.id === 'work:1')).toBe(true)
    expect(graph.nodes.some((node) => node.id === 'department:machines')).toBe(true)
    expect(graph.nodes.some((node) => node.id === 'tag:人工智能')).toBe(true)
    expect(graph.links).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: 'work:1', target: 'department:machines' }),
      expect.objectContaining({ source: 'work:1', target: 'discipline:计算机科学' }),
      expect.objectContaining({ source: 'work:1', target: 'tag:人工智能' }),
    ]))
  })

  it('builds the skeleton without work nodes and limits tags per field', () => {
    const graph = buildAtlasGraph(works, { mode: 'skeleton', maxWorks: 10, maxTags: 10, maxDisciplines: 10 })
    expect(graph.nodes.some((node) => node.nodeKind === 'work')).toBe(false)
    expect(graph.links.some((link) => link.source === 'department:machines' && link.target === 'discipline:计算机科学')).toBe(true)
    expect(graph.links.some((link) => link.source === 'discipline:计算机科学' && link.target === 'tag:人工智能')).toBe(true)
  })

  it('respects the work limit and keeps only connected nodes', () => {
    const graph = buildAtlasGraph(works, { mode: 'full', maxWorks: 1, maxTags: 10, maxDisciplines: 10 })
    expect(graph.nodes.filter((node) => node.nodeKind === 'work')).toHaveLength(1)
    expect(graph.nodes.some((node) => node.id === 'work:2')).toBe(false)
    const connected = new Set(graph.links.flatMap((link) => [link.source, link.target]))
    for (const node of graph.nodes) expect(connected.has(node.id)).toBe(true)
  })

  it('filters to matching nodes plus one-hop neighbours', () => {
    const graph = buildAtlasGraph(works, { mode: 'full', maxWorks: 10, maxTags: 10, maxDisciplines: 10 })
    const filtered = filterAtlasGraph(graph, '人工智能')
    expect(filtered.nodes.some((node) => node.id === 'tag:人工智能')).toBe(true)
    expect(filtered.nodes.some((node) => node.id === 'work:1')).toBe(true)
    expect(filtered.nodes.some((node) => node.id === 'work:2')).toBe(false)
    expect(filterAtlasGraph(graph, '不存在的关键词').nodes).toEqual([])
    expect(filterAtlasGraph(graph, '  ').nodes).toHaveLength(graph.nodes.length)
  })
})
