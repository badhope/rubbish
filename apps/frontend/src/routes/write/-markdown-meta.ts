// 从上传转换后的 Markdown 里做轻量元数据识别：能填就填，解析不出不阻塞。

export const RE_REFS_HEADING =
  /^#{1,6}\s*(参考文献|参考资料|References|Bibliography)\s*$/m

// 上传文件识别后的轻量元数据：只做“能填就填”，解析不出来不阻塞。
// 正文仍以 Markdown 为准；标题/开头/话题只是给作者省手工录入。
function cleanInlineMarkdown(line: string): string {
  return line
    .replace(/^#{1,6}\s*/, '')
    .replace(/\*\*/g, '')
    .replace(/^[-*•]\s+/, '')
    .replace(/^\s*\*\s*|\s*\*\s*$/g, '')
    .trim()
}

function normalizeCommaList(value: string): string {
  return value
    .split(/[，,、;；]/)
    .map((item) => item.trim())
    .filter(Boolean)
    .join(', ')
}

function looksLikeNameList(line: string): boolean {
  const cleaned = cleanInlineMarkdown(line)
  if (!cleaned || cleaned.length > 160) return false
  if (/[。！？!?]$/.test(cleaned)) return false
  if (/@|http|www\.|doi\.org|摘要|关键词|关键字|Abstract|Keywords|单位|机构|大学|学院|研究所|公司/i.test(cleaned)) {
    return false
  }
  const tokens = cleaned
    .split(/[，,、;；]/)
    .map((item) => item.trim())
    .filter(Boolean)
  if (tokens.length < 1 || tokens.length > 30) return false
  return tokens.every((token) => token.length >= 1 && token.length <= 40 && !/：:|\d/.test(token))
}

function extractAuthors(lines: string[], titleLine: string | undefined): string | undefined {
  const headingIndex = lines.findIndex((line) =>
    /^#{1,6}\s*(作\s*者|署\s*名|Authors?|By)\s*$/i.test(line.trim()),
  )
  if (headingIndex >= 0) {
    const next = lines
      .slice(headingIndex + 1)
      .map((line) => cleanInlineMarkdown(line))
      .find(Boolean)
    if (next && looksLikeNameList(next)) return normalizeCommaList(next)
  }

  const labeled = lines.find((line) =>
    /^(作\s*者|署\s*名|Authors?|By)\s*[:：]?\s*/i.test(cleanInlineMarkdown(line)),
  )
  if (labeled) {
    const cleaned = cleanInlineMarkdown(labeled).replace(
      /^(作\s*者|署\s*名|Authors?|By)\s*[:：]?\s*/i,
      '',
    )
    if (looksLikeNameList(cleaned)) return normalizeCommaList(cleaned)
  }

  let inspected = 0
  for (const line of lines) {
    const cleaned = cleanInlineMarkdown(line)
    if (!cleaned || cleaned === titleLine) continue
    inspected += 1
    if (inspected > 14) break
    if (/^#|摘要|关键词|关键字|Abstract|Keywords|参考|References|目录|DOI/i.test(cleaned)) continue
    const tokens = cleaned.split(/[，,、;；]/).map((item) => item.trim()).filter(Boolean)
    if (tokens.length >= 2 && looksLikeNameList(cleaned)) {
      return normalizeCommaList(cleaned)
    }
  }
  return undefined
}

function stripAffiliationLabel(value: string): string {
  return value.replace(/^(单\s*位|机\s*构|作者单位|Affiliations?)\s*[:：]\s*/i, '').trim()
}

function extractAffiliations(markdown: string, lines: string[]): string | undefined {
  const sectionMatch = markdown.match(
    /(?:^|\n)#{1,6}\s*(?:单\s*位|机\s*构|作者单位|Affiliations?)\s*\n([\s\S]*?)(?=\n#{1,6}\s|$)/i,
  )
  if (sectionMatch?.[1]) {
    const first = sectionMatch[1]
      .split(/\r?\n/)
      .map((line) => cleanInlineMarkdown(line))
      .filter(Boolean)[0]
    if (first) return normalizeCommaList(stripAffiliationLabel(first))
  }
  for (const line of lines.slice(0, 20)) {
    const cleaned = cleanInlineMarkdown(line)
    if (!cleaned) continue
    if (/大学|学院|研究所|研究院|实验室|公司|医院|University|Institute|Laboratory|Department|School|College|Inc\.?|Ltd\.?/i.test(cleaned)) {
      return normalizeCommaList(stripAffiliationLabel(cleaned))
    }
  }
  return undefined
}

export function extractMarkdownMeta(markdown: string): {
  title?: string
  abstract?: string
  keywords?: string
  authors?: string
  affiliations?: string
  doi?: string
} {
  const lines = markdown.split(/\r?\n/)
  const titleLine = lines.find((line) => {
    const trimmed = line.trim()
    if (!/^#\s+\S/.test(trimmed)) return false
    const heading = trimmed.replace(/^#\s+/, '').trim()
    return !/^(摘\s*要|关键词|关键字|Abstract|Keywords?|参考文献|References?|中图分类号|CLC)$/i.test(
      heading,
    )
  })
  const title = titleLine?.replace(/^#\s+/, '').trim()
  const section = (names: string) => {
    const re = new RegExp(`^#{1,6}\\s*(?:${names})\\s*$`, 'i')
    const start = lines.findIndex((line) => re.test(line.trim()))
    if (start < 0) return ''
    const out: string[] = []
    for (let i = start + 1; i < lines.length; i++) {
      if (/^#{1,6}\s+/.test(lines[i].trim())) break
      out.push(lines[i])
    }
    return out.join('\n').trim()
  }
  // DOCX/PDF 转换器常把标题、署名、开头压成一个 **...** 前置块；
  // 没有 # 标题时从首个加粗短语兜底识别标题。
  const firstNonEmpty = lines.find((line) => line.trim())?.trim() ?? ''
  const boldLead = firstNonEmpty.match(/^\*\*([^*]{2,120})\*\*/)?.[1]?.trim()
  let abstract = section('摘\\s*要|Abstract')
  if (abstract) {
    abstract = abstract.split(/\n(?=(?:DOI|doi|中图分类号|CLC|参考文献|References?)\b)/)[0]?.trim() ?? ''
  }
  if (!abstract) {
    const inline = markdown.match(
      /\*\*摘\s*要[：:]\*\*\s*([\s\S]*?)(?=\*\*关键词|\*\*关键字|\n#{1,6}\s|$)/i,
    )
    abstract = inline?.[1]?.trim() ?? ''
  }
  let keywordsRaw = section('关键词|关键字|Keywords?')
  if (keywordsRaw) {
    keywordsRaw = keywordsRaw.split(/\n(?=(?:DOI|doi|中图分类号|CLC|参考文献|References?)\b)/)[0]?.trim() ?? ''
  }
  if (!keywordsRaw) {
    keywordsRaw =
      markdown.match(/\*\*关键词[：:]\*\*\s*([^\n]+)/i)?.[1]?.trim() ?? ''
  }
  const keywords = keywordsRaw
    .split(/[；;，,、]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .join(', ')
  const effectiveTitle = title || boldLead || undefined
  const doi = markdown.match(/\b10\.\d{4,9}\/[-._;()/:A-Z0-9]+\b/i)?.[0]?.replace(/[.,;]+$/, '')
  return {
    title: effectiveTitle,
    abstract: abstract || undefined,
    keywords: keywords || undefined,
    authors: extractAuthors(lines, titleLine ? cleanInlineMarkdown(titleLine) : boldLead),
    affiliations: extractAffiliations(markdown, lines),
    doi: doi || undefined,
  }
}

