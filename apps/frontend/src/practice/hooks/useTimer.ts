import { useEffect, useRef, useState } from 'react'
import { formatDuration } from '../lib/quiz'

export function useTimer(running: boolean): string {
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    if (!running) return undefined
    const startedAt = Date.now()
    const timer = window.setInterval(() => {
      setElapsed(Math.round((Date.now() - startedAt) / 1000))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [running])

  return formatDuration(elapsed)
}

export function useCountdown(
  running: boolean,
  limitSec: number,
  onExpire: () => void,
  initialRemainingSec?: number | null,
): { remaining: string; remainingSec: number; expired: boolean } {
  const initialSeconds = Math.min(
    Math.max(0, limitSec),
    Math.max(0, initialRemainingSec ?? limitSec),
  )
  const [remainingSec, setRemainingSec] = useState(initialSeconds)
  const [expired, setExpired] = useState(false)
  const onExpireRef = useRef(onExpire)
  const limitRef = useRef(limitSec)
  const expiredRef = useRef(false)

  useEffect(() => {
    onExpireRef.current = onExpire
  }, [onExpire])

  useEffect(() => {
    if (!running || expired) return undefined
    limitRef.current = limitSec
    expiredRef.current = false
    const startSeconds = Math.min(limitSec, initialSeconds)
    const deadline = Date.now() + startSeconds * 1000
    if (startSeconds <= 0) {
      expiredRef.current = true
      setExpired(true)
      onExpireRef.current()
      return undefined
    }
    const timer = window.setInterval(() => {
      const rest = Math.max(0, Math.round((deadline - Date.now()) / 1000))
      setRemainingSec(rest)
      if (rest <= 0) {
        expiredRef.current = true
        setExpired(true)
        window.clearInterval(timer)
        onExpireRef.current()
      }
    }, 250)
    return () => window.clearInterval(timer)
  }, [running, limitSec, expired, initialSeconds])

  return { remaining: formatDuration(remainingSec), remainingSec, expired }
}
