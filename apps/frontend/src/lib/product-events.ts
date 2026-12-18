/**
 * 第一方产品漏斗：只记匿名会话、公开路径、资源 ID 与事件名。
 *
 * 不采集 IP、UA、账号、搜索原文；会话 ID 只存在 sessionStorage，
 * 用来把同一次访问里的“访问 → 阅读 → 搜索 → 投稿”串起来。
 */

export type ProductEventName =
  | 'visit'
  | 'read_work'
  | 'read_complete'
  | 'search'
  | 'comment_open'
  | 'comment_submit'
  | 'submit_start'
  | 'submit_success'

export const PRIVATE_PREFIXES = [
  '/admin',
  '/studio/review',
  '/editor',
  '/me',
]

export function isPrivatePath(path: string): boolean {
  return PRIVATE_PREFIXES.some((prefix) => path.startsWith(prefix))
}

function storage(): Storage | null {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

let fallbackSessionId = ''
const onceKeys = new Set<string>()

function randomId(): string {
  try {
    return window.crypto.randomUUID().replace(/-/g, '')
  } catch {
    return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`
  }
}

export function getProductSessionId(): string {
  const store = storage()
  if (store) {
    try {
      const existing = store.getItem('rubbish_product_session')
      if (existing) return existing
      const next = randomId()
      store.setItem('rubbish_product_session', next)
      return next
    } catch {
      // 存储被禁用/写满时退化为当前页面的内存会话 ID。
    }
  }
  if (!fallbackSessionId) fallbackSessionId = randomId()
  return fallbackSessionId
}

export interface ProductEventOptions {
  path?: string
  resourceId?: number | null
  detail?: string | null
}

function onceKey(event: ProductEventName, key: string): string {
  return `rubbish_event_once:${event}:${key}`
}

function markOnce(event: ProductEventName, key: string): boolean {
  const store = storage()
  const storageKey = onceKey(event, key)
  if (store) {
    try {
      if (store.getItem(storageKey)) return false
      store.setItem(storageKey, '1')
      return true
    } catch {
      // 存储不可用时用 Set 仅在本页去重。
    }
  }
  if (onceKeys.has(storageKey)) return false
  onceKeys.add(storageKey)
  return true
}

export function trackProductEvent(
  event: ProductEventName,
  options: ProductEventOptions = {},
): void {
  try {
    const path = (options.path ?? window.location.pathname).split('?', 1)[0].slice(0, 300)
    if (!path.startsWith('/')) return
    const body = JSON.stringify({
      event,
      path,
      resource_id: options.resourceId && options.resourceId > 0 ? options.resourceId : null,
      session_id: getProductSessionId(),
      detail: options.detail?.trim().slice(0, 120) || null,
    })
    void fetch('/api/telemetry/event', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {
      // 统计失败不能影响阅读或投稿。
    })
  } catch {
    // sessionStorage / crypto 被禁时也不阻断页面。
  }
}

/** 同一会话同一 key 只发一次；用于访问、阅读、开表单等“到达”事件。 */
export function trackProductEventOnce(
  event: ProductEventName,
  key: string,
  options: ProductEventOptions = {},
): void {
  if (!markOnce(event, key)) return
  trackProductEvent(event, options)
}
