import type { AcademicReference, AcademicReferenceDraft } from './types'

export type ImportedReference = Omit<AcademicReferenceDraft, 'project_id' | 'rating' | 'status'> & {
  status?: AcademicReferenceDraft['status']
}

function clean(value: string): string {
  return value
    .replace(/\\&/g, '&')
    .replace(/\\%/g, '%')
    .replace(/\\_/g, '_')
    .replace(/--/g, '–')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeAuthors(raw: string): string {
  return raw
    .split(/\s+and\s+/i)
    .map((part) => clean(part))
    .filter(Boolean)
    .map((part) => {
      const pieces = part.split(/\s*,\s*/)
      if (pieces.length === 2) return `${pieces[1]} ${pieces[0]}`.trim()
      return part
    })
    .join('、')
}

function parseYear(raw: string | undefined): number | null {
  const match = raw ? /(?:19|20)\d{2}/.exec(raw) : null
  return match ? Number(match[0]) : null
}

function normalizeDoi(raw: string | undefined): string | null {
  if (!raw) return null
  const value = clean(raw)
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
    .trim()
  return value || null
}

function normalizeUrl(raw: string | undefined): string | null {
  if (!raw) return null
  const value = clean(raw)
  return /^https?:\/\//i.test(value) ? value : null
}

function normalizeTags(raw: string | undefined): string | null {
  if (!raw) return null
  const values = raw
    .split(/\s*[;,，；]\s*/)
    .map((item) => clean(item))
    .filter(Boolean)
  return values.length ? values.join(', ') : null
}

/** 解析 BibTeX；逐字符平衡花括号，嵌套花括号标题与括号内逗号不会截断字段。 */
export function parseBibTeX(input: string): ImportedReference[] {
  const text = input.replace(/\r/g, '')
  const result: ImportedReference[] = []
  const entryStart = /@([a-zA-Z]+)\s*\{\s*([^,\s]+)\s*,/g
  let match: RegExpExecArray | null
  while ((match = entryStart.exec(text))) {
    const type = match[1].toLowerCase()
    if (['comment', 'preamble', 'string'].includes(type)) continue
    const bodyStart = entryStart.lastIndex
    let depth = 1
    let pos = bodyStart
    while (pos < text.length && depth > 0) {
      const ch = text[pos]
      if (ch === '{') depth += 1
      else if (ch === '}') depth -= 1
      pos += 1
    }
    if (depth !== 0) break
    const body = text.slice(bodyStart, pos - 1)
    entryStart.lastIndex = pos
    const fields: Record<string, string> = {}
    let i = 0
    while (i < body.length) {
      const nameMatch = /^\s*,?\s*([a-zA-Z][\w-]*)\s*=\s*/.exec(body.slice(i))
      if (!nameMatch) break
      i += nameMatch[0].length
      let value: string
      if (body[i] === '{') {
        let d = 1
        i += 1
        const start = i
        while (i < body.length && d > 0) {
          if (body[i] === '{') d += 1
          else if (body[i] === '}') d -= 1
          if (d > 0) i += 1
        }
        value = body.slice(start, i)
        i += 1
      } else if (body[i] === '"') {
        i += 1
        const start = i
        while (i < body.length && body[i] !== '"') {
          if (body[i] === '\\') i += 1
          i += 1
        }
        value = body.slice(start, i)
        i += 1
      } else {
        const start = i
        while (i < body.length && body[i] !== ',' && body[i] !== '\n') i += 1
        value = body.slice(start, i).trim()
      }
      fields[nameMatch[1].toLowerCase()] = value.replace(/\s+/g, ' ').trim()
      while (i < body.length && body[i] !== ',') i += 1
    }
    const title = clean(fields.title ?? '')
    if (!title) continue
    result.push({
      title,
      authors: normalizeAuthors(fields.author ?? fields.editor ?? ''),
      venue: clean(fields.journal ?? fields.booktitle ?? fields.publisher ?? ''),
      year: parseYear(fields.year ?? fields.date),
      doi: normalizeDoi(fields.doi),
      url: normalizeUrl(fields.url),
      status: 'to_read',
      notes: fields.note ? clean(fields.note) : null,
      tags: normalizeTags(fields.keywords),
    })
  }
  return result
}

/** 解析 RIS（Zotero / 知网 / Web of Science 常见导出格式）。 */
export function parseRIS(input: string): ImportedReference[] {
  const lines = input.replace(/\r/g, '').split('\n')
  const result: ImportedReference[] = []
  let record: { title: string; authors: string[]; venue: string; year: string; doi: string; url: string; tags: string[]; note: string }
  const empty = () => ({ title: '', authors: [], venue: '', year: '', doi: '', url: '', tags: [], note: '' })
  record = empty()
  let lastTag = ''
  const push = () => {
    const title = clean(record.title)
    if (title) {
      result.push({
        title,
        authors: record.authors.map((item) => clean(item)).filter(Boolean).join('、'),
        venue: clean(record.venue),
        year: parseYear(record.year),
        doi: normalizeDoi(record.doi),
        url: normalizeUrl(record.url),
        status: 'to_read',
        notes: record.note ? clean(record.note) : null,
        tags: normalizeTags(record.tags.join('; ')),
      })
    }
    record = empty()
    lastTag = ''
  }
  for (const line of lines) {
    const match = /^([A-Z][A-Z0-9])\s{2}-\s?(.*)$/.exec(line)
    if (!match) {
      if (lastTag && line.trim()) {
        const value = line.trim()
        if (lastTag === 'title') record.title += ` ${value}`
        else if (lastTag === 'venue') record.venue += ` ${value}`
        else if (lastTag === 'note') record.note += ` ${value}`
      }
      continue
    }
    const [, tag, raw] = match
    const value = raw.trim()
    lastTag = tag
    if (tag === 'ER') {
      push()
      continue
    }
    if (tag === 'TI' || tag === 'T1') record.title = record.title ? `${record.title} ${value}` : value
    else if (tag === 'AU' || tag === 'A1' || tag === 'A2') record.authors.push(value)
    else if (tag === 'JO' || tag === 'JF' || tag === 'T2' || tag === 'J2') record.venue = value || record.venue
    else if (tag === 'PY' || tag === 'Y1') record.year = value || record.year
    else if (tag === 'DO') record.doi = value
    else if (tag === 'UR' || tag === 'L2') record.url = record.url || value
    else if (tag === 'KW') record.tags.push(value)
    else if (tag === 'N1' || tag === 'AB') record.note = record.note ? `${record.note} ${value}` : value
  }
  if (record.title) push()
  return result
}

export function parseReferences(input: string): ImportedReference[] {
  const text = input.trim()
  if (!text) return []
  if (/@\w+\s*\{/.test(text)) return parseBibTeX(text)
  if (/^[A-Z][A-Z0-9]\s{2}-/m.test(text)) return parseRIS(text)
  return []
}

function bibEscape(value: string): string {
  return value.replace(/[{}]/g, '').replace(/\\/g, '').replace(/\s+/g, ' ').trim()
}

/** 导出 BibTeX；每条用稳定 citekey，方便直接丢进 Zotero / Overleaf。 */
export function toBibTeX(refs: AcademicReference[]): string {
  return refs
    .map((ref) => {
      const authorList = ref.authors.split(/\s*[、;；]\s*/).filter(Boolean)
      const firstAuthor = authorList[0]?.trim() || 'si6'
      const key = `${firstAuthor.replace(/[^A-Za-z0-9]/g, '').slice(0, 18) || 'si6'}${ref.year ?? ''}-${ref.id}`
      const fields: [string, string | null | undefined][] = [
        ['title', bibEscape(ref.title)],
        ['author', authorList.length > 1 ? bibEscape(authorList.join(' and ')) : bibEscape(ref.authors)],
        ['journal', bibEscape(ref.venue)],
        ['year', ref.year ? String(ref.year) : ''],
        ['doi', ref.doi ? bibEscape(ref.doi) : ''],
        ['url', ref.url ? bibEscape(ref.url) : ''],
        ['keywords', ref.tags ? bibEscape(ref.tags) : ''],
      ]
      return `@article{${key},\n${fields
        .filter(([, value]) => value)
        .map(([name, value]) => `  ${name} = {${value}}`)
        .join(',\n')}\n}`
    })
    .join('\n\n') + (refs.length ? '\n' : '')
}

/** 导出 RIS（Zotero / EndNote / 知网等都能直接导入）。 */
export function toRIS(refs: AcademicReference[]): string {
  return refs
    .map((ref) => {
      const lines = ['TY  - JOUR']
      if (ref.title) lines.push(`TI  - ${ref.title.replace(/\s+/g, ' ').trim()}`)
      ref.authors
        .split(/\s*[、;；]\s*/)
        .map((item) => item.trim())
        .filter(Boolean)
        .forEach((author) => lines.push(`AU  - ${author}`))
      if (ref.venue) lines.push(`JO  - ${ref.venue.replace(/\s+/g, ' ').trim()}`)
      if (ref.year) lines.push(`PY  - ${ref.year}`)
      if (ref.doi) lines.push(`DO  - ${ref.doi.trim()}`)
      if (ref.url) lines.push(`UR  - ${ref.url.trim()}`)
      if (ref.tags) {
        ref.tags
          .split(/[,，、;；]/)
          .map((item) => item.trim())
          .filter(Boolean)
          .forEach((tag) => lines.push(`KW  - ${tag}`))
      }
      lines.push('ER  - ', '')
      return lines.join('\n')
    })
    .join('\n') + (refs.length ? '\n' : '')
}
