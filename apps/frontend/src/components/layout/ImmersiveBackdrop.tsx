import { useEffect, useRef, type CSSProperties } from 'react'
import { useRouterState } from '@tanstack/react-router'
import { BackdropPhysics } from './BackdropPhysics'

const DUST = Array.from({ length: 20 }, (_, index) => ({
  left: `${(index * 47 + 9) % 98}%`,
  size: index % 5 === 0 ? 3 : index % 3 === 0 ? 2.4 : 1.8,
  duration: `${10 + (index % 7) * 2.1}s`,
  delay: `-${(index * 2.7) % 18}s`,
  drift: `${(index % 2 ? 1 : -1) * (34 + (index % 5) * 22)}px`,
  gold: index % 4 === 0,
}))

const STARS = Array.from({ length: 32 }, (_, index) => ({
  left: `${(index * 37 + 11) % 98}%`,
  top: `${(index * 53 + 7) % 96}%`,
  size: index % 7 === 0 ? 3 : index % 4 === 0 ? 2 : 1.4,
  delay: `${(index % 11) * -1.2}s`,
  gold: index % 6 === 0,
}))

/**
 * Site-wide living archive backdrop: aurora light fields, a rotating 3D glass
 * cube, orbital rings, a small planet and drifting shards behind every page.
 * Pure CSS transforms keep it cheap; the WebGL scene stays on the homepage.
 */
export function ImmersiveBackdrop() {
  const ref = useRef<HTMLDivElement>(null)
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  // The homepage already owns a full WebGL particle scene + archive backdrop;
  // keep the site-wide physics field for every other page to avoid doubling cost.
  const isHome = pathname === '/'

  useEffect(() => {
    const node = ref.current
    if (!node) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const syncPaused = () => node.classList.toggle('is-paused', document.hidden)
    syncPaused()
    document.addEventListener('visibilitychange', syncPaused)
    document.addEventListener('freeze', syncPaused)
    document.addEventListener('resume', syncPaused)
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches
    let raf = 0
    let tx = 0
    let ty = 0
    let cx = 0
    let cy = 0
    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return
      tx = (event.clientX / window.innerWidth - 0.5) * 2
      ty = (event.clientY / window.innerHeight - 0.5) * 2
      if (!raf) raf = requestAnimationFrame(tick)
    }
    const tick = () => {
      raf = 0
      cx += (tx - cx) * 0.08
      cy += (ty - cy) * 0.08
      node.style.setProperty('--backdrop-x', cx.toFixed(3))
      node.style.setProperty('--backdrop-y', cy.toFixed(3))
      if (Math.abs(tx - cx) > 0.002 || Math.abs(ty - cy) > 0.002) raf = requestAnimationFrame(tick)
    }
    if (finePointer) window.addEventListener('pointermove', onMove, { passive: true })
    return () => {
      if (finePointer) window.removeEventListener('pointermove', onMove)
      document.removeEventListener('visibilitychange', syncPaused)
      document.removeEventListener('freeze', syncPaused)
      document.removeEventListener('resume', syncPaused)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [])

  return (
    <div ref={ref} className="immersive-backdrop" aria-hidden="true">
      <span className="imm-scene-wrap"><span className="imm-scene" /></span>
      {!isHome && <span className="imm-texture-veil" />}
      {!isHome && <BackdropPhysics />}
      <span className="imm-rays" />
      <span className="imm-meteor imm-meteor--a" />
      <span className="imm-meteor imm-meteor--b" />
      <div className="imm-dust">
        {DUST.map((mote, index) => (
          <span
            key={index}
            className={mote.gold ? 'imm-mote imm-mote--gold' : 'imm-mote'}
            style={{
              left: mote.left,
              width: mote.size,
              height: mote.size,
              animationDuration: mote.duration,
              animationDelay: mote.delay,
              '--dust-drift': mote.drift,
            } as CSSProperties}
          />
        ))}
      </div>
      <span className="imm-aurora imm-aurora--a" />
      <span className="imm-aurora imm-aurora--b" />
      <span className="imm-aurora imm-aurora--c" />
      <span className="imm-grid" />
      <div className="imm-stars">
        {STARS.map((star, index) => (
          <span
            key={index}
            className={`imm-star${star.gold ? ' imm-star--gold' : ''}`}
            style={{
              left: star.left,
              top: star.top,
              width: star.size,
              height: star.size,
              animationDelay: star.delay,
            } as CSSProperties}
          />
        ))}
      </div>
      <div className="imm-orbit-stage">
        <span className="imm-ring imm-ring--a" />
        <span className="imm-ring imm-ring--b" />
        <span className="imm-ring imm-ring--c" />
        <span className="imm-planet" />
        <span className="imm-cube">
          <span className="imm-cube-face imm-cube-face--front" />
          <span className="imm-cube-face imm-cube-face--back" />
          <span className="imm-cube-face imm-cube-face--right" />
          <span className="imm-cube-face imm-cube-face--left" />
          <span className="imm-cube-face imm-cube-face--top" />
          <span className="imm-cube-face imm-cube-face--bottom" />
          <span className="imm-cube-core" />
        </span>
        <span className="imm-shard imm-shard--a" />
        <span className="imm-shard imm-shard--b" />
        <span className="imm-shard imm-shard--c" />
        <span className="imm-shard imm-shard--d" />
      </div>
      <span className="imm-floor" />
      <span className="imm-vignette" />
    </div>
  )
}