import { Link, Outlet, useLocation } from '@tanstack/react-router'
import {
  FileText,
  Gauge,
  ShieldCheck,
  Users,
  Wallet,
} from 'lucide-react'
import { useAuth } from '@/hooks/use-auth'
import { useTabSlide } from '@/hooks/use-tab-slide'
import { Masthead, NestedPage } from '@/components/layout/masthead'

/** 后台统一壳：总览 + 四个业务域共用一条页签；旧刊期口径不再暴露为后台入口。 */
const DOMAINS = [
  { key: 'overview', label: '总览', to: '/admin', icon: Gauge, paths: ['/admin'] },
  {
    key: 'people',
    label: '成员管理',
    to: '/admin/people',
    icon: Users,
    paths: ['/admin/people'],
  },
  {
    key: 'content',
    label: '内容',
    to: '/admin/content',
    icon: FileText,
    paths: ['/admin/content'],
  },
  { key: 'economy', label: '经验', to: '/admin/economy', icon: Wallet, paths: ['/admin/economy'] },
  {
    key: 'system',
    label: '系统',
    to: '/admin/system',
    icon: ShieldCheck,
    paths: ['/admin/system'],
  },
] as const

function isActive(pathname: string, path: string) {
  return pathname === path || (path !== '/admin' && pathname.startsWith(`${path}/`))
}

export function AdminShell() {
  const pathname = useLocation({ select: (state) => state.pathname })
  const row = useTabSlide<HTMLElement>('admin')
  const { user, isAdmin } = useAuth()
  const roles = user?.roles ?? []
  const isChief =
    isAdmin ||
    roles.some((role) => ['chief_editor', 'deputy_editor', 'editor_in_chief'].includes(role))
  const canEconomy =
    isChief || roles.includes('shop_manager')
  // 普通编辑只改“访问设置”；主编/副主编拿完整业务后台（总览、成员、内容、经验、系统），
  // 平台密钥、提权、删号仍留在 is_admin 手里。
  const canAccessSettings =
    isAdmin ||
    roles.some((role) =>
      ['editor', 'chief_editor', 'deputy_editor', 'editor_in_chief', 'section_editor', 'board_editor'].includes(role),
    )
  const visibleDomains = isChief
    ? DOMAINS
    : DOMAINS.filter(
        (domain) =>
          (domain.key === 'economy' && canEconomy) ||
          (domain.key === 'system' && canAccessSettings),
      )
  const activeDomain = visibleDomains.find((domain) => domain.paths.some((path) => isActive(pathname, path)))

  return (
    <div className="w-full" data-admin-shell>
      <Masthead title="管理后台" note="成员、内容、经验、系统，各管一摊。能在这里处理，不用来回跳页。" placeRow={false}>
          <nav ref={row} aria-label="后台业务域" className="page-tabs">
            {visibleDomains.map((domain) => {
              const Icon = domain.icon
              const active = domain.key === activeDomain?.key
              return (
                <Link
                  key={domain.key}
                  to={domain.to}
                  data-active={active ? 'true' : 'false'}
                >
                  <Icon className="hidden h-4 w-4 sm:block" />
                  {domain.key === 'system' && !isChief ? '访问设置' : domain.label}
                </Link>
              )
            })}
          </nav>
      </Masthead>
      <NestedPage><Outlet /></NestedPage>
    </div>
  )
}
