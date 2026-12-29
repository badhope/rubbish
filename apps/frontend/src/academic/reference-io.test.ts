import { describe, expect, it } from 'vitest'

import { parseBibTeX, parseReferences, parseRIS, toBibTeX, toRIS } from './reference-io'
import type { AcademicReference } from './types'

const refs: AcademicReference[] = [
  {
    id: 7,
    project_id: null,
    title: 'Sleep and Wakefulness',
    authors: 'Kleitman, Nathaniel',
    venue: 'University of Chicago Press',
    year: 1963,
    doi: '10.1000/example',
    url: 'https://example.org/sleep',
    status: 'to_read',
    rating: null,
    notes: null,
    tags: '睡眠, 昼夜节律',
    created_at: '',
    updated_at: '',
  },
]

describe('reference import/export', () => {
  it('parses BibTeX entries with nested braces and author names', () => {
    const items = parseBibTeX(`
@article{kleitman1963,
  title = {Sleep and {Wakefulness}: A {Review}},
  author = {Kleitman, Nathaniel and Åkerstedt, Torbjörn},
  journal = {Journal of Sleep},
  year = {1963},
  doi = {https://doi.org/10.1000/example},
  keywords = {sleep; rhythm}
}
`)
    expect(items).toHaveLength(1)
    expect(items[0].title).toBe('Sleep and Wakefulness: A Review')
    expect(items[0].authors).toBe('Nathaniel Kleitman、Torbjörn Åkerstedt')
    expect(items[0].venue).toBe('Journal of Sleep')
    expect(items[0].year).toBe(1963)
    expect(items[0].doi).toBe('10.1000/example')
    expect(items[0].tags).toBe('sleep, rhythm')
  })

  it('parses RIS records and detects the format automatically', () => {
    const text = `TY  - JOUR\nTI  - A RIS Paper\nAU  - Zhang, San\nAU  - Li, Si\nJO  - Journal of Tests\nPY  - 2025\nDO  - 10.1000/ris\nKW  - testing\nKW  - import\nER  - \n`
    const items = parseReferences(text)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      title: 'A RIS Paper',
      authors: 'Zhang, San、Li, Si',
      venue: 'Journal of Tests',
      year: 2025,
      doi: '10.1000/ris',
      tags: 'testing, import',
    })
    expect(parseRIS(text)[0].title).toBe('A RIS Paper')
  })

  it('exports BibTeX and RIS that can be imported back', () => {
    const bib = toBibTeX(refs)
    expect(bib).toContain('@article{')
    expect(bib).toContain('title = {Sleep and Wakefulness}')
    expect(bib).toContain('author = {Kleitman, Nathaniel}')
    expect(parseBibTeX(bib)[0].title).toBe('Sleep and Wakefulness')

    const ris = toRIS(refs)
    expect(ris).toContain('TY  - JOUR')
    expect(ris).toContain('TI  - Sleep and Wakefulness')
    expect(ris).toContain('ER  - ')
    expect(parseRIS(ris)[0].title).toBe('Sleep and Wakefulness')
  })
})
