import { describe, expect, it } from 'vitest'
import { MOBILE_MORE, MOBILE_PRIMARY } from '../mobile-nav'

describe('public entry navigation', () => {
  it('keeps the primary entries in the mobile drawer, with practice as an in-site link', () => {
    expect(MOBILE_PRIMARY).toHaveLength(6)
    expect(MOBILE_PRIMARY.map((item) => item.label)).toEqual([
      '首页',
      '问答',
      '讨论',
      '作品',
      '刷题',
      '我的',
    ])
    const practice = MOBILE_PRIMARY.find((item) => item.label === '刷题')
    expect(practice).toMatchObject({ to: '/practice/' })
    expect(practice).not.toHaveProperty('external')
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
