import { createRootRouteWithContext, notFound, Outlet, redirect, useLocation } from '@tanstack/react-router'
import { QueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { TanStackRouterDevtools } from '@tanstack/router-devtools'
import { AppShell } from '@/components/layout/AppShell'
import { MobileAppShell } from '@/components/layout/MobileAppShell'
import { useIsMobile } from '@/hooks/use-is-mobile'
import { useAuth } from '@/hooks/use-auth'
import { capabilitiesQuery } from '@/hooks/use-capabilities'
import { useAuthStore, type AuthUser } from '@/lib/auth'
import { isOverseasReadPath, isPublicReadPath, readAccessRegion } from '@/lib/access'
import { api, bootstrapSession } from '@/lib/api'
import { XpBubbleProvider } from '@/components/growth/xp-bubble'
import { Toaster } from '@/components/ui/sonner'
import { NotFoundPage } from '@/components/common/not-found-page'
import { FeedbackLauncher } from '@/components/common/feedback-launcher'
import { NetworkStatus } from '@/components/common/network-status'
import { RouteFocus } from '@/components/common/route-focus'
import { RouteMetaSync } from '@/components/common/route-meta-sync'
import { ScrollMotion } from '@/components/motion/scroll-motion'
import { HueSync } from '@/sec6/shell/hue-sync'
import { movedDepartment } from '@/sec6/moved'
import { useGlobalTabKeys } from '@/hooks/use-global-tab-keys'
import type { UserResponse } from '@/lib/types'

interface RouterContext {
  queryClient: QueryClient
}

// 访客只能停在封面和认证流程里。其余页面在路由层直接回封面；
// 真正的数据隔离由后端 AuthWallMiddleware 兜底。
import { ModerationNotice } from '@/components/common/moderation-notice'

const PUBLIC_PATHS = new Set([
  '/',
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/restore-account',
  '/auth/oidc/callback',
  '/privacy',
  '/accessibility',
  '/about',
  '/about/rubbish',
  '/guidelines',
  '/ai-lab',
  '/guide',
  '/status',
  '/books',
  '/toolbox',
  '/toolbox/academic',
  '/clients',
  '/thoughts',
  '/403',
])

function isSessionRejected(error: unknown): boolean {
  const status = isAxiosError(error) ? error.response?.status : undefined
  return status === 401 || status === 403
}

export const Route = createRootRouteWithContext<RouterContext>()({
  beforeLoad: async ({ context, location }) => {
    // Retired routes have no destination. Mirror the server's 404 in client navigation.
    if (/^\/(?:levels|qa(?:\/[^/]+)?)\/?$/.test(location.pathname)) throw notFound()
    // Keep bookmarks to the old catalogue working. The destination applies its usual access checks.
    if (location.pathname === '/mcp' || location.pathname === '/mcp/') {
      throw redirect({ to: '/clients', search: { tab: 'mcp' }, hash: location.hash, replace: true })
    }
    // An old department address leads on before anyone is asked to sign in. The page it leads to applies its own rules.
    const moved = movedDepartment(location.pathname)
    if (moved) throw redirect({ ...moved, replace: true })

    // access_token 只在 sessionStorage；标签页被回收/手机 WebView 重建后
    // 它没了，但 HttpOnly refresh cookie 还在。先尝试恢复一次，再判断访客，
    // 否则老用户冷启动会被直接送回首页，看起来像“做着做着身份掉了”。
    let { token } = useAuthStore.getState()
    let restored = false
    if (!token) {
      // A direct paper link needs both answers. Only public site settings can
      // run alongside restoration. Wait for the access decision before fetching a paper.
      if (location.pathname === '/' || /^\/catalog\/\d+$/.test(location.pathname)) {
        void context.queryClient.prefetchQuery(capabilitiesQuery)
      }
      restored = await bootstrapSession()
      token = useAuthStore.getState().token
    }
    // 刷新后 user 只有基础字段；冷启动恢复后补一次 /auth/me，把资料和角色填全。
    const { user } = useAuthStore.getState()
    if (token && (!user || restored)) {
      const version = useAuthStore.getState().sessionVersion
      try {
        const res = await context.queryClient.fetchQuery<UserResponse>({
          queryKey: ['auth', 'me'],
          queryFn: async () => (await api.get<UserResponse>('/auth/me')).data,
          retry: (failures, error) => failures < 1 && !isSessionRejected(error),
          staleTime: 60_000,
        })
        const session = useAuthStore.getState()
        if (session.sessionVersion === version) {
          session.setUser({
            id: res.id,
            username: res.username,
            display_name: res.display_name ?? null,
            avatar_url: res.avatar_url ?? null,
            is_admin: res.is_admin,
            roles: res.roles ?? [],
          } satisfies AuthUser)
        }
      } catch (err) {
        // The interceptor handles refresh responses. Only let the profile
        // request clear the very session whose credentials it submitted.
        if (
          isAxiosError(err) &&
          err.config?.url === '/auth/me' &&
          (err.response?.status === 401 || err.response?.status === 403) &&
          err.config.headers.Authorization === `Bearer ${useAuthStore.getState().token}`
        ) {
          useAuthStore.getState().logout()
        }
      }
    }
    const after = useAuthStore.getState()
    const publicShare = location.pathname.startsWith('/share/academic/')
    const practicePublic =
      location.pathname === '/practice' || location.pathname.startsWith('/practice/')
    if (!after.token && !practicePublic) {
      const region = readAccessRegion()
      const overseasRead = region === 'overseas' && isOverseasReadPath(location.pathname)
      if (!PUBLIC_PATHS.has(location.pathname) && !overseasRead && !publicShare) {
        // 全站登录墙可以在后台关掉。关掉后内容页对访客开放，
        // 但账号/投稿/后台仍然走各自守卫。能力探测是公开接口，
        // 这里缓存几十秒，避免每次点导航都打一次请求。
        let authWallEnabled = true
        try {
          const caps = await context.queryClient.fetchQuery({
            ...capabilitiesQuery,
            staleTime: 60_000,
          })
          authWallEnabled = caps.auth_wall_enabled ?? true
        } catch {
          // 探测失败就按登录墙仍在处理，宁可回封面也不放错。
        }
        if (authWallEnabled || !isPublicReadPath(location.pathname)) {
          // 账号/写作/后台页在未登录时直接去登录，不在首页和深链之间来回弹。
          throw redirect({
            to: '/login',
            search: { redirect: location.pathname + location.searchStr + (location.hash ? '#' + location.hash : '') },
          })
        }
      }
    }
  },
  component: RootLayout,
  notFoundComponent: NotFoundPage,
})

function RootLayout() {
  // Playwright 跑 E2E 时 navigator.webdriver === true；
  // 这种情况下隐藏 Router Devtools 浮层，避免它拦截页面右下角按钮的点击
  const showDevtools = import.meta.env.DEV && !navigator.webdriver
  // 移动端用独立的 MobileAppShell（底部 Tab 栏 + FAB + 底部抽屉），
  // 与桌面侧边栏是完全不同的设计，运行时按视口切换，共享同一套路由。
  const isMobile = useIsMobile()
  const { isAuthenticated, user } = useAuth()
  const pathname = useLocation({ select: (state) => state.pathname })
  useGlobalTabKeys()

  // 只读分享页对匿名开放，不套站点壳，避免访客登录墙干扰。
  if (pathname.startsWith('/share/academic/')) {
    return (
      <>
        <ScrollMotion />
        <RouteMetaSync />
        <Outlet />
        <Toaster position="top-right" richColors />
      </>
    )
  }

  // 周期报告的打印页是独立文档：不套站点壳，避免后台布局把分页截成空白页。
  // 权限仍在路由层（requireChiefGuard）与后端 require_chief_editor 双重校验。
  if (pathname === '/ops-print') {
    return (
      <>
        <Outlet />
        <Toaster position="top-right" richColors />
      </>
    )
  }

  // SI6 学术助手登录后是独立的全屏工作台，与内容平台平行而不是站点里的一个页面：
  // 不套站点顶栏和页脚，桌面用工作台自己的左侧栏，手机用全屏对话 + 会话抽屉。
  if (isAuthenticated && pathname === '/toolbox/academic') {
    return (
      <>
        <ScrollMotion />
        <RouteMetaSync />
        <RouteFocus />
        <NetworkStatus />
        <XpBubbleProvider accountId={user?.id}>
          <Outlet />
          <ModerationNotice />
        </XpBubbleProvider>
        <Toaster position="top-right" richColors />
        {showDevtools && <TanStackRouterDevtools />}
      </>
    )
  }

  return (
    <>
      <HueSync />
      <ScrollMotion />
      <RouteMetaSync />
      <RouteFocus />
      <NetworkStatus />
      <XpBubbleProvider accountId={user?.id}>
        {isMobile ? <MobileAppShell /> : <AppShell />}
        <ModerationNotice />
      </XpBubbleProvider>
      {isAuthenticated && <FeedbackLauncher />}
      <Toaster position="top-right" richColors />
      {showDevtools && <TanStackRouterDevtools />}
    </>
  )
}
