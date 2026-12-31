import { StrictMode } from 'react'
import { isAxiosError, isCancel } from 'axios'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createRouter } from '@tanstack/react-router'
import { routeTree } from './routeTree.gen'
import { ThemeProvider } from './components/theme-provider'
import { I18nRuntime } from './components/i18n-runtime'
import { ensureEnglishDictionary, initLang } from './lib/i18n'
import { AppErrorBoundary } from './components/common/error-boundary'
import { PageOpening } from './components/common/page-opening'
import { ProblemDialogHost } from './components/common/problem-dialog'
import { initMonitoring, installGlobalErrorHandlers } from './lib/monitoring'
import { installProblemToasts } from './lib/notify'
import { installQaAuth } from './lib/qa'
import { onViewerExit } from './lib/auth'
import { installPreloadRecovery } from './lib/preload-guard'
import { runRouteTransition, shouldUseRouteViewTransition } from './lib/motion'
import { trackArrivals } from './lib/arrival'
import './index.css'

// 上线换了构建产物后，仍停在旧页面的浏览器懒加载的是旧 hash chunk。
// 那个文件已经被新版本替换掉时，Vite 会抛 vite:preloadError，表现为
// 「点注册没反应」「切页面白屏」。这里整页刷新去拿新入口，而不是把错误丢给用户。
// 60 秒内最多重试 2 次，防止服务端真的坏掉时刷新死循环。
installPreloadRecovery()

// 语言先于 React 定下来：共享的 ?lang=en 链接不应先闪一帧中文。
// 英文词典是独立懒加载块；中文读者不下载它。英文启动在下方 mount() 里
// 等词典就绪后再挂载，避免首帧中文被英文运行时改写造成闪烁。

const routeViewTransition = shouldUseRouteViewTransition()

// 桌面宽屏优先走浏览器原生 View Transition（合成器完成，不阻塞 React）。
// 手机/触屏设备、窄窗口、不支持的浏览器或用户开了“减少动效”时写 false，
// 由 CSS 走同节奏的轻量入场，避免地址栏伸缩打断过渡后冒未捕获异常。
document.documentElement.dataset.viewTransition = routeViewTransition ? 'true' : 'false'

// window.onerror + unhandledrejection 兜底（ErrorBoundary 只覆盖渲染期错误）
installGlobalErrorHandlers()
// Every error/warning toast also opens the compact diagnostic card.
installProblemToasts()
// QA-only machine identity; no-op in normal builds.
installQaAuth()
// 监控后端初始化。未配置 VITE_SENTRY_DSN 时为 no-op；
// 不 await —— 上报能力晚几十毫秒就绪不影响首屏，错误在此之前由 console reporter 兜住。
void initMonitoring()

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Do not repeat a rejected request or replay one from a previous viewer.
      retry: (failures, error) => {
        if (failures >= 1 || isCancel(error)) return false
        const status = isAxiosError(error) ? error.response?.status : undefined
        return !status || status === 408 || status >= 500
      },
      // 切回标签页/网络恢复时刷新：站点内容会更新（新发布文章、评论），
      // 关闭聚焦刷新会让用户看到过期目录（此前 5 分钟内看不到新发表）。
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
    },
  },
})

const router = createRouter({
  routeTree,
  defaultPreload: 'intent',
  // 鼠标只是经过导航时别立刻抢带宽；40ms 足够区分“扫过”和“要点”。
  defaultPreloadDelay: 40,
  // 30 秒内 hover 预取不重复打接口；0 会让每次 hover 都重新预取。
  defaultPreloadStaleTime: 30_000,
  scrollRestoration: true,
  // A new page starts at its top and a step back returns to its place at once, as a browser does on its
  // own. Without this the router inherited the page's smooth anchor scrolling, and every page opened
  // by scrolling up through itself for most of a second.
  scrollRestorationBehavior: 'instant',
  // 原生 View Transition 由浏览器合成器执行，页面内容和滚动位置都不等它。
  // 用户在系统里开了“减少动效”时，连快照都不拍。
  defaultViewTransition: routeViewTransition,
  context: { queryClient },
  defaultPendingComponent: PageOpening,
  defaultPendingMs: 120,
  // 已经显示 opening 后至少停留 280ms；否则 120–150ms 的快速路由会出现一次闪屏。
  defaultPendingMinMs: 280,
})

// Enforce the same boundary for direct logout, cross-tab logout and a changed viewer.
const unbindViewer = onViewerExit(() => {
  queryClient.clear()
  void router.invalidate()
})
if (import.meta.hot) import.meta.hot.dispose(unbindViewer)

// 桌面浏览器在过渡期间被拖动窗口大小等场景也可能中止过渡。
// 在路由层接住这类错误并在 update 未执行时补跑导航，不让它变成全局弹窗。
router.startViewTransition = (fn) => runRouteTransition(fn, routeViewTransition)
// A link goes where its address points; a step back or forward, or a reload, returns to the place the reader
// left, held from the moment the route has rendered (never on the page that is leaving).
trackArrivals(router.history, (cb) => router.subscribe('onRendered', cb))

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

async function mount() {
  const bootSplash = document.getElementById('boot-splash')
  const initialLang = initLang()
  if (initialLang === 'en') {
    try {
      await ensureEnglishDictionary()
    } catch {
      // 词典块加载失败时退回中文，不阻塞整站启动。
    }
  }
  const root = document.getElementById('root')!
  createRoot(root).render(
    <StrictMode>
      <ThemeProvider>
        <I18nRuntime />
        <ProblemDialogHost />
        <QueryClientProvider client={queryClient}>
          <AppErrorBoundary>
            <RouterProvider router={router} />
          </AppErrorBoundary>
        </QueryClientProvider>
      </ThemeProvider>
    </StrictMode>,
  )
  if (!bootSplash) return
  const interactive = bootSplash.matches('[data-home],[data-inquiry]')
  const hasHeadlines = bootSplash.hasAttribute('data-home') && !!bootSplash.querySelector('[data-open-link]')
  // Session restoration can finish before the reading policy. Keep the
  // server links until HomeReading can adopt them or the gate/error renders.
  const firstPage = new MutationObserver(() => {
    if (!root.childElementCount || (interactive && root.querySelector('.page-opening-route'))) return
    if (hasHeadlines && root.querySelector('.home-waiting[role="status"]')) return
    if (bootSplash.querySelector('[data-composing]')) return
    firstPage.disconnect()
    if (interactive) {
      const active = bootSplash.contains(document.activeElement) ? document.activeElement : null
      const link = active?.getAttribute('href')
      const before = bootSplash.querySelector<HTMLInputElement>('#boot-q')
      const after = root.querySelector<HTMLInputElement>('#inquiry-q')
      if (before && after && before.value !== before.defaultValue) after.value = before.value
      bootSplash.remove()
      if (before && after && active === before) {
        after.focus({ preventScroll: true })
        after.setSelectionRange(before.selectionStart, before.selectionEnd, before.selectionDirection ?? 'none')
      } else if (active?.matches('button[type=submit]')) {
        root.querySelector<HTMLButtonElement>('.inquiry-search button')?.focus({ preventScroll: true })
      } else if (link) {
        const match = Array.from(root.querySelectorAll('a')).find(a =>
          a.getAttribute('href') === link && a.getClientRects().length > 0)
        match?.focus({ preventScroll: true })
      }
    } else {
      bootSplash.classList.add('boot-out')
      window.setTimeout(() => bootSplash.remove(), 260)
    }
  })
  firstPage.observe(root, { childList: true, subtree: true })
  firstPage.observe(bootSplash, { attributes: true, subtree: true, attributeFilter: ['data-composing'] })
}

void mount()
