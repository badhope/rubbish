import type { Palette } from '@/components/theme-provider'

/**
 * 3D 场景与 Canvas 粒子共用的配色表。
 *
 * 与 editorial.css 中的四套色板保持一致：主色取 --link，辅色取 --chart-2，
 * 金线取 --chart-4；这样切配色或明暗时，WebGL 模型与背景粒子也会跟着换，
 * 不再残留旧墨绿主题的薄荷色发光。
 */
export interface SceneColors {
  accent: string
  accent2: string
  gold: string
  ink: string
  paper: string
  light: string
}

const SCENE_COLORS: Record<Palette, { light: SceneColors; dark: SceneColors }> = {
  jade: {
    light: { accent: '#254fa6', accent2: '#68528d', gold: '#b88d46', ink: '#17191d', paper: '#ffffff', light: '#f4ead7' },
    dark: { accent: '#8d9dff', accent2: '#b8a4ff', gold: '#d6b06f', ink: '#f4f1ea', paper: '#08090f', light: '#f4ead7' },
  },
  sepia: {
    light: { accent: '#8a4b26', accent2: '#4f6b52', gold: '#9a5c22', ink: '#2a2117', paper: '#fbf6ea', light: '#f4ead7' },
    dark: { accent: '#e2b57b', accent2: '#9cbb9d', gold: '#d8aa6c', ink: '#f4ead7', paper: '#17130e', light: '#f4ead7' },
  },
  forest: {
    light: { accent: '#2f6b52', accent2: '#6b8f70', gold: '#b88d46', ink: '#1b2a22', paper: '#f6f7f2', light: '#f4ead7' },
    dark: { accent: '#9dd7b5', accent2: '#b3d6a8', gold: '#d6b06f', ink: '#edf4ee', paper: '#0b130f', light: '#f4ead7' },
  },
  midnight: {
    light: { accent: '#1f5fa8', accent2: '#5b7fa6', gold: '#b88d46', ink: '#172233', paper: '#f4f7fb', light: '#f4ead7' },
    dark: { accent: '#9dc8f7', accent2: '#9fb7d4', gold: '#d6b06f', ink: '#ecf3fb', paper: '#080e17', light: '#f4ead7' },
  },
}

export function sceneColors(palette: Palette, mode: 'light' | 'dark' = 'light'): SceneColors {
  return SCENE_COLORS[palette]?.[mode] ?? SCENE_COLORS.jade.light
}

function toRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim()
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean
  const n = Number.parseInt(full.slice(0, 6), 16)
  if (!Number.isFinite(n)) return [0, 0, 0]
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function hexNumber(hex: string): number {
  const [r, g, b] = toRgb(hex)
  return (r << 16) | (g << 8) | b
}

export function rgba(hex: string, alpha: number): string {
  const [r, g, b] = toRgb(hex)
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`
}

/** 把主题色向白色提亮，用于深色页眉上的柔光与补光。 */
export function tint(hex: string, whiteRatio: number): string {
  const [r, g, b] = toRgb(hex)
  const w = Math.max(0, Math.min(1, whiteRatio))
  const mix = (v: number) => Math.round(v + (255 - v) * w)
  return `#${[mix(r), mix(g), mix(b)].map((v) => v.toString(16).padStart(2, '0')).join('')}`
}

