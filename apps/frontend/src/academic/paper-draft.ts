const LIMIT = 2000

// Preserve every character the reader has typed. Only the quoted abstract may be shortened.
export function withPaperDraft(draft: string, title: string, abstract: string) {
  const prefix = draft ? draft + '\n\n' : ''
  const source = prefix + '《' + title.trim() + '》'
  const text = abstract.trim()
  if (!text) return source.length <= LIMIT ? { value: source, truncated: false } : null
  const full = source + '\n摘要：' + text
  if (full.length <= LIMIT) return { value: full, truncated: false }
  const heading = source + '\n摘要节选：'
  const room = LIMIT - heading.length - 1
  if (room < 40) return null
  // Don't split the UTF-16 pair of an emoji or a supplementary CJK character.
  const end = /[\uD800-\uDBFF]/u.test(text.charAt(room - 1)) ? room - 1 : room
  return { value: heading + text.slice(0, end) + '…', truncated: true }
}
