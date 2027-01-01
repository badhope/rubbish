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
  Newspaper,
  BookOpenText,
  PenLine,
  ShieldCheck,
} from 'lucide-react'
import { useAuth } from '@/hooks/use-auth'
import { getAuthState } from '@/lib/auth'
import { useLang } from '@/lib/i18n'
import { EDITOR_ROLES } from '@/lib/editor-roles'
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
  const en = useLang() === 'en'
  const pathname = useLocation({ select: (state) => state.pathname })
  const { isAdmin, user } = useAuth()
  const roles = user?.roles ?? []
  const canEdit = isAdmin || roles.some((role) => EDITOR_ROLES.includes(role))

  const tabs = [
    { to: '/studio', label: '概览', en: 'Studio overview', compact: en ? 'Studio' : '概览', icon: LayoutDashboard, show: true, exact: true },
    { to: '/studio/works', label: '我的创作', en: 'My work', compact: en ? 'Work' : '创作', icon: FileText, show: true },
    { to: '/studio/review', label: '互评与审阅', en: 'Review', compact: en ? 'Review' : '互评', icon: ClipboardCheck, show: true },
    { to: '/studio/editorial', label: '编辑工作台', en: 'Editorial desk', compact: en ? 'Edit' : '编辑', icon: ShieldCheck, show: canEdit },
    { to: '/studio/news', label: '首页新闻', en: 'Homepage news', compact: en ? 'News' : '新闻', icon: Newspaper, show: isAdmin },
    { to: '/studio/perspectives', label: '未来展望', en: 'Future Outlook', compact: en ? 'Outlook' : '展望', icon: BookOpenText, show: isAdmin },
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
    '/studio/news': en ? 'Only site administrators can manage news. Published stories appear on the homepage in the order below.' : '仅网站管理员可管理新闻。发布、排序或撤下后，首页会按新顺序展示。',
    '/studio/perspectives': en ? 'Only site administrators can edit Future Outlook: draft, preview, publish, withdraw and restore daily issues or essays.' : '仅网站管理员可编辑未来展望：每日科研五条与普通文章的草稿、自动保存、预览、发布、撤回与版本恢复。',
  }
  const TITLES: Record<string, string> = { '/studio': '工作台概览' }

  return (
    <div>
      <PageHeader
        title={here.to === '/studio/news' && en ? here.en : TITLES[here.to] ?? here.label}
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
          <nav aria-label={en ? 'Studio' : '创作工作区'} className={isAdmin ? 'page-tabs studio-admin-tabs' : 'page-tabs'}>
            {tabs.map((tab) => {
              const Icon = tab.icon
              const active = tab.exact
                ? pathname === '/studio' || pathname === '/studio/'
                : pathname === tab.to || pathname.startsWith(`${tab.to}/`)
              return (
                <Link key={tab.to} to={tab.to} activeOptions={{ exact: tab.exact }} data-active={active ? 'true' : 'false'}
                  aria-label={isAdmin ? (en ? tab.en : tab.label) : undefined}
                  data-i18n-skip={isAdmin ? '' : undefined}>
                  <Icon className="hidden h-4 w-4 sm:block" />
                  {isAdmin ? (
                    <>
                      <span className="hidden sm:inline">{en ? tab.en : tab.label}</span>
                      <span className="sm:hidden">{tab.compact}</span>
                    </>
                  ) : tab.label}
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
