import { useMemo, useSyncExternalStore } from 'react'

/**
 * 题小星图表沿用 Rubbish 站点 token：从当前文档计算出的 CSS 变量里取色，
 * 再经 1×1 canvas 归一成 rgb，交给 ECharts（它不直接解析 oklch）。
 * 监听 html class / palette 变化，主站切换亮暗后图表跟着重绘。
 */
export interface PracticeChartPalette {
  ink: string
  muted: string
  line: string
  /** 作答量：站点的朱砂强调色 */
  accent: string
  /** 答对量：站点主色（墨绿） */
  moss: string
  /** 正确率折线：站点主色 */
  gold: string
  surface: string
  background: string
}

function subscribe(onChange: () => void): () => void {
  if (typeof document === 'undefined') return () => {}
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'data-palette', 'style'],
  })
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  media.addEventListener('change', onChange)
  return () => {
    observer.disconnect()
    media.removeEventListener('change', onChange)
  }
}

function getSnapshot(): string {
  if (typeof document === 'undefined') return 'ssr'
  const root = document.documentElement
  const style = window.getComputedStyle(root)
  return [
    root.className,
    root.dataset.palette ?? '',
    style.getPropertyValue('--primary').trim(),
    style.getPropertyValue('--foreground').trim(),
  ].join('|')
}

function getServerSnapshot(): string {
  return 'ssr'
}

function resolveColor(varName: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback
  const probe = document.createElement('span')
  probe.style.cssText = `position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;pointer-events:none;background-color:var(${varName})`
  document.body.appendChild(probe)
  const computed = window.getComputedStyle(probe).backgroundColor
  probe.remove()
  if (!computed || computed === 'transparent' || computed === 'rgba(0, 0, 0, 0)') return fallback
  if (/^rgba?\(/i.test(computed)) return computed
  const canvas = document.createElement('canvas')
  canvas.width = 1
  canvas.height = 1
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return fallback
  ctx.fillStyle = '#010203'
  ctx.fillRect(0, 0, 1, 1)
  ctx.fillStyle = computed
  ctx.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
  // canvas 解析失败时会保留哨兵色 #010203
  if (a === 0 || (r === 1 && g === 2 && b === 3)) return fallback
  return `rgb(${r}, ${g}, ${b})`
}

export function useChartPalette(): PracticeChartPalette {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
  return useMemo<PracticeChartPalette>(() => {
    const primary = resolveColor('--primary', '#315b51')
    const absurd = resolveColor('--absurd', '#a8442a')
    return {
      ink: resolveColor('--foreground', '#1d2523'),
      muted: resolveColor('--muted-foreground', '#76807a'),
      line: resolveColor('--border', '#ddd5c5'),
      accent: absurd,
      moss: primary,
      gold: primary,
      surface: resolveColor('--card', '#fbf9f3'),
      background: resolveColor('--background', '#f4f0e7'),
    }
    // snapshot 变化代表站点主题/配色已切换，需要重新读取 CSS 变量
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot])
}
