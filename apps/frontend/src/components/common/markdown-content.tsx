import { createPortal } from 'react-dom'
import { memo, useEffect, useState, type MouseEvent } from 'react'
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeRaw from 'rehype-raw'
import rehypeKatex from 'rehype-katex'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import rehypeHighlight from 'rehype-highlight'
import 'katex/dist/katex.min.css'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { MarkdownPre } from '@/components/common/mermaid-diagram'

/**
 * 论坛/编辑器/文章预览共用的 Markdown 渲染。
 *
 * 以前这里只挂了 GFM：公式显示成 `$...$`、data 图片被清洗掉、HTML 图注
 * 不生效。现在统一补齐四件事：
 * 1. remark-math + KaTeX 渲染行内/块级公式；
 * 2. rehype-raw 保留编辑器插入的 <u>/<mark>/<figure> 等排版标签；
 * 3. 白名单清洗：id 全标签放行但被 defaultSchema 的 clobberPrefix
 *    （user-content-）前缀化，防 DOM clobbering；className 不做全标签放行，
 *    沿用 defaultSchema 的按标签取值白名单（code 的 language-*、脚注、
 *    任务列表等），挡住任意 Tailwind 工具类注入造成的 UI 红披/点击劫持。
 *    KaTeX 在清洗之后运行、排版类由 React 组件施加，均不受影响；
 * 4. data:image 图片白名单，避免上传图或公式图被默认 URL 清洗清空。
 */
export const markdownSanitizeSchema = {
  ...defaultSchema,
  tagNames: [
    ...new Set([
      ...(defaultSchema.tagNames ?? []),
      'u',
      'mark',
      'sup',
      'sub',
      'figure',
      'figcaption',
      'details',
      'summary',
      'kbd',
      'picture',
      'source',
    ]),
  ],
  protocols: {
    ...defaultSchema.protocols,
    src: [...(defaultSchema.protocols?.src ?? []), 'data'],
  },
  attributes: {
    ...defaultSchema.attributes,
    // id 已在 defaultSchema['*'] 中且受 clobberPrefix 保护；这里不额外
    // 放行 className，保留 defaultSchema 的按标签取值限制。
    '*': [...(defaultSchema.attributes?.['*'] ?? [])],
    a: [...(defaultSchema.attributes?.a ?? []), 'target', 'rel'],
    img: [
      ...(defaultSchema.attributes?.img ?? []),
      'loading',
      'decoding',
      'width',
      'height',
    ],
    // code 沿用 defaultSchema 的 [['className', /^language-./]]，不放行任意类。
    code: [...(defaultSchema.attributes?.code ?? [])],
    table: [...(defaultSchema.attributes?.table ?? []), 'align'],
    td: [...(defaultSchema.attributes?.td ?? []), 'colSpan', 'rowSpan', 'align'],
    th: [...(defaultSchema.attributes?.th ?? []), 'colSpan', 'rowSpan', 'align'],
    input: [...(defaultSchema.attributes?.input ?? []), 'checked', 'disabled', 'type'],
    details: [...(defaultSchema.attributes?.details ?? []), 'open'],
    sup: [...(defaultSchema.attributes?.sup ?? []), 'data-footnote'],
  },
}

/**
 * 论坛正文和评论里的图片：默认按栏宽显示，点一下铺满屏幕看细节。
 *
 * 文章页的 ManuscriptRender 早就有这套 lightbox；论坛一直是纯 <img>，
 * 长图里的字得靠缩放浏览器才能读。这里沿用同一套 .md-lightbox 样式，
 * 不新造一个外观。Esc / 点背景都能关。
 */
// 互评正文里的图片走审稿鉴权端点（/api/review/assignments/{id}/img/{n}），
// <img> 标签本身不会带 Authorization 头，直接设 src 会 401。这里用 axios
// 拉成 blob 再转 object URL；公开图片（/api/catalog/.../img/...）不走这条路。
const REVIEW_AUTH_IMAGE_RE = /^\/api\/review\/assignments\/\d+\/img\/\d+(?:\?.*)?$/

export function isReviewAuthImageSrc(src: unknown): src is string {
  return typeof src === 'string' && REVIEW_AUTH_IMAGE_RE.test(src)
}

function MarkdownImage({ src, alt, ...props }: { src: string; alt: string }) {
  const [open, setOpen] = useState(false)
  const needsAuth = isReviewAuthImageSrc(src)
  const [authedSrc, setAuthedSrc] = useState<string | null>(null)
  const [authFailed, setAuthFailed] = useState(false)
  const close = () => setOpen(false)

  useEffect(() => {
    if (!needsAuth) {
      setAuthedSrc(null)
      setAuthFailed(false)
      return
    }
    let cancelled = false
    let objectUrl: string | null = null
    setAuthedSrc(null)
    setAuthFailed(false)
    // 正文里的 URL 是浏览器地址栏口径（/api/...）；api 实例的 baseURL 已经
    // 是 /api，这里必须去掉前缀，否则会拼成 /api/api/...。
    const apiPath = src.startsWith('/api/') ? src.slice(4) : src
    api
      .get<Blob>(apiPath, {
        responseType: 'blob',
        // 原始插图有几百 KB；慢网下单张图可能超过 30s，和正文加载解耦后
        // 放宽到 120s，避免正文已出来、图片却被短超时误判成加载失败。
        timeout: 120_000,
      })
      .then((response) => {
        if (cancelled) return
        objectUrl = URL.createObjectURL(response.data)
        setAuthedSrc(objectUrl)
      })
      .catch(() => {
        if (!cancelled) setAuthFailed(true)
      })
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [src, needsAuth])

  // 灯箱挂到 body 上，键盘焦点还在图片上；Esc 必须监听 window 才能可靠关掉。
  useEffect(() => {
    if (!open) return
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const displaySrc = needsAuth ? authedSrc : src
  if (needsAuth && authFailed) {
    return (
      <span
        role="img"
        aria-label={alt}
        className="inline-block rounded border border-dashed border-muted-foreground/40 px-2 py-1 text-xs text-muted-foreground"
      >
        {alt ? `${alt}（图片加载失败）` : '图片加载失败'}
      </span>
    )
  }
  if (!displaySrc) {
    return (
      <span
        role="img"
        aria-label={alt}
        className="inline-block rounded bg-muted px-2 py-1 text-xs text-muted-foreground"
      >
        {alt ? `${alt}（加载中…）` : '图片加载中…'}
      </span>
    )
  }
  return (
    <>
      <img
        src={displaySrc}
        alt={alt}
        loading="lazy"
        decoding="async"
        className="md-image-zoom"
        role="button"
        tabIndex={0}
        title="点击看大图"
        onClick={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            setOpen(true)
          }
        }}
        {...props}
      />
      {open
        ? createPortal(
            <div
              className="md-lightbox"
              role="dialog"
              aria-modal="true"
              aria-label={alt || '看大图'}
              onClick={close}
            >
              <img src={displaySrc} alt={alt} onClick={(event) => event.stopPropagation()} />
              <button type="button" className="md-lightbox-close" onClick={close}>
                关闭
              </button>
            </div>,
            document.body,
          )
        : null}
    </>
  )
}

const markdownComponents: Components = {
  a: ({ href, children, ...props }) => {
    const external = typeof href === 'string' && /^https?:\/\//i.test(href)
    // 提及链接由 remarkMentions 生成：/u/<username> 且文字以 @ 开头。
    // 给它一个胶囊外观，读正文时能一眼认出「这里点得到人」。
    const childText =
      typeof children === 'string'
        ? children
        : Array.isArray(children) && typeof children[0] === 'string'
          ? (children[0] as string)
          : ''
    const mention =
      typeof href === 'string' && href.startsWith('/u/') && childText.startsWith('@')
    // 来稿常带 `[跳转](#摘要)` 或 `<a href="#1-引言">`，而标题 id 由目录
    // 采集器运行时生成，原始片段不能直接命中。点击时按正文标题文字或
    // 清洗后的 id（user-content- 前缀）找目标，再平滑滚动过去。
    const onAnchorClick = (event: MouseEvent<HTMLAnchorElement>) => {
      if (typeof href !== 'string' || !href.startsWith('#')) return
      const raw = href.slice(1)
      if (!raw) return
      let fragment = raw
      try {
        fragment = decodeURIComponent(raw)
      } catch {
        // 保留原样
      }
      const clean = fragment.replace(/^user-content-/, '')
      // GitHub 生成的锚点会去掉中文顿号/冒号、把 `2.1` 变成 `21-`；
      // 只留文字与数字再比，`#一引言` 才能命中 `一、引言`。
      const key = (value: string | null | undefined) =>
        (value ?? '')
          .toLowerCase()
          .replace(/[^\p{L}\p{N}]/gu, '')
      const all = Array.from(
        document.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6, [id]'),
      )
      const wanted = key(clean)
      const target =
        all.find((el) => el.id === clean || el.id === `user-content-${clean}`) ||
        (wanted
          ? all.find((el) => {
              if (!/^H[1-6]$/.test(el.tagName)) return false
              const have = key(el.textContent)
              return (
                have === wanted ||
                (have.length > 0 && wanted.length > 0 && (have.includes(wanted) || wanted.includes(have)))
              )
            })
          : undefined) ||
        all.find((el) => el.id.endsWith(`-${clean}`) || el.id.endsWith(`-${wanted}`))
      if (!target) return
      event.preventDefault()
      target.scrollIntoView({ behavior: 'smooth', block: 'start' })
      window.history.replaceState(null, '', `#${encodeURIComponent(clean)}`)
    }
    return (
      <a
        href={href}
        {...props}
        onClick={onAnchorClick}
        className={mention ? cn('md-mention', (props as { className?: string }).className) : (props as { className?: string }).className}
        {...(external ? { target: '_blank', rel: 'nofollow ugc noopener noreferrer' } : {})}
      >
        {children}
      </a>
    )
  },
  img: ({ src, alt, ...props }) =>
    typeof src === 'string' && src ? (
      <MarkdownImage src={src} alt={alt ?? ''} {...props} />
    ) : null,
  pre: MarkdownPre,
  table: ({ children }) => (
    <div className="md-table-block">
      <div className="md-table-wrap" tabIndex={0}>
        <table>{children}</table>
      </div>
      <span className="md-table-hint" aria-hidden="true">左右滑动查看完整表格</span>
    </div>
  ),
}

/**
 * CommonMark 的左右侧翼规则对「**作者：**马必略」这类中文相邻的强调标记
 * 常判为不合法，渲染后会露出字面 **。这里在 mdast 文本节点上兜底，
 * 只处理文本节点，不碰代码块/公式；编辑器预览、投稿预览和文章页共用。
 */
type MdNode = {
  type?: string
  value?: string
  url?: string
  children?: MdNode[]
}

export function remarkCjkStrong() {
  return (tree: MdNode) => {
    const repair = (node: MdNode) => {
      if (!Array.isArray(node.children)) return
      const out: MdNode[] = []
      for (const child of node.children) {
        if (child.type === 'text' && typeof child.value === 'string' && child.value.includes('**')) {
          const parts = child.value.split(/(\*\*[^*\n]+\*\*)/g)
          for (const part of parts) {
            if (!part) continue
            const match = /^\*\*([^*\n]+)\*\*$/.exec(part)
            if (match) out.push({ type: 'strong', children: [{ type: 'text', value: match[1] }] })
            else if (part !== '**') out.push({ type: 'text', value: part.replace(/\*\*/g, '') })
          }
        } else {
          repair(child)
          out.push(child)
        }
      }
      node.children = out
    }
    repair(tree)
  }
}

/**
 * 正文里的 @用户名 变成能点的人。
 *
 * 后端的提及判定是 `(?<![\w.@])@([A-Za-z0-9_\-\u4e00-\u9fa5]{2,20})`，
 * 这里用同一套规则：**只有真的会发出通知的写法才变成链接**，邮箱式
 * （a@b.com）和写错的名字保持纯文本，不制造点进去是 404 的链接。
 *
 * 只动文本节点：代码块、已有链接里不再插链接（链接套链接在 markdown 里是无意义结构）。
 */
const MENTION_PATTERN = /(?<![\w.@])@([A-Za-z0-9_\-\u4e00-\u9fa5]{2,20})/g

function splitMentions(value: string): MdNode[] {
  const nodes: MdNode[] = []
  const re = new RegExp(MENTION_PATTERN.source, 'g')
  let last = 0
  let match: RegExpExecArray | null
  while ((match = re.exec(value))) {
    const [whole, username] = match
    const start = match.index
    if (start > last) nodes.push({ type: 'text', value: value.slice(last, start) })
    nodes.push({
      type: 'link',
      url: `/u/${username}`,
      children: [{ type: 'text', value: whole }],
    })
    last = start + whole.length
  }
  if (last < value.length) nodes.push({ type: 'text', value: value.slice(last) })
  return nodes.length ? nodes : [{ type: 'text', value }]
}

export function remarkMentions() {
  return (tree: MdNode) => {
    const walk = (node: MdNode) => {
      if (!Array.isArray(node.children)) return
      const out: MdNode[] = []
      for (const child of node.children) {
        if (child.type === 'text' && typeof child.value === 'string' && child.value.includes('@')) {
          out.push(...splitMentions(child.value))
          continue
        }
        // 链接、代码、原始 HTML 内部不解析提及
        if (
          child.type === 'link' ||
          child.type === 'code' ||
          child.type === 'inlineCode' ||
          child.type === 'html'
        ) {
          out.push(child)
          continue
        }
        walk(child)
        out.push(child)
      }
      node.children = out
    }
    walk(tree)
  }
}

export function markdownUrlTransform(url: string): string {
  return url.startsWith('data:image/') ? url : defaultUrlTransform(url)
}

function MarkdownContentImpl({
  text,
  className,
  mentions = false,
}: {
  text: string
  className?: string
  /** 是否把 @用户名 渲染成个人页链接（论坛正文/楼层用 true，文章正文保持原样）。 */
  mentions?: boolean
}) {
  return (
    <div className={cn('markdown-body', className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath, remarkCjkStrong, ...(mentions ? [remarkMentions] : [])]}
        rehypePlugins={[
          rehypeRaw,
          [rehypeSanitize, markdownSanitizeSchema],
          [rehypeKatex, { strict: false }],
          [rehypeHighlight, { plainText: ['mermaid'] }],
        ]}
        urlTransform={markdownUrlTransform}
        components={markdownComponents}
      >
        {text}
      </ReactMarkdown>
    </div>
  )
}

/**
 * 正文/预览共用渲染器。memo 是必须的：互评弹窗里左侧稿件与右侧评分表单同处
 * 一个组件树，输入分数会重渲染父级；若这里每次都重新解析几十万字符（含
 * base64 图片）的稿件，连续打字会把主线程卡死、标签页内存暴涨甚至崩溃。
 * props 只有纯文本与类名，浅比较足够。
 */
export const MarkdownContent = memo(MarkdownContentImpl)

/**
 * 列表卡片里的两行摘要：只渲染行内样式，不渲染图片、标题和链接。
 * 这样 **加粗** 会真的加粗，而不是把星号露出来。
 */
export function MarkdownExcerpt({
  text,
  className,
}: {
  text: string
  className?: string
}) {
  const clean = text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/<[^>]+>/g, '')
    .trim()
  return (
    <div className={cn('markdown-body markdown-excerpt', className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        allowedElements={['strong', 'em', 'del', 'code', 'br']}
        unwrapDisallowed
        skipHtml
      >
        {clean}
      </ReactMarkdown>
    </div>
  )
}
