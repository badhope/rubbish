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
  ShieldCheck,
} from 'lucide-react'
import { useAuth } from '@/hooks/use-auth'
import { getAuthState } from '@/lib/auth'
import { EDITOR_ROLES } from '@/lib/editor-roles'
import { cn } from '@/lib/utils'
import { PageHeader } from '@/components/common/page-header'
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
    { to: '/studio/editorial', label: '编辑队列', icon: ShieldCheck, show: canEdit },
    { to: '/studio/moderation', label: '社区治理', icon: Gavel, show: canEdit },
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
    '/studio/editorial': '初审、分派互评、催审和推荐决定，按状态筛选全部投稿。',
    '/studio/moderation': '先处理等待最久的核验和举报；每个动作都要写理由。',
  }
  const TITLES: Record<string, string> = { '/studio': '工作台概览' }

  return (
    <div>
      <PageHeader
        title={TITLES[here.to] ?? here.label}
        description={NOTES[here.to]}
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
