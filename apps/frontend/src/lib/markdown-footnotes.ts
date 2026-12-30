export interface ParsedFootnote {
  id: string
  text: string
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function replaceRefsOutsideInlineCode(line: string, map: Map<string, number>, seen: Map<string, number>): string {
  return line
    .split(/(`+[^`]*`+)/g)
    .map((part) => {
      if (part.startsWith('`')) return part
      return part.replace(/\[\^([^\]\s]+)\]/g, (whole, rawId: string) => {
        const id = rawId.trim()
        const number = map.get(id)
        if (!number) return whole
        const count = (seen.get(id) ?? 0) + 1
        seen.set(id, count)
        const refId = count === 1 ? `fnref-${id}` : `fnref-${id}-${count}`
        return `<sup id="${escapeHtml(refId)}" data-footnote="${escapeHtml(id)}"><a href="#fn-${escapeHtml(id)}">[${number}]</a></sup>`
      })
    })
    .join('')
}

/** 提取单行/缩进续行脚注定义，并把正文引用转成可悬停的 `<sup data-footnote>`。 */
export function extractMarkdownFootnotes(markdown: string): {
  main: string
  footnotes: ParsedFootnote[]
} {
  const lines = markdown.replace(/\r/g, '').split('\n')
  const footnotes: ParsedFootnote[] = []
  const bodyLines: string[] = []
  let fence: string | null = null
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    const trimmed = line.trim()
    const fenceMatch = /^(```+|~~~+)/.exec(trimmed)
    if (fenceMatch) {
      const marker = fenceMatch[1][0]
      if (!fence) fence = marker
      else if (fence === marker) fence = null
      bodyLines.push(line)
      continue
    }
    if (fence) {
      bodyLines.push(line)
      continue
    }
    const def = /^\[\^([^\]\s]+)\]:\s*(.*)$/.exec(line)
    if (def) {
      const id = def[1].trim()
      const parts = [def[2].trim()]
      while (i + 1 < lines.length && (/^\s{2,}\S/.test(lines[i + 1]) || !lines[i + 1].trim())) {
        // 空行只在后面还有缩进续行时才算续行
        if (!lines[i + 1].trim()) {
          let j = i + 2
          while (j < lines.length && !lines[j].trim()) j += 1
          if (j >= lines.length || !/^\s{2,}\S/.test(lines[j])) break
          i = j - 1
          continue
        }
        i += 1
        parts.push(lines[i].trim())
      }
      const text = parts.filter(Boolean).join(' ').trim()
      if (!footnotes.some((item) => item.id === id)) footnotes.push({ id, text })
      continue
    }
    bodyLines.push(line)
  }
  if (!footnotes.length) return { main: markdown, footnotes: [] }
  const numbering = new Map(footnotes.map((item, index) => [item.id, index + 1]))
  const seen = new Map<string, number>()
  let bodyFence: string | null = null
  const main = bodyLines
    .map((line) => {
      const trimmed = line.trim()
      const fenceMatch = /^(```+|~~~+)/.exec(trimmed)
      if (fenceMatch) {
        const marker = fenceMatch[1][0]
        if (!bodyFence) bodyFence = marker
        else if (bodyFence === marker) bodyFence = null
        return line
      }
      if (bodyFence) return line
      return replaceRefsOutsideInlineCode(line, numbering, seen)
    })
    .join('\n')
  return { main, footnotes }
}

/** 脚注悬停/聚焦预览：与文献引用浮层同款视觉，放在独立 `#md-footnote-popover`。 */
export function attachFootnotePreviews(root: HTMLElement): () => void {
  if (typeof document === 'undefined') return () => {}
  const tip = document.createElement('div')
  tip.id = 'md-footnote-popover'
  tip.className = 'md-cite-popover md-footnote-popover'
  tip.setAttribute('role', 'tooltip')
  tip.hidden = true
  document.body.appendChild(tip)
  let hideTimer: number | undefined

  const hide = () => {
    if (hideTimer !== undefined) window.clearTimeout(hideTimer)
    hideTimer = undefined
    tip.classList.remove('is-open')
    tip.hidden = true
    tip.replaceChildren()
  }
  const scheduleHide = () => {
    if (hideTimer !== undefined) window.clearTimeout(hideTimer)
    hideTimer = window.setTimeout(hide, 140)
  }
  const findRef = (target: EventTarget | null) =>
    target instanceof Element ? target.closest<HTMLElement>('sup[data-footnote]') : null
  const show = (anchor: HTMLElement) => {
    const id = anchor.dataset.footnote ?? ''
    const source = id ? document.getElementById(`fn-${id}`) : null
    const text = (source?.textContent ?? '').replace(/↩\s*回到正文/g, '').trim()
    if (!text) return
    if (hideTimer !== undefined) window.clearTimeout(hideTimer)
    tip.replaceChildren()
    const head = document.createElement('div')
    head.className = 'md-cite-popover__head'
    head.textContent = '脚注'
    const body = document.createElement('p')
    body.className = 'md-cite-popover__entry'
    body.textContent = text
    tip.append(head, body)
    tip.hidden = false
    tip.classList.add('is-open')
    const rect = anchor.getBoundingClientRect()
    const tipRect = tip.getBoundingClientRect()
    const viewportW = window.innerWidth
    const viewportH = window.innerHeight
    let top = rect.bottom + 10
    if (top + tipRect.height > viewportH - 8) top = rect.top - tipRect.height - 10
    top = Math.max(8, Math.min(top, viewportH - tipRect.height - 8))
    let left = rect.left + rect.width / 2 - tipRect.width / 2
    left = Math.max(8, Math.min(left, viewportW - tipRect.width - 8))
    tip.style.left = `${Math.round(left)}px`
    tip.style.top = `${Math.round(top)}px`
  }
  const onOver = (event: Event) => {
    const ref = findRef(event.target)
    if (ref && root.contains(ref)) show(ref)
  }
  const onOut = (event: Event) => {
    const ref = findRef(event.target)
    if (!ref) return
    const related = (event as MouseEvent).relatedTarget
    if (related instanceof Node && tip.contains(related)) return
    scheduleHide()
  }
  const onFocusIn = (event: Event) => {
    const ref = findRef(event.target)
    if (ref && root.contains(ref)) show(ref)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') hide()
  }
  root.addEventListener('mouseover', onOver)
  root.addEventListener('mouseout', onOut)
  root.addEventListener('focusin', onFocusIn)
  root.addEventListener('focusout', scheduleHide)
  tip.addEventListener('mouseenter', () => {
    if (hideTimer !== undefined) window.clearTimeout(hideTimer)
  })
  tip.addEventListener('mouseleave', scheduleHide)
  document.addEventListener('keydown', onKeyDown)
  window.addEventListener('scroll', hide, true)
  window.addEventListener('resize', hide)
  return () => {
    hide()
    root.removeEventListener('mouseover', onOver)
    root.removeEventListener('mouseout', onOut)
    root.removeEventListener('focusin', onFocusIn)
    root.removeEventListener('focusout', scheduleHide)
    document.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('scroll', hide, true)
    window.removeEventListener('resize', hide)
    tip.remove()
  }
}
