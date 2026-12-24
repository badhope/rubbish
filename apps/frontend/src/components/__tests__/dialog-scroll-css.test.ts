import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * 手机上作品详情等长弹窗曾经整页滚不动：strata.css 给所有
 * [data-slot=dialog-content] 加了 overflow: hidden，压过了 DialogContent
 * 自带的 overflow-y-auto。这里锁住弹窗的滚动契约，防止主题样式再把它裁死。
 */
describe('dialog scroll contract', () => {
  it('keeps dialog content vertically scrollable and never clips it globally', () => {
    const dialog = readFileSync('src/components/ui/dialog.tsx', 'utf8')
    expect(dialog).toContain('overflow-x-hidden overflow-y-auto')

    const strata = readFileSync('src/strata.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    const blocks = [...strata.matchAll(/:root :is\(\[data-slot='dialog-content'\], \[data-slot='alert-dialog-content'\]\)\s*\{([^}]*)\}/g)]
    expect(blocks.length).toBeGreaterThan(0)
    for (const [, body] of blocks) {
      expect(body).not.toMatch(/overflow\s*:\s*(hidden|clip)\b/)
      expect(body).not.toMatch(/overflow-y\s*:\s*(hidden|clip)\b/)
    }

    const pages = readFileSync('src/pages.css', 'utf8')
    const fullscreen = pages.match(/\.app-dialog-card\.app-dialog-mobile-fullscreen\s*\{([^}]*)\}/)
    expect(fullscreen).not.toBeNull()
    expect(fullscreen![1]).not.toMatch(/overflow(-y)?\s*:\s*(hidden|clip)\b/)
  })
})