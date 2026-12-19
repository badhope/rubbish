import { Fragment, useEffect, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from '@tanstack/react-router'
import {
  Accessibility,
  Activity,
  Bell,
  BookOpen,
  Building2,
  ChevronLeft,
  Compass,
  Gavel,
  Home,
  HelpCircle,
  LayoutDashboard,
  LibraryBig,
  Search,
  ShieldCheck,
  User,
  Award,
  FileText,
  Flame,
  MessagesSquare,
  Wrench,
  Users,
} from 'lucide-react'
import { toast } from 'sonner'
import { OnboardingTour } from '@/components/common/onboarding-tour'
import { SearchOverlay } from '@/components/layout/search-overlay'
import { SiteFooter } from '@/components/layout/site-footer'
import { useHomeOpening } from '@/hooks/use-home-opening'
import { usePublicReadAccess } from '@/hooks/use-public-access'
import { useLogout } from '@/hooks/api/use-auth'
import { useUnreadCount } from '@/hooks/api/use-modules'
import { cn } from '@/lib/utils'
import { mediaThumb } from '@/lib/media'
import { MastheadFrame } from '@/components/layout/masthead'
import { InkCurrents } from '@/components/layers/ink-currents'
import { SiteMark } from '@/components/layout/site-mark'
import { filterNav, resolveActiveNavPath, type NavItem } from '@/lib/nav'
import { CHIEF_EDITOR_ROLES } from '@/lib/editor-roles'
import { ModuleErrorBoundary } from '@/components/common/error-boundary'
import { PageTransition } from '@/components/common/page-transition'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { AppearanceMenu } from '@/components/appearance-menu'
import { PublicAboutMenu } from '@/components/layout/public-about-menu'
import { WriteMenu } from '@/components/layout/write-menu'
import { LanguageButton } from '@/components/language-button'
import { CookieBanner } from '@/components/common/cookie-banner'
import { PageViewTracker } from '@/components/common/page-view-tracker'
import { groupLabel, navLabel, text, useLang } from '@/lib/i18n'
import { primaryRoleLabel } from '@/lib/role-labels'

const NAV: NavItem[] = [
  // 工作台是登录后的一级入口，与公开浏览入口共用顶栏。
  // 合集、发现、标签与书单都收进“作品”页内的浏览层级，不再各占一个入口。
  { to: '/', label: '首页', icon: Home, group: '一级入口' },
  // 社区为主之后，问答是一级入口；讨论与作品是两翼。
  { to: '/qa', label: '问答', icon: HelpCircle, group: '一级入口' },
  { to: '/forum', label: '讨论', icon: MessagesSquare, group: '一级入口' },
  { to: '/catalog', label: '作品', icon: BookOpen, group: '一级入口' },
  // 书库收的是站方编排的整本在线书，和用户的单篇作品分开。
  { to: '/books', label: '书库', icon: LibraryBig, group: '一级入口' },
  // 工具库是站点自己维护的推荐清单，和读者在板块里的讨论分开。
  { to: '/toolbox', label: '工具库', icon: Wrench, group: '一级入口' },
  // 热榜是第二个浏览入口：不按时间、按"这阵子有动静"排，给新帖一个被看见的机会。
  { to: '/hot', label: '热榜', icon: Flame, group: '一级入口' },
  // 「关注」以前只藏在发现页的 tab 里，登录后几乎没人能找到。
  // 论坛的回路是「我关注的人发了什么」→ 这里给一个能一眼看到的入口。
  {
    to: '/explore',
    search: { tab: 'following' },
    label: '关注',
    icon: Users,
    auth: true,
    group: '一级入口',
  },
  { to: '/messages', label: '消息', icon: Bell, auth: true, group: '一级入口' },
  { to: '/me', label: '我的', icon: User, group: '一级入口' },

  // 创作、稿件、审阅、编辑与治理全部收进 /studio，按角色在工作区内显示页签。
  {
    to: '/studio',
    label: '创作工作台',
    icon: LayoutDashboard,
    auth: true,
    group: '工作区',
  },
  { to: '/guide', label: '指南', icon: Compass, group: '关于本站' },
  { to: '/about', label: '关于此处', icon: Building2, group: '关于本站' },
  { to: '/status', label: '站点状态', icon: Activity, group: '关于本站' },
  {
    to: '/accessibility',
    label: '可访问性',
    icon: Accessibility,
    group: '关于本站',
  },
  { to: '/privacy', label: '隐私政策', icon: ShieldCheck, group: '关于本站' },
  {
    to: '/admin',
    label: '站务管理',
    icon: Gavel,
    auth: true,
    roles: [...CHIEF_EDITOR_ROLES],
    group: '站点管理',
  },
]

// 公开页与工作台的分界：站务、互评指派、内容台、待整理列表保留业务左栏；
// 其余页面用顶部导航，公开页不再出现全局左栏。
const WORK_ROUTE_PREFIXES = [
  '/admin',
  '/editor',
  '/studio/moderation',
  '/studio/editorial',
  '/studio',
]

// 顶栏只保留每天都会用的稳定入口。关注、消息、工作台分别由账号菜单、
// 通知铃和工作台图标承接，不再随着登录态把顶栏从 6 项撑到 9 项。
const TOP_NAV_PATHS = new Set([
  '/',
  '/qa',
  '/forum',
  '/catalog',
  '/books',
  '/toolbox',
  '/me',
])

// 账号入口页：有同一条站点栏，但不放会把人带走的工具。
const ACCOUNT_ROUTES = [
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/restore-account',
  '/auth/oidc/callback',
]

function isWorkRoute(
  pathname: string,
  search?: Record<string, unknown>,
): boolean {
  void search
  return WORK_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  )
}

function matchesNavSearch(
  expected: Record<string, string> | undefined,
  current: Record<string, unknown> | undefined,
): boolean {
  if (!expected) return true
  return Object.entries(expected).every(
    ([key, value]) => String(current?.[key] ?? '') === value,
  )
}

function resolvePrimaryNavPath(pathname: string): string | undefined {
  if (pathname === '/') return '/'
  // 合集、发现、标签、书单与合集详情都归到“作品”这个一级入口下；
  // 页内再用 BrowseHubTabs / 合集切换分层，不再让每个视图各占一个顶栏入口。
  if (
    pathname === '/issues' ||
    pathname.startsWith('/collections/') ||
    pathname === '/explore' ||
    pathname === '/tags' ||
    pathname.startsWith('/library/') ||
    pathname.startsWith('/series/') ||
    pathname === '/catalog' ||
    pathname.startsWith('/catalog/')
  ) {
    return '/catalog'
  }
  if (pathname === '/books' || pathname.startsWith('/books/')) return '/books'
  if (pathname === '/qa' || pathname.startsWith('/qa/')) return '/qa'
  if (pathname === '/forum' || pathname.startsWith('/forum/')) return '/forum'
  if (pathname === '/toolbox') return '/toolbox'
  if (pathname === '/messages') return '/messages'
  if (pathname === '/studio') return '/studio'
  if (pathname.startsWith('/studio')) return '/studio'
  if (
    pathname === '/me' ||
    pathname === '/claim' ||
    pathname.startsWith('/claim/')
  ) {
    return '/me'
  }
  return undefined
}

export function AppShell() {
  // collapsed 仅用于桌面端（≥md）侧边栏宽窄切换
  // 侧栏默认宽度按设备档位给：≥1320 展开；中小屏先收成图标栏，把正文
  // 宽度让出来。用户手动切换后记住选择。
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false
    try {
      const saved = window.localStorage.getItem('rubbish_rail_collapsed')
      if (saved === '1') return true
      if (saved === '0') return false
    } catch {
      // 隐私模式读不到偏好时按默认宽度处理。
    }
    return window.innerWidth < 1320
  })
  const [cmdOpen, setCmdOpen] = useState(false)
  const { isAuthenticated, isAdmin, user, logout, canRead } =
    usePublicReadAccess()
  const { data: unread } = useUnreadCount({ enabled: isAuthenticated })
  const displayName = user?.display_name || user?.username || ''
  const navigate = useNavigate()
  const location = useLocation()
  const currentSearch = location.search as Record<string, unknown>
  const logoutMut = useLogout()
  const lang = useLang()
  const opening = useHomeOpening()

  const visibleNav = filterNav(NAV, {
    isAuthenticated,
    isAdmin,
    roles: user?.roles ?? [],
  })

  const activePath = resolveActiveNavPath(location.pathname, visibleNav)

  // ⌘K / Ctrl+K 全局搜索：任何页面都能唤起，回车跳目录。
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setCmdOpen((v) => !v)
      }
      if (e.key === 'Escape') setCmdOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const onLogout = async () => {
    try {
      await logoutMut.mutateAsync()
      toast.success('已退出登录')
      void navigate({ to: '/login' })
    } catch {
      // 即使 backend logout 失败也清本地状态
      logout()
      void navigate({ to: '/login' })
    }
  }

  const notificationBell = isAuthenticated ? (
    <Button
      asChild
      variant="ghost"
      size="icon"
      className="relative h-9 w-9 shrink-0"
      aria-label={unread?.unread ? `通知，${unread.unread} 条未读` : '通知'}
    >
      <Link to="/messages">
        <Bell className="h-[18px] w-[18px]" />
        {unread?.unread ? (
          <span className="pointer-events-none absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 font-mono text-[9px] font-semibold leading-none text-primary-foreground">
            {unread.unread > 99 ? '99+' : unread.unread}
          </span>
        ) : null}
      </Link>
    </Button>
  ) : null

  const userMenu =
    isAuthenticated && user ? (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="gap-2"
            aria-label={text('账号菜单', lang)}
          >
            <Avatar className="h-7 w-7 shrink-0">
              <AvatarImage src={mediaThumb(user.avatar_url, 96)} alt="" />
              <AvatarFallback>
                {displayName.slice(0, 2).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <span className="hidden max-w-[8rem] truncate text-sm xl:inline">
              {displayName}
            </span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel className="max-w-56 truncate">
            {displayName}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link to="/studio">
              <LayoutDashboard className="h-4 w-4" />
              工作台
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link to="/studio/works">
              <FileText className="h-4 w-4" />
              我的创作
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link to="/explore" search={{ tab: 'following' }}>
              <Users className="h-4 w-4" />
              关注动态
            </Link>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link to="/me">
              <Award className="h-4 w-4" />
              我的
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link to="/messages">
              <Bell className="h-4 w-4" />
              消息
              {unread?.unread ? (
                <span className="ml-auto flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 font-mono text-[10px] text-primary-foreground">
                  {unread.unread > 99 ? '99+' : unread.unread}
                </span>
              ) : null}
            </Link>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={onLogout} className="text-destructive">
            {text('退出登录', lang)}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    ) : (
      <div className="flex items-center gap-1.5">
        {/* An open page can outlive a deployment. Load the current document for account entry. */}
        <Button asChild variant="ghost" size="sm">
          <Link
            to="/login"
            search={location.pathname === '/' ? { redirect: '/' } : undefined}
            reloadDocument
          >
            {text('登录', lang)}
          </Link>
        </Button>
        <Button asChild size="sm">
          <Link to="/register" reloadDocument>
            {text('注册', lang)}
          </Link>
        </Button>
      </div>
    )

  // 工作侧栏只认业务分组：全站入口和“关于本站”留在顶栏/更多菜单，
  // 不再让同一个页面在一列里出现两次。
  const navGroups = visibleNav.reduce<
    Array<{ name: string; items: NavItem[] }>
  >((acc, item) => {
    const name = item.group ?? ''
    const last = acc[acc.length - 1]
    if (last && last.name === name) last.items.push(item)
    else acc.push({ name, items: [item] })
    return acc
  }, [])
  const railGroups = navGroups.filter(
    (group) => group.name !== '一级入口' && group.name !== '关于本站',
  )

  const renderNavLink = (item: NavItem) => {
    const Icon = item.icon
    const active =
      item.to === activePath && matchesNavSearch(item.search, currentSearch)
    return (
      <Link
        key={item.to}
        to={item.to}
        data-active={active ? 'true' : 'false'}
        aria-label={collapsed ? navLabel(item.to, item.label, lang) : undefined}
        title={collapsed ? navLabel(item.to, item.label, lang) : undefined}
        className={cn(
          'nav-item mb-1 flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors',
          active
            ? 'bg-sidebar-accent text-sidebar-accent-foreground'
            : 'text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-accent-foreground',
        )}
      >
        <Icon className="h-4 w-4 shrink-0" />
        {!collapsed && (
          <span className="flex-1">{navLabel(item.to, item.label, lang)}</span>
        )}
      </Link>
    )
  }

  // 首页在读取权限还没确定、或登录墙挡住访客时，由页面自己铺满整屏。
  // 注意：提前返回必须放在全部 hooks 之后（rules of hooks）。
  if (location.pathname === '/' && !canRead) {
    return (
      <div className="min-h-screen bg-background">
        <ModuleErrorBoundary name="页面" resetKeys={[location.pathname]}>
          <Outlet />
        </ModuleErrorBoundary>
        <PageViewTracker />
      </div>
    )
  }

  const account = ACCOUNT_ROUTES.includes(location.pathname)
  const work = !account && isWorkRoute(location.pathname, currentSearch)
  const primaryNav = visibleNav.filter((item) => TOP_NAV_PATHS.has(item.to))
  // 带 search 的一级入口（如「关注」= /explore?tab=following）要先命中 search，
  // 否则 /explore 会被 resolvePrimaryNavPath 归到「作品」，两个一起高亮。
  const matchedSearchNav = primaryNav.find(
    (item) =>
      item.search &&
      (location.pathname === item.to ||
        location.pathname.startsWith(`${item.to}/`)) &&
      matchesNavSearch(item.search, currentSearch),
  )
  const primaryActive =
    matchedSearchNav?.to ?? resolvePrimaryNavPath(location.pathname)
  const navKey = (item: NavItem) =>
    item.search
      ? `${item.to}?${new URLSearchParams(item.search).toString()}`
      : item.to

  const page = (
    <ModuleErrorBoundary name="页面" resetKeys={[location.pathname]}>
      <PageTransition>
        <Outlet />
      </PageTransition>
    </ModuleErrorBoundary>
  )

  return (
    <div className="app-ground min-h-screen bg-background">
      <div className="app-ground-art" aria-hidden="true">
        <InkCurrents />
      </div>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:shadow"
      >
        {text('跳到主要内容', lang)}
      </a>
      {!opening && (
        <header className="site-bar board">
          <div className="site-bar-in">
            <Link
              to="/"
              className="site-brand"
              aria-label={lang === 'en' ? 'Rubbish home' : 'Rubbish 首页'}
            >
              <SiteMark />
              <span className="wordmark">Rubbish</span>
            </Link>

            {canRead && (
              <nav className="site-nav" aria-label="主导航">
                {primaryNav.map((item) => (
                  <Fragment key={navKey(item)}>
                    <Link
                      to={item.to}
                      search={item.search as never}
                      preload="viewport"
                      data-active={primaryActive === item.to ? 'true' : 'false'}
                    >
                      {navLabel(navKey(item), item.label, lang)}
                    </Link>
                    {item.to === '/toolbox' && (
                      <Link
                        to="/practice"
                        data-active={
                          location.pathname === '/practice' ||
                          location.pathname.startsWith('/practice/')
                            ? 'true'
                            : 'false'
                        }
                      >
                        {lang === 'en' ? 'Practice' : '刷题'}
                      </Link>
                    )}
                  </Fragment>
                ))}
              </nav>
            )}

            <div className="site-tools">
              {canRead && !account && (
                <button
                  type="button"
                  onClick={() => setCmdOpen(true)}
                  aria-label={lang === 'en' ? 'Search' : '检索'}
                  className="site-search"
                >
                  <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span
                    className="hidden min-[1100px]:inline"
                    aria-hidden="true"
                  >
                    {lang === 'en' ? 'Search' : '检索'}
                  </span>
                </button>
              )}
              <LanguageButton />
              <AppearanceMenu />
              {!account && <PublicAboutMenu />}
              {canRead &&
                !account &&
                (isAuthenticated ? (
                  <WriteMenu />
                ) : (
                  <Link to="/write" className="site-submit">
                    {lang === 'en' ? 'Submit' : '投稿'}
                  </Link>
                ))}
              {isAuthenticated && !account && (
                <Button
                  asChild
                  variant="ghost"
                  size="icon"
                  className={cn(
                    'hidden h-9 w-9 shrink-0 md:inline-flex',
                    location.pathname === '/studio' &&
                      'bg-sidebar-accent text-sidebar-accent-foreground',
                  )}
                >
                  <Link
                    to="/studio"
                    aria-label="工作台"
                    title="工作台"
                    data-active={
                      location.pathname === '/studio' ? 'true' : 'false'
                    }
                  >
                    <LayoutDashboard className="h-[18px] w-[18px]" />
                  </Link>
                </Button>
              )}
              {!account && notificationBell}
              {!account && userMenu}
            </div>
          </div>
        </header>
      )}

      {work ? (
        <div className="work-frame">
          <aside
            className={cn('work-rail', collapsed && 'work-rail-closed')}
            aria-label={text('工作台', lang)}
          >
            <nav className="flex-1 overflow-y-auto px-2 py-3">
              {railGroups.map((group, index) => (
                <div key={group.name} className={cn(index > 0 && 'mt-2')}>
                  {!collapsed && (
                    <p className="nav-group-label mb-1 px-3 py-1.5 text-[11px] font-medium text-sidebar-foreground/75">
                      {groupLabel(group.name, lang)}
                    </p>
                  )}
                  {group.items.map(renderNavLink)}
                  {collapsed && index < railGroups.length - 1 && (
                    <div
                      className="my-2 border-t border-sidebar-foreground/15"
                      aria-hidden
                    />
                  )}
                </div>
              ))}
            </nav>
            {/* 身份卡：始终在左栏底部，回答“我是谁、能做什么” */}
            {!collapsed && (
              <div className="mx-3 mb-2 rounded-lg border border-sidebar-foreground/15 bg-sidebar-accent/30 p-3">
                {isAuthenticated && user ? (
                  <div className="flex items-center gap-2.5">
                    <Avatar className="h-8 w-8 shrink-0">
                      <AvatarImage
                        src={mediaThumb(user.avatar_url, 96)}
                        alt=""
                      />
                      <AvatarFallback>
                        {displayName.slice(0, 2).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium">
                        {displayName}
                      </p>
                      <p className="truncate text-[10px] text-sidebar-foreground/75">
                        {primaryRoleLabel(user.roles ?? [], isAdmin)}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className="text-[11px] leading-relaxed text-sidebar-foreground/70">
                      登录后可说话、回复、收藏与关注。
                    </p>
                    <Button asChild size="sm" className="h-8 w-full text-xs">
                      <Link to="/login">登录 / 注册</Link>
                    </Button>
                  </div>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={() =>
                setCollapsed((v) => {
                  try {
                    window.localStorage.setItem(
                      'rubbish_rail_collapsed',
                      v ? '0' : '1',
                    )
                  } catch {
                    // 隐私模式下无法写入，忽略即可。
                  }
                  return !v
                })
              }
              className="hidden h-11 items-center justify-center border-t text-sidebar-foreground/60 hover:text-sidebar-foreground md:flex"
              aria-label={text(collapsed ? '展开侧边栏' : '收起侧边栏', lang)}
            >
              <ChevronLeft
                className={cn(
                  'h-4 w-4 transition-transform',
                  collapsed && 'rotate-180',
                )}
              />
            </button>
          </aside>
          <main
            id="main-content"
            tabIndex={-1}
            className="min-w-0 flex-1 outline-none"
          >
            <MastheadFrame className="work-page">{page}</MastheadFrame>
          </main>
        </div>
      ) : (
        <main id="main-content" tabIndex={-1} className="outline-none">
          <MastheadFrame className={account ? undefined : 'site-page'}>
            {page}
          </MastheadFrame>
        </main>
      )}
      {!work && !account && !opening && <SiteFooter />}
      {isAuthenticated && !account && <OnboardingTour />}
      {isAuthenticated && <CookieBanner />}
      {!account && <SearchOverlay open={cmdOpen} onOpenChange={setCmdOpen} />}
      <PageViewTracker />
    </div>
  )
}
