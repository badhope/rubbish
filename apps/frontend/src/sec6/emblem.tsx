import { useLang } from '@/lib/i18n'
import { cn } from '@/lib/utils'

/**
 * The owner's emblem, unchanged: two cranes, the armillary sphere, the book and the ribbon, in its own gold. It is shown
 * whole and large, and only on the dark, where the gold can be read. Small places use SiteMark instead.
 */
export function Emblem({ className }: { className?: string }) {
  const en = useLang() === 'en'
  return (
    <img
      src="/brand/double-cranes.svg"
      alt={en ? 'The emblem: two cranes either side of an armillary sphere above an open book' : '徽标：双鹤分立两侧，中间是浑仪，下面是一本打开的书'}
      width={1536}
      height={1024}
      loading="lazy"
      decoding="async"
      className={cn('emblem', className)}
    />
  )
}
