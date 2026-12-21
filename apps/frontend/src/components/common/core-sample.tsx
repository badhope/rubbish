/**
 * Strata's state mark: three plates of the site's own layer drawing.
 * empty   the top plate is only an outline: nothing has been laid here yet
 * missing the middle plate is gone: the address points at a layer that is not there
 * locked  the top plate carries a keyhole: this layer belongs to another role
 * error   the middle plate has slipped: the request broke, try again
 * offline the plates are faint and cut: no connection
 */
export type CoreSampleKind = 'empty' | 'missing' | 'locked' | 'error' | 'offline'

function Plate({ y, dashed, faint, shift = 0 }: { y: number; dashed?: boolean; faint?: boolean; shift?: number }) {
  const x = shift
  const top = `${x + 8},${y + 14} ${x + 48},${y} ${x + 88},${y + 14} ${x + 48},${y + 28}`
  const front = `${x + 8},${y + 14} ${x + 48},${y + 28} ${x + 48},${y + 33} ${x + 8},${y + 19}`
  const side = `${x + 48},${y + 28} ${x + 88},${y + 14} ${x + 88},${y + 19} ${x + 48},${y + 33}`
  if (dashed) {
    return <polygon points={top} fill="none" stroke="currentColor" strokeWidth="1.4" strokeDasharray="4 4" opacity=".7" />
  }
  return (
    <g opacity={faint ? 0.35 : 1}>
      <polygon points={front} className="core-front" />
      <polygon points={side} className="core-side" />
      <polygon points={top} className="core-top" />
      <path d={`M${x + 24} ${y + 13} L${x + 48} ${y + 5} M${x + 30} ${y + 16} L${x + 60} ${y + 6} M${x + 38} ${y + 18} L${x + 66} ${y + 9}`} className="core-ink" />
    </g>
  )
}

export function CoreSample({ kind, className, label }: { kind: CoreSampleKind; className?: string; label?: string }) {
  return (
    <svg
      viewBox="0 0 100 92"
      className={['core-sample', `core-${kind}`, className].filter(Boolean).join(' ')}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      <Plate y={52} faint={kind === 'offline'} />
      {kind === 'missing' ? <Plate y={30} dashed /> : <Plate y={30} faint={kind === 'offline'} shift={kind === 'error' ? 7 : 0} />}
      {kind === 'empty' ? <Plate y={8} dashed /> : kind === 'missing' ? <Plate y={8} /> : <Plate y={8} faint={kind === 'offline'} />}
      {kind === 'locked' && (
        <g className="core-mark">
          <circle cx="48" cy="20" r="4.2" />
          <path d="M46.2 22.5 L45.4 28 H50.6 L49.8 22.5 Z" />
        </g>
      )}
      {kind === 'error' && <path d="M60 41 L55 47 L61 50 L56 57" className="core-crack" />}
      {kind === 'offline' && <path d="M4 46 L96 30" className="core-crack" />}
    </svg>
  )
}
