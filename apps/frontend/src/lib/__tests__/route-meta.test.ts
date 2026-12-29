import { describe, expect, it } from 'vitest'
import { resolveRouteMeta } from '@/lib/route-meta'

describe('resolveRouteMeta', () => {
  it('静态路由返回与后端一致的标题和描述', () => {
    expect(resolveRouteMeta('/')?.title).toBe('科情六处 — 开放科学传播与探索平台')
    expect(resolveRouteMeta('/thoughts/')?.title).toBe('想法 · 一句话、一小段')
    expect(resolveRouteMeta('/forum')?.title).toBe('讨论问答 · 写法、复盘与组队')
    expect(resolveRouteMeta('/toolbox')?.description).toContain('Word 转 PDF')
    expect(resolveRouteMeta('/toolbox')?.titleEn).toContain('Toolbox')
    expect(resolveRouteMeta('/roundtables')).toBeNull()
    expect(resolveRouteMeta('/conjectures')).toBeNull()
    expect(resolveRouteMeta('/academic-verification')).toBeNull()
    expect(resolveRouteMeta('/invite')).toBeNull()
    expect(resolveRouteMeta('/clients')?.description).toContain('Android')
  })

  it('标签与方向前缀复用索引页元信息', () => {
    expect(resolveRouteMeta('/tags/心理学')?.title).toContain('标签')
    expect(resolveRouteMeta('/fields/philosophy')?.title).toContain('方向')
    expect(resolveRouteMeta('/collections/1/01')?.title).toBe('合集 · 一组一组地读')
  })

  it('动态详情页返回 null，由页面标题兜底', () => {
    expect(resolveRouteMeta('/catalog/123')).toBeNull()
    expect(resolveRouteMeta('/forum/9')).toBeNull()
  })
})


describe('resolveRouteMeta English metadata', () => {
  it('登录页与下载页有独立英文标题和描述', () => {
    expect(resolveRouteMeta('/login')?.titleEn).toBe('Sign in — Scientific Intelligence Sec.6')
    expect(resolveRouteMeta('/login')?.descriptionEn).toContain('Reading needs no account')
    expect(resolveRouteMeta('/clients')?.titleEn).toBe('Download & connect — Scientific Intelligence Sec.6')
    expect(resolveRouteMeta('/clients')?.descriptionEn).toContain('MCP catalogue')
    expect(resolveRouteMeta('/mcp')).toBeNull()
    expect(resolveRouteMeta('/levels')).toBeNull()
  })
})
