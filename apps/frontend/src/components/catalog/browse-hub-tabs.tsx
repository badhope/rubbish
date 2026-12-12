import { Link, useLocation } from '@tanstack/react-router'
import { text, useLang } from '@/lib/i18n'

const TABS = [
  { to: '/catalog', label: '作品' },
  { to: '/issues', label: '合集' },
  { to: '/explore', label: '发现' },
  { to: '/tags', label: '标签' },
] as const

/**
 * 作品、合集、发现、标签是同一批内容的四种读法。
 * 工具库是独立的站外清单，已经在顶栏占位，不再在这里重复一次。
 */
export function BrowseHubTabs() {
  const pathname = useLocation().pathname
  const lang = useLang()
  return (
    <nav className="hub-tabs" aria-label="作品浏览层级">
      {TABS.map((tab) => {
        const active =
          pathname === tab.to ||
          pathname.startsWith(`${tab.to}/`) ||
          (tab.to === '/issues' && pathname.startsWith('/collections/'))
        return (
          <Link
            key={tab.to}
            to={tab.to}
            aria-current={active ? 'page' : undefined}
          >
            {text(tab.label, lang)}
          </Link>
        )
      })}
    </nav>
  )
}
