import { describe, expect, it } from 'vitest'
import {
  dailyDraftProblems,
  draftPayload,
  emptyDraft,
  formatIssueDate,
  isSafeHttpUrl,
  itemHasContent,
  itemMissingKeys,
  parseArticleBody,
  readingStats,
  publishableItems,
  shanghaiToday,
  shiftIssueDate,
  snapshotChanges,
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

describe('Future Outlook advanced helpers', () => {
  it('shifts calendar dates safely across month and year boundaries', () => {
    expect(shiftIssueDate('2027-01-01', -1)).toBe('2026-12-31')
    expect(shiftIssueDate('2026-12-31', 1)).toBe('2027-01-01')
    expect(shiftIssueDate('2027-02-28', 1)).toBe('2027-03-01')
    expect(shiftIssueDate('not-a-date', 1)).toBe('not-a-date')
  })

  it('reports missing fields and content presence', () => {
    expect(itemHasContent({ title: ' ', summary: '', source: '', sourceUrl: '', comment: '' })).toBe(false)
    expect(itemHasContent({ title: '', summary: '', source: '', sourceUrl: '', comment: 'note' })).toBe(true)
    expect(itemMissingKeys({ title: 'T', summary: '', source: 'S' })).toEqual(['summary'])
  })

  it('estimates reading time for mixed Chinese and English text', () => {
    expect(readingStats('')).toEqual({ chars: 0, minutes: 0 })
    expect(readingStats('短讯').minutes).toBe(1)
    expect(readingStats('科'.repeat(351)).minutes).toBe(2)
    const english = Array.from({ length: 221 }, () => 'word').join(' ')
    expect(readingStats(english).minutes).toBe(2)
  })

  it('parses essay headings, quotes and paragraphs consistently', () => {
    expect(parseArticleBody('开头一段\n\n## 小标题\n\n正文一\n正文二\n\n> 引用一\n> 引用二\n\n### 次级标题')).toEqual([
      { type: 'paragraph', text: '开头一段' },
      { type: 'heading', text: '小标题' },
      { type: 'paragraph', text: '正文一\n正文二' },
      { type: 'quote', text: '引用一\n引用二' },
      { type: 'subheading', text: '次级标题' },
    ])
    expect(parseArticleBody('   \n\n')).toEqual([])
  })

  it('lists what differs between the working draft and a revision snapshot', () => {
    const draft = { ...emptyDraft('daily', '2027-01-01'), title: '新标题', summary: '新导语' }
    draft.items[0] = { title: 'A', summary: 'B', source: 'C', sourceUrl: '', comment: '' }
    expect(snapshotChanges(draft, { issueDate: '2027-01-01', title: '', summary: '', body: '', items: [] })).toEqual(['title', 'summary', 'items'])
    expect(snapshotChanges(draft, null)).toEqual([])
  })
})
