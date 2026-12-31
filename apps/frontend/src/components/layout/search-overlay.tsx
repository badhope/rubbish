import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useCatalogFacets } from '@/hooks/api/use-modules'
import { Clock3, Search, Tag, X } from 'lucide-react'
import { text, useLang } from '@/lib/i18n'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'

const RECENT_KEY = 'rubbish_recent_searches'
const RECENT_LIMIT = 5

export function readRecentSearches(): string[] {
  if (typeof window === 'undefined') return []
  try {
    const stored = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? '[]')
    if (!Array.isArray(stored)) return []
    return stored
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, RECENT_LIMIT)
  } catch {
    return []
  }
}

export function recordRecentSearch(term: string): void {
  const clean = term.trim()
  if (!clean || typeof window === 'undefined') return
  const next = [clean, ...readRecentSearches().filter((item) => item !== clean)].slice(0, RECENT_LIMIT)
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next))
  } catch {
    // 本地存储被禁用时，搜索本身仍然可用。
  }
}

export function clearRecentSearches(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(RECENT_KEY)
  } catch {
    // 忽略存储被禁用的情况。
  }
}

export function SearchOverlay({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const lang = useLang()
  const openerRef = useRef<HTMLElement | null>(null)
  const en = lang === 'en'
  const navigate = useNavigate()
  const [term, setTerm] = useState('')
  const [recent, setRecent] = useState<string[]>([])
  const [removingRecent, setRemovingRecent] = useState<string | null>(null)
  const [clearingRecent, setClearingRecent] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const recentListRef = useRef<HTMLDivElement>(null)
  const focusAfterRemoval = useRef<number | null>(null)

  // 在 React 提交删除后的列表后再交接焦点。Firefox 的下一帧可能仍然看到即将卸载的旧按钮。
  useLayoutEffect(() => {
    const index = focusAfterRemoval.current
    if (index === null) return
    focusAfterRemoval.current = null
    if (!open) return
    const chips = recentListRef.current?.querySelectorAll<HTMLButtonElement>('[data-recent-chip]')
    const target = chips?.[Math.min(index, chips.length - 1)] ?? inputRef.current
    target?.focus({ preventScroll: true })
  }, [open, recent])

  useEffect(() => {
    if (!open) return
    setRecent(readRecentSearches())
  }, [open])

  const facets = useCatalogFacets({ enabled: open, transient: true, retry: 1 })

  const hotTags = useMemo(
    () => [...(facets.data?.tags ?? [])].sort((a, b) => b.count - a.count).slice(0, 8),
    [facets.data?.tags],
  )

  const copy =
    lang === 'en'
      ? {
          title: 'Search the site',
          description: 'Search works, threads, members and tags.',
          placeholder: 'Search works, threads, members or tags…',
          recent: 'Recent searches',
          recentEmpty: 'Searches you make will stay here, at most five.',
          clear: 'Clear',
          removeRecent: 'Remove recent search',
          hot: 'Popular tags',
          hotEmpty: 'Tags appear after works are published.',
          enter: 'Enter to see results',
          esc: 'Esc closes',
        }
      : {
          title: '站内搜索',
          description: '搜索作品、主题帖、成员和标签。',
          placeholder: '搜作品、主题帖、成员或标签…',
          recent: '最近搜索',
          recentEmpty: '搜过的词会留在这里，最多五条。',
          clear: '清空',
          removeRecent: '删除这条最近搜索',
          hot: '热门标签',
          hotEmpty: '作品公开后，标签会出现在这里。',
          enter: '回车看结果',
          esc: 'Esc 关闭',
        }

  const runSearch = (value: string) => {
    const clean = value.trim()
    recordRecentSearch(clean)
    setRecent(readRecentSearches())
    onOpenChange(false)
    void navigate({ to: '/search', search: clean ? { q: clean } : {} })
  }

  const removeRecent = (value: string) => {
    if (removingRecent || clearingRecent) return
    const index = recent.indexOf(value)
    const next = recent.filter((item) => item !== value)
    setRemovingRecent(value)
    window.setTimeout(() => {
      focusAfterRemoval.current = Math.max(index, 0)
      setRecent(next)
      setRemovingRecent(null)
      try {
        window.localStorage.setItem(RECENT_KEY, JSON.stringify(next))
      } catch {
        // 本地存储不可写时，本次会话里的删除仍然生效。
      }
      setAnnouncement(en ? `Removed recent search “${value}”.` : `已删除最近搜索“${value}”。`)
    }, 160)
  }

  const clearRecent = () => {
    if (clearingRecent || removingRecent) return
    setClearingRecent(true)
    window.setTimeout(() => {
      clearRecentSearches()
      focusAfterRemoval.current = 0
      setRecent([])
      setClearingRecent(false)
      setAnnouncement(en ? 'Recent searches cleared.' : '已清空最近搜索。')
    }, 160)
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    runSearch(term)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        onOpenAutoFocus={(event) => {
          // 搜索浮层没有 DialogTrigger：阻止默认聚焦，先记住触发按钮，再把焦点交给输入框。
          event.preventDefault()
          if (document.activeElement instanceof HTMLElement) openerRef.current = document.activeElement
          requestAnimationFrame(() => inputRef.current?.focus())
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          if (openerRef.current?.isConnected) openerRef.current.focus({ preventScroll: true })
        }}
        className="top-[10dvh] max-w-[calc(100%-1.5rem)] translate-y-0 gap-0 overflow-hidden p-0 duration-200 data-[state=closed]:slide-out-to-top-2 data-[state=open]:slide-in-from-top-4 sm:top-[14dvh] sm:max-w-[38rem]"
      >
        <DialogTitle className="sr-only">{copy.title}</DialogTitle>
        <DialogDescription className="sr-only">{copy.description}</DialogDescription>
        <form onSubmit={submit}>
          <div className="flex items-center gap-2 border-b px-4 py-3">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              ref={inputRef}
              autoFocus
              type="search"
              name="q"
              enterKeyHint="search"
              autoComplete="off"
              spellCheck={false}
              value={term}
              onChange={(event) => setTerm(event.target.value)}
              placeholder={copy.placeholder}
              aria-label={text('搜索', lang)}
              className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
            />
            {term ? (
              <button
                type="button"
                onClick={() => {
                  setTerm('')
                  inputRef.current?.focus()
                }}
                className="rounded-full p-1 text-muted-foreground transition-colors hover:text-foreground"
                aria-label={lang === 'en' ? 'Clear search text' : '清空搜索框'}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
            <kbd className="hidden shrink-0 rounded border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:block">
              Enter
            </kbd>
          </div>
        </form>

        <div className="max-h-[60dvh] space-y-5 overflow-y-auto px-4 py-4">
          <section className="space-y-2" aria-labelledby="search-recent-title">
            <div className="flex items-center justify-between gap-3">
              <h3 id="search-recent-title" className="flex items-center gap-1.5 text-xs font-medium">
                <Clock3 className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                {copy.recent}
              </h3>
              {recent.length > 0 ? (
                <button
                  type="button"
                  onClick={clearRecent}
                  disabled={Boolean(removingRecent) || clearingRecent}
                  className="text-[11px] text-muted-foreground tabular-nums hover:text-foreground hover:underline disabled:opacity-50"
                >
                  {copy.clear}
                </button>
              ) : null}
            </div>
            <span className="sr-only" role="status" aria-live="polite">
              {announcement}
            </span>
            {recent.length > 0 ? (
              <div
                ref={recentListRef}
                className={`flex flex-wrap gap-2 transition-opacity duration-150 motion-reduce:transition-none ${clearingRecent ? 'opacity-0' : 'opacity-100'}`}
              >
                {recent.map((item, index) => {
                  const removing = removingRecent === item
                  return (
                  <div
                    key={item}
                    style={removing ? undefined : { animationDelay: `${Math.min(index, 4) * 30}ms` }}
                    className={
                      removing
                        ? 'pointer-events-none inline-flex max-w-full scale-95 items-center rounded-full border text-xs text-muted-foreground opacity-0 transition-[opacity,transform] duration-150 motion-reduce:transition-none'
                        : 'group inline-flex max-w-full animate-in items-center rounded-full border text-xs text-muted-foreground fade-in-0 slide-in-from-bottom-1 transition-[color,border-color] duration-200 hover:border-primary/40 hover:text-primary motion-reduce:animate-none'
                    }
                  >
                    <button
                      type="button"
                      data-recent-chip
                      onClick={() => runSearch(item)}
                      className="inline-flex min-w-0 items-center gap-1.5 rounded-l-full py-1 pl-2.5 pr-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Search className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => removeRecent(item)}
                      disabled={Boolean(removingRecent) || clearingRecent}
                      aria-label={`${copy.removeRecent}：${item}`}
                      className="mr-0.5 rounded-full p-1.5 text-muted-foreground/60 transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                  )
                })}
              </div>
            ) : (
              <p className="text-xs leading-5 text-muted-foreground">{copy.recentEmpty}</p>
            )}
          </section>

          <section className="space-y-2" aria-labelledby="search-hot-title">
            <h3 id="search-hot-title" className="flex items-center gap-1.5 text-xs font-medium">
              <Tag className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              {copy.hot}
            </h3>
            {facets.isPending ? (
              <div className="flex flex-wrap gap-2" aria-hidden="true">
                {[64, 88, 72, 96].map((width) => (
                  <span
                    key={width}
                    className="h-6 animate-pulse rounded-full bg-muted motion-reduce:animate-none"
                    style={{ width }}
                  />
                ))}
              </div>
            ) : facets.isError ? (
              <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs leading-5 text-muted-foreground">
                <span>{en ? 'Popular tags did not load.' : '热门标签没加载出来。'}</span>
                <button
                  type="button"
                  onClick={() => void facets.refetch()}
                  className="font-medium text-primary underline underline-offset-4"
                >
                  {en ? 'Try again' : '重试'}
                </button>
              </div>
            ) : hotTags.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {hotTags.map((tag, index) => (
                  <button
                    key={tag.value}
                    type="button"
                    onClick={() => runSearch(tag.value)}
                    style={{ animationDelay: `${Math.min(index, 7) * 25}ms` }}
                    className="inline-flex max-w-full animate-in items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs fade-in-0 slide-in-from-bottom-1 transition-colors duration-200 hover:border-primary/40 hover:text-primary motion-reduce:animate-none"
                  >
                    <span className="min-w-0 truncate">#{tag.value}</span>
                    <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{tag.count}</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-xs leading-5 text-muted-foreground">{copy.hotEmpty}</p>
            )}
          </section>
        </div>

        <div className="flex items-center justify-between gap-3 border-t bg-muted/30 px-4 py-2 text-[10px] text-muted-foreground">
          <span>{copy.enter}</span>
          <span>{copy.esc}</span>
        </div>
      </DialogContent>
    </Dialog>
  )
}
