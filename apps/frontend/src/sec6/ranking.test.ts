import { describe, expect, it } from 'vitest'
import { newer, rankStories } from './ranking'

const story = (id: number, reads: number | null, day = 1) => ({ id, reads, created_at: `2026-12-${String(day).padStart(2, '0')}T00:00:00Z` })

describe('how a lead story earns its place', () => {
  it('lets 85 clicks and a recommendation lead 100 clicks without one, and keeps the count at 85', () => {
    const [first, second] = rankStories([story(1, 100), story(2, 85)], [2])
    expect(first).toMatchObject({ item: { id: 2 }, clicks: 85, score: 105, recommended: true })
    expect(second).toMatchObject({ item: { id: 1 }, clicks: 100, score: 100, recommended: false })
  })

  it('counts a repeated recommendation once', () => {
    expect(rankStories([story(2, 85)], [2, 2, 2])[0].score).toBe(105)
  })

  it('gives a tie to the article more readers opened, then to the newer one', () => {
    expect(rankStories([story(1, 80), story(2, 100)], [1]).map((r) => r.item.id)).toEqual([2, 1])
    expect(rankStories([story(1, 50, 3), story(2, 50, 9)], []).map((r) => r.item.id)).toEqual([2, 1])
    expect(rankStories([story(4, 5), story(9, 5)], []).map((r) => r.item.id)).toEqual([9, 4])
  })

  it('treats a missing count as zero and lists an article once', () => {
    expect(rankStories([story(1, null), story(1, null)], [])).toHaveLength(1)
    expect(rankStories([story(1, null)], [])[0].score).toBe(0)
  })

  it('orders the latest list by publication time only', () => {
    expect([story(1, 999, 1), story(2, 0, 8)].sort(newer).map((s) => s.id)).toEqual([2, 1])
  })
})
