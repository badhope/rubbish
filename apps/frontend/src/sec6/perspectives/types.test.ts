import { describe, expect, it } from 'vitest'
import {
  dailyDraftProblems,
  draftPayload,
  emptyDraft,
  formatIssueDate,
  isSafeHttpUrl,
  publishableItems,
  shanghaiToday,
  sourceHost,
} from './types'

describe('Future Outlook date helpers', () => {
  it('uses the Asia/Shanghai calendar day regardless of local timezone', () => {
    expect(shanghaiToday(new Date('2027-01-01T15:59:59Z'))).toBe('2027-01-01')
    expect(shanghaiToday(new Date('2027-01-01T16:00:00Z'))).toBe('2027-01-02')
  })

  it('formats a YYYY-MM-DD date without shifting the day', () => {
    expect(formatIssueDate('2027-01-01', false)).toContain('2027年1月1日')
    expect(formatIssueDate('2027-01-01', false)).toContain('星期五')
    expect(formatIssueDate('2027-01-01', true)).toContain('1 January 2027')
    expect(formatIssueDate(null, false)).toBe('')
  })
})

describe('Future Outlook draft helpers', () => {
  it('starts a daily issue with five blank items and an article with none', () => {
    expect(emptyDraft('daily', '2027-01-01').items).toHaveLength(5)
    expect(emptyDraft('daily', '2027-01-01').issueDate).toBe('2027-01-01')
    expect(emptyDraft('article').items).toHaveLength(0)
  })

  it('keeps incomplete rows in the working draft but never publishes them', () => {
    const draft = emptyDraft('daily', '2027-01-01')
    draft.items[0] = { title: ' A study ', summary: ' What it found ', source: ' Journal ', sourceUrl: ' https://example.org/p ', comment: ' Note ' }
    draft.items[1] = { title: 'Only a title', summary: '', source: '', sourceUrl: '', comment: '' }
    draft.items[2] = { title: ' ', summary: '', source: '', sourceUrl: '', comment: '' }
    expect(dailyDraftProblems(draft)).toEqual(['每条已填写条目都需要标题、摘要和来源'])
    expect(publishableItems(draft.items)).toEqual([
      { title: 'A study', summary: 'What it found', source: 'Journal', sourceUrl: 'https://example.org/p', comment: 'Note' },
      { title: 'Only a title', summary: '', source: '' },
    ])
  })

  it('rejects non-http source links and reports all blocking daily problems', () => {
    expect(isSafeHttpUrl('https://example.org/p')).toBe(true)
    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false)
    expect(isSafeHttpUrl('not a url')).toBe(false)
    expect(sourceHost('https://www.example.org/path')).toBe('example.org')
    const draft = emptyDraft('daily', '')
    draft.items[0] = { title: 'T', summary: 'S', source: 'Src', sourceUrl: 'ftp://example.org/x' }
    const problems = dailyDraftProblems(draft)
    expect(problems).toContain('请选择有效日期')
    expect(problems).toContain('来源链接需要以 http:// 或 https:// 开头')
  })

  it('sends a null date and no items for essays, and a dated list for daily issues', () => {
    const article = draftPayload({ ...emptyDraft('article'), title: 'Essay', body: 'Text' }, 'article')
    expect(article).toMatchObject({ issueDate: null, title: 'Essay', body: 'Text', items: [] })
    const daily = draftPayload(emptyDraft('daily', '2027-01-01'), 'daily')
    expect(daily.issueDate).toBe('2027-01-01')
    expect(daily.items).toHaveLength(5)
  })
})
