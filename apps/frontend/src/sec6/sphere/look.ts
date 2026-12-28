import type { SectionKey } from '@/sec6/sections'
import { facing, REST, RING_ORDER, type Quat } from './geometry'

type Tint = readonly [number, number, number]
const hex = (value: string): Tint => [1, 3, 5].map((i) => Math.pow(parseInt(value.slice(i, i + 2), 16) / 255, 1.6)) as unknown as Tint

/** The emblem's gold. It is only ever shown on the dark, where it can be read. */
export const GOLD: Tint = [0.93, 0.7, 0.41]
/** The light of each ring: the section's colour, bright enough to be seen on the dark. */
export const RING_COLORS: Record<SectionKey, string> = {
  advances: '#7fb6f2', perspectives: '#efb95a', open: '#76cf9c', rubbish: '#f39a72', inquiry: '#c3d0de', ailab: '#a995f2',
}
export const LIGHT = Object.fromEntries(RING_ORDER.map((key) => [key, hex(RING_COLORS[key])])) as Record<SectionKey, Tint>
export type RestPalette = 'gold' | 'sections'

const mix = (a: Tint, b: Tint, t: number): Tint => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

export interface Look { attitude: Quat; light: number[]; tint: Tint[] }

/** The opening shows all section colours together. Turning to a section uses its normal focused view. */
export function lookAt(key: SectionKey | null, day = 0, palette: RestPalette = 'gold'): Look {
  if (!key) return {
    attitude: REST,
    // Keep the slender inner rings legible beside the broad, reflective horizon.
    light: palette === 'sections' ? [0.7, 0.78, 0.88, 1.04, 0.88, 0.79] : [0.62, 0.8, 0.95, 0.72, 1.05, 0.5],
    tint: RING_ORDER.map((ring) => palette === 'sections' ? LIGHT[ring] : GOLD),
  }
  const rest = mix(LIGHT[key], [0.62, 0.64, 0.68], 0.45)
  return {
    attitude: facing(key, day),
    light: RING_ORDER.map((ring) => (ring === key ? 1.7 : 0.34)),
    tint: RING_ORDER.map((ring) => (ring === key ? LIGHT[key] : rest)),
  }
}

/** The drawing always fills a square the same way, live or still, so changing one for the other cannot be seen. */
export const STAGE = { x: 0, y: 0, radius: 0.72, exposure: 1.1 } as const
export const stillOf = (key: SectionKey | null, palette: RestPalette = 'gold') =>
  `/sec6/ring-${key ?? (palette === 'sections' ? 'home' : 'rest')}.webp`
