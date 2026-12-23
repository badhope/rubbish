import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Loader2, User } from 'lucide-react'
import { useUnifiedSearch } from '@/hooks/api/use-search'
import { mediaThumb } from '@/lib/media'
import { cn } from '@/lib/utils'

/**
 * 输入框里的 @ 提及建议。
 *
 * 后端解析 `@用户名` 时是严格匹配的：写错一个字，通知就发不出去，被点的人
 * 永远不知道自己被叫过。所以「能 @」必须配「能选」——这个组件只做两件事：
 *
 * 1. 盯着光标前面那个 `@xxx` 片段（前面必须是行首或空白，避免把邮箱的 @ 当提及）；
 * 2. 把 `/search?type=people` 的候选贴在选择框下方，点一下就把整段替换成
 *    `@username `（带尾随空格，方便接着写）。
 *
 * 它不改编辑器的值，只通过 onChange 回写，因此对 MarkdownEditor 与论坛编辑器
 * 是同一套行为。
 */
export interface MentionCandidate {
  username: string
  display_name?: string | null
  avatar_url?: string | null
  affiliation?: string | null
}

const TOKEN_BEFORE_CARET = /(^|[\s\u3000(（「"'*>\n，。、；：！？）》」』】])@([A-Za-z0-9_\-\u4e00-\u9fa5]{1,20})$/

/**
 * 光标所在那一行的底边（相对视口）。
 *
 * 候选框如果永远贴在 textarea 底边，长编辑器里就会跑到屏幕外——手机上甚至被页脚盖住。
 * 用一个等宽等字号的镜像 div 排一遍光标前的文本，得到行数，就能贴在光标下面。
 */
function caretLineBottom(textarea: HTMLTextAreaElement, caret: number): number | null {
  if (typeof document === 'undefined') return null
  const box = textarea.getBoundingClientRect()
  const style = window.getComputedStyle(textarea)
  const mirror = document.createElement('div')
  mirror.setAttribute('aria-hidden', 'true')
  const keys = [
    'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing',
    'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
    'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
    'textIndent', 'whiteSpace', 'wordBreak', 'overflowWrap', 'tabSize',
  ] as const
  keys.forEach((k) => {
    mirror.style[k] = style[k]
  })
  mirror.style.position = 'fixed'
  mirror.style.left = `${box.left}px`
  mirror.style.top = `${box.top}px`
  mirror.style.width = `${box.width}px`
  mirror.style.height = 'auto'
  mirror.style.visibility = 'hidden'
  mirror.style.pointerEvents = 'none'
  mirror.style.boxSizing = 'border-box'
  mirror.style.whiteSpace = 'pre-wrap'
  mirror.style.overflowWrap = 'break-word'
  mirror.textContent = textarea.value.slice(0, caret)
  document.body.appendChild(mirror)
  try {
    const contentHeight = mirror.getBoundingClientRect().height
    const padTop = parseFloat(style.paddingTop) || 0
    const y = box.top + padTop + (contentHeight - padTop) - textarea.scrollTop
    return y
  } finally {
    mirror.remove()
  }
}

export function useMentionSuggest({
  textarea,
  onChange,
  enabled = true,
}: {
  textarea: HTMLTextAreaElement | null
  onChange: (next: string) => void
  enabled?: boolean
}) {
  const [query, setQuery] = useState('')
  const [range, setRange] = useState<{ start: number; end: number } | null>(null)
  const [rect, setRect] = useState<{ left: number; top: number; width: number } | null>(null)
  const [index, setIndex] = useState(0)

  const search = useUnifiedSearch('people', query.length >= 1 ? query : undefined, 1, undefined, 6)
  const people = useMemo<MentionCandidate[]>(
    () => (query && search.data ? search.data.people : []),
    [query, search.data],
  )

  const refresh = useCallback(() => {
    if (!textarea || !enabled) {
      setRange(null)
      return
    }
    const caret = textarea.selectionStart
    if (caret !== textarea.selectionEnd) {
      setRange(null)
      return
    }
    const before = textarea.value.slice(0, caret)
    const match = before.match(TOKEN_BEFORE_CARET)
    if (!match) {
      setRange(null)
      setQuery('')
      return
    }
    const token = match[2]
    const box = textarea.getBoundingClientRect()
    setRange({ start: caret - token.length - 1, end: caret })
    setQuery(token)
    // 贴在光标行的下面；超出视口就往上收，别让候选框被页脚挡住。
    const caretBottom = caretLineBottom(textarea, caret)
    const lineHeight = parseFloat(window.getComputedStyle(textarea).lineHeight) || 24
    const rawTop = caretBottom === null ? box.bottom - 6 : caretBottom + lineHeight * 0.2
    const top = Math.max(12, Math.min(rawTop, window.innerHeight - 200))
    setRect({ left: Math.max(8, box.left), top, width: Math.min(box.width, 320) })
  }, [enabled, textarea])

  // 事件里不能同步 setState：MDEditor / MarkdownEditor 都是受控 textarea，
  // 在它的 onChange 之前抢着渲染会让它拿旧的 value 覆盖刚敲进去的字，
  // 表现就是「@ 后面的字符被吞掉」。等这一轮事件跑完再读值。
  useEffect(() => {
    if (!textarea) return
    let timer = 0
    const handler = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(refresh, 0)
    }
    const events: Array<keyof HTMLElementEventMap> = ['keyup', 'click', 'input', 'focus']
    events.forEach((name) => textarea.addEventListener(name, handler))
    return () => {
      window.clearTimeout(timer)
      events.forEach((name) => textarea.removeEventListener(name, handler))
    }
  }, [textarea, refresh])

  useEffect(() => {
    setIndex(0)
  }, [query])

  const insert = useCallback(
    (candidate: MentionCandidate) => {
      if (!textarea || !range) return
      const next =
        textarea.value.slice(0, range.start) +
        `@${candidate.username} ` +
        textarea.value.slice(range.end)
      onChange(next)
      const caret = range.start + candidate.username.length + 2
      setRange(null)
      setQuery('')
      requestAnimationFrame(() => {
        textarea.focus()
        textarea.setSelectionRange(caret, caret)
      })
    },
    [onChange, range, textarea],
  )

  // ↑↓/Enter/Tab 在候选里选择；这些键要抢在编辑器自己的快捷键之前处理。
  useEffect(() => {
    if (!textarea || !range || people.length === 0) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setIndex((i) => (i + 1) % people.length)
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        setIndex((i) => (i - 1 + people.length) % people.length)
      } else if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault()
        const candidate = people[index]
        if (candidate) insert(candidate)
      } else if (event.key === 'Escape') {
        setRange(null)
      }
    }
    textarea.addEventListener('keydown', onKey)
    return () => textarea.removeEventListener('keydown', onKey)
  }, [insert, textarea, range, people, index])

  if (!rect || people.length === 0) {
    if (rect && query && search.isFetching) {
      return createPortal(
        <div
          className="fixed z-50 flex items-center gap-2 rounded-lg border bg-popover px-3 py-2 text-xs text-muted-foreground shadow-lg"
          style={{ left: rect.left, top: rect.top, width: rect.width }}
        >
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> 正在找人…
        </div>,
        document.body,
      )
    }
    return null
  }

  return createPortal(
    <div
      className="fixed z-50 overflow-hidden rounded-lg border bg-popover py-1 shadow-xl"
      style={{ left: rect.left, top: rect.top, width: rect.width }}
      role="listbox"
      aria-label="提及建议"
    >
      {people.map((person, i) => (
        <button
          key={person.username}
          type="button"
          role="option"
          aria-selected={i === index}
          onMouseDown={(event) => {
            event.preventDefault()
            insert(person)
          }}
          className={cn(
            'flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition-colors',
            i === index ? 'bg-primary/10 text-foreground' : 'hover:bg-muted/60',
          )}
        >
          {person.avatar_url ? (
            <img src={mediaThumb(person.avatar_url, 48)} alt="" loading="lazy" decoding="async" className="h-6 w-6 shrink-0 rounded-full object-cover" />
          ) : (
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted">
              <User className="h-3.5 w-3.5 text-muted-foreground" />
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">
              {person.display_name || person.username}
            </span>
            <span className="block truncate text-[11px] text-muted-foreground">
              @{person.username}
              {person.affiliation ? ` · ${person.affiliation}` : ''}
            </span>
          </span>
        </button>
      ))}
    </div>,
    document.body,
  )
}
