import { Fragment, useEffect, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from '@tanstack/react-router'
import {
  Bell,
  ChevronLeft,
  LayoutDashboard,
  Search,
  Award,
  FileText,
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
import { usePlaceRow } from '@/components/layout/place-row'
import { SiteMark } from '@/components/layout/site-mark'
import { PLACES, pageLabel, placeLabel, placeOf, visiblePages, visiblePlaces, type PlacePage } from '@/lib/places'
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
import {   text, useLang } from '@/lib/i18n'
import { primaryRoleLabel } from '@/lib/role-labels'

// 公开页与工作台的分界：站务、互评指派、内容台、待整理列表保留业务左栏；
// 其余页面用顶部导航，公开页不再出现全局左栏。
const WORK_ROUTE_PREFIXES = [
  '/admin',
  '/editor',
  '/studio/moderation',
  '/studio/editorial',
  '/studio',
]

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
  const placeRow = usePlaceRow()
  const currentSearch = location.search as Record<string, unknown>
  const logoutMut = useLogout()
  const lang = useLang()
  const opening = useHomeOpening()

  const viewer = { isAuthenticated, isAdmin, roles: user?.roles ?? [] }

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
          >
            <Avatar className="h-7 w-7 shrink-0" aria-hidden="true">
              <AvatarImage src={mediaThumb(user.avatar_url, 96)} alt="" />
              <AvatarFallback>
                {displayName.slice(0, 2).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <span className="hidden max-w-[8rem] truncate text-sm xl:inline">
              {displayName}
            </span>
            {/* The visible name leads the accessible name, then what the button opens. */}
            <span className="sr-only">
              <span className="xl:hidden">{displayName} </span>
              {text('账号菜单', lang)}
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
            preload={false}
            reloadDocument
          >
            {text('登录', lang)}
          </Link>
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link to="/register" preload={false} reloadDocument>
            {text('注册', lang)}
          </Link>
        </Button>
      </div>
    )

  // The work rail: one list per job. Editors without final say see 访问设置 where chiefs see 系统.
  const studioPlace = PLACES.find((place) => place.key === 'studio')!
  const adminPlace = PLACES.find((place) => place.key === 'admin')!
  const railPages = [...visiblePages(studioPlace, viewer), ...visiblePages(adminPlace, viewer)]
  const railSections = (
    [
      { key: 'write', label: lang === 'en' ? 'Writing' : '写作' },
      { key: 'review', label: lang === 'en' ? 'Review' : '审阅' },
      { key: 'desk', label: lang === 'en' ? 'Editorial desk' : '编辑部' },
      { key: 'house', label: lang === 'en' ? 'Site admin' : '站务' },
    ] as const
  )
    .map((section) => ({ ...section, pages: railPages.filter((page) => page.group === section.key) }))
    .filter((section) => section.pages.length > 0)
  const railActive = (page: PlacePage) => {
    const path = location.pathname
    if (page.to === '/studio' || page.to === '/admin') return path === page.to || path === `${page.to}/`
    return path === page.to || path.startsWith(`${page.to}/`) || (page.also ?? []).some((prefix) => path.startsWith(prefix))
  }
  const renderRailLink = (page: PlacePage) => {
    const label = pageLabel(page, viewer, lang)
    const active = railActive(page)
    return (
      <Link
        key={page.to}
        to={page.to}
        activeOptions={{ exact: true }}
        data-active={active ? 'true' : 'false'}
        aria-current={active ? 'page' : undefined}
        aria-label={collapsed ? label : undefined}
        title={collapsed ? label : undefined}
        className={cn(
          'nav-item mb-0.5 flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors',
          active
            ? 'bg-sidebar-accent text-sidebar-accent-foreground'
            : 'text-sidebar-foreground/75 hover:bg-sidebar-accent/50 hover:text-sidebar-accent-foreground',
        )}
      >
        <span className="rail-tick" aria-hidden="true" />
        {collapsed ? <span className="rail-initial" aria-hidden="true">{label.slice(0, 1)}</span> : <span className="flex-1 truncate">{label}</span>}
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
  const herePlace = placeOf(location.pathname)
  // The header lists the public strata in depth order. Q&A lives inside 社区 (owner decision, round 6).
  const headerPlaces = visiblePlaces(viewer).filter((place) => place.primary)
  const page = (
    <ModuleErrorBoundary name="页面" resetKeys={[location.pathname]}>
      <PageTransition>
        <Outlet />
      </PageTransition>
    </ModuleErrorBoundary>
  )

  return (
    <div className="app-ground min-h-screen bg-background">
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
                {headerPlaces.map((place) => (
                  <Fragment key={place.key}>
                    <Link
                      to={place.to}
                      activeOptions={{ exact: true }}
                      preload="intent"
                      data-active={herePlace?.key === place.key ? 'true' : 'false'}
                      aria-current={location.pathname === place.to ? 'page' : undefined}
                    >
                      {placeLabel(place, lang)}
                    </Link>
                    {place.key === 'tools' && (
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
            <nav className="flex-1 overflow-y-auto px-2 py-3" aria-label={lang === 'en' ? 'Workspace' : '工作区'}>
              {railSections.map((section, index) => (
                <div key={section.key} className={cn(index > 0 && 'mt-3')} data-rail-group={section.key}>
                  {!collapsed && (
                    <p className="nav-group-label mb-1 px-3 py-1.5 text-[11px] font-medium text-sidebar-foreground/75">
                      {section.label}
                    </p>
                  )}
                  {section.pages.map(renderRailLink)}
                  {collapsed && index < railSections.length - 1 && (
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
            <MastheadFrame placeRow={placeRow} className="work-page">{page}</MastheadFrame>
          </main>
        </div>
      ) : (
        <main id="main-content" tabIndex={-1} className="outline-none">
          <MastheadFrame placeRow={placeRow} className={account ? undefined : 'site-page'}>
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
