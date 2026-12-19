import { describe, expect, it } from 'vitest'

import {
  toolboxCategoryDescription,
  toolboxClient,
  toolboxCategoryLabel,
  toolboxInternal,
  toolboxItemLabel,
  isInternalToolUrl,
} from '../toolbox-category'

describe('toolboxItemLabel', () => {
  it('官网客户端单独叫「官方客户端」，不跟着分类叫客户端', () => {
    expect(toolboxClient('rubbish-windows')?.format).toBe('set.exe')
    expect(toolboxClient('rubbish-cli')?.format).toBe('PYZ')
    expect(toolboxClient('rubbish-mcp')?.platform).toBe('MCP')
    expect(toolboxClient('rubbish-android')?.format).toBe('APK')
    expect(toolboxItemLabel('rubbish-windows', 'client')).toBe('官方客户端')
    expect(toolboxItemLabel('rubbish-android', 'client')).toBe('官方客户端')
    expect(toolboxItemLabel('rubbish-android', 'client', true)).toBe('Official app')
  })

  it('站内托管的题小星留在站内，不当外跳链接', () => {
    expect(toolboxInternal('tixing')).toEqual({ url: '/practice/' })
    expect(toolboxInternal('moneyhelper')).toEqual({ url: '/toolbox/moneyhelper' })
    expect(toolboxItemLabel('moneyhelper', 'office')).toBe('站内工具')
    expect(isInternalToolUrl(toolboxInternal('moneyhelper')!.url)).toBe(true)
    expect(toolboxInternal('leetcode-cn')).toBeNull()
    expect(isInternalToolUrl('/practice/')).toBe(true)
    expect(isInternalToolUrl('//example.org/x')).toBe(false)
    expect(isInternalToolUrl('https://leetcode.cn/')).toBe(false)
    expect(toolboxItemLabel('tixing', 'practice')).toBe('站内工具')
    expect(toolboxItemLabel('tixing', 'practice', true)).toBe('On-site tool')
    expect(toolboxCategoryDescription('practice')).toContain('题小星')
  })

  it('普通条目仍按分类走', () => {
    expect(toolboxItemLabel('zotero', 'tool')).toBe(toolboxCategoryLabel('tool'))
    expect(toolboxItemLabel('zotero', 'tool', true)).toBe('Research tools')
    expect(toolboxCategoryLabel('client')).toBe('客户端')
    expect(toolboxCategoryLabel('free')).toBe('免费资源')
    expect(toolboxCategoryLabel('free', true)).toBe('Free resources')
  })

  it('新增的 AI、办公文档、导航页与刷题各有中文名与一句用途', () => {
    expect(toolboxCategoryLabel('ai')).toBe('AI 工具')
    expect(toolboxCategoryLabel('office')).toBe('办公与文档')
    expect(toolboxCategoryLabel('nav')).toBe('导航页')
    expect(toolboxCategoryLabel('practice')).toBe('刷题')
    expect(toolboxCategoryLabel('office', true)).toBe('Office & docs')
    for (const key of ['ai', 'office', 'nav', 'practice']) {
      expect(toolboxCategoryDescription(key)).not.toBe('')
      expect(toolboxCategoryDescription(key, true)).not.toBe('')
    }
  })
})
