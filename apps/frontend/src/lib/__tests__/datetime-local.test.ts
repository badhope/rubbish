import { describe, expect, it } from 'vitest'
import { dateTimeLocalToIso, isoToDateTimeLocal } from '@/lib/datetime-local'

describe('datetime-local helpers', () => {
  it('round-trips an ISO timestamp in local time without shifting hours', () => {
    const local = isoToDateTimeLocal('2026-12-25T06:30:00.000Z')
    expect(local).toMatch(/^2026-12-25T\d{2}:30$/)
    expect(dateTimeLocalToIso(local)).toBe('2026-12-25T06:30:00.000Z')
  })

  it('treats empty and invalid values as no deadline', () => {
    expect(isoToDateTimeLocal(null)).toBe('')
    expect(isoToDateTimeLocal('not-a-date')).toBe('')
    expect(dateTimeLocalToIso('')).toBeNull()
    expect(dateTimeLocalToIso('not-a-date')).toBeNull()
  })
})
