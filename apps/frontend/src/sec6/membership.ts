import { departmentOfWork, type ClassifiableWork, type DepartmentSlug } from '@/lib/departments'

/** The three sections that carry articles. */
export type StorySection = 'advances' | 'perspectives' | 'rubbish'

const LOOKS_AHEAD: ReadonlySet<DepartmentSlug> = new Set(['strategy', 'special', 'paranormal'])

/**
 * MISSING API: which section an article belongs to.
 *
 * A work has a track, a genre and a discipline, and no section. Until it has one, two existing facts decide:
 *
 * 1. How its author submitted it. Absurd papers, stories and free writing stay in Rubbish, whatever they are about.
 * 2. For serious research and for essays, the subject, read by the site's own department rules (lib/departments.ts):
 *    strategy and the humanities go to Perspectives, the rest to Advances.
 *
 * Every public work is in exactly one of the three, and nothing about the work itself changes. Subject rules match
 * words, so an editor will disagree with some of them. Production needs one nullable `section` on the work and a
 * control for it in the editorial desk; this function is then the fallback for works nobody has placed yet.
 */
export function sectionOfWork(work: ClassifiableWork & { department?: DepartmentSlug }): StorySection {
  const essay = work.content_track === 'essay' && work.content_genre !== 'joke' && work.content_genre !== 'fiction'
  if (work.track !== 'serious' && !essay) return 'rubbish'
  return LOOKS_AHEAD.has(work.department ?? departmentOfWork(work)) ? 'perspectives' : 'advances'
}
