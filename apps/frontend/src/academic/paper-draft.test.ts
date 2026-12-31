import { describe, expect, it } from 'vitest'
import { positiveRouteId } from '@/lib/route-id'
import { withPaperDraft } from './paper-draft'

describe('paper hand-off', () => {
  it('takes a bounded numeric identifier and never trusts the supplied title or body', () => {
    expect(positiveRouteId('321')).toBe(321)
    for (const value of [0, -1, '1.2', '2e3', true, [10], 2147483648, 'https://site']) {
      expect(positiveRouteId(value)).toBeUndefined()
    }
  })
  it('keeps existing questions and does not manufacture an abstract', () => {
    expect(withPaperDraft('问题 ', '文章', '  ')?.value).toBe('问题 \n\n《文章》')
    expect(withPaperDraft('', '文章', '摘要内容')?.value).toBe('《文章》\n摘要：摘要内容')
    expect(withPaperDraft('x'.repeat(1999), '文章', '内容')).toBeNull()
  })
  it('marks quotations cut to fit, without a broken Unicode pair', () => {
    for (const draft of ['a', 'bb']) {
      const combined = withPaperDraft(draft, '文章', '🪶'.repeat(1200))!
      expect(combined.truncated).toBe(true)
      expect(combined.value).toContain('摘要节选：')
      expect(combined.value).toMatch(/🪶…$/u)
      expect(combined.value.length).toBeLessThanOrEqual(2000)
    }
  })
})
