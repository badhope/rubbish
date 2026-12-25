import { describe, expect, it } from 'vitest'
import { buildFieldViewSearch, parseFieldViewSearch } from '@/lib/field-view'
import { isModerationTab, moderationSearch } from '@/lib/editorial-view'

describe('field view URL state', () => {
  it('keeps valid section and page numbers from the URL', () => {
    expect(parseFieldViewSearch({ section: 'people', workPage: '2', memberPage: 3 })).toEqual({
      section: 'people',
      workPage: 2,
      memberPage: 3,
    })
  })

  it('drops unknown sections and invalid or default pages', () => {
    expect(
      parseFieldViewSearch({ section: 'unknown', workPage: 'abc', memberPage: 0 }),
    ).toEqual({})
    expect(parseFieldViewSearch({ section: 'works', workPage: 1 })).toEqual({})
  })

  it('omits default section and first pages when writing the URL', () => {
    expect(buildFieldViewSearch('works', 1, 1)).toEqual({})
    expect(buildFieldViewSearch('people', 2, 3)).toEqual({
      section: 'people',
      workPage: 2,
      memberPage: 3,
    })
  })
})

describe('moderation sub-tab URL state', () => {
  it('validates moderation tab names', () => {
    expect(isModerationTab('reports')).toBe(true)
    expect(isModerationTab('desk')).toBe(true)
    expect(isModerationTab('unknown')).toBe(false)
  })

  it('writes non-default tabs and keeps a deep-linked topic only on the queue', () => {
    expect(moderationSearch('reports')).toEqual({ tab: 'moderation', sub: 'reports' })
    expect(moderationSearch('desk', 42)).toEqual({ tab: 'moderation' })
    expect(moderationSearch('queue', 42)).toEqual({
      tab: 'moderation',
      sub: 'queue',
      topic: 42,
    })
  })
})
