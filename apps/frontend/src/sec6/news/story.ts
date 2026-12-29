/** Only the original or the optional translation is shown, field by field. */
export interface NewsFields {
  headline: string
  headlineEn: string
  dek: string
  dekEn: string
  body: string
  bodyEn: string
  cover: string
  coverAlt: string
}

export interface NewsSummary extends Omit<NewsFields, 'body' | 'bodyEn'> {
  id: string
  revision: number
  status: 'draft' | 'published'
  publishedAt: string | null
  updatedAt: string
  by: string
  isSample: boolean
}

export interface NewsStory extends NewsSummary {
  body: string
  bodyEn: string
  next: NewsSummary | null
}

export const COVER = { width: 1600, height: 900 } as const
export const HEADLINE_MAX = 48
export const emptyStory = (): NewsFields => ({
  headline: '', headlineEn: '', dek: '', dekEn: '', body: '', bodyEn: '', cover: '', coverAlt: '',
})

export const newsText = (story: Pick<NewsFields, 'headline' | 'headlineEn' | 'dek' | 'dekEn'> & Partial<Pick<NewsFields, 'body' | 'bodyEn'>>, en: boolean) => ({
  headline: (en && story.headlineEn.trim()) || story.headline,
  dek: (en && story.dekEn.trim()) || story.dek,
  body: (en && story.bodyEn?.trim()) || story.body || '',
})

export const validSlug = (id: string) => /^[a-z0-9][a-z0-9-]{0,63}$/.test(id)
export const isLocalCover = (src: string) =>
  /^\/sec6\/news-(name|inquiry|assistant|books)\.webp$/.test(src) || /^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/]+=*$/i.test(src)

/** Never post a byline, a date, an inherited publish flag or an authenticated image URL. */
export function savePayload(draft: NewsFields, status: NewsSummary['status'], original?: NewsStory) {
  const { headline, headlineEn, dek, dekEn, body, bodyEn, cover, coverAlt } = draft
  return {
    headline, headlineEn, dek, dekEn, body, bodyEn, coverAlt, status,
    ...(cover === original?.cover ? {} : { cover }),
    ...(original ? { revision: original.revision } : {}),
  }
}
