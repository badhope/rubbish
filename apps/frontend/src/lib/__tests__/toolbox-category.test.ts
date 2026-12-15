import { describe, expect, it } from 'vitest'

import {
  toolboxClient,
  toolboxCategoryLabel,
  toolboxItemLabel,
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

  it('普通条目仍按分类走', () => {
    expect(toolboxItemLabel('zotero', 'tool')).toBe(toolboxCategoryLabel('tool'))
    expect(toolboxItemLabel('zotero', 'tool', true)).toBe('Writing tools')
    expect(toolboxCategoryLabel('client')).toBe('客户端')
    expect(toolboxCategoryLabel('free')).toBe('免费资源')
    expect(toolboxCategoryLabel('free', true)).toBe('Free resources')
  })
})
