export interface MarkdownHeading {
  text: string
  level: number
}

function plainInline(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/[*_~]/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** 提取论坛/长文 Markdown 的小节标题，用于页内目录；忽略代码块与 H1 标题。 */
export function extractMarkdownHeadings(markdown: string, max = 16): MarkdownHeading[] {
  const lines = markdown.replace(/\r/g, '').split('\n')
  const headings: MarkdownHeading[] = []
  let fence: string | null = null
  for (const raw of lines) {
    const line = raw.trim()
    const fenceMatch = /^(```+|~~~+)/.exec(line)
    if (fenceMatch) {
      const marker = fenceMatch[1][0]
      if (!fence) fence = marker
      else if (fence === marker) fence = null
      continue
    }
    if (fence) continue
    const match = /^(#{2,4})\s+(.+?)\s*#*\s*$/.exec(line)
    if (!match) continue
    const text = plainInline(match[2])
    if (!text) continue
    headings.push({ text, level: match[1].length })
    if (headings.length >= max) break
  }
  return headings
}

export function normalizeHeadingText(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/[\u200b-\u200d\ufeff]/g, '').trim()
}
