import { useEffect, useRef } from 'react'

import { useSceneTheme } from '@/components/theme-provider'
import { rgba, sceneColors } from '@/lib/scene-theme'

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  depth: number
  gold: boolean
}

interface Shockwave {
  x: number
  y: number
  r: number
  life: number
}

/**
 * 首页主视觉的靛紫粒子场：轻柔漂浮，指针靠近有排斥，点击漾开一圈冲击波，
 * 滚动时带景深位移。和全站 BackdropPhysics 同一套物理语言，但配色改为夜紫 + 淡金。
 */
export function HeroParticles({ active }: { active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const { palette } = useSceneTheme()

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    if (!active) {
      const idle = canvas.getContext('2d')
      idle?.clearRect(0, 0, canvas.width, canvas.height)
      return
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    // 主视觉始终在深色视频/靛紫夜底上，取当前色板的深色组。
    const C = sceneColors(palette, 'dark')

    let width = 0
    let height = 0
    let dpr = 1
    let raf = 0
    let last = 0
    let time = 0
    let particles: Particle[] = []
    let waves: Shockwave[] = []
    let scrollTarget = window.scrollY
    const pointer = { x: -9999, y: -9999, active: false }

    const count = () => (window.innerWidth < 760 ? 26 : 58)

    const seed = () => {
      particles = Array.from({ length: count() }, (_, i) => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.25) * 7,
        vy: -(2 + Math.random() * 6),
        r: i % 9 === 0 ? 2.2 : i % 4 === 0 ? 1.5 : 0.9,
        depth: 0.3 + Math.random() * 0.9,
        gold: i % 5 === 0,
      }))
    }

    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      width = Math.max(1, rect.width || window.innerWidth)
      height = Math.max(1, rect.height || window.innerHeight)
      dpr = Math.min(window.devicePixelRatio || 1, 1.25)
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      seed()
    }
    resize()

    const hero = canvas.closest('.home-editorial-hero') as HTMLElement | null

    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || !hero) return
      const rect = hero.getBoundingClientRect()
      const x = event.clientX - rect.left
      const y = event.clientY - rect.top
      if (x >= 0 && y >= 0 && x <= rect.width && y <= rect.height) {
        pointer.x = x
        pointer.y = y
        pointer.active = true
      } else {
        pointer.active = false
      }
    }
    const onDown = (event: PointerEvent) => {
      if (!hero) return
      const rect = hero.getBoundingClientRect()
      const x = event.clientX - rect.left
      const y = event.clientY - rect.top
      if (x < 0 || y < 0 || x > rect.width || y > rect.height) return
      waves.push({ x, y, r: 0, life: 1 })
      if (waves.length > 3) waves.shift()
      pointer.x = x
      pointer.y = y
      pointer.active = true
    }
    const onLeave = () => {
      pointer.active = false
    }
    const onScroll = () => {
      scrollTarget = window.scrollY
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('pointerdown', onDown, { passive: true })
    window.addEventListener('pointerleave', onLeave)
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', resize)

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw)
      if (document.hidden) {
        last = now
        return
      }
      if (now - last < 32) return
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000))
      last = now
      time += dt
      ctx.clearRect(0, 0, width, height)

      const scroll = scrollTarget * 0.045
      for (const p of particles) {
        p.vx += Math.sin(time * 0.42 + p.depth * 9) * 2.4 * dt
        p.vy += Math.cos(time * 0.31 + p.depth * 7) * 1.8 * dt - 1.8 * dt
        if (pointer.active) {
          const dx = p.x - pointer.x
          const dy = p.y - pointer.y
          const dist = Math.hypot(dx, dy)
          if (dist < 130 && dist > 0.01) {
            const force = (1 - dist / 130) * 180 * dt
            p.vx += (dx / dist) * force
            p.vy += (dy / dist) * force
          }
        }
        for (const wave of waves) {
          if (wave.life <= 0) continue
          const dx = p.x - wave.x
          const dy = p.y - wave.y
          const dist = Math.hypot(dx, dy)
          if (dist > 0.01 && Math.abs(dist - wave.r) < 46) {
            const push = (1 - Math.abs(dist - wave.r) / 46) * 32 * dt
            p.vx += (dx / dist) * push
            p.vy += (dy / dist) * push
          }
        }
        p.vx *= 0.992
        p.vy *= 0.992
        p.x += p.vx * dt * p.depth * 2.4
        p.y += p.vy * dt * p.depth * 2.4
        if (p.y < -12) {
          p.y = height + 10
          p.x = Math.random() * width
        }
        if (p.x < -12) p.x = width + 10
        if (p.x > width + 12) p.x = -10

        const y = ((p.y - scroll * p.depth) % (height + 24) + height + 24) % (height + 24) - 12
        const alpha = 0.36 + Math.sin(time * 1.4 + p.depth * 13) * 0.18
        ctx.beginPath()
        ctx.fillStyle = p.gold ? rgba(C.gold, alpha) : rgba(C.accent2, alpha * 0.9)
        ctx.arc(p.x, y, p.r * p.depth, 0, Math.PI * 2)
        ctx.fill()
      }

      // 邻近粒子之间极淡的连线，远看像星图而不是满屏网格。
      ctx.lineWidth = 0.6
      for (let i = 0; i < particles.length; i += 1) {
        const a = particles[i]!
        if (!a) continue
        for (let j = i + 1; j < particles.length; j += 1) {
          const b = particles[j]!
          const dx = a.x - b.x
          const dy = a.y - b.y
          const dist = Math.hypot(dx, dy)
          if (dist < 128) {
            ctx.strokeStyle = rgba(C.accent2, (1 - dist / 128) * 0.1)
            ctx.beginPath()
            ctx.moveTo(a.x, a.y)
            ctx.lineTo(b.x, b.y)
            ctx.stroke()
          }
        }
      }

      for (const wave of waves) {
        wave.r += 300 * dt
        wave.life -= dt * 0.9
        if (wave.life > 0) {
          ctx.beginPath()
          ctx.strokeStyle = rgba(C.light, wave.life * 0.36)
          ctx.lineWidth = 1.2
          ctx.arc(wave.x, wave.y, wave.r, 0, Math.PI * 2)
          ctx.stroke()
        }
      }
      waves = waves.filter((wave) => wave.life > 0)
    }
    raf = requestAnimationFrame(draw)

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointerleave', onLeave)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', resize)
    }
  }, [active, palette])

  return <canvas ref={canvasRef} className="ed-hero-particles" aria-hidden="true" />
}