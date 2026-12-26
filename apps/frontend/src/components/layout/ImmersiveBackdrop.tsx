import { useEffect, useRef, type CSSProperties } from 'react'

const STARS = Array.from({ length: 56 }, (_, index) => ({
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

  useEffect(() => {
    const node = ref.current
    if (!node) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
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
    window.addEventListener('pointermove', onMove, { passive: true })
    return () => {
      window.removeEventListener('pointermove', onMove)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [])

  return (
    <div ref={ref} className="immersive-backdrop" aria-hidden="true">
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