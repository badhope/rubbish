import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SECTIONS } from '../sections'
import { rings } from './geometry'
import { GOLD, LIGHT, lookAt, stillOf } from './look'
import { driftAt } from './motion'

describe('home armillary sphere', () => {
  it('matches each physical ring to its own section even as the inner rings turn', () => {
    for (const day of [0, 0.5]) {
      const pose = lookAt(null, day, 'sections')
      expect(pose.tint).toEqual(rings(day).map(({ key }) => LIGHT[key]))
      expect(new Set(pose.tint.map((color) => color.join(','))).size).toBe(SECTIONS.length)
      expect(pose.light.every((value) => value > 0)).toBe(true)
    }
  })

  it('keeps the gold option and supplies both first-paint images', () => {
    expect(lookAt(null).tint).toEqual(SECTIONS.map(() => GOLD))
    expect(stillOf(null)).toBe('/sec6/ring-rest.webp')
    expect(stillOf(null, 'sections')).toBe('/sec6/ring-home.webp')
    for (const palette of ['gold', 'sections'] as const) {
      expect(existsSync('public' + stillOf(null, palette))).toBe(true)
    }
  })

  it.each(SECTIONS)('turns to the same $key view as the destination page', ({ key }) => {
    expect(lookAt(key, 0.3, 'sections')).toEqual(lookAt(key, 0.3))
    expect(stillOf(key, 'sections')).toBe(stillOf(key))
    expect(existsSync('public' + stillOf(key, 'sections'))).toBe(true)
  })

  it('moves less while focused and starts at the exact first-paint pose', () => {
    expect(driftAt(0, false)).toEqual({ day: 0, pitch: 0, yaw: 0 })
    const full = driftAt(4, false)
    const quiet = driftAt(4, true)
    expect(quiet.day).toBeGreaterThan(0)
    expect(quiet.day).toBeLessThan(full.day)
    expect(quiet.pitch).toBeLessThan(full.pitch)
    expect(quiet.yaw).toBeLessThan(full.yaw)
  })

  it.each(SECTIONS)('never flips $key while turning or selecting a section', ({ key }) => {
    let previous = lookAt(key).attitude
    let smallest = 1
    for (let tick = 1; tick <= 600; tick++) {
      const pose = lookAt(key, driftAt(tick / 20, false).day)
      const dot = pose.attitude.reduce((sum, n, i) => sum + n * previous[i], 0)
      smallest = Math.min(smallest, Math.abs(dot))
      previous = pose.attitude
    }
    expect(smallest).toBeGreaterThan(0.999)
  })
})
