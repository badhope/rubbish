import { useEffect, useRef, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from '@tanstack/react-router'
import { toast } from 'sonner'
import {
  Bell,
  ChevronRight,
  LayoutDashboard,
  LogOut,
  Menu,
  MessagesSquare,
  PenLine,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react'
import { useHomeOpening } from '@/hooks/use-home-opening'
import { usePublicReadAccess } from '@/hooks/use-public-access'
import { useLogout } from '@/hooks/api/use-auth'
import { text, useLang } from '@/lib/i18n'
import { useUnreadCount } from '@/hooks/api/use-modules'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { AppearanceMenu } from '@/components/appearance-menu'
import { LanguageButton } from '@/components/language-button'
import { MastheadFrame } from '@/components/layout/masthead'
import { usePlaceRow } from '@/components/layout/place-row'
import { SectionList } from '@/sec6/shell/section-list'
import { Brand, FeedbackLink, MobileInstitutions } from '@/sec6/shell/site-links'
import { ModuleErrorBoundary } from '@/components/common/error-boundary'
import { PageTransition } from '@/components/common/page-transition'
import { CookieBanner } from '@/components/common/cookie-banner'
import { SearchOverlay } from '@/components/layout/search-overlay'
import { PageViewTracker } from '@/components/common/page-view-tracker'
import { PLACES, pageKey, pageLabel, pageOf, placeHome, placeLabel, placeOf, visiblePages } from '@/lib/places'
import { SiteFooter } from './site-footer'

export function MobileAppShell() {
  const lang = useLang()
  const en = lang === 'en'
  const { isAuthenticated, canRead, isAdmin, user } = usePublicReadAccess()
  const navigate = useNavigate()
  const location = useLocation()
  const placeRow = usePlaceRow()
  const opening = useHomeOpening()
  const logoutMut = useLogout()
  const { data: unread } = useUnreadCount({ enabled: isAuthenticated })
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)

  const headerRef = useRef<HTMLElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  const drawerRef = useRef<HTMLElement>(null)

  // 认证页（登录/注册/找回密码/验证邮箱）不展示抽屉与搜索入口。
  const isAuthPage = [
    '/login',
    '/register',
    '/forgot-password',
    '/reset-password',
    '/verify-email',
    '/restore-account',
    '/auth/oidc/callback',
  ].some((p) => location.pathname.startsWith(p))

  // 资源详情页自带底部固定操作栏（z-40），要给正文留出避让空间。
  const hasOwnBottomBar = /^\/catalog\/\d+/.test(location.pathname)

  // 抽屉打开时：锁背景滚动、把焦点关进抽屉、Esc 关闭、关闭后回到触发按钮。
  // aria-modal 只告诉读屏“后面是背景”，键盘 Tab 仍会跑到 main 里的 Cookie 条
  // 和正文；所以这里用 inert 真正把 header/main 从交互树里摘掉。
  useEffect(() => {
    if (!drawerOpen) return
    const drawer = drawerRef.current
    const header = headerRef.current
    const main = mainRef.current
    if (!drawer) return

    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    const openHref = window.location.href
    const previousOverflow = document.body.style.overflow
    const focusables = () =>
      Array.from(
        drawer.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter(
        (el) =>
          el.getClientRects().length > 0 &&
          getComputedStyle(el).visibility !== 'hidden',
      )

    document.body.style.overflow = 'hidden'
    header?.setAttribute('inert', '')
    main?.setAttribute('inert', '')

    const focusFrame = requestAnimationFrame(() => {
      const target =
        drawer.querySelector<HTMLElement>('[data-drawer-initial-focus]') ??
        focusables()[0]
      target?.focus({ preventScroll: true })
    })

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setDrawerOpen(false)
        return
      }
      if (event.key !== 'Tab') return
      const items = focusables()
      if (items.length === 0) {
        event.preventDefault()
        return
      }
      const first = items[0]!
      const last = items[items.length - 1]!
      const active = document.activeElement
      if (!drawer.contains(active)) {
        event.preventDefault()
        ;(event.shiftKey ? last : first).focus()
        return
      }
      if (event.shiftKey && active === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && active === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)

    return () => {
      cancelAnimationFrame(focusFrame)
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previousOverflow
      header?.removeAttribute('inert')
      main?.removeAttribute('inert')
      // 点链接换页时不要在页面已经切走后把焦点硬塞回旧元素；
      // 只有仍停在同一页、且焦点没有被新弹窗接管时才恢复。
      const active = document.activeElement
      const focusTakenOver =
        active instanceof HTMLElement &&
        active !== document.body &&
        !drawer.contains(active)
      if (
        window.location.href === openHref &&
        !focusTakenOver &&
        previousFocus?.isConnected &&
        previousFocus.getClientRects().length > 0
      ) {
        previousFocus.focus({ preventScroll: true })
      }
    }
  }, [drawerOpen])

  useEffect(() => {
    setDrawerOpen(false)
  }, [location.pathname])

  // Strata · web: the phone scrolls the page itself, as any website does (the browser's bar folds away,
  // a tap on the status bar goes to the top, find-in-page and back/forward land where they should).
  // Where a page lands after a navigation is decided in one place for every shell, `lib/arrival.ts`: a
  // link goes where its address points; back, forward and a reload return to the place left, kept for
  // this tab and held until the text is there. (1.81.13's phone memory lived here, in memory only, so a
  // reload lost it; reply 3 held the top for a second after every link.)

  // Strata · web: no dock. A bar at the foot of every page is what makes a website read as an app;
  // the slim site bar keeps search and the menu, and each page ends in the footer's map.
  const viewer = { isAuthenticated, isAdmin, roles: user?.roles ?? [] }
  const herePlace = placeOf(location.pathname)
  // The six sections open the menu. Below them comes everything that is not one of them.
  const morePlaces = (['site', 'tools', 'books', 'works', 'me'] as const).map((key) => PLACES.find((place) => place.key === key)!)
  const adminPlace = PLACES.find((place) => place.key === 'admin')
  const adminHome = adminPlace ? placeHome(adminPlace, viewer) : undefined
  const adminLabel = adminHome === '/admin' ? '管理后台' : adminHome === '/admin/economy' ? '经验管理' : '访问设置'

  return (
    <div
      className="app-ground flex min-h-[100dvh] flex-col bg-background"
      data-route={location.pathname.split('/').filter(Boolean)[0]?.replace('toolbox', location.pathname.includes('/academic') ? 'academic' : 'toolbox') || 'home'}
      data-reading={/^\/catalog\/[^/]+/.test(location.pathname) ? 'true' : undefined}
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-[70] focus:rounded focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:shadow"
      >
        {text('跳到主要内容', lang)}
      </a>
      {!opening && (
        <header ref={headerRef} className="site-bar board sticky top-0 z-40 shrink-0">
          <div className="site-bar-in">
            <span className="flex min-w-0 items-center">
              <span id="mobile-reader-slot" />
              <Brand />
            </span>
            <div className="site-tools">
              {isAuthPage && <LanguageButton />}
              {canRead && !isAuthPage && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="site-search h-11 w-11 shrink-0"
                  onClick={() => setSearchOpen(true)}
                  aria-label={text('搜索', lang)}
                >
                  <Search className="size-5" />
                </Button>
              )}
              {!isAuthenticated && !isAuthPage && (
                <Link to="/login" search={{ redirect: location.href }} preload={false} reloadDocument className="site-signin">
                  {text('登录', lang)}
                </Link>
              )}
              {isAuthenticated && !isAuthPage && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="relative h-11 w-11 shrink-0"
                  asChild
                >
                  <Link
                    to="/messages"
                    aria-label={
                      unread?.unread
                        ? `通知，${unread.unread} 条未读`
                        : text('通知', lang)
                    }
                    title={text('通知', lang)}
                  >
                    <Bell className="size-5" />
                    {unread?.unread ? (
                      <span className="pointer-events-none absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--pad)] px-1 font-mono text-[12px] font-semibold leading-none text-[var(--s-night)]">
                        {unread.unread > 99 ? '99+' : unread.unread}
                      </span>
                    ) : null}
                  </Link>
                </Button>
              )}
              {!isAuthPage && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="relative h-11 w-11 shrink-0"
                  onClick={() => setDrawerOpen(true)}
                  aria-label={text('打开导航', lang)}
                  aria-expanded={drawerOpen}
                  aria-controls="mobile-navigation-drawer"
                >
                  <Menu className="size-5" />
                </Button>
              )}
            </div>
          </div>
        </header>
      )}

      <main
        ref={mainRef}
        id="main-content"
        tabIndex={-1}
        className={cn(
          'relative min-w-0 flex-1 overflow-x-clip',
          hasOwnBottomBar && 'pb-[calc(3.5rem+env(safe-area-inset-bottom))]',
        )}
      >
        {(canRead || isAuthPage) && <CookieBanner />}
        <MastheadFrame placeRow={placeRow} className={isAuthPage ? undefined : 'site-page'}>
          <ModuleErrorBoundary name="页面" resetKeys={[location.pathname]}>
            <PageTransition>
              <Outlet />
            </PageTransition>
          </ModuleErrorBoundary>
        </MastheadFrame>
        {!isAuthPage && !opening && <SiteFooter compact />}
      </main>

      {/* 移动端主导航：从菜单按钮那一侧展开。主入口、写作动作与次级功能都在这里，页面底部不再放栏。 */}
      <div
        className={cn(
          'fixed inset-0 z-[60] md:hidden',
          drawerOpen
            ? 'visible pointer-events-auto'
            : 'invisible pointer-events-none',
        )}
        aria-hidden={!drawerOpen}
      >
        <button
          type="button"
          aria-label={text('关闭导航', lang)}
          className={cn(
            'absolute inset-0 bg-black/45 transition-opacity duration-200 motion-reduce:transition-none',
            drawerOpen ? 'opacity-100' : 'opacity-0',
          )}
          onClick={() => setDrawerOpen(false)}
        />
        <aside
          ref={drawerRef}
          id="mobile-navigation-drawer"
          role="dialog"
          aria-modal="true"
          aria-label={text('全部导航', lang)}
          className={cn(
            'mobile-board-drawer absolute inset-y-0 right-0 flex w-full max-w-[440px] flex-col overflow-hidden border-l transition-transform duration-200 ease-out will-change-transform motion-reduce:transition-none',
            drawerOpen ? 'translate-x-0' : 'translate-x-full',
          )}
        >
          <div className="flex h-14 items-center gap-1 border-b pl-5 pr-2">
            <p className="text-lg font-semibold">{en ? 'Menu' : '菜单'}</p>
            <span className="ml-auto flex items-center gap-1">
              <LanguageButton />
              <AppearanceMenu />
            </span>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setDrawerOpen(false)}
              aria-label={text('关闭导航', lang)}
              data-drawer-initial-focus
            >
              <X className="h-4 w-4" />
            </Button>
          </div>

          <div className="flex-1 overflow-y-auto px-4 pb-4 pt-3">
            <div data-drawer-nav>
              <SectionList onNavigate={() => setDrawerOpen(false)} />
              <MobileInstitutions onNavigate={() => setDrawerOpen(false)} />
              {canRead && (
                <button type="button" className="drawer-search" onClick={() => { setDrawerOpen(false); setSearchOpen(true) }}>
                  <Search className="h-5 w-5" aria-hidden="true" />
                  {en ? 'Search works, discussions and tools' : '搜索作品、讨论和工具'}
                </button>
              )}
              <nav aria-label={en ? 'The rest of the site' : '其他页面'} className="drawer-map" data-i18n-skip>
                {morePlaces.map((place) => (
                  <section key={place.key} className="drawer-place" data-place={place.key} aria-label={placeLabel(place, lang)}>
                    <h2>{placeLabel(place, lang)}</h2>
                    <div className="drawer-pages">
                      {visiblePages(place, viewer).filter((page) => page.to !== '/search' && page.to !== '/departments').map((page) => {
                        const here = herePlace?.key === place.key && pageOf(place, location.pathname, location.search as Record<string, unknown>) === page
                        return (
                          <Link key={pageKey(page)} to={page.to} search={page.search as never} activeOptions={{ exact: true }} onClick={() => setDrawerOpen(false)}
                            data-active={here ? 'true' : 'false'} aria-current={here ? 'page' : undefined}>{pageLabel(page, viewer, lang)}</Link>
                        )
                      })}
                      {place.key === 'site' && <FeedbackLink onClick={() => setDrawerOpen(false)} />}
                    </div>
                  </section>
                ))}
              </nav>
            </div>

            {isAuthenticated && (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Link
                  to="/studio"
                  onClick={() => setDrawerOpen(false)}
                  className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border text-[14px] transition-colors hover:border-primary/40"
                >
                  <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
                  {text('工作台', lang)}
                </Link>
                {adminHome ? (
                  <Link
                    to={adminHome}
                    onClick={() => setDrawerOpen(false)}
                    className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border text-[14px] transition-colors hover:border-primary/40"
                  >
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    {adminLabel}
                  </Link>
                ) : null}
              </div>
            )}

            <section className="drawer-write">
              <p>{text('写点什么', lang)}</p>
              <div>
                <Link to="/write" onClick={() => setDrawerOpen(false)}>
                  <PenLine className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-medium">{text('写作品', lang)}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{text('长文、随笔、小说', lang)}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </Link>
                <Link to="/forum" search={{ compose: 1 }} onClick={() => setDrawerOpen(false)}>
                  <MessagesSquare className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-medium">{text('发主题帖', lang)}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{text('问题、半句话、找人组队', lang)}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </Link>
              </div>
            </section>
          </div>
          <div className="border-t px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4">
            {isAuthenticated ? (
              <Button
                variant="outline"
                className="w-full text-muted-foreground"
                disabled={logoutMut.isPending}
                onClick={() => {
                  setDrawerOpen(false)
                  void logoutMut.mutateAsync().then(
                    () => {
                      toast.success('已退出登录')
                      void navigate({ to: '/' })
                    },
                    () => toast.error('退出没成功，过一会儿再试'),
                  )
                }}
              >
                <LogOut className="mr-2 h-4 w-4" />
                {text('退出登录', lang)}
              </Button>
            ) : (
              <Button className="w-full" asChild>
                <Link to="/login" search={{ redirect: location.href }} onClick={() => setDrawerOpen(false)}>
                  {text('登录 / 注册', lang)}
                </Link>
              </Button>
            )}
          </div>
        </aside>
      </div>
      <SearchOverlay open={searchOpen} onOpenChange={setSearchOpen} />
      {/* 手机端此前没有任何访问打点：tracker 只挂在桌面壳上。
          统计与「最近打开」都靠它，这里补上，口径与桌面一致。 */}
      <PageViewTracker />
    </div>
  )
}
