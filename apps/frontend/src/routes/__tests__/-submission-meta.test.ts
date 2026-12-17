import { describe, expect, it } from 'vitest'
import { extractMarkdownMeta } from '../write/-markdown-meta'

describe('extractMarkdownMeta', () => {
  it('reads title, authors, affiliations, abstract, keywords and DOI', () => {
    const meta = extractMarkdownMeta(`# 平台劳动的可见性

作者：张三, 李四

单位：清华大学社会学系

## 摘要
本文讨论平台劳动。

## 关键词
平台劳动, 可见性, 算法

DOI: 10.1234/abcd.2026.001
`)
    expect(meta.title).toBe('平台劳动的可见性')
    expect(meta.authors).toBe('张三, 李四')
    expect(meta.affiliations).toBe('清华大学社会学系')
    expect(meta.abstract).toBe('本文讨论平台劳动。')
    expect(meta.keywords).toBe('平台劳动, 可见性, 算法')
    expect(meta.doi).toBe('10.1234/abcd.2026.001')
  })

  it('accepts a single author under a heading', () => {
    const meta = extractMarkdownMeta(`# 一篇独作

## 作者

王五

## 摘要
这是一段摘要。
`)
    expect(meta.authors).toBe('王五')
  })

  it('does not mistake an abstract sentence for an author list', () => {
    const meta = extractMarkdownMeta(`# 标题

## 摘要
这是一段摘要，里面有逗号，也有句号。

## 正文
正文开始。
`)
    expect(meta.authors).toBeUndefined()
  })
})
