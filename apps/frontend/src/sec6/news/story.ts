/** The server supplies only a key. Destinations, accessible names and routing
 * stay local. Unknown keys from a newer server never turn into external links. */
export const NEWS_LINKS = [
  ['about', '/about', '了解科情六处', 'About Scientific Intelligence Sec.6'],
  ['advances', '/advances', '阅读科学前沿', 'Explore Advances'],
  ['perspectives', '/perspectives', '阅读未来展望', 'Read Perspectives'],
  ['open', '/open', '进入开放平台', 'Visit Open'],
  ['rubbish', '/rubbish', '浏览荒诞科学', 'Explore Rubbish'],
  ['inquiry', '/inquiry', '查看质疑交锋', 'Visit Inquiry'],
  ['ai-lab', '/ai-lab', '进入 AI 实验室', 'Visit AI Lab'],
  ['books', '/books', '浏览书库', 'Browse books'],
  ['catalog', '/catalog', '浏览作品', 'Browse works'],
  ['toolbox', '/toolbox', '打开工具库', 'Open the toolbox'],
  ['clients', '/clients', '下载客户端', 'Download the apps'],
  ['guidelines', '/guidelines', '阅读平台指南', 'Read the guidelines'],
] as const
export type NewsDestination = typeof NEWS_LINKS[number][0]
export const newsLink = (key?: string | null) => NEWS_LINKS.find(([name]) => name === key)

/** Only the original or the optional translation is shown, field by field. */
export interface NewsFields {
  destination?: NewsDestination | null
  headline: string
  headlineEn: string
  dek: string
  dekEn: string
  body: string
  bodyEn: string
  cover: string
  coverAlt: string
  sourceUrl?: string
  sourceLabel?: string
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
  sourceUrl: '', sourceLabel: '',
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
  const sourceUrl = draft.sourceUrl?.trim() ?? ''
  const sourceLabel = draft.sourceLabel?.trim() ?? ''
  return {
    headline, headlineEn, dek, dekEn, body, bodyEn, coverAlt, sourceUrl, sourceLabel, status,
    ...(draft.destination !== undefined ? { destination: draft.destination } : {}),
    ...(cover === original?.cover ? {} : { cover }),
    ...(original ? { revision: original.revision } : {}),
  }
}
