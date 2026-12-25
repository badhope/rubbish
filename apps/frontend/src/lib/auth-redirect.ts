import { safeInternalPath } from '@/lib/utils'

/** 登录/注册/找回密码本身不适合作为回跳目标，否则容易形成认证页循环。 */
const AUTH_PATHS = new Set(['/login', '/register', '/forgot-password', '/reset-password', '/verify-email'])

/** 只接受站内路径，避免把登录回跳变成开放重定向。 */
export function normalizeAuthRedirect(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const safe = safeInternalPath(value, '')
  if (!safe) return undefined
  const base = safe.split(/[?#]/, 1)[0].replace(/\/+$/, '') || '/'
  if (AUTH_PATHS.has(base)) return undefined
  return safe
}

/** 生成稳定的 redirect 查询参数；没有合法目标时返回 undefined。 */
export function authRedirectSearch(redirect?: string): { redirect?: string } | undefined {
  const safe = normalizeAuthRedirect(redirect)
  return safe ? { redirect: safe } : undefined
}
