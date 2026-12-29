import * as v from 'valibot'
import { isLocalCover, type NewsFields } from '../news/story'

/** The old preview store is read only, including when damaged. Never send it on page load. */
const key = 'sec6.example.news.v1'
const preview = v.object({
  id: v.string(),
  updatedAt: v.string(),
  headline: v.string(),
  headlineEn: v.optional(v.string(), ''),
  dek: v.string(),
  dekEn: v.optional(v.string(), ''),
  body: v.string(),
  bodyEn: v.optional(v.string(), ''),
  coverAlt: v.string(),
  cover: v.string(),
})
const examples = new Map([
  ['a-new-name', '2026-12-23T08:00:00.000Z'],
  ['inquiry-opens', '2026-12-21T08:00:00.000Z'],
  ['assistant-in-ai-lab', '2026-12-18T08:00:00.000Z'],
  ['whole-books', '2026-12-12T08:00:00.000Z'],
])

export function readLegacyNews(): NewsFields[] | null {
  try {
    const raw = window.localStorage.getItem(key)
    if (raw === null) return []
    const old = v.parse(v.array(preview), JSON.parse(raw))
    return old
      .filter(({ id, updatedAt }) => examples.get(id) !== updatedAt)
      .map(({ headline, headlineEn, dek, dekEn, body, bodyEn, coverAlt, cover }) => ({
        headline, headlineEn, dek, dekEn, body, bodyEn, coverAlt, cover: isLocalCover(cover) ? cover : '',
      }))
  } catch {
    return null
  }
}
