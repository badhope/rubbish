// Shared by the opening and the reader. Keep the article parser out of the opening.
export const recordNumber = (id: number) => String(id).padStart(4, '0')

/**
 * A saved place worth offering back: anything past the opening paragraph, up to the last one, unless
 * the work is marked finished. (The first version hid saves under 3 % and over 97 %, so a deliberate
 * save near either end was confirmed and then never offered.)
 */
export function isResumable(percent: number | null | undefined, completed?: boolean | null): boolean {
  return !completed && typeof percent === 'number' && percent > 0
}

/** Whole-number label that never reads 0 % for a real place, nor 100 % short of the end. */
export function percentLabel(percent: number): number {
  if (percent >= 100) return 100
  return Math.min(99, Math.max(1, Math.round(percent)))
}
