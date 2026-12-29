import { create } from 'zustand'
import { persist, createJSONStorage, type StateStorage } from 'zustand/middleware'

export interface AuthUser {
  id: number
  username: string
  is_admin: boolean
  // 服务端下发的角色名（reviewer/editor/section_editor/author/reader）。
  // 前端只用来决定导航可见性，真正的权限仍由后端 require_* 依赖强制。
  // 可选：旧版会话缓存里没有这个字段，读取方一律 `?? []`。
  roles?: string[]
  // 资料页要显示「邮箱 / 是否已验证」。登录响应里不一定带，缺了就显示占位，
  // 不为了两个只读字段去多打一次接口。
  email?: string
  is_email_verified?: boolean
  // 个人资料（设置页编辑后由 /users/me 回填；旧缓存可能没有）。
  display_name?: string | null
  avatar_url?: string | null
  real_name?: string | null
  affiliation?: string | null
  department?: string | null
  academic_title?: string | null
  research_interests?: string | null
  website?: string | null
  google_scholar?: string | null
  location?: string | null
  bio?: string | null
}

interface AuthState {
  token: string | null
  user: AuthUser | null
  /** In-memory only. A token renewal for the same viewer keeps this value. */
  sessionVersion: number
  setAuth: (token: string, user: AuthUser) => void
  setUser: (user: AuthUser) => void
  logout: () => void
}

function signedOut(state: AuthState) {
  return { token: null, user: null, sessionVersion: state.sessionVersion + 1 }
}

function viewerChanged(before: AuthUser | null, after: AuthUser) {
  // The first profile after restoring a token fills in a previously unknown viewer.
  if (!before) return false
  if (before.id !== after.id || before.is_admin !== after.is_admin) return true
  // Older cached users have no role field until the first successful renewal.
  if (before.roles === undefined) return false
  const roles = new Set(before.roles ?? [])
  return roles.size !== (after.roles ?? []).length || (after.roles ?? []).some((role) => !roles.has(role))
}

// Cross-tab logout sync via BroadcastChannel (supported natively in all
// modern browsers; more semantic than the storage event). Other tabs post
// a 'logout' message; this tab clears its local state in response.
const authChannel: BroadcastChannel | null = (() => {
  if (typeof window === 'undefined' || !('BroadcastChannel' in window)) return null
  try {
    return new BroadcastChannel('rubbish-auth')
  } catch {
    // 某些隐私模式/内嵌 WebView 会拒绝创建频道；退化成无跨标签页同步，不影响登录。
    return null
  }
})()

// 隐私模式或存储被浏览器禁用时，sessionStorage 的读取/写入会直接抛 SecurityError。
// zustand persist 在模块初始化阶段就会读一次，必须由安全存储接住，否则整页进错误边界。
const safeSessionStorage: StateStorage = {
  getItem: (name) => {
    try {
      return window.sessionStorage.getItem(name)
    } catch {
      return null
    }
  },
  setItem: (name, value) => {
    try {
      window.sessionStorage.setItem(name, value)
    } catch {
      // 只在当前标签页内存保留登录态。
    }
  },
  removeItem: (name) => {
    try {
      window.sessionStorage.removeItem(name)
    } catch {
      // ignore
    }
  },
}

if (authChannel) {
  authChannel.onmessage = (e) => {
    if (e.data?.type === 'logout') {
      // Clear local state only; do not re-broadcast (would loop forever).
      clearLocalSession()
    }
  }
}

// access_token lives in sessionStorage (cleared when the tab closes) rather
// than localStorage, narrowing the XSS exfiltration window. The refresh_token
// is set by the backend as an httpOnly cookie and never touches JS.
export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      token: null,
      user: null,
      sessionVersion: 0,
      setAuth: (token, user) => {
        // 拒绝空 token：M2 2FA 中途态或后端异常时防止清理过的 token 覆盖会话
        if (!token) {
          set(signedOut)
          return
        }
        set((state) => ({
          token, user,
          sessionVersion: state.sessionVersion + Number(!state.token || viewerChanged(state.user, user)),
        }))
      },
      setUser: (user) => set((state) => {
        if (!state.token || (state.user?.id && state.user.id !== user.id)) return state
        return { user, sessionVersion: state.sessionVersion + Number(viewerChanged(state.user, user)) }
      }),
      logout: () => {
        set(signedOut)
        // Broadcast the logout to other tabs.
        try {
          authChannel?.postMessage({ type: 'logout' })
        } catch {
          // 频道已关闭时忽略。
        }
      },
    }),
    {
      name: 'rubbish-auth',
      storage: createJSONStorage(() => safeSessionStorage),
      partialize: (state) => ({ token: state.token }),
    },
  ),
)

/** Includes logout from another tab, expired sessions and changes of role. */
export function onViewerExit(clear: () => void) {
  return useAuthStore.subscribe((next, previous) => {
    if (previous.token && previous.sessionVersion !== next.sessionVersion) clear()
  })
}

export function clearLocalSession() {
  useAuthStore.setState(signedOut)
}

// Snapshot reader for non-React contexts (router beforeLoad, axios
// interceptor) — reads the store directly instead of using the hook.
export function getAuthState() {
  const { token, user } = useAuthStore.getState()
  return {
    token,
    user,
    isAuthenticated: !!token,
    isAdmin: user?.is_admin ?? false,
  }
}
