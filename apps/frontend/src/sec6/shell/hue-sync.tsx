import { useLayoutEffect } from 'react'
import { useRouterState } from '@tanstack/react-router'
import { usePlaceHere } from './here'

const BAR: Record<string, string> = {
  ink: '#000000', advances: '#0b2545', perspectives: '#33240c', open: '#0f2e20', rubbish: '#431d14', inquiry: '#1b2027', ailab: '#20163f',
}

/** Prints the page in its section's colour: one attribute on <html>, read by sec6.css. */
export function HueSync() {
  const home = useRouterState({ select: (state) => (state.resolvedLocation ?? state.location).pathname === '/' })
  const hue = usePlaceHere()?.hue ?? 'ink'
  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.hue = hue
    if (home) root.dataset.page = 'home'
    else delete root.dataset.page
    document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((tag) => { tag.content = BAR[hue] })
  }, [home, hue])
  return null
}
