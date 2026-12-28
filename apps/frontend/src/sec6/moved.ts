import type { TopicSearch } from './topics'

/** Where a former department's works are now. This file stays small: the root route loads it with every page. */
const MOVED: Record<string, { to: '/advances' | '/perspectives' | '/rubbish'; topic?: string }> = {
  frontier: { to: '/advances' },
  strategy: { to: '/perspectives' },
  field: { to: '/advances' },
  paranormal: { to: '/rubbish' },
  special: { to: '/perspectives' },
  // This department had a single unit, so its page is that topic.
  machines: { to: '/advances', topic: 'nonhuman' },
}

/** The new address for /departments and /departments/<slug>. Anything else is not a department address. */
export function movedDepartment(pathname: string): { to: '/catalog' | '/advances' | '/perspectives' | '/rubbish'; search: TopicSearch } | undefined {
  const parts = pathname.split('/').filter(Boolean)
  if (parts[0] !== 'departments' || parts.length > 2) return undefined
  const moved = Object.hasOwn(MOVED, parts[1] ?? '') ? MOVED[parts[1]] : undefined
  if (!moved) return { to: '/catalog', search: {} }
  return { to: moved.to, search: moved.topic ? { topic: moved.topic } : {} }
}
