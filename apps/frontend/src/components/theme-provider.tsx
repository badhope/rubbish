import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'

// 主题切换的极简自研实现，替代 next-themes。
//
// 背景：next-themes 0.4.6 的 ThemeProvider 内部无条件渲染一个 inline
// <script>（其内部 ThemeScript 组件，用于 SSR 前应用主题）。在纯 client-render
// 的 Vite SPA 里这个 script 永远不会执行（React 19.3 起还会在 dev 下告警
// "Encountered a script tag while rendering React component"），且本仓库
// index.html 的 CSP script-src 'self' 会直接拦截 inline script，线上同样报
// CSP violation。首屏防闪烁已由 public/theme-bootstrap.js（外链脚本）负责，
// 运行时切换由本实现完成：localStorage 持久化 + 系统偏好跟随（matchMedia）+
// 多标签 storage 同步 + class 属性切换（对应 index.css 的 .dark 自定义变体）。

export type Theme = 'light' | 'dark' | 'system'
/** 配色方案：同一套语义 token，换的是品牌色相与纸面底色。 */
export type Palette = 'jade' | 'sepia' | 'forest' | 'midnight'

const STORAGE_KEY = 'theme'
const PALETTE_KEY = 'palette'

/** What a first visit gets. Only a choice made in the menu is ever stored, so changing this never overrides one. */
export const DEFAULT_PALETTE: Palette = 'jade'

/** 四套编辑部色板：同一张纸的四种气质，亮暗都有对应 token。 */
export const PALETTES: { key: Palette; label: string; hint: string; en: string; enHint: string; swatch: string }[] = [
  { key: 'jade', label: '栏目原色', hint: '默认', en: 'Section colours', enHint: 'Default', swatch: '#0b0b0c' },
  { key: 'sepia', label: '羊皮纸', hint: '暖纸赭石', en: 'Sepia', enHint: 'Warm paper', swatch: '#8a5a32' },
  { key: 'forest', label: '墨绿旧刊', hint: '档案馆绿', en: 'Forest ink', enHint: 'Archive green', swatch: '#2f5d43' },
  { key: 'midnight', label: '夜航蓝', hint: '冷调深蓝', en: 'Midnight blue', enHint: 'Cool blue', swatch: '#25558a' },
]

interface ThemeContextValue {
  /** 用户选择的主题（含 'system'） */
  theme: Theme
  /** 实际生效的主题（'system' 时由系统偏好解析） */
  resolvedTheme: 'light' | 'dark'
  /** 当前系统偏好 */
  systemTheme: 'light' | 'dark'
  setTheme: (theme: Theme) => void
  themes: Theme[]
  /** 当前配色方案 */
  palette: Palette
  setPalette: (palette: Palette) => void
  palettes: typeof PALETTES
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

function getSystemTheme(): 'light' | 'dark' {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function paletteValue(value: string | null): Palette {
  return PALETTES.find(({ key }) => key === value)?.key ?? DEFAULT_PALETTE
}

function readStoredPalette(): Palette {
  try {
    return paletteValue(localStorage.getItem(PALETTE_KEY))
  } catch {
    // 隐私模式：用默认配色
  }
  return DEFAULT_PALETTE
}

function readStoredTheme(): Theme {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored === 'light' || stored === 'dark' || stored === 'system') return stored
  } catch {
    // 隐私模式下 localStorage 抛错：退回默认值
  }
  // 默认跟随系统：手机在夜里大多是深色，站点硬留在亮色会被浏览器「自动深色」
  // 二次反色，出现浅底浅字的鬼影；自带深色主题下这种反色不会再发生。
  // 用户仍可在右上角显式选亮色或暗色。
  return 'system'
}

// 与 public/theme-bootstrap.js 保持同一套类切换逻辑（attribute="class"）
function applyTheme(resolved: 'light' | 'dark'): void {
  const root = document.documentElement
  root.classList.remove('light', 'dark')
  root.classList.add(resolved)
  root.style.colorScheme = resolved
}

function applyPalette(palette: Palette): void {
  document.documentElement.setAttribute('data-palette', palette)
}

/** The browser's own bar continues the site bar, whatever the style and light. */
function applyBrowserColor(): void {
  const board = getComputedStyle(document.documentElement).getPropertyValue('--board').trim()
  if (board) document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute('content', board))
}

// disableTransitionOnChange：切换瞬间全局禁用过渡，避免深浅色交叉淡化闪烁
function disableTransitionsOnce(): void {
  const style = document.createElement('style')
  style.appendChild(
    document.createTextNode(
      '*,*::before,*::after{-webkit-transition:none!important;-moz-transition:none!important;-o-transition:none!important;-ms-transition:none!important;transition:none!important}',
    ),
  )
  document.head.appendChild(style)
  const clear = () => {
    window.getComputedStyle(document.body)
    setTimeout(() => style.remove(), 1)
  }
  clear()
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(readStoredTheme)
  const [palette, setPaletteState] = useState<Palette>(readStoredPalette)
  const [systemTheme, setSystemTheme] = useState<'light' | 'dark'>(getSystemTheme)
  const resolvedTheme = theme === 'system' ? systemTheme : theme

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next)
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // 隐私模式：仅内存生效
    }
    disableTransitionsOnce()
  }, [])

  const setPalette = useCallback((next: Palette) => {
    setPaletteState(next)
    try {
      localStorage.setItem(PALETTE_KEY, next)
    } catch {
      // 隐私模式：仅内存生效
    }
    disableTransitionsOnce()
  }, [])

  // 系统偏好变化（含 theme==='system' 时由 resolvedTheme 派生应用）
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => setSystemTheme(getSystemTheme())
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    applyTheme(resolvedTheme)
    applyPalette(palette)
    applyBrowserColor()
  }, [resolvedTheme, palette])

  // 多标签同步：其他标签改主题后本标签跟随
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        const next = e.newValue
        setThemeState(next === 'light' || next === 'dark' ? next : 'system')
      } else if (e.key === PALETTE_KEY) {
        setPaletteState(paletteValue(e.newValue))
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      resolvedTheme,
      systemTheme,
      setTheme,
      themes: ['light', 'dark', 'system'],
      palette,
      setPalette,
      palettes: PALETTES,
    }),
    [theme, resolvedTheme, systemTheme, setTheme, palette, setPalette],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used within <ThemeProvider>')
  return ctx
}

/** 视觉特效组件用：允许在 Provider 外渲染（单测/嵌入页）时退回默认靛蓝纸白。 */
export function useSceneTheme(): { palette: Palette; resolvedTheme: 'light' | 'dark' } {
  const ctx = useContext(ThemeContext)
  if (ctx) return { palette: ctx.palette, resolvedTheme: ctx.resolvedTheme }
  const dark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  return { palette: DEFAULT_PALETTE, resolvedTheme: dark ? 'dark' : 'light' }
}
