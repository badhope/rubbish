import { describe, expect, it } from 'vitest'

import {
  bookAccentLabel,
  bookHighlightLines,
  bookMetaParts,
  bookParagraphs,
} from '@/lib/books'

describe('book helpers', () => {
  it('splits meta into display facts', () => {
    expect(bookMetaParts('600 条 · 九类 · 60 事年表')).toEqual(['600 条', '九类', '60 事年表'])
    expect(bookMetaParts(null)).toEqual([])
  })

  it('keeps highlight lines and drops blanks', () => {
    expect(bookHighlightLines('总目星图\n\n  六百条影印叶 \n')).toEqual(['总目星图', '六百条影印叶'])
  })

  it('splits description into paragraphs on blank lines', () => {
    expect(bookParagraphs('第一段。\n\n第二段。\n第二段续行。')).toEqual(['第一段。', '第二段。\n第二段续行。'])
  })

  it('maps accent keys to Chinese labels', () => {
    expect(bookAccentLabel('indigo')).toBe('靛蓝')
    expect(bookAccentLabel('unknown')).toBe('青玉')
  })
})
