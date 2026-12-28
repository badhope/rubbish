import aboutEn from './about.en.md?raw'
import aboutZh from './about.zh-CN.md?raw'
import guidelinesEn from './guidelines.en.md?raw'
import guidelinesZh from './guidelines.zh-CN.md?raw'

/**
 * The supplied documents are the source of the two editorial pages: edit the .md files and the pages follow.
 * This reads the little Markdown they use (headings, paragraphs, lists, bold, italics) and nothing more.
 */
export type Block = { kind: 'p'; text: string } | { kind: 'list'; items: string[] } | { kind: 'h3'; text: string }
export interface Part { heading: string; blocks: Block[] }
export interface Doc { title: string; intro: Block[]; parts: Part[] }

export function readDoc(markdown: string): Doc {
  const doc: Doc = { title: '', intro: [], parts: [] }
  let into = doc.intro
  for (const chunk of markdown.replace(/\r/g, '').split(/\n{2,}/)) {
    const text = chunk.trim()
    if (!text) continue
    if (text.startsWith('### ')) into.push({ kind: 'h3', text: text.slice(4).trim() })
    else if (text.startsWith('## ')) {
      const part: Part = { heading: text.slice(3).trim(), blocks: [] }
      doc.parts.push(part)
      into = part.blocks
    } else if (text.startsWith('# ')) doc.title = text.slice(2).trim()
    else if (/^- /.test(text)) {
      const items = text.split('\n').map((line) => line.replace(/^- /, '').trim()).filter(Boolean)
      const last = into[into.length - 1]
      // The Chinese document leaves a blank line between items; they are still one list.
      if (last?.kind === 'list') last.items.push(...items)
      else into.push({ kind: 'list', items })
    } else into.push({ kind: 'p', text: text.replace(/ {2}\n/g, '\n') })
  }
  return doc
}

const DOCS = { about: { en: aboutEn, zh: aboutZh }, guidelines: { en: guidelinesEn, zh: guidelinesZh } } as const
const read = new Map<string, Doc>()

export function copyOf(page: keyof typeof DOCS, en: boolean): Doc {
  const key = `${page}.${en ? 'en' : 'zh'}`
  const known = read.get(key)
  if (known) return known
  const doc = readDoc(DOCS[page][en ? 'en' : 'zh'])
  read.set(key, doc)
  return doc
}

/** In the Chinese document each English heading is followed by its Chinese title as the first paragraph. */
export function titled(part: Part, en: boolean): { title: string; under: string | null; blocks: Block[] } {
  const first = part.blocks[0]
  if (en || first?.kind !== 'p') return { title: part.heading, under: null, blocks: part.blocks }
  return { title: first.text, under: part.heading, blocks: part.blocks.slice(1) }
}
