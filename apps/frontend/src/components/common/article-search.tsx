import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, X } from 'lucide-react'

type HighlightCtor = new (...ranges: Range[]) => unknown
type HighlightRegistry = { set: (name: string, value: unknown) => void; delete: (name: string) => void }

function highlightApi(): { registry: HighlightRegistry; Ctor: HighlightCtor } | null {
  const registry = (globalThis.CSS as unknown as { highlights?: HighlightRegistry } | undefined)?.highlights
  const Ctor = (globalThis as unknown as { Highlight?: HighlightCtor } | undefined)?.Highlight
  return registry && Ctor ? { registry, Ctor } : null
}

function collectTextNodes(root: HTMLElement): Text[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const text = node as Text
      const parent = text.parentElement
      if (!parent) return NodeFilter.FILTER_REJECT
      if (parent.closest('script,style,noscript,.katex-mathml')) return NodeFilter.FILTER_REJECT
      return text.data.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
    },
  })
  const nodes: Text[] = []
  let current = walker.nextNode()
  while (current) {
    nodes.push(current as Text)
    current = walker.nextNode()
  }
  return nodes
}

function buildRanges(root: HTMLElement, query: string): Range[] {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return []
  const ranges: Range[] = []
  for (const node of collectTextNodes(root)) {
    const haystack = node.data.toLocaleLowerCase()
    let from = 0
    let index = haystack.indexOf(needle, from)
    while (index >= 0) {
      const range = document.createRange()
      range.setStart(node, index)
      range.setEnd(node, index + needle.length)
      ranges.push(range)
      from = index + needle.length
      index = haystack.indexOf(needle, from)
      if (ranges.length >= 300) return ranges
    }
  }
  return ranges
}

/** 正文内查找：CSS Highlight API 标出全部命中，支持上/下一个与 Esc 关闭。 */
export function ArticleSearch({ onClose }: { onClose: () => void }) {
  const [article, setArticle] = useState<HTMLElement | null>(null)
  const [query, setQuery] = useState('')
  const [current, setCurrent] = useState(0)
  const [total, setTotal] = useState(0)
  const rangesRef = useRef<Range[]>([])
  const inputRef = useRef<HTMLInputElement | null>(null)

  const clearHighlights = useCallback(() => {
    const api = highlightApi()
    api?.registry.delete('article-search')
    api?.registry.delete('article-search-active')
  }, [])

  const applyHighlights = useCallback((ranges: Range[], activeIndex: number) => {
    const api = highlightApi()
    if (!api) return
    if (!ranges.length) {
      clearHighlights()
      return
    }
    api.registry.set('article-search', new api.Ctor(...ranges))
    const active = ranges[Math.max(0, Math.min(activeIndex, ranges.length - 1))]
    api.registry.set('article-search-active', new api.Ctor(active))
  }, [clearHighlights])

  const scrollToRange = useCallback((range: Range) => {
    const rect = range.getBoundingClientRect()
    const top = rect.top + window.scrollY - window.innerHeight / 2
    window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
  }, [])

  useEffect(() => {
    inputRef.current?.focus()
    setArticle(document.querySelector<HTMLElement>('article.markdown-body'))
  }, [])

  useEffect(() => {
    if (!article) {
      rangesRef.current = []
      setTotal(0)
      clearHighlights()
      return
    }
    const ranges = buildRanges(article, query)
    rangesRef.current = ranges
    setTotal(ranges.length)
    setCurrent(0)
    applyHighlights(ranges, 0)
    if (ranges.length) scrollToRange(ranges[0])
    return () => clearHighlights()
  }, [article, query, applyHighlights, clearHighlights, scrollToRange])

  const step = (delta: number) => {
    const ranges = rangesRef.current
    if (!ranges.length) return
    const next = (current + delta + ranges.length) % ranges.length
    setCurrent(next)
    applyHighlights(ranges, next)
    scrollToRange(ranges[next])
  }

  const close = () => {
    clearHighlights()
    onClose()
  }

  return (
    <div className="article-search" role="search" aria-label="文中查找">
      <input
        ref={inputRef}
        type="search"
        value={query}
        placeholder="在本文中查找…"
        aria-label="查找关键词"
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            step(event.shiftKey ? -1 : 1)
          }
          if (event.key === 'Escape') {
            event.preventDefault()
            close()
          }
        }}
      />
      <span className="article-search-count" aria-live="polite">
        {query.trim() ? (total ? `${current + 1} / ${total}` : '无匹配') : '0 / 0'}
      </span>
      <button type="button" aria-label="上一个匹配" title="上一个（Shift+Enter）" disabled={!total} onClick={() => step(-1)}>
        <ChevronUp className="h-3.5 w-3.5" />
      </button>
      <button type="button" aria-label="下一个匹配" title="下一个（Enter）" disabled={!total} onClick={() => step(1)}>
        <ChevronDown className="h-3.5 w-3.5" />
      </button>
      <button type="button" aria-label="关闭文中查找" title="关闭（Esc）" onClick={close}>
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}
