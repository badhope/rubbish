/** Clamp a 1-based list page into the range reported by the server. */
export function clampPageNumber(page: number, totalPages: number | undefined): number {
  const current = Number.isFinite(page) ? Math.max(1, Math.floor(page)) : 1
  if (totalPages === undefined || !Number.isFinite(totalPages)) return current
  return Math.min(current, Math.max(1, Math.floor(totalPages)))
}
