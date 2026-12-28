import { useEffect, useRef, useState, type RefObject } from 'react'
import { cn } from '@/lib/utils'
import type { SectionKey } from '@/sec6/sections'
import { about, multiply, slerp, type Quat } from './geometry'
import { lookAt, STAGE, stillOf, type RestPalette } from './look'
import { driftAt } from './motion'
import { createSphereRenderer, type SphereRenderer } from './renderer'

interface Pose { attitude: Quat; light: number[]; tint: number[][]; day: number }

/**
 * How the instrument was last left, on whichever page. The next drawing starts from there, so going from one
 * section to another turns one instrument instead of showing a second picture.
 */
let last: Pose | null = null

/**
 * The armillary sphere, turned to `focus`, or at rest.
 *
 * A still is there from the first paint. The live drawing starts only when something has to move: the opening
 * or section board (`idle`), arriving from another drawing, or a change of `focus`. When it has finished turning it stops, unless
 * it is `idle`. With reduced motion, or without WebGL 2, the still changes instead and nothing moves.
 */
export function Sphere({ focus, palette = 'gold', idle = false, lean, eager = false, className }: {
  focus: SectionKey | null
  palette?: RestPalette
  /** Keep drifting slowly while on screen. */
  idle?: boolean
  /** The area whose pointer the instrument leans toward. */
  lean?: RefObject<HTMLElement | null>
  eager?: boolean
  className?: string
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const aim = useRef(focus)
  const wake = useRef<(() => void) | undefined>(undefined)
  const [first] = useState(focus)
  const [live, setLive] = useState(false)

  useEffect(() => {
    const surface = canvas.current
    if (!surface) return
    let renderer: SphereRenderer | null = null
    let failed = false
    let frame = 0
    let before = 0
    let clock = 0
    let visible = true
    let density = Math.min(window.devicePixelRatio || 1, window.innerWidth < 768 ? 1.75 : 1.4)
    let slow = 0
    const start = lookAt(first, 0, palette)
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    let pose: Pose = last && !reduced.matches ? last : { ...start, tint: start.tint.map((tint) => [...tint]), day: 0 }
    const hand = { x: 0, y: 0 }

    const fit = () => {
      const side = Math.round(surface.clientWidth * density)
      if (side) renderer?.resize(side, side)
    }
    const open = () => {
      if (renderer || failed) return Boolean(renderer)
      renderer = createSphereRenderer(surface)
      failed = !renderer
      if (renderer) fit()
      return Boolean(renderer)
    }
    const queue = () => {
      if (!frame && visible && !document.hidden && !reduced.matches && open()) frame = requestAnimationFrame(paint)
    }
    const paint = (at: number) => {
      frame = 0
      // Thirty frames per second are enough for the ambient motion.
      if (idle && before && at - before < 31) { queue(); return }
      const step = before ? Math.min(at - before, 80) : 16
      before = at
      clock += step / 1000
      const ease = 1 - Math.exp(-step / 250)
      const drift = driftAt(idle ? clock : 0, aim.current !== null)
      const day = pose.day + (drift.day - pose.day) * ease
      const goal = lookAt(aim.current, day, palette)
      const attitude = multiply(
        multiply(about([1, 0, 0], drift.pitch - hand.y * 0.075), about([0, 1, 0], drift.yaw + hand.x * 0.12)),
        goal.attitude,
      )
      const next = slerp(pose.attitude, attitude, ease)
      const moved = Math.abs(1 - Math.abs(next[0] * attitude[0] + next[1] * attitude[1] + next[2] * attitude[2] + next[3] * attitude[3]))
      pose = {
        attitude: next, day,
        light: pose.light.map((value, i) => value + (goal.light[i] - value) * ease),
        tint: pose.tint.map((tint, i) => tint.map((value, j) => value + (goal.tint[i][j] - value) * ease)),
      }
      last = pose
      renderer?.draw({
        // Move the geometry only. Keep specular details anchored to the engraved marks.
        ...STAGE, attitude: pose.attitude, day: pose.day, time: 0, light: pose.light, tint: pose.tint as unknown as [number, number, number][],
      })
      setLive(true)
      // A machine that cannot keep up gets fewer pixels, then a drawing that has stopped where it is.
      slow = step > 48 ? slow + 1 : Math.max(0, slow - 1)
      if (slow > 20) {
        slow = 0
        if (density <= 0.6) return
        density *= 0.66
        fit()
      }
      const settled = moved < 0.0000004 && pose.light.every((value, i) => Math.abs(value - goal.light[i]) < 0.004)
      if (idle || !settled) queue()
      else before = 0
    }
    const rest = () => {
      if (frame) cancelAnimationFrame(frame)
      frame = 0
      before = 0
    }
    const seen = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      if (!visible) rest()
      else if (idle || renderer) queue()
    })
    const sized = new ResizeObserver(() => { if (renderer) { fit(); queue() } })
    const hidden = () => { if (document.hidden || reduced.matches) rest(); else if (idle || renderer) queue() }
    const motionChanged = () => {
      if (reduced.matches) { rest(); setLive(false) }
      else queue()
    }
    const area = lean?.current
    const point = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || reduced.matches) return
      const box = surface.getBoundingClientRect()
      if (!box.width || !box.height) return
      hand.x = Math.max(-1.2, Math.min(1.2, ((event.clientX - box.left) / box.width) * 2 - 1))
      hand.y = Math.max(-1.2, Math.min(1.2, 1 - ((event.clientY - box.top) / box.height) * 2))
    }
    const leave = () => { hand.x = 0; hand.y = 0 }
    seen.observe(surface)
    sized.observe(surface)
    document.addEventListener('visibilitychange', hidden)
    reduced.addEventListener('change', motionChanged)
    area?.addEventListener('pointermove', point)
    area?.addEventListener('pointerleave', leave)
    area?.addEventListener('pointercancel', leave)
    wake.current = queue
    // After the words have been painted.
    const wait = idle || last ? window.setTimeout(queue, last ? 0 : 160) : 0
    return () => {
      window.clearTimeout(wait)
      wake.current = undefined
      rest()
      seen.disconnect()
      sized.disconnect()
      document.removeEventListener('visibilitychange', hidden)
      reduced.removeEventListener('change', motionChanged)
      area?.removeEventListener('pointermove', point)
      area?.removeEventListener('pointerleave', leave)
      area?.removeEventListener('pointercancel', leave)
      renderer?.dispose()
    }
  }, [first, idle, lean, palette])

  useEffect(() => {
    if (aim.current === focus) return
    aim.current = focus
    wake.current?.()
  }, [focus])

  return (
    <span className={cn('sphere', className)} data-live={live ? '' : undefined} aria-hidden="true">
      <img src={stillOf(focus, palette)} alt="" width={1000} height={1000} decoding="async" fetchPriority={eager ? 'high' : undefined} loading={eager ? 'eager' : 'lazy'} />
      <canvas ref={canvas} />
    </span>
  )
}
