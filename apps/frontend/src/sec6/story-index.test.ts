import { describe, expect, it } from 'vitest'
import type { DepartmentWork } from '@/hooks/api/use-departments'
import { filterArchive, latestStories, storyIndex } from './story-index'
import { TOPICS } from './topics'

function work(id: number, changes: Partial<DepartmentWork> = {}): DepartmentWork {
  return {
    id, title: `Paper ${id}`, created_at: `2026-01-0${id}T10:00:00Z`, year: 2026,
    track: 'serious', department: 'frontier', unit: TOPICS[0].zh, ...changes,
  } as DepartmentWork
}

describe('section index', () => {
  it('keeps the catalogue order and caches each newest-first list per immutable snapshot', () => {
    const works = [work(1), work(3), work(2, { department: 'strategy' }), work(4, { track: 'absurd' })]
    const { shelves } = storyIndex(works)
    expect(latestStories(works, 'advances')).toEqual([works[1], works[0]])
    expect(latestStories(works, 'advances')).toBe(latestStories(works, 'advances'))
    expect(shelves.advances).toEqual([works[0], works[1]])
    expect(shelves.perspectives).toEqual([works[2]])
    expect(shelves.rubbish).toEqual([works[3]])
    expect(latestStories([works[0]], 'advances')).toEqual([works[0]])
    expect(filterArchive(works, 'all', 'all', 'all', '')).toBe(works)
  })

  it('combines section, topic, year and bilingual text without retaining edited metadata', () => {
    const paper = work(1, { authors: ['Alice'], abstract: '量子光学', tags: ['Photon'] })
    const works = [paper, work(2, { year: 2025 }), work(3, { department: 'strategy' })]
    for (const text of [' ALICE ', '量子光学', 'photon', TOPICS[0].en, TOPICS[0].zh]) {
      expect(filterArchive(works, 'advances', TOPICS[0].slug, 2026, text)).toEqual([paper])
    }
    expect(filterArchive(works, 'advances', TOPICS[1].slug, 2026, 'Alice')).toEqual([])
    expect(filterArchive([{ ...paper, authors: ['Bob'] }], 'all', 'all', 'all', 'Alice')).toEqual([])
  })
})
