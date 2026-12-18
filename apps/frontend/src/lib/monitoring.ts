/**
 * 前端错误上报的统一入口。
 * 这里只定义"上报"这一件事的抽象，具体后端（Sentry / 自建接口 / 纯 console）
 * 由 `initMonitoring()` 在启动时决定。业务代码一律只 import `reportError`，
 * 换监控方案时不需要动任何调用点。
 */

import { emitProblem } from '@/lib/problem'
import { isViewTransitionAbort } from '@/lib/motion'

export interface ErrorContext {
  /** React 组件栈（来自 ErrorBoundary 的 info.componentStack） */
  componentStack?: string
  /** 任意附加标签，会作为结构化上下文一起上报 */
  [key: string]: unknown
}

type Reporter = (error: unknown, context?: ErrorContext) => void

const consoleReporter: Reporter = (error, context) => {
  // 开发期直接打到控制台；生产环境若未配置监控后端，也至少留下痕迹
  console.error('[rubbish] unhandled error', error, context ?? {})
}

let reporter: Reporter = consoleReporter

/** 供监控后端注册自己的上报实现（如 Sentry.captureException）。 */
export function setReporter(next: Reporter): void {
  reporter = next
}

/** 业务代码/错误边界统一调用这个函数上报错误。 */
export function reportError(error: unknown, context?: ErrorContext): void {
  try {
    reporter(error, context)
  } catch {
    // 上报本身失败绝不能再抛出，否则会在错误边界里造成二次崩溃
  }
}

/**
 * 兜底捕获两类逃逸出 React 的错误：
 * - `window.onerror`：同步异常
 * - `unhandledrejection`：未 catch 的 Promise
 *
 * ErrorBoundary 只能捕获渲染期错误，事件回调 / 异步任务里的异常都到不了它那儿。
 */
interface RuntimeErrorLike {
  message?: unknown
  filename?: unknown
  error?: unknown
}

function errorMessage(value: unknown): string {
  if (typeof value === 'string') return value
  if (value && typeof value === 'object' && typeof (value as { message?: unknown }).message === 'string') {
    return (value as { message: string }).message
  }
  return ''
}

function errorStack(value: unknown): string {
  if (value && typeof value === 'object' && typeof (value as { stack?: unknown }).stack === 'string') {
    return (value as { stack: string }).stack
  }
  return ''
}

const EXTENSION_PROTOCOL = /^(?:chrome|moz|safari|webkit|edge)-extension:|^(?:chrome|moz|safari|webkit)-extension:\/\//i
const EXTENSION_NOISE = /Extension context invalidated|message (?:channel|port) closed before a response was received/i
const RESIZE_OBSERVER_NOISE = /ResizeObserver loop (?:completed with undelivered notifications|limit exceeded)/i

/**
 * 判断一个 window error 事件是否只是浏览器/扩展的噪声，而不是页面真的崩了。
 * 这些错误没有业务上下文，弹诊断卡只会让用户以为站点坏了。
 */
export function isBenignRuntimeError(input: RuntimeErrorLike): boolean {
  const fromError = errorMessage(input.error)
  const message = fromError || errorMessage(input.message)
  const filename = typeof input.filename === 'string' ? input.filename : ''
  const stack = errorStack(input.error)
  if (RESIZE_OBSERVER_NOISE.test(message)) return true
  // 跨域脚本/扩展注入脚本报错时浏览器只给一句 Script error.，剥离了堆栈与来源。
  if (!input.error && /^Script error\.?$/i.test(message.trim())) return true
  if (EXTENSION_PROTOCOL.test(filename) || EXTENSION_PROTOCOL.test(stack)) return true
  if (EXTENSION_NOISE.test(message)) return true
  return false
}

/**
 * 判断一个 unhandledrejection 是否属于可安全忽略的浏览器噪声。
 * 真正的业务异常必须继续进入诊断弹窗和监控上报。
 */
export function isBenignRejection(reason: unknown): boolean {
  if (isViewTransitionAbort(reason)) return true
  const message = errorMessage(reason)
  if (EXTENSION_NOISE.test(message)) return true
  return false
}

export function installGlobalErrorHandlers(): void {
  window.addEventListener('error', (event) => {
    if (isBenignRuntimeError(event)) {
      console.debug('[rubbish] ignored benign browser error', event.error ?? event.message)
      return
    }
    reportError(event.error ?? event.message, { source: 'window.onerror' })
    emitProblem({
      source: 'runtime',
      tone: 'error',
      title: '页面出现未处理异常',
      message: event.error instanceof Error ? event.error.message : String(event.message),
      cause: '前端脚本在渲染或事件回调之外抛出了错误，页面可能有部分功能暂时不可用。',
      hint: '先刷新页面；若反复出现，复制诊断信息发给站务。',
      context: { source: 'window.onerror' },
    })
  })
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason
    // 手机地址栏伸缩会中止 View Transition，浏览器扩展也会抛与页面无关的拒绝；
    // 这些都是噪声，不应当弹「后台操作没有完成」。
    if (isBenignRejection(reason)) {
      event.preventDefault?.()
      console.debug('[rubbish] ignored benign unhandled rejection', reason)
      return
    }
    reportError(reason, { source: 'unhandledrejection' })
    emitProblem({
      source: 'runtime',
      tone: 'error',
      title: '一个后台操作没有完成',
      message: reason instanceof Error ? reason.message : String(reason ?? ''),
      cause: '异步请求或后台任务失败，而且调用处没有接住这个错误。',
      hint: '刷新或重试一次；若持续出现，复制诊断信息发给站务。',
      context: { source: 'unhandledrejection' },
    })
  })
}

/**
 * 初始化监控后端。
 *
 * - 未配置 `VITE_SENTRY_DSN` 时是 no-op（默认 console reporter 继续生效），
 *   开源用户不配置也零成本。
 * - 配置后动态 import @sentry/react —— Sentry SDK 不进主 bundle，
 *   只有真的启用了监控才会多加载这一份代码。
 */
export async function initMonitoring(): Promise<void> {
  const dsn = import.meta.env.VITE_SENTRY_DSN as string | undefined
  if (!dsn) return

  try {
    const Sentry = await import('@sentry/react')
    Sentry.init({
      dsn,
      environment: import.meta.env.MODE,
      // 浏览器端 tracing 采样率保守取 10%，避免免费额度被刷爆；可按需覆盖
      tracesSampleRate: Number(import.meta.env.VITE_SENTRY_TRACES_RATE ?? 0.1),
      // 注意：Sentry SDK v11 起移除了 `sendDefaultPii`——PII（IP/cookie 等）
      // 默认即被剥离，无需（也无法）再用开关关闭；隐私立场等价于旧的 false。
    })
    setReporter((error, context) => {
      Sentry.captureException(error, { extra: context })
    })
  } catch (err) {
    // SDK 加载失败不能影响应用启动
    console.warn('[rubbish] Sentry init failed, falling back to console', err)
  }
}
