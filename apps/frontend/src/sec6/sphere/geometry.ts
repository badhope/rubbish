import type { SectionKey } from '@/sec6/sections'

/**
 * The site's one drawing: an armillary sphere (浑仪), the instrument at the centre of the emblem.
 *
 * Its fixed outer layer is called 六合仪, the instrument of the six directions. Here each of the six sections is one
 * of its rings, and the rings are the real ones: the angles between them are the angles on a real instrument.
 *
 *   advances      赤道  the equator       fixed; the stars rise along it
 *   perspectives  黄道  the Sun's path    23.4° from the equator; calendars are worked out on it
 *   open          地平  the horizon       level ground, where everybody stands
 *   rubbish       白道  the Moon's path   5.1° off the Sun's path, and the one ring with a half twist: a Möbius strip
 *   inquiry       子午  the meridian      the fixed line every reading is checked against
 *   ailab         窥管  the sighting tube the part you look through
 *
 * x is right, y is up, z is toward the reader.
 */
export type Vec3 = readonly [number, number, number]
/** x, y, z, w */
export type Quat = readonly [number, number, number, number]

export const RAD = Math.PI / 180
/** A Chinese circle has 365¼ degrees, one for each day, so the last mark on a ring sits a quarter step from the first. */
export const DEGREES = 365.25
/** Height of the pole above the horizon: Beijing, where the old instruments still stand. */
const POLE = 39.9 * RAD
const OBLIQUITY = 23.44 * RAD
const MOON = 5.14 * RAD

export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const unit = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
/** a turned about the axis k by an angle. */
export const turn = (a: Vec3, k: Vec3, angle: number): Vec3 => {
  const [c, s] = [Math.cos(angle), Math.sin(angle)]
  const x = cross(k, a)
  const d = dot(k, a) * (1 - c)
  return [a[0] * c + x[0] * s + k[0] * d, a[1] * c + x[1] * s + k[1] * d, a[2] * c + x[2] * s + k[2] * d]
}

export const AXIS: Vec3 = [Math.cos(POLE), Math.sin(POLE), 0]

export interface Ring {
  key: SectionKey
  /** Two directions in the ring's plane, and its axis. */
  e1: Vec3
  e2: Vec3
  n: Vec3
  radius: number
  /** Half the width of its broad face. */
  half: number
  /** Half turns the face makes in one lap. */
  twist: 0 | 1
}

function ring(key: SectionKey, normal: Vec3, toward: Vec3, radius: number, half: number, twist: 0 | 1 = 0): Ring {
  const n = unit(normal)
  const k = dot(toward, n)
  const e1 = unit([toward[0] - n[0] * k, toward[1] - n[1] * k, toward[2] - n[2] * k])
  return { key, e1, e2: cross(n, e1), n, radius, half, twist }
}

/** The six rings, `day` turns after the start. The outer three never move; the inner three turn with the sky. */
export function rings(day: number): Ring[] {
  const sky = day * Math.PI * 2
  const node: Vec3 = turn([0, 0, 1], AXIS, sky + 0.95)
  const sun = turn(AXIS, node, OBLIQUITY)
  const moonNode = turn(node, sun, 1.9)
  const moon = turn(sun, moonNode, MOON)
  const sight = turn([0, 0, 1], AXIS, -sky * 1.7 + 0.62)
  return [
    ring('advances', AXIS, [0, 0, 1], 0.985, 0.05),
    ring('perspectives', sun, node, 0.885, 0.042),
    ring('open', [0, 1, 0], [1, 0, 0], 1.075, 0.062),
    ring('rubbish', moon, moonNode, 0.79, 0.06, 1),
    ring('inquiry', [0, 0, 1], [0, 1, 0], 1.0, 0.055),
    ring('ailab', sight, AXIS, 0.69, 0.034),
  ]
}

export const RING_ORDER: readonly SectionKey[] = ['advances', 'perspectives', 'open', 'rubbish', 'inquiry', 'ailab']

/* ── Turning the whole instrument ── */
export const IDENTITY: Quat = [0, 0, 0, 1]
export const multiply = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
]
export const about = (axis: Vec3, angle: number): Quat => {
  const s = Math.sin(angle / 2)
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)]
}
export const between = (a: Vec3, b: Vec3): Quat => {
  const d = dot(a, b)
  if (d < -0.9999) return about(unit(cross(a, Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), Math.PI)
  const c = cross(a, b)
  const l = Math.hypot(c[0], c[1], c[2], 1 + d)
  return [c[0] / l, c[1] / l, c[2] / l, (1 + d) / l]
}
export function slerp(a: Quat, b: Quat, t: number): Quat {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]
  const sign = d < 0 ? -1 : 1
  d *= sign
  const angle = Math.acos(Math.min(1, d))
  const [ka, kb] = angle < 1e-4 ? [1 - t, t] : [Math.sin((1 - t) * angle) / Math.sin(angle), Math.sin(t * angle) / Math.sin(angle)]
  const q = [0, 1, 2, 3].map((i) => a[i] * ka + b[i] * kb * sign)
  const l = Math.hypot(...q)
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]
}
/** Column-major, as WebGL takes it. */
export const matrix = ([x, y, z, w]: Quat): number[] => [
  1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w),
  2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w),
  2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y),
]
export const apply = (m: readonly number[], a: Vec3): Vec3 => [
  m[0] * a[0] + m[3] * a[1] + m[6] * a[2],
  m[1] * a[0] + m[4] * a[1] + m[7] * a[2],
  m[2] * a[0] + m[5] * a[1] + m[8] * a[2],
]

/** As in the emblem: seen from a little above, the meridian almost a full circle and the horizon a flat one. */
export const REST: Quat = multiply(about([1, 0, 0], 17 * RAD), about([0, 1, 0], -24 * RAD))

/** The section's own ring opens toward the reader; the others fall into place behind it. */
export function facing(key: SectionKey, day = 0): Quat {
  const found = rings(day).find((item) => item.key === key)!
  // Each ring keeps a little of its natural lean, so no two sections look alike.
  const lean: Record<SectionKey, Vec3> = {
    advances: [0.42, 0.5, 0.76], perspectives: [-0.5, 0.42, 0.76], open: [0.06, 0.62, 0.78],
    rubbish: [0.58, -0.34, 0.74], inquiry: [-0.34, 0.2, 0.92], ailab: [0.62, 0.3, 0.72],
  }
  const start = REST
  const now = apply(matrix(start), found.n)
  const goal = unit(lean[key])
  const flip: Vec3 = dot(now, goal) < 0 ? [-now[0], -now[1], -now[2]] : now
  return multiply(between(flip, goal), start)
}
