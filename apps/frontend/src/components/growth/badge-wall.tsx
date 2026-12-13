import { MedalButton } from './medal'
import { Lock } from 'lucide-react'
import type { BadgeItem } from '@/lib/types'
import {
  BADGE_CATEGORY_LINE,
  BADGE_CATEGORY_ORDER,
  BADGE_TIERS,
  badgeCategory,
  badgeCategoryLine,
  badgeDescription,
  badgeName,
} from '@/lib/growth'
import { cn } from '@/lib/utils'

function progressFor(badge: BadgeItem) {
  if (badge.threshold <= 0) return 0
  return Math.max(0, Math.min(1, badge.current / badge.threshold))
}

function Medal({ badge, lang }: { badge: BadgeItem; lang: 'zh' | 'en' }) {
  const tier = BADGE_TIERS[badge.tier] ?? BADGE_TIERS.bronze
  const unlocked = badge.unlocked
  return (
    <div
      className={cn(
        'growth-medal group relative flex min-h-[10.5rem] flex-col items-center justify-between border p-3 text-center transition-colors',
        tier.className,
        unlocked ? 'bg-card' : 'bg-muted/15',
      )}
      title={badge.description}
    >
      {unlocked ? <MedalButton medal={badge} size="wall" /> : <div className="medal-disc is-locked" aria-hidden>
        <span className="medal-disc-inner">
          <Lock className="h-4 w-4" />
        </span>
      </div>}
      <div className="min-w-0">
        <p className={cn('mt-2 text-sm leading-tight text-muted-foreground', unlocked && 'hidden')}>
          {badgeName(badge.key, badge.name, lang)}
        </p>
        <p className="mt-1 text-[10px] text-muted-foreground">
          {tier[lang]} · {badgeCategory(badge.category, lang)}
        </p>
      </div>
      {unlocked ? (
        <p className="mt-2 line-clamp-2 text-[11px] leading-4 text-muted-foreground">
          {badgeDescription(badge.key, badge.description, lang)}
        </p>
      ) : (
        <div className="mt-2 w-full">
          <div className="h-1 overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-primary/45" style={{ width: `${Math.round(progressFor(badge) * 100)}%` }} />
          </div>
          <p className="mt-1 font-mono text-[10px] text-muted-foreground">
            {Math.min(badge.current, badge.threshold)} / {badge.threshold}
          </p>
        </div>
      )}
    </div>
  )
}

export function BadgeWall({
  badges,
  lang = 'zh',
  compact = false,
}: {
  badges: BadgeItem[]
  lang?: 'zh' | 'en'
  compact?: boolean
}) {
  const unlocked = badges.filter((badge) => badge.unlocked)
  const grouped = BADGE_CATEGORY_ORDER.map((category) => ({
    category,
    line: BADGE_CATEGORY_LINE[category],
    items: badges.filter((badge) => badge.category === category),
  })).filter((group) => group.items.length > 0)

  if (compact) {
    return (
      <div className="flex flex-wrap gap-2">
        {unlocked.slice(0, 8).map((badge) => (
          <span
            key={badge.key}
            className={cn(
              'inline-flex items-center gap-1.5 border px-2 py-1 text-[11px]',
              (BADGE_TIERS[badge.tier] ?? BADGE_TIERS.bronze).className,
            )}
            title={badge.description}
          >
            <span className="h-2 w-2 rounded-full bg-current opacity-60" />
            {badgeName(badge.key, badge.name, lang)}
          </span>
        ))}
        {unlocked.length === 0 ? (
          <span className="text-xs text-muted-foreground">
            {lang === 'en' ? 'No medals yet. Read one piece to begin.' : '还没有勋章。先读完一篇，第一枚会自己出现。'}
          </span>
        ) : null}
      </div>
    )
  }

  return (
    <div className="space-y-8">
      {grouped.map((group) => (
        <section key={group.category}>
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2 border-b pb-2">
            <div>
              <h3 className="text-lg tracking-tight">{badgeCategory(group.category, lang)}</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">{badgeCategoryLine(group.category, group.line, lang)}</p>
            </div>
            <span className="font-mono text-[10px] text-muted-foreground">
              {group.items.filter((badge) => badge.unlocked).length} / {group.items.length}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {group.items.map((badge) => (
              <Medal key={badge.key} badge={badge} lang={lang} />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
