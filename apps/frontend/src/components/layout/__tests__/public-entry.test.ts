import { describe, expect, it } from 'vitest'
import { MOBILE_MORE, MOBILE_PRIMARY } from '../mobile-nav'

describe('public entry navigation', () => {
  it('keeps the five primary entries in the mobile drawer, without a bottom bar', () => {
    expect(MOBILE_PRIMARY).toHaveLength(5)
    expect(MOBILE_PRIMARY.map((item) => item.label)).toEqual([
      '首页',
      '问答',
      '讨论',
      '作品',
      '我的',
    ])
  })

  it('gives phone readers direct links to collections and reader lists', () => {
    const issuesLinks = MOBILE_MORE.filter((item) => item.to === '/issues')
    expect(issuesLinks).toHaveLength(2)
    expect(issuesLinks).toContainEqual(expect.objectContaining({ label: '合集', group: '浏览' }))
    expect(issuesLinks).toContainEqual(expect.objectContaining({
      label: '读者书单', search: { tab: 'reader' }, group: '我的空间',
    }))
    const labels = MOBILE_MORE.map((item) => item.label)
    expect(labels).not.toContain('动态')
    expect(labels).toContain('指南')
    expect(labels).toContain('隐私政策')
  })
})
