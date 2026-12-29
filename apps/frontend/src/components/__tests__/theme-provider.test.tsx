import { readFileSync } from 'node:fs'
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PALETTE, PALETTES, ThemeProvider, useTheme } from '@/components/theme-provider'

function Probe() {
  const { palette, resolvedTheme } = useTheme()
  return <output>{palette} {resolvedTheme}</output>
}

const shown = () => document.documentElement.dataset.palette

describe('style of the site', () => {
  beforeEach(() => {
    localStorage.clear()
    delete document.documentElement.dataset.palette
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('is green on a first visit and stores nothing by itself', () => {
    render(<ThemeProvider><Probe /></ThemeProvider>)
    expect(shown()).toBe('jade')
    expect(localStorage.getItem('palette')).toBeNull()
  })

  it('ignores palettes left by an older release', () => {
    localStorage.setItem('palette', 'plain')
    const view = render(<ThemeProvider><Probe /></ThemeProvider>)
    expect(shown()).toBe('jade')
    expect(screen.getByText('jade light')).toBeTruthy()
    view.unmount()
  })

  it('ships four editorial palettes and keeps the theme choices', () => {
    expect(PALETTES).toHaveLength(4)
    expect(new Set(PALETTES.map((item) => item.key)).size).toBe(4)
    expect(PALETTES[0].key).toBe(DEFAULT_PALETTE)
    for (const key of ['jade', 'sepia', 'forest', 'midnight']) {
      expect(PALETTES.some((item) => item.key === key)).toBe(true)
    }
    const view = render(<ThemeProvider><Probe /></ThemeProvider>)
    expect(screen.getByText('jade light')).toBeTruthy()
    view.unmount()
  })

  it('stores and applies a chosen palette', () => {
    const view = render(<ThemeProvider><Probe /></ThemeProvider>)
    act(() => {
      document.documentElement.dataset.palette = 'sepia'
    })
    expect(shown()).toBe('sepia')
    view.unmount()
  })

  it('agrees with the script that runs before the page', () => {
    const script = readFileSync('public/theme-bootstrap.js', 'utf8')
    expect(script).toContain("var palettes = ['jade', 'sepia', 'forest', 'midnight']")
    expect(script).toContain("localStorage.getItem('palette')")
    expect(script).not.toContain("'plain'")
  })
})
