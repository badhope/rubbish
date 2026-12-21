import {
  BookOpen,
  CircleHelp,
  FileText,
  MessageSquare,
  PenLine,
  type LucideIcon,
} from 'lucide-react'
import { CountUp } from '@/components/motion/count-up'
import { Reveal } from '@/components/motion/reveal'
import {
  CONTRIBUTION_ITEMS,
  type ContributionCounts,
} from '@/lib/contributions'
import { useLang } from '@/lib/i18n'
import { cn } from '@/lib/utils'

const ICONS: Record<keyof ContributionCounts, LucideIcon> = {
  asked: CircleHelp,
  wanted: MessageSquare,
  claimed: PenLine,
  supplemented: FileText,
  written: BookOpen,
}

// English copy for the five figures. Rendered directly (not through the runtime
// dictionary) so the short column labels stay short: the row is five columns wide on a 320 px phone.
const EN: Record<keyof ContributionCounts, { label: string; hint: string }> = {
  asked: { label: 'Asked', hint: 'Questions asked' },
  wanted: { label: 'Me too', hint: 'Questions marked “me too”' },
  claimed: { label: 'Claimed', hint: 'Questions claimed to write' },
  supplemented: { label: 'Added', hint: 'Evidence added to questions' },
  written: { label: 'Wrote', hint: 'Published works' },
}

/**
 * 五项参与足迹：只显示数字，不做强弱评价。
 *
 * 读者和作者看到的是同一组口径；每一项都能回到具体动作，避免把
 * “贡献”做成一个无法解释的总分。
 */
export function ContributionRow({
  counts,
  className,
}: {
  counts?: ContributionCounts | null
  className?: string
}) {
  const en = useLang() === 'en'
  if (!counts) return null
  return (
    <section
      className={cn(
        'overflow-hidden rounded-lg border bg-card/60',
        className,
      )}
      aria-label={en ? 'Community participation' : '社区参与足迹'}
      data-testid="contribution-row"
    >
      <div className="flex items-baseline justify-between gap-3 border-b px-3 py-2">
        <h2 className="text-xs font-medium tracking-wide">{en ? 'Participation' : '参与足迹'}</h2>
        <span className="text-[10px] text-muted-foreground">{en ? 'Public content only' : '只统计公开内容'}</span>
      </div>
      {/* Strata · web: one row of five figures at every width (a phone had a 2 × 3 grid of mostly zeros). */}
      <div className="grid grid-cols-5">
        {CONTRIBUTION_ITEMS.map((item, index) => {
          const Icon = ICONS[item.key]
          return (
            <Reveal
              key={item.key}
              index={index}
              step={45}
              data-motion="contribution-cell"
              className={cn(
                'group min-w-0 border-r px-2 py-2.5 max-[359px]:px-1 transition-colors last:border-r-0 hover:bg-primary/[0.035] sm:px-3 sm:py-3',
              )}
            >
              {/* Below 400 px the icons give way so a label and a five-digit figure fit the column (round 11 · Me review). */}
              <span
                className="flex min-w-0 items-center gap-1.5 text-[10px] text-muted-foreground"
                title={en ? EN[item.key].hint : item.hint}
              >
                <Icon className="h-3.5 w-3.5 shrink-0 transition-colors group-hover:text-primary max-[399px]:hidden" />
                <span className="truncate">{en ? EN[item.key].label : item.label}</span>
              </span>
              <span className="mt-1.5 block text-lg leading-none tracking-tight tabular-nums max-[359px]:text-base sm:text-xl">
                <CountUp value={counts[item.key]} />
              </span>
            </Reveal>
          )
        })}
      </div>
    </section>
  )
}
