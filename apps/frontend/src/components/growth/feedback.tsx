import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Sparkles, X } from 'lucide-react'
import { useLang } from '@/lib/i18n'
import { badgeName, LEVEL_COPY, LEVEL_FRAMES, titleText } from '@/lib/growth'
import type { GamificationProfile } from '@/lib/types'

const setting = 'rubbish.growth.quiet'
let tabQuiet: boolean | undefined
export function feedbackEnabled() {
  if (tabQuiet !== undefined) return !tabQuiet
  try { return localStorage.getItem(setting) !== '1' } catch { return true }
}

function setQuietMode(quiet: boolean) {
  try {
    localStorage.setItem(setting, quiet ? '1' : '0')
    tabQuiet = undefined
  } catch {
    tabQuiet = quiet // Keep the choice for this tab when storage is blocked.
  }
  window.dispatchEvent(new Event(setting))
}

const thanks = {
  comment: ['谢谢你分享自己的看法。', '谢谢你为这篇作品补充新的视角。'],
  reply: ['谢谢你接着聊下去。', '感谢你认真回应。'],
  read: ['谢谢你来读这篇作品。', '感谢你的阅读。'],
  checkin: ['今天也很高兴见到你。', '感谢你常来。'],
  topic: ['谢谢你发起这场讨论。', '感谢你带来新话题。'],
  submission: ['谢谢你把作品交给我们。', '感谢你分享自己的创作。'],
  review: ['感谢你认真审阅。', '谢谢你为作者留下建议。'],
}
type Action = keyof typeof thanks
const english: Record<Action, string> = {
  comment: 'Thanks for sharing your perspective.', reply: 'Thanks for responding.',
  read: 'Thanks for reading.', checkin: 'Thanks for coming back.', topic: 'Thanks for starting a discussion.',
  submission: 'Thanks for sharing your work.', review: 'Thanks for taking the time to review.',
}

export function rewardText(action: Action, xp: number | undefined, en = false) {
  if (!feedbackEnabled()) return ''
  const amount = xp && Number.isSafeInteger(xp) && xp > 0 ? '+' + xp + (en ? ' XP · ' : ' 经验 · ') : ''
  const options = thanks[action]
  return amount + (en ? english[action] : options[Math.floor(Math.random() * options.length)])
}

export function useInlineReward() {
  const en = useLang() === 'en'
  const [notice, setNotice] = useState<{ text: string }>()
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(undefined), 3600)
    return () => window.clearTimeout(timer)
  }, [notice])
  const show = (action: Action, xp?: number, fallback = '') => {
    const text = rewardText(action, xp, en) || fallback
    if (text) setNotice({ text })
  }
  const line = <span role="status" aria-atomic="true" className="growth-note">{notice?.text}</span>
  return { show, line }
}

type Seen = { level: number; count: number; keys: string[] }
export function GrowthNotice({ profile }: { profile: GamificationProfile }) {
  const lang = useLang()
  const en = lang === 'en'
  const [message, setMessage] = useState('')
  const level = profile.level.activity?.level
  useEffect(() => {
    const dismissIfQuiet = () => { if (!feedbackEnabled()) setMessage('') }
    window.addEventListener(setting, dismissIfQuiet)
    window.addEventListener('storage', dismissIfQuiet)
    return () => {
      window.removeEventListener(setting, dismissIfQuiet)
      window.removeEventListener('storage', dismissIfQuiet)
    }
  }, [])
  useEffect(() => {
    if (!level) return
    const key = 'rubbish.growth.seen.' + profile.user_id
    try {
      const raw = localStorage.getItem(key)
      const old: Seen | null = raw && JSON.parse(raw)
      const earned = profile.badges.filter(m => m.unlocked)
      const current = { level, count: profile.unlocked_count, keys: earned.map(m => m.key) }
      if (old && (old.level > level || old.count > current.count)) return
      localStorage.setItem(key, JSON.stringify(current))
      if (!old || !feedbackEnabled()) return
      const messages: string[] = []
      if (level > old.level) {
        const title = titleText(LEVEL_COPY.find(row => row.level === level)?.key, lang)
        messages.push((en ? 'Welcome to ' : '恭喜成为') + title + ' · Lv.' + level)
        for (const f of LEVEL_FRAMES.filter(f => f.level > old.level && f.level <= level))
          messages.push(en ? f.en + ' unlocked' : '已解锁「' + f.zh + '」头像框')
      }
      if (current.count > old.count) {
        const added = earned.filter(m => !old.keys.includes(m.key))
        if (added.length === 1) messages.push((en ? 'New medal · ' : '解锁勋章 · ') + badgeName(added[0].key, added[0].name, lang))
        else if (added.length > 1) messages.push(en ? added.length + ' new medals' : '解锁 ' + added.length + ' 枚勋章')
      }
      if (messages.length) {
        const text = messages.join('　')
        queueMicrotask(() => { if (feedbackEnabled()) setMessage(text) })
      }
    } catch { /* Private browsing may not provide storage. Never replay on every visit. */ }
  }, [profile, level, lang, en])
  if (!message) return null
  return <div className="growth-moment" role="status">
    <Sparkles className="size-5 shrink-0" aria-hidden />
    <Link to="/levels" className="font-medium underline-offset-4 hover:underline">{message}</Link>
    <button className="ml-auto p-2" type="button" aria-label={en ? 'Dismiss' : '关闭庆祝'} onClick={() => setMessage('')}><X className="size-4"/></button>
  </div>
}

const labels: Record<string, [string, string]> = {
  register: ['加入社区','Joined'], 'onboarding.ack_rules': ['确认社区规范','Community rules'],
  'onboarding.author': ['确认写作规范','Author guidelines'], 'read.article': ['首次阅读作品','First visit to a work'],
  'checkin.daily': ['每日签到','Daily check-in'], 'checkin.weekly_bonus': ['连续签到奖励','Streak bonus'],
  'comment.create': ['发表回应','Comment'], 'forum.topic': ['发布主题','New topic'], 'forum.reply': ['回复讨论','Forum reply'],
  'forum.newbie_complete': ['完成新手任务','Welcome tasks'], 'library.create': ['创建书单','New list'],
  'submission.create': ['提交作品','Submission'], 'submission.accepted': ['作品通过','Work accepted'],
  'submission.rejected': ['作品未通过','Decision'], 'review.completed': ['完成互评','Review completed'],
  'editor.decision': ['处理稿件','Editorial decision'], 'admin.grant': ['站务发放','Staff award'],
  'claim.approve': ['认领通过','Claim accepted'], 'github.star': ['支持开源','Open-source support'],
}

export function GrowthLog({ profile }: { profile: GamificationProfile }) {
  const en = useLang() === 'en'
  const [quiet, setQuiet] = useState(() => !feedbackEnabled())
  useEffect(() => {
    const sync = () => setQuiet(!feedbackEnabled())
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  const [more, setMore] = useState(false)
  const rows = profile.recent_xp ?? []
  return <section className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-semibold">{en ? 'Recent XP' : '累计经验明细'}</h2>
      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        <input type="checkbox" checked={!quiet} onChange={e => {
          const value = !e.target.checked
          setQuietMode(value)
          setQuiet(value)
        }} />
        {en ? 'Growth feedback on this device' : '本机显示成长反馈'}
      </label>
    </div>
    <p className="text-xs text-muted-foreground">{en ? 'Redeeming items does not change your level.' : '累计经验决定等级。兑换只扣可用经验，不会掉级。'}</p>
    {profile.xp_sources && <details className="rounded-lg border p-3 text-sm">
      <summary className="cursor-pointer font-medium">{en ? 'How to earn XP' : '查看经验获取规则'}</summary>
      <p className="mt-2 text-xs leading-5 text-muted-foreground">
        {en ? 'Each work counts once. Signing in does not automatically check you in.' : '同一篇作品只计一次阅读经验。登录后可以手动签到。'}
        {profile.comment_xp_cap != null && (en ? ' Comment XP per day is capped at ' + profile.comment_xp_cap : '评论每天最多获得 ' + profile.comment_xp_cap + ' 经验。')}
      </p>
      <dl className="mt-2 grid gap-x-8 gap-y-1 sm:grid-cols-2">
        {Object.entries(profile.xp_sources).filter(([action]) => labels[action]).map(([action, amount]) =>
          <div key={action} className="flex justify-between gap-2 py-1"><dt>{labels[action][en ? 1 : 0]}</dt><dd className="font-mono">+{amount}</dd></div>)}
      </dl>
    </details>}
    {!rows.length && <p className="text-sm text-muted-foreground">{en ? 'No earnings yet.' : '暂时没有经验记录。'}</p>}
    <ul className="divide-y">
      {rows.slice(0, more ? 20 : 3).map((r, i) => <li key={i} className="flex flex-wrap items-center gap-2 py-2 text-sm">
        <time className="text-xs tabular-nums text-muted-foreground" dateTime={r.created_at}>{new Date(r.created_at).toLocaleString(en ? 'en' : 'zh-CN', { dateStyle: 'short', timeStyle: 'short' })}</time>
        {labels[r.action]?.[en ? 1 : 0] ?? (en ? 'Community activity' : '社区参与')}
        <span className="ml-auto font-mono text-primary">{r.points > 0 ? '+' : ''}{r.points}</span>
      </li>)}
    </ul>
    {rows.length > 3 && <button type="button" className="text-sm text-primary" aria-expanded={more} onClick={() => setMore(!more)}>
      {more ? en ? 'Collapse' : '收起' : en ? 'Show recent activity' : '查看最近 ' + rows.length + ' 条'}
    </button>}
  </section>
}
