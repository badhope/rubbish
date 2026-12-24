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
  LayoutDashboard,
  PenLine,
  ShieldCheck,
} from 'lucide-react'
import { useAuth } from '@/hooks/use-auth'
import { getAuthState } from '@/lib/auth'
import { EDITOR_ROLES } from '@/lib/editor-roles'
import { cn } from '@/lib/utils'
import { PageHeader } from '@/components/common/page-header'
import { Button } from '@/components/ui/button'
import { NestedPage } from '@/components/layout/masthead'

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
    { to: '/studio/editorial', label: '编辑工作台', icon: ShieldCheck, show: canEdit },
  ].filter((tab) => tab.show)

  // Round 11 review: every studio page opened with 创作工作台 and a 写点什么 button, so a reviewer or an
  // editor met a writing prompt first. The board now names the page you are on and says what you do
  // there; writing keeps its one entry in the header (创作) and on the overview.
  const here =
    tabs.find((tab) => (tab.exact ? pathname === '/studio' || pathname === '/studio/' : pathname === tab.to || pathname.startsWith(`${tab.to}/`))) ??
    tabs[0]
  const NOTES: Record<string, string> = {
    '/studio': '按你的角色排好的下一步：要回应的稿件、互评邀请和队列。',
    '/studio/works': '草稿、投稿状态和修改要求都在这里；改完从这里重新提交。',
    '/studio/review': '先回应邀请，再写意见；截止日期和利益冲突声明在每一条上。',
    '/studio/editorial': '稿件队列、合集编排、互评校准、社区治理与运营，都在这一排页签里。',
  }
  const TITLES: Record<string, string> = { '/studio': '工作台概览' }

  return (
    <div>
      <PageHeader
        title={TITLES[here.to] ?? here.label}
        description={NOTES[here.to]}
        actions={
          here.to === '/studio' ? (
            <Button size="sm" asChild>
              <Link to="/write">
                <PenLine className="mr-1 h-4 w-4" />
                写一篇
              </Link>
            </Button>
          ) : undefined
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
      <NestedPage quietTitle={TITLES[here.to] ?? here.label}>
        <Outlet />
      </NestedPage>
    </div>
  )
}
