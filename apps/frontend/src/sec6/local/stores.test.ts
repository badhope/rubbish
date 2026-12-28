import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  addResponse, cleanDoi, correct, inquiryStore, publishConcern, recordCheck, reportFalse, settleReport, signalOf, withdrawCheck, wordings,
} from './inquiry'
import { blankStory, moveStory, newsStore, publishedNews, saveStory } from './news'

const ana = { id: 1, name: 'Ana' }
const ben = { id: 2, name: 'Ben' }
const eve = { id: 3, name: 'Eve' }
const get = (id: string) => inquiryStore.get().find((concern) => concern.id === id)!
const raise = () => publishConcern({
  paper: { field: 'x', journal: 'x', title: 'x', doi: '10.5555/x', authors: 'x', institution: 'x', year: 2026 },
  origin: 'original', standing: 'unverified', headline: 'h', observation: 'first wording', where: 'p. 1', evidence: ['e'], authorId: ana.id, authorName: ana.name,
})!

beforeEach(() => { inquiryStore.reset(); newsStore.reset() })

describe('browser storage', () => {
  it('preserves the existing examples when reads or deletes are blocked', () => {
    expect(newsStore.set([])).toBe(true)
    const denied = () => { throw new DOMException('Blocked', 'SecurityError') }
    const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(denied)
    try {
      expect(newsStore.damaged()).toBe(true)
      expect(newsStore.set([blankStory('Another writer')])).toBe(false)
      expect(newsStore.reset()).toBe(false)
    } finally {
      read.mockRestore()
    }
    const remove = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(denied)
    try {
      expect(newsStore.reset()).toBe(false)
    } finally {
      remove.mockRestore()
    }
    expect(newsStore.get()).toEqual([])
    expect(newsStore.reset()).toBe(true)
    expect(publishedNews(newsStore.get())).toHaveLength(4)
  })

  it.each(['not JSON', 'null', '{}', '[{"status":"published"}]'])('does not overwrite unreadable news (%s)', (raw) => {
    const key = 'sec6.example.news.v1'
    localStorage.setItem(key, raw)
    expect(publishedNews(newsStore.get())).toHaveLength(4)
    expect(newsStore.damaged()).toBe(true)
    expect(saveStory({ ...blankStory('Zhou'), headline: 'draft' })).toBe(false)
    expect(localStorage.getItem(key)).toBe(raw)
    newsStore.reset()
    expect(newsStore.damaged()).toBe(false)
    expect(newsStore.set([])).toBe(true)
    expect(newsStore.get()).toEqual([])
  })

  it('does not render an incompatible nested record or replace it on a write', () => {
    const raw = JSON.stringify([{ ...get('moss-figure-2'), checks: [null] }])
    localStorage.setItem('sec6.example.inquiry.v1', raw)
    expect(inquiryStore.damaged()).toBe(true)
    expect(get('moss-figure-2').checks[0].userId).toBeDefined()
    expect(addResponse('moss-figure-2', ben, 'reader', 'reply')).toBe(false)
    expect(localStorage.getItem('sec6.example.inquiry.v1')).toBe(raw)
  })

  it('reports a failed save without changing the view when storage is full', () => {
    const before = newsStore.get()
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Full', 'QuotaExceededError') })
    try {
      expect(moveStory(before[0].id, 1)).toBe(false)
      expect(newsStore.get()).toBe(before)
      expect(raise()).toBeNull()
    } finally {
      set.mockRestore()
    }
  })
})

describe('Inquiry records', () => {
  it('takes one signal per account and none from the person who raised the concern', () => {
    const id = raise()
    recordCheck(id, ana, '')
    recordCheck(id, ben, 'saw it')
    recordCheck(id, ben, 'again')
    reportFalse(id, ben, 'wrong', 'page 2')
    expect(get(id).checks).toHaveLength(1)
    expect(get(id).falseReports).toHaveLength(0)
    expect(signalOf(get(id), ana.id)).toBe('own')
    withdrawCheck(id, ben)
    expect(signalOf(get(id), ben.id)).toBeNull()
  })

  it('never lets checks change the standing', () => {
    const id = raise()
    for (let n = 10; n < 40; n++) recordCheck(id, { id: n, name: `r${n}` }, '')
    expect(get(id).checks).toHaveLength(30)
    expect(get(id).standing).toBe('unverified')
  })

  it('keeps the earlier wording, and leaves open reports for an editor to settle', () => {
    const id = raise()
    reportFalse(id, ben, 'wrong', 'page 2')
    const report = get(id).falseReports[0].id
    correct(id, ben, 'not mine to change', 'because')
    expect(get(id).corrections).toHaveLength(0)
    correct(id, ana, 'second wording', 'misread')
    expect(get(id).observation).toBe('second wording')
    expect(get(id).corrections[0]).toMatchObject({ before: 'first wording', after: 'second wording' })
    expect(get(id).falseReports[0].outcome).toBe('open')
    settleReport(id, report, ana, 'declined')
    settleReport(id, report, ben, 'accepted')
    expect(get(id).falseReports[0].outcome).toBe('open')
    settleReport(id, report, eve, 'accepted')
    correct(id, ana, 'third wording', 'page 2 says so')
    expect(get(id).corrections[1].reportId).toBe(report)
  })

  it('shows the moss example with a check, an error in the claim, a correction and the author\'s answer', () => {
    const moss = get('moss-figure-2')
    expect([moss.checks, moss.falseReports, moss.corrections, moss.responses].map((list) => list.length)).toEqual([1, 1, 1, 1])
    expect(moss.corrections[0].reportId).toBe(moss.falseReports[0].id)
    addResponse('moss-figure-2', ben, 'reader', 'more evidence')
    expect(get('moss-figure-2').responses).toHaveLength(2)
  })

  it('uses only example DOIs and marks every invented name', () => {
    for (const { paper } of inquiryStore.get()) {
      expect(cleanDoi(paper.doi)).toMatch(/^10\.5555\//)
      for (const name of [paper.journal, paper.authors, paper.institution]) expect(wordings(name)).toMatch(/（虚构）.*\(fictional\)/)
    }
    expect(cleanDoi('https://doi.org/10.5555/sec6.demo.0142')).toBe('10.5555/sec6.demo.0142')
    expect(cleanDoi('sec6.demo')).toBeNull()
  })
})

describe('homepage news', () => {
  it('keeps drafts off the homepage and follows the editor\'s order', () => {
    const story = { ...blankStory('Zhou'), headline: 'Draft' }
    saveStory(story)
    expect(publishedNews(newsStore.get()).map((item) => item.id)).not.toContain(story.id)
    expect(saveStory({ ...story, status: 'published' })).toBe(false)
    expect(saveStory({ ...story, status: 'published', body: 'Text' })).toBe(false)
    expect(newsStore.get()[0].status).toBe('draft')
    expect(saveStory({ ...story, status: 'published', headline: 'Live', body: 'Text', cover: '/sec6/news-name.webp' })).toBe(true)
    expect(publishedNews(newsStore.get())[0].headline).toBe('Live')
    moveStory(story.id, 1)
    expect(newsStore.get()[1].id).toBe(story.id)
    moveStory(newsStore.get()[0].id, -1)
    expect(newsStore.get()).toHaveLength(5)
  })
})
