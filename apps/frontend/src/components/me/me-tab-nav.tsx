import { useTabSlide } from '@/hooks/use-tab-slide'
import type { MeTabKey } from './types'

export interface MeTabItem {
  key: MeTabKey
  label: string
  badge?: number | null
}

export function MeTabNav({
  tabs,
  active,
  onChange,
}: {
  tabs: MeTabItem[]
  active: MeTabKey
  onChange: (tab: MeTabKey) => void
}) {
  const row = useTabSlide<HTMLElement>('me')
  return (
    <nav
      aria-label="我的功能"
      ref={row}
      className="page-tabs"
    >
      {tabs.map((tab) => {
        const selected = tab.key === active
        return (
          <button
            key={tab.key}
            type="button"
            aria-current={selected ? 'page' : undefined}
            data-active={selected ? 'true' : 'false'}
            onClick={() => onChange(tab.key)}
          >
            {tab.label}
            {tab.badge ? (
              <span className="rounded-full bg-destructive px-1.5 py-0.5 font-mono text-[12px] leading-none text-destructive-foreground">
                {tab.badge > 99 ? '99+' : tab.badge}
              </span>
            ) : null}
          </button>
        )
      })}
    </nav>
  )
}
