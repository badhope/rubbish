import { afterEach, describe, expect, it, vi } from 'vitest'
import { readLegacyConcerns } from '../local/inquiry'
import { cleanDoi, numeric, pageNumber } from './types'

afterEach(() => { localStorage.clear(); vi.restoreAllMocks() })

describe('Inquiry forms', () => {
  it.each(['not a DOI', '10.999/example', '10.1234/', '10.1234/<>', '10.1234/x y'])('rejects an invalid DOI %s', value => {
    expect(cleanDoi(value)).toBeNull()
  })
  it.each(['10.1234/X', 'doi: 10.1234/X', 'https://doi.org/10.1234/X'])('accepts a DOI or its resolver %s', value => {
    expect(cleanDoi(value)).toBe('10.1234/X')
  })
  it.each([0, -1, 1.2, true, {}, 'foo', '1e2', '999999999999'])('rejects invalid record keys %s', value => {
    expect(numeric(value)).toBeUndefined()
  })
  it('keeps offsets inside the database range', () => {
    expect(pageNumber('100')).toBe(100)
    expect(pageNumber(2147483647)).toBeUndefined()
  })
})

describe('Local preview recovery', () => {
  const key = 'sec6.example.inquiry.v1'
  const old = {
    id: 'concern-151', authorId: 32, paper: { title: 'A real paper', journal: 'Journal', field: 'Math', doi: '10.1234/X', authors: 'Test', institution: 'Lab' },
    headline: 'Here', observation: 'There', where: 'Fig. 1', evidence: ['Caption', 'Label'],
    origin: 'original', standing: 'unverified', falseReports: [{ reason: 'private' }], responses: [{ body: 'reply' }],
  }
  it('only recovers the active account’s own text and never copies old activity', () => {
    const raw = JSON.stringify([old, { ...old, authorId: 43, headline: 'other' }, { ...old, id: 'moss-figure-2' }, null])
    localStorage.setItem(key, raw)
    const forms = readLegacyConcerns(32)
    expect(forms).toHaveLength(1)
    expect(forms?.[0]).toMatchObject({ headline: 'Here', evidence: 'Caption\nLabel', title: 'A real paper' })
    expect(JSON.stringify(forms)).not.toMatch(/private|reply|other|authorId/)
    expect(localStorage.getItem(key)).toEqual(raw)
  })
  it('does not overwrite damaged records or require storage permission', () => {
    localStorage.setItem(key, '{')
    expect(readLegacyConcerns(32)).toBeNull()
    expect(localStorage.getItem(key)).toBe('{')
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('Blocked') })
    expect(readLegacyConcerns(32)).toBeNull()
  })
})
