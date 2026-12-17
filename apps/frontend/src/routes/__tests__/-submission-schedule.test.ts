import { describe, expect, it } from 'vitest'
import {
  EMPTY_FORM,
  draftPayloadToForm,
  formToDraftPayload,
  toLocalDateTimeInput,
  toPublishAtISO,
} from '../write/-model'

describe('submission publish schedule helpers', () => {
  it('converts an empty value to no schedule', () => {
    expect(toPublishAtISO('')).toBeNull()
    expect(toLocalDateTimeInput(null)).toBe('')
  })

  it('round-trips a UTC moment through the local input', () => {
    const iso = '2026-12-08T12:30:00.000Z'
    const local = toLocalDateTimeInput(iso)
    expect(local).toHaveLength(16)
    expect(toPublishAtISO(local)).toBe(iso)
  })

  it('ignores an invalid input instead of sending a broken date', () => {
    expect(toPublishAtISO('not-a-date')).toBeNull()
  })

  it('keeps the schedule in the server draft payload', () => {
    const form = { ...EMPTY_FORM, title: '预约稿', publishAt: '2026-12-08T20:00' }
    const restored = draftPayloadToForm(formToDraftPayload(form), '')
    expect(restored.publishAt).toBe('2026-12-08T20:00')
    expect(restored.title).toBe('预约稿')
  })
})
