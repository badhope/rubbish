import {
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from 'react'

/**
 * Mermaid 代码块渲染：只在正文里真的出现 ```mermaid 时才按需加载 mermaid
 * 本体的异步 chunk，普通文章不会多下载解析器。
 *
 * securityLevel 锁死 strict；v13 起输出由引擎自身按 SVG 安全白名单构造，
 * 图内标签仍按纯文本绘制。渲染失败时退回原始代码块，不让整篇正文崩掉。
 */
const MAX_CACHE = 24
const svgCache = new Map<string, string>()
let sequence = 0

function cachedSvg(key: string): string | undefined {
  const hit = svgCache.get(key)
  if (hit === undefined) return undefined
  svgCache.delete(key)
  svgCache.set(key, hit)
  return hit
}

function rememberSvg(key: string, svg: string): void {
  svgCache.set(key, svg)
  while (svgCache.size > MAX_CACHE) {
    const oldest = svgCache.keys().next().value
    if (oldest === undefined) break
    svgCache.delete(oldest)
  }
}

function useDocumentDark(): boolean {
  const [dark, setDark] = useState(
    () => typeof document !== 'undefined' && document.documentElement.classList.contains('dark'),
  )
  useEffect(() => {
    if (typeof MutationObserver === 'undefined') return
    const root = document.documentElement
    const sync = () => setDark(root.classList.contains('dark'))
    const observer = new MutationObserver(sync)
    observer.observe(root, { attributes: true, attributeFilter: ['class'] })
    sync()
    return () => observer.disconnect()
  }, [])
  return dark
}

export function MermaidDiagram({ code }: { code: string }) {
  const reactId = useId()
  const dark = useDocumentDark()
  const [svg, setSvg] = useState('')
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const source = code.trim()
    if (!source) {
      setFailed(true)
      return
    }
    const cacheKey = `${dark ? 'dark' : 'light'}\u0000${source}`
    const hit = cachedSvg(cacheKey)
    if (hit) {
      setSvg(hit)
      setFailed(false)
      return
    }
    let cancelled = false
    setFailed(false)
    setSvg('')
    void (async () => {
      try {
        const mermaid = (await import('mermaid')).default
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: dark ? 'dark' : 'neutral',
          suppressErrorRendering: true,
          fontFamily: 'system-ui, sans-serif',
        })
        const id = `md-mermaid-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}-${++sequence}`
        const rendered = await mermaid.render(id, source)
        if (cancelled) return
        rememberSvg(cacheKey, rendered.svg)
        setSvg(rendered.svg)
      } catch {
        if (!cancelled) setFailed(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [code, dark, reactId])

  if (failed) {
    return (
      <pre className="md-mermaid-fallback" data-mermaid-state="error">
        <code>{code}</code>
      </pre>
    )
  }
  if (!svg) {
    return (
      <div className="md-mermaid md-mermaid-loading" data-mermaid-state="loading">
        正在绘制图表…
      </div>
    )
  }
  return (
    <div
      className="md-mermaid"
      role="img"
      aria-label="Mermaid 图表"
      data-mermaid-state="ready"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  )
}

/** Markdown 的 <pre> 渲染：识别 language-mermaid，其余原样留给 rehype-highlight。 */
export function MarkdownPre({
  children,
  ...props
}: ComponentPropsWithoutRef<'pre'> & { children?: ReactNode }) {
  const child = Array.isArray(children) ? children[0] : children
  if (isValidElement<{ className?: string; children?: ReactNode }>(child)) {
    const className = child.props.className ?? ''
    if (/\blanguage-mermaid\b/.test(className)) {
      return <MermaidDiagram code={String(child.props.children ?? '').replace(/\n$/, '')} />
    }
  }
  return <CopyableCodeBlock {...props}>{children}</CopyableCodeBlock>
}

/** 普通代码块：保留原 <pre> 结构，右上角加一键复制（Forem / Dev 同款）。 */
function CopyableCodeBlock({
  children,
  ...props
}: ComponentPropsWithoutRef<'pre'> & { children?: ReactNode }) {
  const preRef = useRef<HTMLPreElement | null>(null)
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setCopied(false)
    setFailed(false)
  }, [children])

  const copy = async () => {
    const text = preRef.current?.textContent ?? ''
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setFailed(false)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setFailed(true)
      window.setTimeout(() => setFailed(false), 1600)
    }
  }

  return (
    <div className="md-pre-wrap">
      <pre ref={preRef} {...props}>{children}</pre>
      <button
        type="button"
        className="md-copy-code"
        aria-label="复制代码"
        title="复制代码"
        onClick={() => void copy()}
      >
        {copied ? '已复制' : failed ? '复制失败' : '复制'}
      </button>
    </div>
  )
}
