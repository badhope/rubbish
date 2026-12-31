import * as v from 'valibot'
import { keys } from '../inquiry/types'

// Previous previews could contain invented examples, identities, replies and
// private reports. Only copy this user's form fields on an explicit request.
const preview = v.object({
  id: v.string(), authorId: v.number(),
  paper: v.object({
    field: v.string(), journal: v.string(), title: v.string(),
    doi: v.string(), authors: v.string(), institution: v.string(),
  }),
  origin: v.picklist(['original', 'reported']),
  standing: v.picklist(keys),
  headline: v.string(), observation: v.string(), where: v.string(), evidence: v.array(v.string()),
  reportSource: v.optional(v.string(), ''), standingSource: v.optional(v.string(), ''),
})

export function readLegacyConcerns(userId: number) {
  try {
    const raw = localStorage.getItem('sec6.example.inquiry.v1')
    if (!raw) return []
    const records: unknown = JSON.parse(raw)
    if (!Array.isArray(records)) return null
    return records.flatMap(value => {
      const row = v.safeParse(preview, value)
      if (!row.success || row.output.authorId !== userId || !row.output.id.startsWith('concern-')) return []
      const { paper, origin, standing, headline, observation, where, evidence, reportSource, standingSource } = row.output
      return [{ ...paper, origin, standing, headline, observation, where, evidence: evidence.join('\n'), reportSource, standingSource }]
    })
  } catch {
    return null
  }
}
