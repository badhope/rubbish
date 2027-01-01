import { useEffect, useState } from 'react'

/**
 * 图表颜色 token：直接读取当前主题/色板解析后的 CSS 变量。
 * ECharts 画在 canvas 上，不能直接吃 `var(--...)`；主题或配色切换时用
 * MutationObserver 重新取样，深色模式下的坐标轴、标签和提示框才不会仍是浅色。
 */
export interface ChartTheme {
  foreground: string
  muted: string
  border: string
  card: string
  chart1: string
  chart2: string
  chart3: string
  chart4: string
  chart5: string
  absurd: string
}

function readCssVar(style: CSSStyleDeclaration | null, name: string, fallback: string): string {
  const value = style?.getPropertyValue(name).trim()
  return value || fallback
}

export function readChartTheme(): ChartTheme {
  const style = typeof document !== 'undefined' ? getComputedStyle(document.documentElement) : null
  return {
    foreground: readCssVar(style, '--foreground', '#17191d'),
    muted: readCssVar(style, '--muted-foreground', '#60636d'),
    border: readCssVar(style, '--border', '#dedfe2'),
    card: readCssVar(style, '--card', '#ffffff'),
    chart1: readCssVar(style, '--chart-1', '#2f6b52'),
    chart2: readCssVar(style, '--chart-2', '#5f9e7d'),
    chart3: readCssVar(style, '--chart-3', '#8aa79b'),
    chart4: readCssVar(style, '--chart-4', '#c7a24b'),
    chart5: readCssVar(style, '--chart-5', '#3f7d8c'),
    absurd: readCssVar(style, '--absurd', '#9b6e17'),
  }
}

export function useChartTheme(): ChartTheme {
  const [theme, setTheme] = useState<ChartTheme>(() => readChartTheme())
  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return
    const root = document.documentElement
    const observer = new MutationObserver(() => setTheme(readChartTheme()))
    observer.observe(root, { attributes: true, attributeFilter: ['class', 'data-palette'] })
    return () => observer.disconnect()
  }, [])
  return theme
}
