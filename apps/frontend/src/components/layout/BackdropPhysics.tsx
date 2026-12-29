import { useEffect, useRef } from 'react'

import { useSceneTheme } from '@/components/theme-provider'
import { rgba, sceneColors, tint } from '@/lib/scene-theme'

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  depth: number
  gold: boolean
}

/**
 * Site-wide interactive particle field: springy dust and star nodes react to
 * the pointer with soft repulsion, pick up a click/tap impulse, and drift with
 * scroll parallax. Paused while the tab is hidden; disabled for reduced motion.
 */
export function BackdropPhysics() {
  const ref = useRef<HTMLCanvasElement>(null)
  const { palette, resolvedTheme } = useSceneTheme()

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    // 跟随当前编辑部色板：靛紫/金（或用户选中的配色），不再使用旧墨绿。
    const C = sceneColors(palette, resolvedTheme)

    // Pre-render glow sprites once; drawing 58 radial gradients per frame was
    // measurable on low-power / software-rendered devices.
    const makeGlow = (hot: string, mid: string) => {
      const sprite = document.createElement('canvas')
      sprite.width = 64
      sprite.height = 64
      const g = sprite.getContext('2d')
      if (!g) return sprite
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
      grad.addColorStop(0, hot)
      grad.addColorStop(0.35, mid)
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)')
      g.fillStyle = grad
      g.fillRect(0, 0, 64, 64)
      return sprite
    }
    const glowAccent = makeGlow(rgba(tint(C.accent2, 0.35), 0.62), rgba(C.accent2, 0.16))
    const glowGold = makeGlow(rgba(tint(C.gold, 0.4), 0.68), rgba(C.gold, 0.18))

    let width = 0
    let height = 0
    let raf = 0
    let last = performance.now()
    let time = 0
    let particles: Particle[] = []
    let scrollTarget = 0
    let scrollSmooth = 0
    const pointer = { x: -9999, y: -9999, active: false, down: 0 }

    const isCompact = () => window.innerWidth < 760
    const count = isCompact() ? 20 : 42

    const seed = () => {
      particles = Array.from({ length: count }, (_, i) => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 14,
        vy: -(4 + Math.random() * 10),
        r: i % 9 === 0 ? 2.1 : i % 4 === 0 ? 1.5 : 1,
        depth: 0.35 + Math.random() * 0.9,
        gold: i % 6 === 0,
      }))
    }

    const resize = () => {
      width = window.innerWidth
      height = window.innerHeight
      const dpr = Math.min(window.devicePixelRatio || 1, 1.25)
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      if (!particles.length) seed()
    }
    resize()

    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return
      pointer.x = event.clientX
      pointer.y = event.clientY
      pointer.active = true
    }
    const onLeave = () => {
      pointer.active = false
      pointer.x = -9999
      pointer.y = -9999
    }
    const onDown = (event: PointerEvent) => {
      pointer.x = event.clientX
      pointer.y = event.clientY
      pointer.active = true
      pointer.down = 1
    }
    const onScroll = () => {
      scrollTarget = window.scrollY
    }
    onScroll()
    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('pointerleave', onLeave)
    window.addEventListener('pointerdown', onDown, { passive: true })
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', resize)

    const frameInterval = () => (isCompact() ? 42 : 33)
    const step = (now: number) => {
      raf = requestAnimationFrame(step)
      if (document.hidden) {
        last = now
        return
      }
      // 24–30fps is plenty for slow ambient dust and cuts continuous canvas
      // compositing work roughly in half on laptops and phones.
      if (now - last < frameInterval()) return
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000))
      last = now
      time += dt
      scrollSmooth += (scrollTarget - scrollSmooth) * Math.min(1, dt * 5)
      pointer.down *= Math.exp(-dt * 4.2)

      ctx.clearRect(0, 0, width, height)
      const parallax = scrollSmooth * 0.055
      const points: { x: number; y: number; depth: number }[] = []
      const reach = 150
      const reach2 = reach * reach

      for (const p of particles) {
        // Drift + very light turbulence so the field feels alive even at rest.
        p.vx += Math.sin(time * 0.34 + p.depth * 11) * 3.2 * dt
        p.vy += Math.cos(time * 0.27 + p.depth * 7) * 2.4 * dt - 2.2 * dt
        if (pointer.active) {
          const dx = p.x - pointer.x
          const dy = p.y - pointer.y
          const d2 = dx * dx + dy * dy
          if (d2 < reach2 && d2 > 1) {
            const d = Math.sqrt(d2)
            const strength = (1 - d / reach) * (pointer.down > 0.05 ? 860 : 300)
            p.vx += (dx / d) * strength * dt
            p.vy += (dy / d) * strength * dt
          }
        }
        const damp = Math.exp(-dt * 0.55)
        p.vx *= damp
        p.vy *= damp
        p.x += p.vx * dt
        p.y += p.vy * dt
        if (p.x < -30) p.x = width + 30
        else if (p.x > width + 30) p.x = -30
        if (p.y < -30) {
          p.y = height + 30
          p.x = Math.random() * width
        } else if (p.y > height + 30) p.y = -30
        const drawY = ((p.y - parallax * p.depth) % (height + 60) + (height + 60)) % (height + 60) - 30
        points.push({ x: p.x, y: drawY, depth: p.depth })
      }

      // Thin constellation lines between nearby nodes.
      ctx.lineWidth = 0.7
      for (let i = 0; i < points.length; i += 1) {
        const a = points[i]
        for (let j = i + 1; j < points.length; j += 1) {
          const b = points[j]
          const dx = a.x - b.x
          const dy = a.y - b.y
          const d2 = dx * dx + dy * dy
          if (d2 > 125 * 125) continue
          const alpha = (1 - Math.sqrt(d2) / 125) * 0.075 * a.depth * b.depth
          ctx.strokeStyle = rgba(C.accent2, alpha)
          ctx.beginPath()
          ctx.moveTo(a.x, a.y)
          ctx.lineTo(b.x, b.y)
          ctx.stroke()
        }
      }

      // Glowing dust nodes (sprite blits keep frame time flat).
      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i]
        const pt = points[i]
        const alpha = Math.min(0.68, 0.22 + p.depth * 0.27)
        const size = p.r * 11
        ctx.globalAlpha = alpha
        ctx.drawImage(p.gold ? glowGold : glowAccent, pt.x - size / 2, pt.y - size / 2, size, size)
        ctx.fillStyle = p.gold ? rgba(tint(C.gold, 0.35), 1) : rgba(tint(C.accent2, 0.25), 1)
        ctx.beginPath()
        ctx.arc(pt.x, pt.y, p.r, 0, Math.PI * 2)
        ctx.fill()
        ctx.globalAlpha = 1
      }
    }
    raf = requestAnimationFrame(step)

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerleave', onLeave)
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', resize)
    }
  }, [palette, resolvedTheme])

  return <canvas ref={ref} className="imm-physics" aria-hidden="true" />
}
