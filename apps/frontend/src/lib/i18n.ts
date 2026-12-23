/**
 * Site language: Chinese source copy with a curated English layer.
 *
 * UI chrome is hand-translated. Author-written articles, thread bodies and
 * comments stay in their original language and are marked `data-i18n-skip`
 * at the render boundary.
 */
import { useEffect, useState } from 'react'

/**
 * The English dictionary is ~170 KB of source copy. Chinese readers never need
 * it, so it lives in its own chunk fetched before the first English render (or
 * when the language switch is first used). Keeping it out of the entry chunk
 * removes most of the initial i18n payload.
 */
let BRAND_EN: Record<string, string> = {}
let NAV_EN: Record<string, string> = {}
let TEXT_EN: Record<string, string> = {}
let ZH_EN: Record<string, string> = {}
let dictionaryLoaded = false
let dictionaryPromise: Promise<void> | null = null

export function installEnglishDictionary(dict: {
  BRAND_EN: Record<string, string>
  NAV_EN: Record<string, string>
  TEXT_EN: Record<string, string>
  ZH_EN: Record<string, string>
}): void {
  BRAND_EN = dict.BRAND_EN
  NAV_EN = dict.NAV_EN
  TEXT_EN = dict.TEXT_EN
  ZH_EN = dict.ZH_EN
  dictionaryLoaded = true
  translatedCache.clear()
}

export function ensureEnglishDictionary(): Promise<void> {
  if (dictionaryLoaded) return Promise.resolve()
  if (!dictionaryPromise) {
    dictionaryPromise = import('@/lib/i18n-dictionary')
      .then((dict) => installEnglishDictionary(dict))
      .catch((error: unknown) => {
        // Allow a later switch to retry instead of caching the failure forever.
        dictionaryPromise = null
        throw error
      })
  }
  return dictionaryPromise
}

export type Lang = 'zh' | 'en'

const KEY = 'rubbish.lang'
const EVENT = 'rubbish:lang'

function normalizeLang(value: string | null | undefined): Lang | null {
  if (value === 'en' || value === 'en-US' || value === 'en-GB') return 'en'
  if (value === 'zh' || value === 'zh-CN' || value === 'zh-Hans') return 'zh'
  return null
}

function browserPrefersEnglish(): boolean {
  if (typeof navigator === 'undefined') return false
  const languages = navigator.languages?.length ? navigator.languages : [navigator.language]
  return languages.some((value) => value.toLowerCase().startsWith('en'))
}

function readStoredLang(): Lang | null {
  try {
    return normalizeLang(window.localStorage.getItem(KEY))
  } catch {
    // 隐私模式或浏览器禁用存储时，不因为读偏好把整个页面拦在启动阶段。
    return null
  }
}

function writeStoredLang(lang: Lang): void {
  try {
    window.localStorage.setItem(KEY, lang)
  } catch {
    // 存储被禁用/写满时只在当前页面内生效。
  }
}

function readInitialLang(): Lang {
  if (typeof window === 'undefined') return 'zh'
  const fromUrl = normalizeLang(new URL(window.location.href).searchParams.get('lang'))
  if (fromUrl) return fromUrl
  const stored = readStoredLang()
  if (stored) return stored
  // An English browser lands on the English edition; a Chinese browser stays
  // on the source copy. The choice is remembered after the first click.
  return browserPrefersEnglish() ? 'en' : 'zh'
}

let currentLang: Lang = readInitialLang()

function applyDocumentLang(lang: Lang) {
  if (typeof document === 'undefined') return
  document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN'
  document.documentElement.dataset.lang = lang
}

/** Call once before React renders so `html lang` matches the first frame. */
export function initLang(): Lang {
  applyDocumentLang(currentLang)
  if (typeof window !== 'undefined') {
    writeStoredLang(currentLang)
  }
  return currentLang
}

export function getLang(): Lang {
  return currentLang
}

let setLangSeq = 0

function applyLangChoice(lang: Lang): void {
  if (typeof window === 'undefined') return
  currentLang = lang
  writeStoredLang(lang)
  applyDocumentLang(lang)
  // A language-bearing URL is useful when sharing a page with an English reader.
  try {
    const url = new URL(window.location.href)
    if (lang === 'en') url.searchParams.set('lang', 'en')
    else url.searchParams.delete('lang')
    window.history.replaceState(window.history.state, '', url)
  } catch {
    // Non-browser environments do not need URL state.
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: lang }))
}

export function setLang(lang: Lang): void {
  if (typeof window === 'undefined') return
  const seq = ++setLangSeq
  if (lang === 'en' && !dictionaryLoaded) {
    // Wait for the dictionary chunk, then re-check the request sequence so a
    // quick en → zh toggle is not overwritten by the slower English load.
    void ensureEnglishDictionary()
      .catch(() => undefined)
      .then(() => {
        if (seq === setLangSeq) applyLangChoice('en')
      })
    return
  }
  applyLangChoice(lang)
}

export function useLang(): Lang {
  const [lang, set] = useState<Lang>(currentLang)
  useEffect(() => {
    const onChange = () => set(getLang())
    window.addEventListener(EVENT, onChange)
    return () => window.removeEventListener(EVENT, onChange)
  }, [])
  return lang
}

export function navLabel(to: string, zh: string, lang: Lang = getLang()): string {
  return lang === 'en' ? (NAV_EN[to] ?? translateText(zh, lang)) : zh
}

export function groupLabel(zh: string, lang: Lang = getLang()): string {
  return lang === 'en' ? (TEXT_EN[zh] ?? translateText(zh, lang)) : zh
}

export function text(key: string, lang: Lang = getLang()): string {
  return lang === 'en' ? (TEXT_EN[key] ?? translateText(key, lang)) : key
}

export function brand(textZh: string, lang: Lang = getLang()): string {
  return lang === 'en' ? (BRAND_EN[textZh] ?? translateText(textZh, lang)) : textZh
}

const MONTHS_EN = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
]

function enMonth(value: string): string {
  const n = Number(value)
  return Number.isInteger(n) && n >= 1 && n <= 12 ? MONTHS_EN[n - 1] : value
}

const plural = (n: string, one: string, many: string) => (n === '1' ? one : many)

function replacePatterns(source: string): string {
  return source
    // 我的 (round 11 · Me review): whole strings with a count or a name in them.
    .replace(/^你有\s*(\d+)\s*份草稿$/g, (_m, n: string) => `You have ${n} ${plural(n, 'draft', 'drafts')}`)
    .replace(/^读到\s*(\d+)%$/g, '$1% read')
    .replace(/^(\d+) 个回答$/, (_m, n: string) => `${n} ${plural(n, 'answer', 'answers')}`)
    .replace(/^展开 (\d+) 条$/, 'Show all ($1)')
    .replace(/^(科目领域|审稿人领域)，已选 (\d+) 个，最多 (\d+) 个$/, (_m, label: string, n: string, max: string) =>
      `${translateText(label, 'en')}, ${n} of ${max} selected`)
    .replace(/^已选 (\d+)\/(\d+)，已达上限；先取消一个再选。$/, '$1/$2 selected. Deselect an area to add another.')
    .replace(/^剩 (\d+) 件$/, '$1 left')
    .replace(/^当前身份可使用 (\d+) 个工具。$/, (_m, n: string) =>
      `Your role has access to ${n} ${plural(n, 'tool', 'tools')}.`)
    .replace(/^(\d+) 个使用中 · 累计调用 (\d+) 次$/, (_m, active: string, calls: string) =>
      `${active} active · ${calls} ${plural(calls, 'call', 'calls')} in total`)
    .replace(/^升级还差\s*(\d+)\s*经验$/g, '$1 XP to the next level')
    .replace(/^(\d+)\s*位作者$/g, (_m, n: string) => `${n} ${plural(n, 'author', 'authors')}`)
    .replace(/^共\s*(\d+)\s*个列表 · 可新建、编辑和删除；公开后别人也能连读$/g, (_m, n: string) =>
      `${n} ${plural(n, 'list', 'lists')} · create, edit and delete; public lists can be read straight through by others`)
    .replace(/^在主题帖上点“收藏”，以后从这一页回来。共\s*(\d+)\s*条。$/g, (_m, n: string) =>
      `Press “Save” on a thread to come back to it from here. ${n} saved.`)
    .replace(/^匹配标签：([\s\S]+)$/g, 'Matching tags: $1')
    .replace(/^匹配\s*(\d+)\s*个标签$/g, (_m, n: string) => `Matches ${n} ${plural(n, 'tag', 'tags')}`)
    .replace(/^学科匹配：([\s\S]+)$/g, 'Field match: $1')
    .replace(/^子学科匹配：([\s\S]+)$/g, 'Subfield match: $1')
    .replace(/^第\s*(\d+)\s*\/\s*(\d+)\s*页$/g, 'Page $1 of $2')
    .replace(/^作品 #(\d+)$/g, 'Work #$1')
    // Index of first lines (before the generic "N 分钟" rule below turns them into "N min")
    .replace(/^约\s*(\d+)\s*分钟$/g, '$1 min read')
    .replace(/^桌上最新的\s*(\d+)\s*篇，加起来约\s*(\d+)\s*分钟。$/g, (_m, n: string, m: string) =>
      `The newest ${n === '1' ? 'piece' : `${n} pieces`}, about ${m} ${plural(m, 'minute', 'minutes')} in all.`)
    .replace(/^十分钟读得完前\s*(\d+)\s*篇。$/g, (_m, n: string) =>
      `Ten minutes covers the first ${n === '1' ? 'one' : n}.`)
    .replace(/^十分钟还读不完一篇。$/g, 'Ten minutes is not even one whole piece.')
    .replace(/^十分钟里读得完\s*(\d+)\s*篇，共\s*(\d+)\s*篇约\s*(\d+)\s*分钟$/g, (_m, f: string, n: string, m: string) =>
      `Ten minutes covers ${f} of ${n} ${plural(n, 'piece', 'pieces')}, about ${m} ${plural(m, 'minute', 'minutes')} in all`)
    .replace(/^(\d+)\s*条页边讨论$/g, (_m, n: string) => `${n} margin ${plural(n, 'thread', 'threads')}`)
    .replace(/^内容库里一共\s*(\d+)\s*篇。$/g, (_m, n: string) => `The Library holds ${n} ${plural(n, 'piece', 'pieces')}.`)
    .replace(/^主题论坛里还有\s*(\d+)\s*条讨论$/g, (_m, n: string) =>
      `${n} ${plural(n, 'thread', 'threads')} going in the Forum`)
    .replace(/^展开其余\s*(\d+)\s*条$/g, 'Show $1 more')
    .replace(/^还有\s*(\d+)\s*条$/g, '$1 more')
    .replace(/^(\d+)\s*回复$/g, (_m, n: string) => `${n} ${plural(n, 'reply', 'replies')}`)
    // Full date: 2026年11月24日 / 2026 年 11 月 24 日
    .replace(
      /(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/g,
      (_m, y, mo, d) => `${enMonth(mo)} ${Number(d)}, ${y}`,
    )
    // Short date: 11月24日
    .replace(
      /(\d{1,2})\s*月\s*(\d{1,2})\s*日/g,
      (_m, mo, d) => `${enMonth(mo)} ${Number(d)}`,
    )
    // Year-month: 2026 年 10 月
    .replace(/(\d{4})\s*年\s*(\d{1,2})\s*月/g, (_m, y, mo) => `${enMonth(mo)} ${y}`)
    // Relative time
    .replace(/(\d+)\s*分钟前/g, '$1 min ago')
    .replace(/(\d+)\s*小时前/g, '$1 hr ago')
    .replace(/(\d+)\s*天前/g, '$1 days ago')
    .replace(/(\d+)\s*秒前/g, '$1 sec ago')
    .replace(/(\d+)\s*分钟/g, '$1 min')
    .replace(/(\d+)\s*小时/g, '$1 hr')
    .replace(/(\d+)\s*天/g, '$1 days')
    // Counts
    .replace(/现在有\s*(\d+)\s*卷、\s*(\d+)\s*个合集、\s*(\d+)\s*篇。/g, 'Right now: $1 volumes, $2 collections, $3 pieces.')
    .replace(/命中\s*(\d+)\s*条/g, '$1 hits')
    .replace(/全站公开文字中检索“(.+)”，命中\s*(\d+)\s*条。/g, 'Searching all public writing for “$1”: $2 hits.')
    .replace(/合集\s*(\d+)\s*共\s*(\d+)\s*篇作品，按发布顺序排列。/g, 'Collection $1: $2 works, in publishing order.')
    .replace(/第\s*(\d+)\s*卷/g, 'Volume $1')
    .replace(/共\s*(\d+)\s*篇作品/g, '$1 works')
    .replace(/共\s*(\d+)\s*条/g, '$1 items')
    .replace(/共\s*(\d+)\s*人/g, '$1 people')
    .replace(/本页\s*(\d+)\s*人/g, '$1 on this page')
    .replace(/科目\s*(\d+)\s*·\s*审稿\s*(\d+)/g, 'Subjects $1 · Reviews $2')
    .replace(/^在售\s*(\d+)$/g, 'Active $1')
    .replace(/^历史\s*(\d+)$/g, 'Archive $1')
    .replace(/共\s*(\d+)\s*篇/g, '$1 pieces')
    .replace(
      /最近公开的\s*(\d+)\s*篇。先读一两篇，再决定往哪走。/g,
      'The $1 most recently published pieces. Read one or two, then decide where to go.',
    )
    // Request failures with a status code (built at runtime in lib/api.ts)
    .replace(/服务端返回\s*(\d+)，这次请求没有完成。/g, 'Server returned $1; this request did not complete.')
    .replace(/请求没有完成（HTTP\s*(\d+)）。/g, 'Request failed (HTTP $1).')
    .replace(/(\d+)\s*篇作品/g, '$1 works')
    .replace(/(\d+)\s*关注者/g, '$1 followers')
    .replace(/(\d+)\s*条投稿记录/g, '$1 submissions')
    .replace(/(\d+)\s*条回应/g, (_m, n: string) => `${n} ${n === '1' ? 'reply' : 'replies'}`)
    .replace(/(\d+)\s*篇\s*·/g, '$1 works ·')
    .replace(/(\d+)\s*阅读/g, '$1 reads')
    .replace(/(\d+)\s*关注/g, '$1 followers')
    .replace(/(\d+)\s*回应/g, (_m, n: string) => `${n} ${n === '1' ? 'reply' : 'replies'}`)
    .replace(/^关注作者\s*(\d+)/g, '$1 followed authors')
    .replace(/^订阅方向\s*(\d+)/g, '$1 field subscriptions')
    .replace(/^关注主题\s*(\d+)/g, '$1 followed threads')
    .replace(/^(\d+)\s*个受控方向，进去看同方向的人、最近作品和互评覆盖。/g, '$1 controlled fields. Open one to see people, recent work and peer-review coverage.')
    .replace(/^刚刚$/g, 'Just now')
    .replace(/^(\d+)\s*分钟前$/g, '$1 min ago')
    .replace(/^(\d+)\s*小时前$/g, '$1 hr ago')
    .replace(/^(\d+)\s*天前$/g, '$1 days ago')
    .replace(/(\d+)\s*条评论/g, '$1 comments')
    .replace(/(\d+)\s*条未读/g, '$1 unread')
    .replace(/(\d+)\s*个话题/g, '$1 topics')
    .replace(/(\d+)\s*个合集/g, '$1 collections')
    .replace(/(\d+)\s*个标签/g, '$1 tags')
    // Field page aggregates
    .replace(/^「(.+)」暂时没有公开成员$/g, (_m, name: string) => `No public members in “${translateText(name, 'en')}” yet`)
    .replace(/^没有找到「(.+)」$/g, (_m, name: string) => `Nothing found for “${translateText(name, 'en')}”`)
    .replace(/^这个条件下暂时没有(.+)。$/g, (_m, kind: string) => `No ${translateText(kind, 'en')} under this filter yet.`)
    .replace(/^(\d+)\s*位同领域成员$/g, (_m, n: string) => `${n} ${n === '1' ? 'person' : 'people'} in this field`)
    .replace(/^(\d+)\s*篇公开作品$/g, (_m, n: string) => `${n} ${n === '1' ? 'public work' : 'public works'}`)
    .replace(/^(\d+)\s*位互评成员覆盖$/g, (_m, n: string) => `${n} ${n === '1' ? 'peer reviewer covers' : 'peer reviewers cover'} this field`)
    .replace(/^订阅\s*(\d+)\s*人$/g, (_m, n: string) => `${n} ${n === '1' ? 'subscriber' : 'subscribers'}`)
    .replace(/^有\s*(\d+)\s*位互评成员自选了这个方向。$/g, '$1 peer reviewers chose this field.')
    .replace(/^…\s*篇\s*→?$/g, '… works →')
    .replace(/^(\d+)\s*篇\s*→?$/g, '$1 works →')
    // Resend countdown
    .replace(/(\d+)\s*s\s*后重发/g, 'Resend in $1s')
    // Reading controls
    .replace(/^回复 @(.+)$/g, 'Reply to @$1')
    .replace(/^正文\s*(\d+)\s*字\s*·\s*保存后立即对外可见$/g, 'Body: $1 characters · visible as soon as you save')
    .replace(/^讨论\s*·\s*(\d+)$/g, 'Discuss · $1')
    // Margins (the quoted words after the colon are the author's own; left as written)
    .replace(/^页边有\s*(\d+)\s*条讨论：([\s\S]*)$/g, (_m, n: string, q: string) =>
      `${n} margin ${n === '1' ? 'thread' : 'threads'} on: ${q}`)
    .replace(/^在正文中标出：([\s\S]*)$/g, 'Show in the text: $1')
    .replace(/^页边讨论\s*(\d+)\s*条$/g, (_m, n: string) => `${n} margin ${n === '1' ? 'thread' : 'threads'}`)
    .replace(/^(\d+)\s*条讨论贴在正文右侧的页边上$/g, (_m, n: string) =>
      `${n} ${n === '1' ? 'thread sits' : 'threads sit'} in the margin to the right of the text`)
    .replace(/^最后回应\s+(.+)$/g, 'Last reply $1')
    .replace(/^楼层互动（(\d+)）$/g, 'Replies ($1)')
    .replace(/^楼层互动\((\d+)\)$/g, 'Replies ($1)')
    // Paging
    .replace(/第\s*(\d+)\s*页\s*\/\s*共\s*(\d+)\s*页/g, 'Page $1 of $2')
    .replace(/第\s*(\d+)\s*页/g, 'Page $1')
    .replace(/共\s*(\d+)\s*页/g, '$1 pages')
    // Peer review rounds / anonymous labels
    .replace(/^第\s*(\d+)\s*轮$/g, 'Round $1')
    .replace(/^匿名审稿人\s*(\d+)$/g, 'Anonymous reviewer $1')
    // Status captions
    .replace(/(\d+)\s*项待补/g, '$1 to fix')
    .replace(/(\d+)\s*项未完成/g, '$1 unfinished')
    .replace(/(\d+)\s*个阻断项待处理/g, '$1 blockers')
    .replace(/^已选\s*(\d+)\/(\d+)。?$/g, '$1/$2 selected')
    .replace(/^用这\s*(\d+)\s*个方向$/g, 'Use these $1 areas')
    .replace(/·\s*完成/g, '· completed')
    .replace(/·\s*截止/g, '· due')
    .replace(/·\s*阅读/g, '· read')
}

/**
 * Translate one rendered string. Exact dictionary first; then dates, counts
 * and relative-time patterns. Missing strings stay in Chinese rather than
 * being fed through a phrase blender — half-translated sentences read worse
 * than an honest original.
 */
const translatedCache = new Map<string, string>()
const TRANSLATION_CACHE_LIMIT = 4096

export function translateText(input: string, lang: Lang = getLang()): string {
  if (lang !== 'en') return input
  const cached = translatedCache.get(input)
  if (cached !== undefined) return cached
  // A title may itself contain a date, a number or an interface word.
  // Keep the payload intact, including its original whitespace.
  let result: string
  if (input.startsWith('列表操作：')) result = 'List actions: ' + input.slice('列表操作：'.length)
  else if (input.startsWith('从阅读记录移除：')) {
    result = 'Remove from reading history: ' + input.slice('从阅读记录移除：'.length)
  } else if (input.startsWith('已从阅读记录移除「') && input.endsWith('」')) {
    result = `Removed “${input.slice('已从阅读记录移除「'.length, -1)}” from reading history`
  } else if (input.startsWith('删除通知：')) result = 'Delete notification: ' + input.slice('删除通知：'.length)
  else if (input.startsWith('删除消息：')) result = 'Delete notification: ' + input.slice('删除消息：'.length)
  else {
    const leading = input.match(/^\s*/)?.[0] ?? ''
    const trailing = input.match(/\s*$/)?.[0] ?? ''
    const normalized = input.replace(/\s+/g, ' ').trim()
    if (!normalized) return input
    const hasCjk = /[\u4e00-\u9fff]/.test(normalized)
    if (!hasCjk) {
      // Only the branded Latin prefix is normalized; every dictionary entry and
      // count pattern is Chinese. Skipping the ~100 regexes for Latin copy keeps
      // the English DOM observer cheap on long lists and editors.
      result = /^Rubbish\b/.test(normalized) ? normalized : input
    } else {
      const exact = ZH_EN[normalized]
      if (exact) result = leading + exact + trailing
      else {
        const patterned = replacePatterns(normalized)
        result = patterned !== normalized ? leading + patterned + trailing : input
      }
    }
  }
  if (translatedCache.size >= TRANSLATION_CACHE_LIMIT) translatedCache.clear()
  translatedCache.set(input, result)
  return result
}

export function hasChinese(value: string): boolean {
  return /[\u4e00-\u9fff]/.test(value)
}

export { EVENT as LANG_EVENT, KEY as LANG_STORAGE_KEY }
