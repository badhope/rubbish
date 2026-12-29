import { describe, expect, it } from 'vitest'

import { hexNumber, rgba, sceneColors, tint } from '../scene-theme'

describe('scene-theme', () => {
  it('每套色板都有亮/暗两组完整场景色', () => {
    for (const palette of ['jade', 'sepia', 'forest', 'midnight'] as const) {
      for (const mode of ['light', 'dark'] as const) {
        const c = sceneColors(palette, mode)
        for (const key of ['accent', 'accent2', 'gold', 'ink', 'paper', 'light'] as const) {
          expect(c[key]).toMatch(/^#[0-9a-f]{6}$/i)
        }
      }
    }
  })

  it('默认靛蓝纸白围绕靛蓝/紫/金，不再出现旧薄荷绿', () => {
    expect(sceneColors('jade', 'light')).toEqual({
      accent: '#254fa6',
      accent2: '#68528d',
      gold: '#b88d46',
      ink: '#17191d',
      paper: '#ffffff',
      light: '#f4ead7',
    })
    expect(hexNumber('#254fa6')).toBe(0x254fa6)
    expect(rgba('#254fa6', 0.5)).toBe('rgba(37, 79, 166, 0.500)')
    expect(tint('#000000', 0.5)).toBe('#808080')
  })

  it('未知色板回退到默认色板', () => {
    // 防御性：持久化值异常时也不能返回 undefined 导致 3D 初始化崩溃
    expect(sceneColors('unknown' as never, 'light').accent).toBe('#254fa6')
  })
})
