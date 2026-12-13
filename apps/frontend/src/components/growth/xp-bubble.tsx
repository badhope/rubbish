import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Sparkles } from 'lucide-react'
import { useLang } from '@/lib/i18n'
import './xp-bubble.css'

export const setting = 'rubbish.growth.quiet'
let tabQuiet: boolean | undefined
export function feedbackEnabled() {
  if (tabQuiet !== undefined) return !tabQuiet
  try { return localStorage.getItem(setting) !== '1' } catch { return true }
}

export function setQuietMode(quiet: boolean) {
  try {
    localStorage.setItem(setting, quiet ? '1' : '0')
    tabQuiet = undefined
  } catch {
    tabQuiet = quiet // Keep the choice for this tab when storage is blocked.
  }
  window.dispatchEvent(new Event(setting))
}

const copy = {
  read:      ['阅读奖励', '谢谢你读到这里', 'Reading reward', 'Thanks for reading'],
  comment:   ['回应已发布', '谢谢你分享新的视角', 'Comment posted', 'Thanks for sharing your view'],
  reply:     ['回复已发布', '谢谢你参与讨论', 'Reply posted', 'Thanks for joining in'],
  checkin:   ['签到成功', '今天也很高兴见到你', 'Checked in', 'Good to see you today'],
  topic:     ['主题帖已公开', '谢谢你发起讨论', 'Topic published', 'Thanks for starting a discussion'],
  submission:['投稿成功', '已提交，等待内容整理处理', 'Work submitted', 'Your work is awaiting review'],
  review:    ['互评已提交', '感谢你认真审阅', 'Review submitted', 'Thanks for reviewing'],
}
type Action = keyof typeof copy
type Options = { anchor?: HTMLElement | null; detail?: string }
type Show = (action: Action, xp?: number, options?: Options) => boolean
const lifetime = (award: Options) => award.detail ? 5200 : 4000
type Award = Options & { action: Action; xp: number; owner?: number; origin?: DOMRect }

const Reward = createContext<Show>(() => false)
export function useXpBubble() {
  return useContext(Reward)
}

/** Keep one live region across page transitions, including redirects after submission. */
export function XpBubbleProvider({ children, accountId }: { children: ReactNode; accountId?: number }) {
  const [award, setAward] = useState<Award | null>(null)
  const show = useCallback<Show>((action, xp, options) => {
    if (!xp || !Number.isSafeInteger(xp) || xp <= 0 || !feedbackEnabled()) return false
    const origin = options?.anchor?.getBoundingClientRect()
    setAward(previous => ({
      action, owner: accountId, ...options, origin,
      xp: xp + (previous && previous.owner === accountId ? previous.xp : 0),
    }))
    return true
  }, [accountId])

  useEffect(() => {
    if (!award) return
    if (accountId !== award.owner || !feedbackEnabled()) {
      setAward(null)
      return
    }
    const dismiss = () => setAward(null)
    const quiet = () => { if (!feedbackEnabled()) dismiss() }
    const timer = window.setTimeout(dismiss, lifetime(award))
    window.addEventListener(setting, quiet)
    window.addEventListener('storage', quiet)
    window.addEventListener('pagehide', dismiss)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener(setting, quiet)
      window.removeEventListener('storage', quiet)
      window.removeEventListener('pagehide', dismiss)
    }
  }, [award, accountId])

  return <Reward.Provider value={show}>
    {children}
    <div role="status" aria-atomic="true" className="xp-live">
      {award && accountId === award.owner && <XpBubble award={award} />}
    </div>
  </Reward.Provider>
}

function XpBubble({ award }: { award: Award }) {
  const en = useLang() === 'en'
  const ref = useRef<HTMLDivElement>(null)
  const [title, note, titleEn, noteEn] = copy[award.action]
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const viewport = window.visualViewport
    // A submit button may disappear as soon as its request succeeds.
    const place = (initial = false) => {
      const rect = award.anchor?.isConnected
        ? award.anchor.getBoundingClientRect() : initial ? award.origin : undefined
      const top = viewport?.offsetTop ?? 0
      const left = viewport?.offsetLeft ?? 0
      const width = Math.min(viewport?.width ?? window.innerWidth, el.parentElement?.clientWidth || window.innerWidth)
      el.style.setProperty('--xp-width', Math.max(0, width - 24) + 'px')
      const height = viewport?.height ?? window.innerHeight
      const { offsetHeight: h, offsetWidth: w } = el
      const bottom = top + height
      const gap = 20
      const clampX = (x: number) => Math.max(left + 12, Math.min(x, left + width - w - 12))
      let x = clampX(left + (width - w) / 2)
      let y = top + Math.max(12, Math.min(94, height - h - 12))
      let side = 'center'
      if (rect && rect.width && rect.height && rect.top >= top && rect.bottom <= bottom
        && rect.left < left + width && rect.right > left) {
        const mid = rect.left + rect.width / 2
        if (rect.top - h - gap >= top + 12) {
          y = rect.top - h - gap
          side = 'above'
        } else if (rect.bottom + gap + h < bottom - 12) {
          y = rect.bottom + gap
          side = 'below'
        }
        if (side !== 'center') {
          x = clampX(mid - w / 2)
          el.style.setProperty('--xp-tip', Math.max(24, Math.min(w - 24, mid - x)) + 'px')
        }
      }
      el.dataset.side = side
      el.style.left = Math.round(x) + 'px'
      el.style.top = Math.round(y) + 'px'
    }
    place(true)
    el.removeAttribute('data-leaving')
    const fade = window.setTimeout(() => el.setAttribute('data-leaving', ''), lifetime(award) - 200)
    const reposition = () => place()
    // Publishing a comment can shrink the input after the receipt arrives.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(reposition)
    if (award.anchor?.isConnected) {
      observer?.observe(award.anchor.closest('form') ?? award.anchor)
      observer?.observe(document.body)
    }
    window.addEventListener('resize', reposition)
    window.addEventListener('scroll', reposition, true)
    viewport?.addEventListener('resize', reposition)
    viewport?.addEventListener('scroll', reposition)
    return () => {
      observer?.disconnect()
      window.clearTimeout(fade)
      window.removeEventListener('resize', reposition)
      window.removeEventListener('scroll', reposition, true)
      viewport?.removeEventListener('resize', reposition)
      viewport?.removeEventListener('scroll', reposition)
    }
  }, [award, en])
  return <div className="xp-bubble" ref={ref} data-i18n-skip="">
    <span className="xp-emblem" aria-hidden="true"><Sparkles size={21} strokeWidth={1.8} /></span>
    <span className="xp-earned"><strong>+{award.xp}</strong> {en ? 'XP' : '经验'}</span>
    <span className="xp-caption">
      <strong>{en ? titleEn : title}</strong>
      <span>{award.detail ?? (en ? noteEn : note)}</span>
    </span>
  </div>
}
