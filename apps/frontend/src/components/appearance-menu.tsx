import { Check, Moon, Palette, Sun, MonitorSmartphone } from 'lucide-react'
import { useLang } from '@/lib/i18n'
import { useTheme, type Theme } from '@/components/theme-provider'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

const THEME_LABEL: Record<Theme, { zh: string; en: string }> = {
  light: { zh: '亮色', en: 'Light' },
  dark: { zh: '暗色', en: 'Dark' },
  system: { zh: '跟随系统', en: 'Follow the system' },
}

const THEME_ICON: Record<Theme, typeof Sun> = {
  light: Sun,
  dark: Moon,
  system: MonitorSmartphone,
}

/**
 * 外观菜单：一个入口同时管「配色方案」和「明暗」。
 * 拆成两个按钮会让顶栏在移动端更挤，也让用户以为两者互不相干。
 */
export function AppearanceMenu({ align = 'end' }: { align?: 'start' | 'end' }) {
  const { theme, setTheme, themes, resolvedTheme, palette, setPalette, palettes } = useTheme()
  const lang = useLang()
  const en = lang === 'en'
  const ariaLabel = en ? `Appearance: ${THEME_LABEL[resolvedTheme].en}` : `外观设置：${THEME_LABEL[resolvedTheme].zh}`

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={ariaLabel}
        >
          <Palette className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="z-[70] w-64" data-i18n-skip>
        <DropdownMenuLabel className="text-xs font-medium tracking-wide text-muted-foreground">
          {en ? 'Palette' : '配色'}
        </DropdownMenuLabel>
        {palettes.map((item) => (
          <DropdownMenuItem key={item.key} onSelect={() => setPalette(item.key)}>
            <span
              className="h-3.5 w-3.5 shrink-0 rounded-full border border-black/10 shadow-inner"
              style={{ background: item.swatch }}
              aria-hidden="true"
            />
            <span className="flex-1 text-sm">
              {en ? item.en : item.label}
              <span className="ml-1.5 text-[11px] text-muted-foreground">{en ? item.enHint : item.hint}</span>
            </span>
            {palette === item.key && <Check className="h-3.5 w-3.5 text-primary" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs font-medium tracking-wide text-muted-foreground">
          {en ? 'Light and dark' : '明暗'}
        </DropdownMenuLabel>
        {themes.map((item) => {
          const Icon = THEME_ICON[item]
          return (
            <DropdownMenuItem key={item} onSelect={() => setTheme(item)}>
              <Icon className="h-3.5 w-3.5 text-muted-foreground" />
              <span className="flex-1 text-sm">{THEME_LABEL[item][lang]}</span>
              {theme === item && <Check className="h-3.5 w-3.5 text-primary" />}
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
