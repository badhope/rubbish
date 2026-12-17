import { describe, expect, it } from 'vitest'
import { workbenchCapabilities } from '../studio/index'

describe('workbench role gates', () => {
  it('普通作者只有自己的稿件与作品，不看审稿/编辑队列', () => {
    expect(workbenchCapabilities(['author'], false)).toEqual({
      canReview: false,
      canEdit: false,
    })
  })

  it('互评成员看互评队列，但不看编辑配审队列', () => {
    expect(workbenchCapabilities(['reviewer'], false)).toEqual({
      canReview: true,
      canEdit: false,
    })
  })

  it('编辑看互评与配审/复核队列', () => {
    expect(workbenchCapabilities(['editor'], false)).toEqual({
      canReview: true,
      canEdit: true,
    })
  })

  it('管理员绕过角色限制', () => {
    expect(workbenchCapabilities([], true)).toEqual({
      canReview: true,
      canEdit: true,
    })
  })

  it.each(['section_editor', 'board_editor', 'chief_editor', 'deputy_editor'])(
    '%s 可以使用审稿和编辑工作台',
    (role) => expect(workbenchCapabilities([role], false)).toEqual({ canReview: true, canEdit: true }),
  )
})
