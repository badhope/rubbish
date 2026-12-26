import { useEffect, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from '@tanstack/react-router'
import {
  Bell,
  LayoutDashboard,
  Search,
  Award,
  FileText,
  Users,
} from 'lucide-react'
import { toast } from 'sonner'
import { SearchOverlay } from '@/components/layout/search-overlay'
import { SiteFooter } from '@/components/layout/site-footer'
import { useHomeOpening } from '@/hooks/use-home-opening'
import { usePublicReadAccess } from '@/hooks/use-public-access'
import { useLogout } from '@/hooks/api/use-auth'
import { useUnreadCount } from '@/hooks/api/use-modules'
import { cn } from '@/lib/utils'
import { mediaThumb } from '@/lib/media'
import { MastheadFrame } from '@/components/layout/masthead'
import { ImmersiveBackdrop } from '@/components/layout/ImmersiveBackdrop'
import { usePlaceRow } from '@/components/layout/place-row'
import { SiteMark } from '@/components/layout/site-mark'
import { placeLabel, placeOf, visiblePlaces } from '@/lib/places'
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

export function AppShell() {
  const [cmdOpen, setCmdOpen] = useState(false)
  const { isAuthenticated, isAdmin, user, logout, canRead } =
    usePublicReadAccess()
  const { data: unread } = useUnreadCount({ enabled: isAuthenticated })
  const displayName = user?.display_name || user?.username || ''
  const navigate = useNavigate()
  const location = useLocation()
  const placeRow = usePlaceRow()
  const logoutMut = useLogout()
  const lang = useLang()
  const opening = useHomeOpening()

  const viewer = { isAuthenticated, isAdmin, roles: user?.roles ?? [] }
  const herePlace = placeOf(location.pathname)
  const inWorkArea = herePlace?.key === 'studio' || herePlace?.key === 'admin'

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
            search={{ redirect: location.href }}
            preload={false}
            reloadDocument
          >
            {text('登录', lang)}
          </Link>
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link to="/register" search={{ redirect: location.href }} preload={false} reloadDocument>
            {text('注册', lang)}
          </Link>
        </Button>
      </div>
    )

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
    <div
      className="app-ground min-h-screen bg-background"
      data-route={location.pathname.startsWith('/toolbox/academic') ? 'academic' : location.pathname.split('/').filter(Boolean)[0] || 'home'}
      data-reading={/^\/catalog\/[^/]+/.test(location.pathname) ? 'true' : undefined}
    >
      <ImmersiveBackdrop />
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
                  <Link
                    key={place.key}
                    to={place.to}
                    activeOptions={{ exact: true }}
                    preload="intent"
                    data-active={herePlace?.key === place.key ? 'true' : 'false'}
                    aria-current={
                      location.pathname === place.to ||
                      location.pathname === `${place.to}/`
                        ? 'page'
                        : undefined
                    }
                  >
                    {placeLabel(place, lang)}
                  </Link>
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
                    'hidden h-9 w-9 shrink-0 lg:inline-flex',
                    inWorkArea &&
                      'bg-sidebar-accent text-sidebar-accent-foreground',
                  )}
                >
                  <Link
                    to="/studio"
                    aria-label="工作台"
                    title="工作台"
                    data-active={inWorkArea ? 'true' : 'false'}
                    aria-current={inWorkArea ? 'page' : undefined}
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

      <main id="main-content" tabIndex={-1} className="outline-none">
        <MastheadFrame placeRow={placeRow} className={account ? undefined : 'site-page'}>
          {page}
        </MastheadFrame>
      </main>
      {!account && !opening && <SiteFooter />}
      {isAuthenticated && <CookieBanner />}
      {!account && <SearchOverlay open={cmdOpen} onOpenChange={setCmdOpen} />}
      <PageViewTracker />
    </div>
  )
}
