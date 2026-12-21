import { describe, expect, it } from 'vitest'
import {
  SUBMISSION_KINDS,
  findSubmissionKind,
  submissionKindId,
  submissionKindLabel,
} from '../submission-kinds'
import { COVER_LIBRARY, COVER_TOPICS } from '../cover-library'

describe('submission kinds config', () => {
  it('每个赛道的 id 唯一，并能映射回后端字段', () => {
    const ids = SUBMISSION_KINDS.map((kind) => kind.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const kind of SUBMISSION_KINDS) {
      expect(submissionKindId(kind.type, kind.paperKind)).toBe(kind.id)
      expect(submissionKindLabel(kind.type, kind.paperKind)).toBe(kind.label)
    }
  })

  it('总纲规定的三条赛道都在配置里：研究长文、荒诞写作、自由创作', () => {
    expect(SUBMISSION_KINDS.map((kind) => kind.label)).toEqual([
      '研究长文',
      '荒诞写作',
      '自由创作',
    ])
    expect(SUBMISSION_KINDS.map((kind) => [kind.type, kind.paperKind])).toEqual([
      ['paper', 'serious'],
      ['paper', 'absurd'],
      ['tutorial', 'serious'],
    ])
  })

  it('未知 id 回退到第一个赛道，而不是渲染空白', () => {
    expect(findSubmissionKind('future-track-not-yet-added').id).toBe(SUBMISSION_KINDS[0].id)
  })
})

describe('cover collections', () => {
  it('每个主题合集固定 6 张，路径不重复', () => {
    expect(COVER_TOPICS).toHaveLength(10)
    expect(COVER_LIBRARY).toHaveLength(60)
    expect(new Set(COVER_LIBRARY.map((cover) => cover.path)).size).toBe(60)
    for (const topic of COVER_TOPICS) {
      expect(COVER_LIBRARY.filter((cover) => cover.slug === topic.slug)).toHaveLength(6)
    }
  })
})
