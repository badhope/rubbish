import type { WorkStructure } from './layers'

/**
 * A paper as a ring of the instrument. Once round is the whole text; an arc is a section; a mark is one sentence, as
 * long as the sentence is. Everything is arithmetic on the lengths the server sends (`domain/catalog/structure.py`).
 */
const PARAGRAPH = 0, TABLE = 2, FORMULA = 3, IMAGE = 4, QUOTE = 5, CODE = 6
/** Text a table, a figure or a formula is worth on the ring, in characters. */
const ROOM: Record<number, number> = { [TABLE]: 120, [IMAGE]: 120, [CODE]: 80, [FORMULA]: 40 }
const GAP = 0.012
const TAU = Math.PI * 2
/** Radii, on a drawing 240 units wide. */
const BAND = 78, FLOOR = 84, REACH = 27

export interface RingPart { from: number; to: number; share: number; arc: string; marks: string; things: Array<{ kind: 'table' | 'image' | 'formula' | 'code'; x: number; y: number }> }

const at = (turn: number, r: number) => [Math.sin(turn * TAU) * r, -Math.cos(turn * TAU) * r] as const
const f = (value: number) => Math.round(value * 100) / 100

export function arcPath(from: number, to: number, r = BAND): string {
  // A whole circle cannot be one arc, so it stops a hair short.
  const end = Math.min(to, from + 0.9999)
  const [x1, y1] = at(from, r), [x2, y2] = at(end, r)
  return `M${f(x1)} ${f(y1)}A${r} ${r} 0 ${end - from > 0.5 ? 1 : 0} 1 ${f(x2)} ${f(y2)}`
}

export function paperRing(structure: WorkStructure): RingPart[] {
  const lengths = structure.sections.map((section) => section.blocks.reduce((sum, [kind, , ...rest]) =>
    sum + (kind === PARAGRAPH || kind === QUOTE ? rest.reduce((a, b) => a + b, 0) : ROOM[kind] ?? 0), 0))
  const total = lengths.reduce((a, b) => a + b, 0) || 1
  const gap = structure.sections.length > 1 ? Math.min(GAP, 0.3 / structure.sections.length) : 0
  const room = 1 - gap * (structure.sections.length > 1 ? structure.sections.length : 0)
  const longest = Math.max(40, ...structure.sections.flatMap((section) => section.blocks.flatMap(([kind, , ...rest]) => (kind === PARAGRAPH || kind === QUOTE ? rest : []))))
  let turn = gap / 2
  return structure.sections.map((section, index) => {
    const from = turn
    const things: RingPart['things'] = []
    const marks: string[] = []
    const scale = room / total
    let here = from
    for (const [kind, , ...rest] of section.blocks) {
      if (kind === PARAGRAPH || kind === QUOTE) {
        for (const length of rest) {
          const wide = length * scale
          // The square root keeps short sentences visible beside a very long one.
          const tall = 3 + Math.sqrt(length / longest) * (REACH - 3)
          const middle = here + wide / 2
          const [x1, y1] = at(middle, FLOOR), [x2, y2] = at(middle, FLOOR + tall)
          marks.push(`M${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}`)
          here += wide
        }
      } else if (ROOM[kind]) {
        const wide = ROOM[kind] * scale
        const [x, y] = at(here + wide / 2, FLOOR + 12)
        things.push({ kind: kind === TABLE ? 'table' : kind === IMAGE ? 'image' : kind === FORMULA ? 'formula' : 'code', x: f(x), y: f(y) })
        here += wide
      }
    }
    turn = from + lengths[index] * scale + gap
    const to = Math.max(from + 0.004, from + lengths[index] * scale)
    return { from, to, share: lengths[index] / total, arc: arcPath(from, to), marks: marks.join(''), things }
  })
}
