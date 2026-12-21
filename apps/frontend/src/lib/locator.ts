export interface PassageLocator { number: number; hash: string }

export function parseLocator(value: unknown): PassageLocator | null {
  if (typeof value !== 'string') return null
  const match = /^([1-9]\d{0,5})\.([a-z0-9]{6})$/.exec(value)
  return match ? { number: Number(match[1]), hash: match[2] } : null
}

export function passageHash(text: string): string {
  let hash = 2166136261
  for (const character of text.replace(/\s+/gu, ' ').trim()) {
    hash = Math.imul(hash ^ character.codePointAt(0)!, 16777619)
  }
  return ((hash >>> 0) % (36 ** 6)).toString(36).padStart(6, '0')
}

/**
 * A paragraph's own words. An inline image that fails to load is replaced by a placeholder with text
 * (「图示未随稿附上」); left in, it turned an image-only paragraph into a numbered one as the reader
 * scrolled past it, and every later number moved by one. Paragraphs without one are read unchanged.
 */
function passageText(p: HTMLElement): string {
  if (!p.querySelector('.md-img-missing')) return p.textContent ?? ''
  const copy = p.cloneNode(true) as HTMLElement
  copy.querySelectorAll('.md-img-missing').forEach((node) => node.remove())
  return copy.textContent ?? ''
}

export function numberedParagraphs(article: HTMLElement) {
  return Array.from(article.querySelectorAll('p')).filter((p) =>
    !p.closest('li,table,figure,figcaption,pre,blockquote footer,#refs,.md-abstract,.md-keywords,.md-caption,[data-locator-ui]') &&
    Boolean(passageText(p).trim()) && !/^(?:摘要|概要|Abstract|关键[词字]|Keywords?)\s*[:：]/iu.test(passageText(p).trim()),
  ).map((element, i) => ({ element, number: i + 1, hash: passageHash(passageText(element)) }))
}

export function locatePassage(items: PassageLocator[], target: PassageLocator) {
  const nominal = items[target.number - 1]
  if (nominal?.hash === target.hash) return { number: nominal.number, changed: false }
  const moved = items.find((item) => item.hash === target.hash)
  return { number: moved?.number ?? nominal?.number ?? null, changed: !moved }
}

export function locatorPath(id: number, paragraph: PassageLocator) {
  return `/catalog/${id}?p=${paragraph.number}.${paragraph.hash}`
}
