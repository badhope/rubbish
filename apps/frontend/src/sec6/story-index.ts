import type { DepartmentWork } from '@/hooks/api/use-departments'
import { sectionOfWork, type StorySection } from './membership'
import { newer } from './ranking'
import { sectionOf } from './sections'
import { topicOfWork } from './topics'

type Shelves = Record<StorySection, DepartmentWork[]>
type Snapshot = { shelves: Shelves; latest: Partial<Shelves> }

// Query data is immutable. Readers share a snapshot only while they share the
// same array. A replacement, including a change of account, gets a fresh index.
const snapshots = new WeakMap<readonly DepartmentWork[], Snapshot>()
const searchableText = new WeakMap<DepartmentWork, string>()

export function storyIndex(works: readonly DepartmentWork[]): Snapshot {
  const current = snapshots.get(works)
  if (current) return current
  const shelves: Shelves = { advances: [], perspectives: [], rubbish: [] }
  for (const work of works) shelves[sectionOfWork(work)].push(work)
  const snapshot = { shelves, latest: {} }
  snapshots.set(works, snapshot)
  return snapshot
}

/** The archive retains server order. Sort a section once, only when requested. */
export function latestStories(works: readonly DepartmentWork[], section: StorySection) {
  const { shelves, latest } = storyIndex(works)
  return latest[section] ??= [...shelves[section]].sort(newer)
}

function textOf(work: DepartmentWork) {
  const cached = searchableText.get(work)
  if (cached !== undefined) return cached
  const section = sectionOf(sectionOfWork(work))
  const topic = topicOfWork(work)
  const text = [
    work.title, work.short_title, work.abstract, work.discipline,
    section.zh, section.en, topic?.zh, topic?.en,
    ...(work.authors ?? []), ...(work.tags ?? []),
  ].filter(Boolean).join(' ').toLowerCase()
  searchableText.set(work, text)
  return text
}

export function filterArchive(works: DepartmentWork[], section: StorySection | 'all', topic: string, year: number | 'all', keyword: string) {
  const candidates = section === 'all' ? works : storyIndex(works).shelves[section]
  const term = keyword.trim().toLowerCase()
  if (!term && topic === 'all' && year === 'all') return candidates
  return candidates.filter((work) =>
    (year === 'all' || work.year === year) &&
    (topic === 'all' || topicOfWork(work)?.slug === topic) &&
    (!term || textOf(work).includes(term)),
  )
}
