import { skipToken, useQuery } from '@tanstack/react-query'
import { useRouterState } from '@tanstack/react-router'
import { keys } from '@/hooks/api/query-keys'
import { useLibraryKey, type DepartmentLibrary } from '@/hooks/api/use-departments'
import { PLACES, placeOf, type Place } from '@/lib/places'
import type { ResourceResponse } from '@/lib/types'
import { sectionOfWork } from '@/sec6/membership'

/**
 * The place the reader is in. A work belongs to the section that lists it, so its page keeps that section's colour
 * and trail. This only listens to what the page itself loads and never asks for anything: until the work is known,
 * the page is in ink.
 */
export function usePlaceHere(): Place | undefined {
  // The page on screen, not the one still loading, so the old page never changes colour.
  const pathname = useRouterState({ select: (state) => (state.resolvedLocation ?? state.location).pathname })
  const id = Number(/^\/catalog\/(\d+)\/?$/.exec(pathname)?.[1] ?? 0)
  const detail = useQuery<ResourceResponse>({ queryKey: keys.catalog.detail(id), queryFn: skipToken })
  const library = useQuery<DepartmentLibrary>({ queryKey: useLibraryKey(), queryFn: skipToken })
  if (!id) return placeOf(pathname)
  const work = detail.data ?? library.data?.works.find((item) => item.id === id)
  const section = work && sectionOfWork(work)
  return section ? PLACES.find((place) => place.key === section) : placeOf(pathname)
}
