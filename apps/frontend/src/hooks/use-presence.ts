import { useEffect, useRef, useState } from 'react'

/**
 * Keep a short-lived value mounted long enough to play its exit animation.
 *
 * React removes conditional UI in the same commit that clears the state, so a
 * CSS `animation` on mount can enter but never leave. The hook holds the last
 * value for `exitMs`, exposing `leaving` for the exit class, then unmounts it.
 * Values that are falsey (`null`, `''`, `false`) count as absent.
 */
export function usePresence<T>(value: T | null | undefined, exitMs = 160) {
  const active = value !== null && value !== undefined && value !== '' && value !== false
  const [present, setPresent] = useState<T | null>(active ? (value as T) : null)
  const [leaving, setLeaving] = useState(false)
  const timer = useRef<number | null>(null)

  useEffect(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
    if (active) {
      setPresent(value as T)
      setLeaving(false)
      return
    }
    if (present === null) return
    setLeaving(true)
    timer.current = window.setTimeout(() => {
      timer.current = null
      setPresent(null)
      setLeaving(false)
    }, exitMs)
    return () => {
      if (timer.current !== null) {
        window.clearTimeout(timer.current)
        timer.current = null
      }
    }
  }, [active, exitMs, present, value])

  return { present, leaving }
}

/** Shared class names for the enter/exit pair used across status surfaces. */
export function presenceClass(leaving: boolean): string {
  return leaving ? 'presence-exit' : 'presence-enter'
}
