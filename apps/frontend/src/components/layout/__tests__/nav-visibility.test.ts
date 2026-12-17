import { describe, expect, it } from 'vitest'
import { filterNav, type NavViewer } from '../../../lib/nav'
import { MOBILE_MORE } from '../mobile-nav'

const labelsFor = (viewer: NavViewer) =>
  filterNav(MOBILE_MORE, viewer).map((item) => item.label)

describe('chief editor navigation', () => {
  it('主编、副主编与总协调统一进入创作工作台，并保留站务管理', () => {
    for (const role of ['chief_editor', 'deputy_editor', 'editor_in_chief']) {
      const labels = labelsFor({ isAuthenticated: true, isAdmin: false, roles: [role] })
      expect(labels).toContain('创作工作台')
      expect(labels).toContain('站务管理')
      expect(labels).not.toContain('内容台')
    }
  })

  it('普通编辑从创作工作台进入编辑队列，但不冒充主编进站务管理', () => {
    const labels = labelsFor({ isAuthenticated: true, isAdmin: false, roles: ['editor'] })
    expect(labels).toContain('创作工作台')
    expect(labels).not.toContain('站务管理')
  })

  it('普通成员能看到创作工作台和公开说明，但看不到站务管理', () => {
    const labels = labelsFor({ isAuthenticated: true, isAdmin: false, roles: ['user'] })
    expect(labels).toContain('创作工作台')
    expect(labels).toContain('指南')
    expect(labels).not.toContain('站务管理')
  })

  it('平台管理员不受角色限制', () => {
    const labels = labelsFor({ isAuthenticated: true, isAdmin: true, roles: [] })
    expect(labels).toContain('创作工作台')
    expect(labels).toContain('站务管理')
  })
})
