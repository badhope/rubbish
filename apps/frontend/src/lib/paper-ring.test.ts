import { describe, expect, it } from 'vitest'
import { paperRing } from './paper-ring'

const structure = {
  minutes: 3,
  sections: [
    { title: '一', role: 'front' as const, parts: 1, blocks: [[0, 0, 40, 60]] },
    { title: '二', role: 'body' as const, parts: 1, blocks: [[1], [0, 0, 100, 100, 100], [2, 4, 3]] },
    { title: '三', role: 'back' as const, parts: 1, blocks: [[0, 0, 80]] },
  ],
}

describe('a paper on its ring', () => {
  const ring = paperRing(structure)
  it('goes round once: sections follow each other, with a gap, and end where the circle does', () => {
    expect(ring[0].from).toBeGreaterThan(0)
    ring.slice(1).forEach((part, i) => expect(part.from).toBeGreaterThan(ring[i].to))
    expect(ring[2].to).toBeLessThan(1)
    expect(ring.reduce((sum, part) => sum + part.share, 0)).toBeCloseTo(1)
  })
  it('gives each section the turn its length asks for', () => {
    const turn = (i: number) => ring[i].to - ring[i].from
    expect(turn(1) / turn(0)).toBeCloseTo(420 / 100, 1)
  })
  it('draws one mark for every sentence and one sign for a table', () => {
    expect(ring.map((part) => part.marks.split('M').length - 1)).toEqual([2, 3, 1])
    expect(ring[1].things).toEqual([expect.objectContaining({ kind: 'table' })])
  })
  it('stands an empty or single-section manuscript', () => {
    expect(paperRing({ minutes: 1, sections: [{ title: '', role: 'body', parts: 1, blocks: [] }] })[0].arc).not.toContain('NaN')
    expect(paperRing({ minutes: 1, sections: [{ title: '', role: 'body', parts: 1, blocks: [[0, 0, 12]] }] })[0].arc).toMatch(/^M/)
  })
})
