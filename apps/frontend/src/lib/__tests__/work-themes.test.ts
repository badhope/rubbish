import { describe, expect, it } from 'vitest'
import {
  WORK_THEMES,
  findWorkTheme,
  workThemeId,
  workThemeLabel,
} from '../work-themes'

describe('work themes config', () => {
  it('每个主题的 id 唯一，并能映射回后端字段', () => {
    const ids = WORK_THEMES.map((theme) => theme.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const theme of WORK_THEMES) {
      expect(workThemeId(theme.type, theme.paperKind)).toBe(theme.id)
      expect(workThemeLabel(theme.type, theme.paperKind)).toBe(theme.label)
    }
  })

  it('三个主题是作品的内容分类：研究长文、荒诞写作、自由创作', () => {
    expect(WORK_THEMES.map((theme) => theme.label)).toEqual([
      '研究长文',
      '荒诞写作',
      '自由创作',
    ])
    expect(WORK_THEMES.map((theme) => [theme.type, theme.paperKind])).toEqual([
      ['paper', 'serious'],
      ['paper', 'absurd'],
      ['tutorial', 'serious'],
    ])
    expect(WORK_THEMES.filter((theme) => theme.direct).map((theme) => theme.label)).toEqual([
      '自由创作',
    ])
  })

  it('未知 id 回退到第一个主题，而不是渲染空白', () => {
    expect(findWorkTheme('future-theme-not-yet-added').id).toBe(WORK_THEMES[0].id)
  })
})
