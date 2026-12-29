import { describe, expect, it } from 'vitest'
import { cropRect, firstCrop, settle } from './crop'

describe('the fixed news crop', () => {
  it('takes the largest 16:9 window from a portrait and a landscape', () => {
    const tall = cropRect(900, 1600, { x: 0.5, y: 0.5, zoom: 1 })
    expect(tall.w).toBe(900)
    expect(tall.h).toBeCloseTo(506.25)
    const wide = cropRect(3000, 900, { x: 0.5, y: 0.5, zoom: 1 })
    expect(wide.h).toBe(900)
    expect(wide.w).toBe(1600)
  })

  it('never leaves the picture, however far it is dragged or zoomed', () => {
    for (const [w, h] of [[900, 1600], [1600, 900], [500, 500]]) {
      for (const crop of [{ x: -3, y: 9, zoom: 0.2 }, { x: 0, y: 0, zoom: 2.5 }, { x: 1, y: 1, zoom: 99 }]) {
        const r = cropRect(w, h, settle(w, h, crop))
        expect(r.x).toBeGreaterThanOrEqual(-1e-6)
        expect(r.y).toBeGreaterThanOrEqual(-1e-6)
        expect(r.x + r.w).toBeLessThanOrEqual(w + 1e-6)
        expect(r.y + r.h).toBeLessThanOrEqual(h + 1e-6)
        expect(r.w / r.h).toBeCloseTo(16 / 9)
      }
    }
  })

  it('looks above the middle of a portrait first', () => {
    expect(firstCrop(900, 1600).y).toBeLessThan(0.5)
    expect(firstCrop(1600, 900).y).toBe(0.5)
  })
})
