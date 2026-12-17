import {
  createFileRoute,
  Link,
  Outlet,
  redirect,
  useLocation,
} from '@tanstack/react-router'
import {
  ClipboardCheck,
  FileText,
  Gavel,
  LayoutDashboard,
  PenLine,
  ShieldCheck,
} from 'lucide-react'
import { useAuth } from '@/hooks/use-auth'
import { getAuthState } from '@/lib/auth'
import { EDITOR_ROLES } from '@/lib/editor-roles'
import { cn } from '@/lib/utils'
import { PageHeader } from '@/components/common/page-header'
import { NestedPage } from '@/components/layout/masthead'
import { Button } from '@/components/ui/button'

export const Route = createFileRoute('/studio')({
  beforeLoad: ({ location }) => {
    if (!getAuthState().isAuthenticated) {
      throw redirect({
        to: '/login',
        search: { redirect: location.pathname + location.searchStr },
      })
    }
  },
  component: StudioLayout,
})

function StudioLayout() {
  const pathname = useLocation({ select: (state) => state.pathname })
  const { isAdmin, user } = useAuth()
  const roles = user?.roles ?? []
  const canEdit = isAdmin || roles.some((role) => EDITOR_ROLES.includes(role))

  const tabs = [
    { to: '/studio', label: '概览', icon: LayoutDashboard, show: true, exact: true },
    { to: '/studio/works', label: '我的创作', icon: FileText, show: true },
    { to: '/studio/review', label: '互评与审阅', icon: ClipboardCheck, show: true },
    { to: '/studio/editorial', label: '编辑队列', icon: ShieldCheck, show: canEdit },
    { to: '/studio/moderation', label: '社区治理', icon: Gavel, show: canEdit },
  ].filter((tab) => tab.show)

  return (
    <div>
      <PageHeader
        title="创作工作台"
        description="写东西、看稿件、处理互评、编辑审阅和社区治理都在同一个工作区里，按你现在拥有的角色显示对应队列。"
        actions={
          <Button size="sm" asChild>
            <Link to="/write">
              <PenLine className="h-3.5 w-3.5" />
              写点什么
            </Link>
          </Button>
        }
        tabs={
          <nav
            aria-label="创作工作区"
            className="-mb-px flex gap-1 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {tabs.map((tab) => {
              const Icon = tab.icon
              const active = tab.exact
                ? pathname === '/studio' || pathname === '/studio/'
                : pathname === tab.to || pathname.startsWith(`${tab.to}/`)
              return (
                <Link
                  key={tab.to}
                  to={tab.to}
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1.5 rounded-t-lg border-b-2 px-3 py-2 text-xs font-medium transition-colors sm:text-sm',
                    active
                      ? 'border-primary text-foreground'
                      : 'border-transparent text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </Link>
              )
            })}
          </nav>
        }
      />
      <NestedPage>
        <Outlet />
      </NestedPage>
    </div>
  )
}
