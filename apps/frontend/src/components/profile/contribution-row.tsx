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
import { cn } from '@/lib/utils'

const ICONS: Record<keyof ContributionCounts, LucideIcon> = {
  asked: CircleHelp,
  wanted: MessageSquare,
  claimed: PenLine,
  supplemented: FileText,
  written: BookOpen,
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
  if (!counts) return null
  return (
    <section
      className={cn(
        'overflow-hidden rounded-lg border bg-card/60',
        className,
      )}
      aria-label="社区参与足迹"
      data-testid="contribution-row"
    >
      <div className="flex items-baseline justify-between gap-3 border-b px-3 py-2">
        <h2 className="text-xs font-medium tracking-wide">参与足迹</h2>
        <span className="text-[10px] text-muted-foreground">只统计公开内容</span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-5">
        {CONTRIBUTION_ITEMS.map((item, index) => {
          const Icon = ICONS[item.key]
          return (
            <Reveal
              key={item.key}
              index={index}
              step={45}
              data-motion="contribution-cell"
              className={cn(
                'group border-b border-r px-3 py-3 transition-colors last:border-r-0 last:border-b-0 hover:bg-primary/[0.035]',
                'sm:border-b-0',
              )}
            >
              <span
                className="flex items-center gap-1.5 text-[10px] text-muted-foreground"
                title={item.hint}
              >
                <Icon className="h-3.5 w-3.5 transition-colors group-hover:text-primary" />
                {item.label}
              </span>
              <span className="mt-1.5 block text-xl leading-none tracking-tight tabular-nums">
                <CountUp value={counts[item.key]} />
              </span>
            </Reveal>
          )
        })}
      </div>
    </section>
  )
}
