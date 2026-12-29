import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'

export interface FirstLineCard {
  id: number
  title: string
  short_title?: string | null
  author_name: string
  author_username?: string | null
  content_track?: string | null
  content_genre?: string | null
  discipline: string
  year: number
  published_at?: string | null
  /** the author's own summary (public) */
  note: string
  /** body text; null for viewers who cannot open the manuscript */
  opening: string | null
  lang: string | null
  reading_minutes: number | null
  margin_count: number
  margin_latest: { topic_id: number; title: string; quote: string | null } | null
}

export interface FirstLines {
  data: FirstLineCard[]
  total_works: number
  shows_openings: boolean
}

/** The newest published works, each shown by how it begins (GET /explore/first-lines). */
export function useFirstLines(limit: number, enabled = true) {
  return useQuery<FirstLines>({
    queryKey: ['explore', 'first-lines', limit],
    queryFn: async ({ signal }) => (await api.get<FirstLines>('/explore/first-lines', {
      params: { limit }, signal, inlineTransientErrors: true,
    })).data,
    enabled,
    staleTime: 60_000,
  })
}
