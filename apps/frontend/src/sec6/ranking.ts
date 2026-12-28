/**
 * How a lead story earns its place: clicks inside the section, plus 20 for an editorial recommendation.
 *
 * - Clicks are `reads` from the catalogue API: openings of the article by signed-in readers. The number a
 *   reader sees is always this one; the bonus is never added to it.
 * - A recommendation counts once per article, however many editors recommend it or how often.
 * - Equal scores go to the article more readers opened, then to the newer one, then to the higher id,
 *   so the order never depends on how the list arrived.
 */
export const RECOMMENDATION_WORTH = 20

export interface Rankable {
  id: number
  reads?: number | null
  created_at: string
}

export interface Ranked<T extends Rankable> {
  item: T
  clicks: number
  recommended: boolean
  score: number
}

export function rankStories<T extends Rankable>(items: readonly T[], recommendedIds: Iterable<number>): Ranked<T>[] {
  const recommended = new Set(recommendedIds)
  const once = new Map(items.map((item) => [item.id, item]))
  return [...once.values()]
    .map((item) => {
      const clicks = Math.max(0, item.reads ?? 0)
      const picked = recommended.has(item.id)
      return { item, clicks, recommended: picked, score: clicks + (picked ? RECOMMENDATION_WORTH : 0) }
    })
    .sort((a, b) => b.score - a.score || b.clicks - a.clicks || newer(a.item, b.item) || b.item.id - a.item.id)
}

/** Newest first, by publication time. */
export const newer = (a: Rankable, b: Rankable) => Date.parse(b.created_at) - Date.parse(a.created_at)
