import { describe, expect, it } from 'vitest'

import { extractMarkdownFootnotes } from '../markdown-footnotes'

describe('markdown footnotes', () => {
  it('extracts definitions, numbers refs and ignores code fences', () => {
    const md = [
      '正文第一句[^a]，还有第二个引用[^b]。',
      '```',
      '代码里的 [^a] 不是脚注',
      '```',
      '行内 `[^a]` 也不算。',
      '',
      '[^a]: 第一条脚注',
      '  续行内容',
      '[^b]: 第二条脚注',
    ].join('\n')
    const parsed = extractMarkdownFootnotes(md)
    expect(parsed.footnotes).toEqual([
      { id: 'a', text: '第一条脚注 续行内容' },
      { id: 'b', text: '第二条脚注' },
    ])
    expect(parsed.main).toContain('data-footnote="a"')
    expect(parsed.main).toContain('[1]</a>')
    expect(parsed.main).toContain('[2]</a>')
    expect(parsed.main).toContain('代码里的 [^a] 不是脚注')
    expect(parsed.main).toContain('行内 `[^a]` 也不算')
    expect(parsed.main).not.toContain('[^a]: 第一条')
  })
})
