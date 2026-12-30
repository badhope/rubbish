import { webcrypto } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { submissionAttempt } from '../submission-attempt'

describe('submission attempt', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    sessionStorage.clear()
  })

  it('keeps an uncertain receipt, isolates authors and edits, and forgets a success', async () => {
    vi.stubGlobal('crypto', webcrypto)
    const original = { title: 'private draft', body_markdown: 'unpublished content' }
    const begin = submissionAttempt()
    const first = await begin(7, original)
    expect(first.key).toMatch(/^[a-f0-9]{32}$/)
    expect((await begin(7, original)).key).toBe(first.key)
    const saved = JSON.stringify(sessionStorage)
    expect(saved).not.toContain(original.title)
    expect(saved).not.toContain(original.body_markdown)
    expect((await submissionAttempt()(7, original)).key).toBe(first.key)
    expect((await begin(8, original)).key).not.toBe(first.key)
    const edited = await begin(7, { ...original, title: 'revision' })
    expect(edited.key).not.toBe(first.key)
    first.confirm()
    const restored = await submissionAttempt()(7, { ...original, title: 'revision' })
    expect(restored.key).toBe(edited.key)
    restored.confirm()
    expect((await submissionAttempt()(7, { ...original, title: 'revision' })).key).not.toBe(edited.key)
  })

  it('reuses an attempt in memory when browser storage is unavailable', async () => {
    vi.stubGlobal('sessionStorage', { getItem() { throw new Error('disabled') } })
    const begin = submissionAttempt()
    const first = await begin(8, { type: 'tutorial' })
    expect((await begin(8, { type: 'tutorial' })).key).toBe(first.key)
    first.confirm()
    expect((await begin(8, { type: 'tutorial' })).key).not.toBe(first.key)
  })
})
