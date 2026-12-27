import { describe, expect, it } from 'vitest'
import { clampPageNumber } from '../page-clamp'

describe('clampPageNumber', () => {
  it('keeps a valid page unchanged', () => {
    expect(clampPageNumber(2, 5)).toBe(2)
  })

  it('falls back to the last available page after the list shrinks', () => {
    expect(clampPageNumber(4, 2)).toBe(2)
    expect(clampPageNumber(3, 0)).toBe(1)
  })

  it('does nothing while the total is unknown', () => {
    expect(clampPageNumber(3, undefined)).toBe(3)
  })

  it('normalizes non-positive or invalid page values', () => {
    expect(clampPageNumber(0, 3)).toBe(1)
    expect(clampPageNumber(Number.NaN, 3)).toBe(1)
  })
})
