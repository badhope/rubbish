import { afterEach, describe, expect, it, vi } from 'vitest'
import { readLegacyNews } from '../local/news'
import { emptyStory, isLocalCover, newsLink, newsText, savePayload, validSlug, type NewsStory } from './story'

const key = 'sec6.example.news.v1'
const original: NewsStory = {
  ...emptyStory(), id: 'a-new-name', status: 'published', by: 'Example editor', headline: '标题',
  updatedAt: '2026-12-23T08:00:00.000Z', publishedAt: '2026-12-23T08:00:00.000Z', revision: 42,
  cover: '/sec6/news-name.webp', isSample: true, next: null, body: '正文',
}

afterEach(() => { vi.restoreAllMocks(); localStorage.removeItem(key) })

describe('news from the previous local preview', () => {
  it('ignores unmodified samples and imports only copy, never publication state', () => {
    const raw = JSON.stringify([original, { ...original, updatedAt: 'later', headline: 'edited' }, { ...original, id: 'local' }])
    localStorage.setItem(key, raw)
    const drafts = readLegacyNews()
    expect(drafts?.map((draft) => draft.headline)).toEqual(['edited', '标题'])
    expect(drafts?.[0]).not.toHaveProperty('id')
    expect(drafts?.[0]).not.toHaveProperty('status')
    expect(drafts?.[0]).not.toHaveProperty('by')
    expect(drafts?.[0].cover).toBe(original.cover)
    expect(localStorage.getItem(key)).toBe(raw)
  })

  it('never makes a request to a URL from a local record', () => {
    localStorage.setItem(key, JSON.stringify([{ ...original, id: 'custom', cover: 'https://example.org/tracker' }]))
    expect(readLegacyNews()?.[0].cover).toBe('')
    expect(isLocalCover('data:image/svg+xml;base64,PHN2Zy8+')).toBe(false)
    expect(isLocalCover('data:image/webp;base64,QUJD')).toBe(true)
  })

  it.each(['not JSON', 'null', '{}', '[{"status":"published"}]'])('does not overwrite unreadable data (%s)', (raw) => {
    localStorage.setItem(key, raw)
    expect(readLegacyNews()).toBeNull()
    expect(localStorage.getItem(key)).toBe(raw)
  })

  it('tolerates unavailable local storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('Blocked', 'SecurityError') })
    expect(readLegacyNews()).toBeNull()
  })
})

describe('server-backed news', () => {
  it('preserves an existing cover and pins the original revision', () => {
    const story = { ...original, cover: '/api/studio/news/id/cover?v=42' }
    const payload = savePayload(story, 'published', story)
    expect(payload.revision).toBe(42)
    expect(payload).not.toHaveProperty('cover')
    expect(payload).not.toHaveProperty('by')
    expect(payload).not.toHaveProperty('publishedAt')
    expect(savePayload({ ...story, cover: 'new' }, 'draft', story).cover).toBe('new')
    expect(savePayload(original, 'draft')).not.toHaveProperty('revision')
  })

  it('only uses defined internal links and allows an explicit removal', () => {
    expect(newsLink('inquiry')?.[1]).toBe('/inquiry')
    expect(newsLink('https://example.net')).toBeUndefined()
    expect(newsLink('constructor')).toBeUndefined()
    expect(savePayload(original, 'draft')).not.toHaveProperty('destination')
    expect(savePayload({ ...original, destination: null }, 'draft', original)).toHaveProperty('destination', null)
  })

  it('falls back for each untranslated field separately', () => {
    const story = { ...original, headlineEn: 'Headline', bodyEn: '  ' }
    expect(newsText(story, true)).toEqual({ headline: 'Headline', dek: '', body: '正文' })
    expect(newsText(story, false).headline).toBe('标题')
  })

  it('does not resolve route params outside the news API', () => {
    expect(validSlug('a-new-name')).toBe(true)
    for (const slug of ['.', '..', 'a/b', '../users', 'a?b', 'a#b', 'a%2Fb', '']) expect(validSlug(slug)).toBe(false)
  })
})
