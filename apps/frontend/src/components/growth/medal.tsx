import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { BookOpen, Bookmark, CalendarDays, CircleUserRound, Compass, Feather, Library, MessageCircle, ScanEye, Star, type LucideIcon } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { api } from '@/lib/api'
import { BADGE_TIERS, badgeName, badgeDescription, badgeCategory } from '@/lib/growth'
import { useLang } from '@/lib/i18n'
import type { DisplayMedal } from '@/lib/types'
import './medals.css'

const symbols: Record<string, LucideIcon> = {
  阅读: BookOpen, 讨论: MessageCircle, 作品: Feather, 习惯: CalendarDays, 探索: Compass,
  互评: ScanEye, 关注: CircleUserRound, 收藏: Bookmark, 内容整理: Library,
}

export function MedalSeal({ medal }: { medal: DisplayMedal }) {
  const Symbol = symbols[medal.category] ?? Star
  const tier = BADGE_TIERS[medal.tier] ?? BADGE_TIERS.bronze
  return <span aria-hidden className={'medal-seal ' + tier.className}>
    <Symbol size="51%" strokeWidth={1.65} />
  </span>
}

export function MedalButton({ medal, primary = false, size = 'small' }: {
  medal?: DisplayMedal | null
  primary?: boolean
  size?: 'small' | 'featured' | 'wall'
}) {
  const lang = useLang()
  const en = lang === 'en'
  const [open, setOpen] = useState(false)
  const rates = useQuery({
    queryKey: ['growth', 'medal-rates'],
    queryFn: async () => (await api.get<Record<string, number>>('/gamification/medal-rates', { inlineTransientErrors: true })).data,
    staleTime: 600_000, retry: false, enabled: open,
  })
  if (!medal) return null
  const tier = BADGE_TIERS[medal.tier] ?? BADGE_TIERS.bronze
  const name = badgeName(medal.key, medal.name, lang)
  const detail = badgeDescription(medal.key, medal.description, lang)
  const rate = rates.data?.[medal.key]
  const date = medal.unlocked_at && new Date(medal.unlocked_at).toLocaleDateString(en ? 'en' : 'zh-CN')
  const label = primary ? (en ? 'Main medal' : '主勋章') : (en ? 'Medal' : '勋章')
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild>
      <button type="button" className={'medal-control medal-' + size} title={[label, name, detail, date].filter(Boolean).join(' · ')}
        aria-label={label + ' · ' + name} onClick={e => e.stopPropagation()}>
        <MedalSeal medal={medal} />
        <span>{name}</span>
        {primary && <Star aria-hidden className="size-3 fill-current text-primary" />}
      </button>
    </DialogTrigger>
    <DialogContent className="max-w-sm text-center" onClick={e => e.stopPropagation()}>
      <DialogHeader className="items-center sm:text-center">
        <div className="medal-detail"><MedalSeal medal={medal} /></div>
        <span className="text-xs text-muted-foreground">{tier[lang]} · {badgeCategory(medal.category, lang)}</span>
        <DialogTitle>{name}</DialogTitle>
        <DialogDescription>{detail}</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-1 text-sm">
        {date && <span>{en ? 'Earned on ' : '获得于 '}{date}</span>}
        {typeof rate === 'number' && <span className="text-muted-foreground">
          {en ? 'Earned by ' + rate + '% of members' : '全站 ' + rate + '% 的成员获得'}
        </span>}
      </div>
    </DialogContent>
  </Dialog>
}

export function FeaturedMedals({ medals, keys, primary }: {
  medals: DisplayMedal[]
  keys?: string[]
  primary?: string | null
}) {
  const en = useLang() === 'en'
  const items = keys?.flatMap(key => medals.filter(m => m.key === key)) ?? medals
  if (!items.length) return null
  return <span className="medal-shelf" aria-label={en ? 'Featured medals' : '精选勋章'}>
    {items.slice(0, 5).map(m => <MedalButton key={m.key} medal={m} primary={m.key === primary} size="featured" />)}
  </span>
}
