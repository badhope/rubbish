import { Check } from 'lucide-react'
import { useTheme } from '@/components/theme-provider'
import { useLang } from '@/lib/i18n'
import { cn } from '@/lib/utils'

/** 配色色板选择（设置面板 / 阅读抽屉共用；顶栏菜单用下拉项同源数据）。 */
export function PalettePicker({ className }: { className?: string }) {
  const { palette, setPalette, palettes } = useTheme()
  const en = useLang() === 'en'
  return (
    <div className={cn('grid grid-cols-2 gap-2', className)} role="group" aria-label={en ? 'Colour palette' : '配色方案'}>
      {palettes.map((item) => {
        const active = palette === item.key
        return (
          <button
            key={item.key}
            type="button"
            aria-pressed={active}
            onClick={() => setPalette(item.key)}
            className={cn(
              'flex min-h-11 items-center gap-2 rounded-md border px-2.5 py-2 text-left transition-colors',
              active ? 'border-primary bg-primary/5 text-foreground' : 'border-border text-muted-foreground hover:border-primary/40 hover:text-foreground',
            )}
          >
            <span
              className="h-5 w-5 shrink-0 rounded-full border border-black/10 shadow-inner"
              style={{ background: item.swatch }}
              aria-hidden="true"
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium">{en ? item.en : item.label}</span>
              <span className="block truncate text-[11px] text-muted-foreground">{en ? item.enHint : item.hint}</span>
            </span>
            {active && <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />}
          </button>
        )
      })}
    </div>
  )
}
