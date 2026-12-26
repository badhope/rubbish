import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { FocusEvent } from 'react'
import { Link } from '@tanstack/react-router'
import { useResources } from '@/hooks/api/use-modules'
import { useUnifiedSearch } from '@/hooks/api/use-search'
import { readRecentSearches, recordRecentSearch } from '@/components/layout/search-overlay'
import { useTabSlide } from '@/hooks/use-tab-slide'
import { useLang } from '@/lib/i18n'
import type { ResourceListParams } from '@/lib/types'

export const scopes = [
  { key: 'all', zh: '全部作品', en: 'All works' },
  { key: 'serious', zh: '实证研究', en: 'Empirical' },
  { key: 'absurd', zh: '荒诞写作', en: 'Absurd' },
  { key: 'essay', zh: '自由创作', en: 'Free writing' },
] as const
export type Scope = typeof scopes[number]['key']

export function scopeSearch(scope: Scope): { track?: 'paper' | 'essay'; kind?: 'serious' | 'absurd' } {
  if (scope === 'all') return { track: undefined, kind: undefined }
  if (scope === 'essay') return { track: 'essay', kind: undefined }
  return { track: 'paper', kind: scope }
}

function useScopeCount(params: ResourceListParams, scope: Scope, currentTotal: number | undefined) {
  const track = scope === 'all' ? undefined : scope === 'essay' ? 'essay' : 'paper'
  const kind = track === 'paper' && (scope === 'serious' || scope === 'absurd') && !params.volume ? scope : undefined
  const genre = track === 'essay' ? params.genre : undefined
  const matches = params.track === track && params.paper_kind === kind && params.genre === genre
  const count = useResources(
    { ...params, track, paper_kind: kind, genre, page: 1, page_size: 1, count_only: true },
    Boolean(params.q) && currentTotal !== undefined && !matches,
  )
  if (matches) return currentTotal
  return count.isPlaceholderData ? undefined : count.data?.meta.total
}

export function useScopeCounts(params: ResourceListParams, currentTotal: number | undefined) {
  const enabled = Boolean(params.q) && currentTotal !== undefined
  const all = useScopeCount(params, 'all', currentTotal)
  const serious = useScopeCount(params, 'serious', currentTotal)
  const absurd = useScopeCount(params, 'absurd', currentTotal)
  const essay = useScopeCount(params, 'essay', currentTotal)
  const topics = useUnifiedSearch('topics', enabled ? params.q : undefined, 1, undefined, 1)
  return { all, serious, absurd, essay,
    topics: topics.isPlaceholderData ? undefined : topics.data?.meta.totals.topics }
}

export function CatalogQuery({ query = '', scope, onSearch, onScope, counts, onRecentChange, focusEmpty = false, hideScopes = false }: {
  query?: string; scope: Scope; counts?: ReturnType<typeof useScopeCounts>
  onSearch: (word: string, scope: Scope) => void
  onScope?: (scope: Scope, word: string) => void
  onRecentChange?: (open: boolean) => void; focusEmpty?: boolean; hideScopes?: boolean
}) {
  const lang = useLang()
  const tabs = useTabSlide<HTMLElement>('scopes')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { if (focusEmpty) input.current?.focus({ preventScroll: true }) }, [focusEmpty])
  const [word, setWord] = useState(query)
  const keyword = word.trim()
  const [focused, setFocused] = useState(false)
  const recent = focused && !word.trim() ? readRecentSearches() : []
  function submit(value: string) {
    const clean = value.trim()
    recordRecentSearch(clean)
    onRecentChange?.(false)
    onSearch(clean, scope)
  }
  function blur(event: FocusEvent<HTMLDivElement>) {
    if (event.currentTarget.contains(event.relatedTarget)) return
    setFocused(false)
    onRecentChange?.(false)
  }
  return <div className="locator-query" onBlur={blur}>
    <form role="search" onSubmit={(event) => { event.preventDefault(); submit(word) }}>
      <input ref={input} type="search" enterKeyHint="search" aria-label={lang === 'en' ? 'Search works' : '检索作品'}
        value={word} placeholder={lang === 'en' ? 'A topic or an author' : '例如 青年、彩礼'}
        onFocus={() => { setFocused(true); onRecentChange?.(!word.trim() && readRecentSearches().length > 0) }}
        onChange={(event) => { setWord(event.target.value); onRecentChange?.(!event.target.value.trim() && readRecentSearches().length > 0) }} />
      <button type="submit">{lang === 'en' ? 'Search' : '查找'}</button>
    </form>
    <p className="locator-coverage">{lang === 'en'
      ? "Searches titles, summaries, authors, sources and topics, not full text. The line under a title is from the author's summary."
      : '查标题、概要、作者、来源和话题，不查正文。标题下的句子出自作者概要。'}</p>
    {recent.length > 0 && <div className="locator-recent"><h2>{lang === 'en' ? 'Recent searches' : '最近搜索'}</h2>
      {recent.map((term) => <button type="button" key={term} onClick={() => submit(term)}>{term}</button>)}</div>}
    {!hideScopes && <nav ref={tabs} className="locator-scopes" aria-label={lang === 'en' ? 'Search scope' : '检索范围'}>
      {scopes.map((item) => {
        const count = counts?.[item.key]
        // 预留和数字同宽的槽位：数量异步返回时不会把一行筛选器挤成两行，
        // 避免移动端整页内容被顶下去 48px 的布局偏移。
        const label = <>{item[lang]}{' '}<span className="locator-scope-count" data-pending={count == null || undefined} aria-hidden={count == null ? true : undefined}>{count ?? '00'}</span></>
        return onScope ? (
          <button type="button" key={item.key} aria-pressed={scope === item.key}
            onClick={() => onScope(item.key, keyword)}>{label}</button>
        ) : (
          <Link key={item.key} to="/catalog" search={{ ...scopeSearch(item.key), q: keyword || undefined }}>{label}</Link>
        )
      })}
      {keyword ? (
        <Link to="/search" search={{ type: 'topics', q: keyword }}>{lang === 'en' ? 'Discussions' : '讨论'} →{counts?.topics != null && ' ' + counts.topics}</Link>
      ) : (
        <Link to="/forum">{lang === 'en' ? 'Discussions' : '讨论'} →</Link>
      )}
    </nav>}
  </div>
}

export function RowPlaceholders() {
  const lang = useLang()
  return <div role="status">
    <span className="sr-only">{lang === 'en' ? 'Loading works' : '正在加载作品'}</span>
    {[0, 1, 2].map((n) => <div key={n} className="locator-row locator-placeholder skeleton-row" style={{ '--skeleton-delay': `${n * 70}ms` } as CSSProperties} aria-hidden><i /><span><i /><i /></span></div>)}
  </div>
}
