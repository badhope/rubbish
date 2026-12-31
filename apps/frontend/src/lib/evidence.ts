import { abstractParts } from '@/lib/abstract'

/** Words from the author. Presentation only: the stored item is never modified. */
export function queryTerms(query = ''): string[] {
  return [...new Set(query.trim().toLowerCase().split(/\s+/).filter(Boolean))]
}

export function containsTerm(text: string | null | undefined, terms: string[]): boolean {
  const lower = text?.toLowerCase()
  return Boolean(lower && terms.some((term) => lower.includes(term)))
}

export function authorSentence(summary?: string | null, query = ''): string | null {
  const sentences: string[] = []
  let current = ''
  for (const { text, literal } of abstractParts(summary ?? '')) {
    let start = 0
    // A stop inside an expression is part of the author's code or math.
    if (!literal) {
      for (const stop of text.matchAll(/(?:[。！？!?]+|\.(?=[\s”’"')）]|$))[”’」』"')）]*/gu)) {
        const end = stop.index + stop[0].length
        sentences.push((current + text.slice(start, end)).trim())
        current = ''
        start = end
      }
    }
    current += text.slice(start)
  }
  if (current.trim()) sentences.push(current.trim())
  if (!sentences.length) return null
  sentences[0] = sentences[0].replace(/^(?:摘要|概要|abstract)\s*[:：]\s*/iu, '').trim()
  if (!sentences[0]) sentences.shift()
  if (sentences.length === 1 && /^(?:无|暂无|暂无概要|暂无摘要|n\/a)[。.!]?$/iu.test(sentences[0])) return null
  const terms = queryTerms(query)
  return sentences.find((sentence) => containsTerm(sentence, terms)) ?? sentences[0] ?? null
}

export function displayAuthors(authors: readonly string[]): string[] {
  return authors.flatMap((name) => name.split(/[，、]/u)).map((name) => {
    const clean = name.trim().replace(/[*＊†‡]+$/u, '').trim()
    const withoutAffiliation = clean.replace(/[¹²³⁴⁵⁶⁷⁸⁹⁰]+$/u, '')
    // A bare Latin handle can legitimately end in a digit (e.g. Studio54).
    return withoutAffiliation.replace(
      /(?<=\p{Script=Han})[1-9]\d?$/u, '',
    ).replace(/\s+/gu, ' ').trim()
  }).filter(Boolean)
}

export function rowByline(names: string[], terms: string[], lang: 'en' | 'zh'): string {
  if (!names.length) return lang === 'en' ? 'Anonymous' : '佚名'
  const visible = names.slice(0, 2)
  const matched = names.slice(2).filter((name) => containsTerm(name, terms))
  const shown = [...visible, ...matched]
  const line = shown.join(lang === 'en' ? ', ' : '、')
  if (shown.length === names.length) return line
  return lang === 'en' ? `${line} · ${names.length} authors` : `${line} 等 ${names.length} 人`
}

export { recordNumber } from '@/lib/reading-labels'
