import { describe, expect, it } from 'vitest'
import { isOverseasReadPath, isPublicReadPath } from '@/lib/access'

describe('public read paths', () => {
  it('opens collection detail to anonymous and overseas readers', () => {
    expect(isPublicReadPath('/collections/1/01')).toBe(true)
    expect(isOverseasReadPath('/collections/1/01')).toBe(true)
    expect(isPublicReadPath('/collections/3/06')).toBe(true)
  })

  it('keeps discipline details public and retires the old /fields index', () => {
    expect(isPublicReadPath('/fields')).toBe(false)
    expect(isPublicReadPath('/fields/')).toBe(false)
    expect(isPublicReadPath('/fields/physics')).toBe(true)
    expect(isPublicReadPath('/atlas')).toBe(true)
    expect(isOverseasReadPath('/atlas')).toBe(true)
  })

  it('retires removed community columns and old /qa paths from public reads', () => {
    expect(isPublicReadPath('/academic-verification')).toBe(false)
    expect(isPublicReadPath('/conjectures')).toBe(false)
    expect(isPublicReadPath('/roundtables')).toBe(false)
    expect(isPublicReadPath('/library/3')).toBe(false)
    expect(isPublicReadPath('/qa')).toBe(false)
    expect(isPublicReadPath('/qa/58')).toBe(false)
    expect(isPublicReadPath('/qa/extra')).toBe(false)
    expect(isPublicReadPath('/hot')).toBe(false)
    expect(isPublicReadPath('/dm')).toBe(false)
  })

  it('opens the collections index and keeps incomplete or nested paths outside the read list', () => {
    for (const allowsRead of [isPublicReadPath, isOverseasReadPath]) {
      expect(allowsRead('/collections')).toBe(false)
      expect(allowsRead('/collections/1')).toBe(false)
      expect(allowsRead('/collections/1/01/edit')).toBe(false)
    }
  })
})
