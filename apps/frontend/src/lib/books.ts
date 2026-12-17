export interface OnlineBook {
  id: number
  slug: string
  title: string
  subtitle: string | null
  author: string
  category: string
  summary: string
  description: string
  meta: string | null
  highlights: string | null
  accent: string
  reader_url: string
  source_url: string | null
  is_featured: boolean
  sort_order: number
}

export interface BookCategory {
  key: string
  label: string
  count: number
}

export interface BooksResponse {
  items: OnlineBook[]
  categories: BookCategory[]
  total: number
}

export interface BookSibling {
  slug: string
  title: string
  subtitle: string | null
  summary: string
  accent: string
  category: string
}

export interface BookDetailResponse {
  item: OnlineBook
  related: BookSibling[]
}

export interface BookAccentOption {
  key: string
  label: string
  hint: string
}

export const BOOK_ACCENT_OPTIONS: BookAccentOption[] = [
  { key: 'jade', label: '青玉', hint: '深绿布面，米金书签' },
  { key: 'indigo', label: '靛蓝', hint: '靛青纸面，朱砂小印' },
  { key: 'vermilion', label: '朱砂', hint: '枣红布面，旧金题签' },
  { key: 'ochre', label: '赭石', hint: '赭褐书衣，淡金题签' },
  { key: 'ink', label: '墨色', hint: '墨黑纸面，银灰题签' },
]

export const BOOK_ACCENT_KEYS = BOOK_ACCENT_OPTIONS.map((option) => option.key)

export function bookAccentLabel(key: string): string {
  return BOOK_ACCENT_OPTIONS.find((option) => option.key === key)?.label ?? '青玉'
}

export function bookHighlightLines(value: string | null | undefined): string[] {
  if (!value) return []
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
}

export function bookMetaParts(value: string | null | undefined): string[] {
  if (!value) return []
  return value
    .split(/·|\|/)
    .map((part) => part.trim())
    .filter(Boolean)
}

export function bookParagraphs(value: string | null | undefined): string[] {
  if (!value) return []
  return value
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean)
}