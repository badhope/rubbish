import { redirect } from '@tanstack/react-router'
import { getAuthState } from '@/lib/auth'

/**
 * 路由守卫辅助：把「已登录但越权」与「未登录」区分开。
 *
 * 此前所有 adminOnly 页面对非管理员一律跳 /login —— 用户明明已经登录，
 * 却被要求再登录一次，困惑且像 bug。现在：
 * - 未登录 → /login（正常认证流）
 * - 已登录但无权 → /403（明确的越权页，提供返回路径）
 */

/** 未登录时带上当前地址，登录后回到原页面；后台页也同样适用。 */
/** 被拦下时记下原地址，403 页才能说清「刚才想去哪、那里要什么身份」，并给出回去的路。 */
export function denied(): never {
  const from =
    typeof window !== 'undefined'
      ? `${window.location.pathname}${window.location.search}`
      : undefined
  throw redirect({ to: '/403', search: from ? { from } : {} })
}

export function redirectToLogin(): never {
  const path =
    typeof window !== 'undefined'
      ? `${window.location.pathname}${window.location.search}`
      : '/'
  throw redirect({ to: '/login', search: { redirect: path } })
}

export function requireAdminGuard(): void {
  const state = getAuthState()
  if (!state.isAuthenticated) redirectToLogin()
  if (!state.isAdmin) denied()
}

/** 编辑工作台：管理员，或任意编辑档位（含主编/副主编/栏目编辑）。 */
export function requireEditorGuard(): void {
  const state = getAuthState()
  if (!state.isAuthenticated) redirectToLogin()
  const roles = state.user?.roles ?? []
  const isEditor = roles.some((role) =>
    ['editor', 'chief_editor', 'editor_in_chief', 'section_editor', 'deputy_editor', 'board_editor'].includes(
      role,
    ),
  )
  if (!state.isAdmin && !isEditor) denied()
}


/** 主编/副主编可访问的站点管理页（比 admin 宽一档，覆盖非 is_admin 的主编）。 */
export function requireChiefGuard(): void {
  const state = getAuthState()
  if (!state.isAuthenticated) redirectToLogin()
  const roles = state.user?.roles ?? []
  if (!state.isAdmin && !roles.some((r) => ['chief_editor', 'deputy_editor', 'editor_in_chief'].includes(r))) {
    denied()
  }
}

/** 积分后台：主编/副主编，或单独授予 shop_manager 的账号。 */
export function requireShopManagerGuard(): void {
  const state = getAuthState()
  if (!state.isAuthenticated) redirectToLogin()
  const roles = state.user?.roles ?? []
  if (
    !state.isAdmin &&
    !roles.some((r) => ['chief_editor', 'deputy_editor', 'editor_in_chief', 'shop_manager'].includes(r))
  ) {
    denied()
  }
}
