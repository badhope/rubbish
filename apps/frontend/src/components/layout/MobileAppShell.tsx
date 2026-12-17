import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from '@tanstack/react-router'
import { toast } from 'sonner'
import {
  Bell,
  BookOpen,
  Compass,
  LibraryBig,
  ChevronRight,
  Flame,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Menu,
  MessagesSquare,
  PenLine,
  Search,
  Tags,
  Users,
  Wrench,
  X,
} from 'lucide-react'
import { useHomeOpening } from '@/hooks/use-home-opening'
import { usePublicReadAccess } from '@/hooks/use-public-access'
import { useLogout } from '@/hooks/api/use-auth'
import { navLabel, text, useLang } from '@/lib/i18n'
import { useUnreadCount } from '@/hooks/api/use-modules'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { AppearanceMenu } from '@/components/appearance-menu'
import { LanguageButton } from '@/components/language-button'
import { MastheadFrame } from '@/components/layout/masthead'
import { InkCurrents } from '@/components/layers/ink-currents'
import { SiteMark } from '@/components/layout/site-mark'
import { WriteMenu } from '@/components/layout/write-menu'
import { ModuleErrorBoundary } from '@/components/common/error-boundary'
import { PageTransition } from '@/components/common/page-transition'
import { CookieBanner } from '@/components/common/cookie-banner'
import { SearchOverlay } from '@/components/layout/search-overlay'
import { PageViewTracker } from '@/components/common/page-view-tracker'
import { MOBILE_PRIMARY } from './mobile-nav'
import { SiteFooter } from './site-footer'

export function MobileAppShell() {
  const lang = useLang()
  const { isAuthenticated, canRead } = usePublicReadAccess()
  const navigate = useNavigate()
  const location = useLocation()
  const opening = useHomeOpening()
  const logoutMut = useLogout()
  const { data: unread } = useUnreadCount({ enabled: isAuthenticated })
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)

  const headerRef = useRef<HTMLElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  const drawerRef = useRef<HTMLElement>(null)
  const scrollMemory = useRef(new Map<string, number>())
  const activeScrollKey = useRef(location.href)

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

  // 手机端滚动发生在这条 main 里，路由切换时浏览器不会自动回到页首：
  // 从长页点进另一页会落在那页的中段。记住每个地址的阅读位置，新页面从
  // 顶部开始，返回已读过的页面时回到原处。
  useEffect(() => {
    const el = mainRef.current
    if (!el) return
    const save = () =>
      scrollMemory.current.set(activeScrollKey.current, el.scrollTop)
    el.addEventListener('scroll', save, { passive: true })
    return () => el.removeEventListener('scroll', save)
  }, [])

  useLayoutEffect(() => {
    const el = mainRef.current
    if (!el) return
    activeScrollKey.current = location.href
    const target = scrollMemory.current.get(location.href) ?? 0
    let stopped = false
    let raf = 0
    const stop = () => {
      stopped = true
    }
    // 路由自己的滚动恢复会先按旧位置写入、页面数据再长高；这里在首屏
    // 加载的 1 秒内守住目标位置，用户一碰屏幕就立刻让出控制权。
    el.addEventListener('touchstart', stop, { passive: true, once: true })
    el.addEventListener('wheel', stop, { passive: true, once: true })
    const startedAt = performance.now()
    const apply = () => {
      if (stopped) return
      el.scrollTop = target
      if (performance.now() - startedAt < 1000)
        raf = requestAnimationFrame(apply)
    }
    raf = requestAnimationFrame(apply)
    return () => {
      stopped = true
      cancelAnimationFrame(raf)
      el.removeEventListener('touchstart', stop)
      el.removeEventListener('wheel', stop)
    }
  }, [location.href])

  if (location.pathname === '/' && !canRead) return <Outlet />

  const isActive = (to: string) => {
    if (to === '/') return location.pathname === '/'
    // 合集、发现、标签和书单都在“作品”下面，抽屉里只高亮作品这一项。
    if (to === '/catalog') {
      return ['/catalog', '/issues', '/explore', '/tags'].some(
        (path) =>
          location.pathname === path ||
          location.pathname.startsWith(`${path}/`),
      )
    }
    return location.pathname === to || location.pathname.startsWith(`${to}/`)
  }

  // 手机端只有一条壳：没有底部固定栏，主入口全部收进抽屉。
  return (
    <div className="app-ground flex h-[100dvh] flex-col overflow-hidden bg-background">
      <div className="app-ground-art" aria-hidden="true">
        <InkCurrents />
      </div>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-[70] focus:rounded focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:shadow"
      >
        {text('跳到主要内容', lang)}
      </a>
      {!opening && (
        <header ref={headerRef} className="site-bar board shrink-0">
          <div className="site-bar-in">
            <span className="flex min-w-0 items-center">
              <span id="mobile-reader-slot" />
              <Link
                to="/"
                id="mobile-brand-link"
                className="site-brand"
                aria-label={lang === 'en' ? 'Rubbish home' : 'Rubbish 首页'}
              >
                <SiteMark />
                <span className="wordmark">Rubbish</span>
              </Link>
            </span>
            <div className="site-tools">
              {isAuthPage ? (
                <LanguageButton />
              ) : (
                canRead &&
                (isAuthenticated ? (
                  <WriteMenu />
                ) : (
                  <Link to="/write" className="site-submit">
                    {lang === 'en' ? 'Submit' : '投稿'}
                  </Link>
                ))
              )}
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
                <Button asChild size="sm" className="h-9 px-3">
                  <Link to="/login" reloadDocument>
                    {text('登录', lang)}
                  </Link>
                </Button>
              )}
              {isAuthenticated && !isAuthPage && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="relative h-11 w-11 shrink-0"
                  asChild
                >
                  <Link
                    to="/me"
                    search={{ notifications: true }}
                    aria-label={
                      unread?.unread
                        ? `通知，${unread.unread} 条未读`
                        : text('通知', lang)
                    }
                    title={text('通知', lang)}
                  >
                    <Bell className="size-5" />
                    {unread?.unread ? (
                      <span className="pointer-events-none absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--pad)] px-1 font-mono text-[9px] font-semibold leading-none text-white">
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
        data-scroll-restoration-id="mobile-content"
        className={cn(
          'relative min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden [overflow-anchor:none]',
          hasOwnBottomBar && 'pb-[calc(3.5rem+env(safe-area-inset-bottom))]',
        )}
      >
        {(canRead || isAuthPage) && <CookieBanner />}
        <MastheadFrame className={isAuthPage ? undefined : 'site-page'}>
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
            'absolute inset-0 bg-black/45 transition-opacity duration-200',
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
            'mobile-board-drawer absolute inset-y-0 right-0 flex w-[78vw] max-w-[320px] flex-col overflow-hidden border-l transition-transform duration-200 ease-out will-change-transform',
            drawerOpen ? 'translate-x-0' : 'translate-x-full',
          )}
        >
          <div className="flex h-16 items-center justify-between border-b px-5">
            <div>
              <p className="text-base font-semibold tracking-tight">
                {text('导航', lang)}
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {text('页面不动，选完直接过去', lang)}
              </p>
            </div>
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
            <div className="mb-3 flex items-center gap-3 border-b pb-3">
              <LanguageButton />
              <AppearanceMenu align="start" />
            </div>
            <nav aria-label="主导航" data-drawer-nav className="space-y-1">
              {MOBILE_PRIMARY.map((item) => {
                const Icon = item.icon
                const active = item.external
                  ? location.pathname === '/practice' ||
                    location.pathname.startsWith('/practice/')
                  : isActive(item.to)
                const className = cn(
                  'flex min-h-[52px] items-center gap-3 rounded-xl px-3 text-[15px] font-medium transition-colors',
                  active
                    ? 'bg-accent text-accent-foreground'
                    : 'text-foreground hover:bg-accent/60',
                )
                const inner = (
                  <>
                    <Icon className="h-[18px] w-[18px] shrink-0 text-primary" />
                    <span className="truncate">
                      {navLabel(item.to, item.label, lang)}
                    </span>
                  </>
                )
                if (item.external) {
                  return (
                    <a
                      key={item.to}
                      href={item.to}
                      onClick={() => setDrawerOpen(false)}
                      data-active={active ? 'true' : 'false'}
                      aria-current={active ? 'page' : undefined}
                      className={className}
                    >
                      {inner}
                    </a>
                  )
                }
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    preload="viewport"
                    onClick={() => setDrawerOpen(false)}
                    data-active={active ? 'true' : 'false'}
                    aria-current={active ? 'page' : undefined}
                    className={className}
                  >
                    {inner}
                  </Link>
                )
              })}
            </nav>

            <section className="mt-4 rounded-lg border border-border/80 bg-muted/25 p-3">
              <p className="px-1 text-[10px] font-medium text-muted-foreground">
                {text('写点什么', lang)}
              </p>
              <div className="mt-2 grid gap-1">
                <Link
                  to="/write"
                  onClick={() => setDrawerOpen(false)}
                  className="flex min-h-[52px] items-center gap-3 rounded-xl px-2 transition-colors hover:bg-background"
                >
                  <PenLine className="h-[18px] w-[18px] shrink-0 text-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-medium">
                      {text('写作品', lang)}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-muted-foreground">
                      {text('长文、随笔、小说', lang)}
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                </Link>
                <Link
                  to="/forum"
                  search={{ compose: 1 }}
                  onClick={() => setDrawerOpen(false)}
                  className="flex min-h-[52px] items-center gap-3 rounded-xl px-2 transition-colors hover:bg-background"
                >
                  <MessagesSquare className="h-[18px] w-[18px] shrink-0 text-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-medium">
                      {text('发主题帖', lang)}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-muted-foreground">
                      {text('问题、半句话、找人组队', lang)}
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                </Link>
              </div>
            </section>

            {/* 常用入口不再按 5 个折叠组铺开：手机只留 4 个主入口 +
                4 个常用格；其余页面统一去 /more 的可搜索目录。 */}
            <section className="mt-4 rounded-lg border border-border/80 bg-muted/25 p-3">
              <p className="px-1 text-[10px] font-medium text-muted-foreground">
                {text('常用', lang)}
              </p>
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                {(isAuthenticated
                  ? [
                      { to: '/toolbox', label: '工具库', icon: Wrench },
                      { to: '/books', label: '书库', icon: LibraryBig },
                      { to: '/hot', label: '热榜', icon: Flame },
                      {
                        to: '/explore',
                        search: { tab: 'following' },
                        label: '关注',
                        icon: Users,
                      },
                      {
                        to: '/studio',
                        label: '工作台',
                        icon: LayoutDashboard,
                      },
                      { to: '/issues', label: '合集', icon: BookOpen },
                    ]
                  : [
                      { to: '/toolbox', label: '工具库', icon: Wrench },
                      { to: '/books', label: '书库', icon: LibraryBig },
                      { to: '/hot', label: '热榜', icon: Flame },
                      { to: '/issues', label: '合集', icon: BookOpen },
                      { to: '/tags', label: '标签', icon: Tags },
                      { to: '/guide', label: '指南', icon: Compass },
                    ]
                ).map((item) => {
                  const Icon = item.icon
                  return (
                    <Link
                      key={`${item.to}-${item.label}`}
                      to={item.to}
                      search={'search' in item ? item.search : undefined}
                      onClick={() => setDrawerOpen(false)}
                      className="flex min-h-[48px] items-center gap-2.5 rounded-lg border border-border/70 bg-background px-3 text-[13px] font-medium transition-colors hover:border-primary/40"
                    >
                      <Icon className="h-4 w-4 shrink-0 text-primary" />
                      <span className="truncate">{text(item.label, lang)}</span>
                    </Link>
                  )
                })}
              </div>
            </section>

            <Link
              to="/more"
              onClick={() => setDrawerOpen(false)}
              className="mt-3 flex min-h-[48px] items-center justify-center gap-1.5 rounded-lg border border-dashed text-[13px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              {text('全部功能', lang)}
              <ChevronRight className="h-3.5 w-3.5" />
            </Link>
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
                <Link to="/login" onClick={() => setDrawerOpen(false)}>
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
