import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { ContributionCounts } from '@/lib/contributions'

export interface PublicProfileUser {
  id: number
  username: string
  display_name: string | null
  avatar_url: string | null
  banner_url: string | null
  accent_color: string
  bio: string | null
  affiliation: string | null
  department: string | null
  academic_title: string | null
  research_interests: string | null
  subject_disciplines: string[]
  location: string | null
  website: string | null
  google_scholar: string | null
  orcid: string | null
  contact_email: string | null
  level?: number
  title_key?: string | null
  custom_title?: string | null
  profile_frame?: string | null
  created_at: string | null
}

export interface PublicProfileWork {
  id: number
  title: string
  type: string
  cover_image: string | null
  published_at: string | null
  authors: string[]
  discipline: string
  /** 详情页被打开的次数（page_views 按 /catalog/{id} 聚合）。 */
  read_count: number
  /** 围绕这篇发起的主题数 + 回复数（forum_topics.paper_id）。 */
  discuss_count: number
}

export interface PublicProfileTopic {
  id: number
  title: string
  board_id: number
  board_slug: string | null
  board_name: string | null
  reply_count: number
  created_at: string
  last_activity_at?: string
  excerpt?: string
}

export interface PublicProfileBadge {
  unlocked_at?: string | null
  key: string
  name: string
  tier: string
  category: string
  description: string
}

export interface PublicProfileQuestion {
  id: number
  title: string
  answer_count: number
  accepted: boolean
  bounty_points: number
  created_at: string
}

export interface PublicProfileAnswer {
  id: number
  body: string
  created_at: string
  question_id: number
  question_title: string
  accepted: boolean
}

export interface PublicProfileThought {
  id: number
  body: string
  images: string[]
  like_count: number
  reply_count: number
  created_at: string
}

export interface PublicProfile {
  featured_badges?: string[]
  primary_badge?: string | null
  user: PublicProfileUser
  is_owner: boolean
  following: boolean
  stats: {
    works: number
    forum_topics: number
    forum_replies: number
    followers: number
    following: number
    badges: number
    questions?: number
    answers?: number
    thoughts?: number
  }
  questions?: PublicProfileQuestion[]
  answers?: PublicProfileAnswer[]
  thoughts?: PublicProfileThought[]
  certifications?: string[]
  contributions: ContributionCounts
  works: PublicProfileWork[]
  topics: PublicProfileTopic[]
  badges: PublicProfileBadge[]
}

export function profileKey(username: string) {
  return ['public-profile', username] as const
}

export function usePublicProfile(username: string, enabled = true) {
  return useQuery({
    queryKey: profileKey(username),
    queryFn: async () => (
      await api.get<PublicProfile>(`/users/${encodeURIComponent(username)}/public`)
    ).data,
    enabled: enabled && Boolean(username),
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    retry: false,
  })
}
