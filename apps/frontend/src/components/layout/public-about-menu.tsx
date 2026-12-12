import { Link } from '@tanstack/react-router'
import {
  Accessibility,
  Activity,
  Building2,
  ChevronDown,
  Compass,
  LayoutGrid,
  MessageSquareText,
  MoreHorizontal,
  ShieldCheck,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { navLabel, text, useLang } from '@/lib/i18n'

const ABOUT_ITEMS = [
  // 功能一多，「找到某个页面」本身就成了问题。这一项把所有入口摊在一页上：
  // 一级导航只放每天要用的，其余都从这里进，不在首屏堆按钮。
  { to: '/more', label: '全部功能', icon: LayoutGrid },
  { to: '/guide', label: '指南', icon: Compass },
  { to: '/about', label: '关于此处', icon: Building2 },
  { to: '/status', label: '站点状态', icon: Activity },
  { to: '/accessibility', label: '可访问性', icon: Accessibility },
  { to: '/privacy', label: '隐私政策', icon: ShieldCheck },
  {
    to: '/forum',
    search: { view: 'feedback' },
    label: '反馈与建议',
    icon: MessageSquareText,
  },
] as const

/** 公开页通用的“关于”小菜单：隐私政策不登录也能找到。 */
export function PublicAboutMenu() {
  const lang = useLang()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label={text('更多', lang)}
          className="public-about-trigger inline-flex gap-1 px-2 text-xs text-muted-foreground"
        >
          <span className="hidden md:inline">{text('更多', lang)}</span>
          <MoreHorizontal className="h-4 w-4 md:hidden" />
          <ChevronDown className="hidden h-3 w-3 md:inline" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {ABOUT_ITEMS.map((item) => {
          const Icon = item.icon
          return (
            <DropdownMenuItem key={item.to} asChild>
              <Link
                to={item.to}
                search={'search' in item ? item.search : undefined}
                className="flex items-center gap-2"
              >
                <Icon className="h-4 w-4 text-muted-foreground" />
                <span>{navLabel(item.to, item.label, lang)}</span>
              </Link>
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
