import { describe, expect, it } from 'vitest'

import { extractMarkdownHeadings, normalizeHeadingText } from '../markdown-outline'

describe('markdown outline', () => {
  it('extracts H2-H4 headings, skips code fences and cleans inline markup', () => {
    const md = [
      '# 总标题',
      '## **一、缘由**',
      '正文',
      '```md',
      '## 代码块里的假标题',
      '```',
      '### [参考链接](https://example.org) 与 `code`',
      '#### 小节',
      '##### 太深不取',
    ].join('\n')
    expect(extractMarkdownHeadings(md)).toEqual([
      { text: '一、缘由', level: 2 },
      { text: '参考链接 与 code', level: 3 },
      { text: '小节', level: 4 },
    ])
  })

  it('caps the count and normalizes whitespace', () => {
    const md = Array.from({ length: 20 }, (_, i) => `## 第 ${i} 节`).join('\n')
    expect(extractMarkdownHeadings(md, 5)).toHaveLength(5)
    expect(normalizeHeadingText('  第\u200b一 节 ')).toBe('第一 节')
  })
})
