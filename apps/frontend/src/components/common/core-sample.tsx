/**
 * The state mark: the sphere, and one thing the matter with it.
 * empty   the ring is only dotted in: nothing is here yet
 * missing a piece of the ring is gone: the address points at nothing
 * locked  a keyhole where the sighting tube would be: this belongs to another role
 * error   the ring has slipped off the sphere: the request broke, try again
 * offline everything is faint and cut across: no connection
 */
export type CoreSampleKind = 'empty' | 'missing' | 'locked' | 'error' | 'offline'

const RING = { cx: 50, cy: 46, rx: 42, ry: 13 }

export function CoreSample({ kind, className, label }: { kind: CoreSampleKind; className?: string; label?: string }) {
  return (
    <svg
      viewBox="0 0 100 92"
      className={['core-sample', `core-${kind}`, className].filter(Boolean).join(' ')}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
      fill="none"
      stroke="currentColor"
    >
      <g opacity={kind === 'offline' ? 0.4 : 1}>
        <circle cx="50" cy="46" r="32" strokeWidth="1.6" strokeDasharray={kind === 'empty' ? '2 5' : undefined} />
        <ellipse cx="50" cy="46" rx="12" ry="32" strokeWidth="1.2" opacity=".55" />
        <ellipse {...RING} cy={kind === 'error' ? 58 : 46} strokeWidth="4.6"
          transform={`rotate(${kind === 'error' ? 14 : -18} 50 46)`}
          strokeDasharray={kind === 'empty' ? '3 6' : kind === 'missing' ? '128 44' : undefined}
          strokeDashoffset={kind === 'missing' ? -16 : undefined} />
      </g>
      {kind === 'locked' && <path className="core-mark" d="M50 36a7 7 0 0 1 3.6 13l2.4 11H44l2.4-11A7 7 0 0 1 50 36Z" fill="var(--background)" strokeWidth="2.6" />}
      {kind === 'offline' && <path className="core-crack" d="M10 78 90 14" strokeWidth="3" />}
    </svg>
  )
}
