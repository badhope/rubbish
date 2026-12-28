import { useId } from 'react'

/**
 * The site's small mark, a proposal: a 6 with one ring of the emblem's instrument round it. The emblem itself has too
 * much drawing in it to be read below about 120 px, so it is shown whole where there is room, and this stands in for
 * it in the header, the footer and the browser tab.
 */
export function SiteMark({ className }: { className?: string }) {
  const gap = useId()
  return (
    <svg viewBox="0 0 48 48" className={className} fill="none" stroke="currentColor" aria-hidden="true" focusable="false">
      {/* The ring passes in front of the 6, so the 6 is cut away along its front edge. */}
      <mask id={gap} maskUnits="userSpaceOnUse" x="0" y="0" width="48" height="48">
        <rect width="48" height="48" fill="#fff" stroke="none" />
        <path d="M45.6 22.7c1.2 3.2-7.7 8.7-19.8 12.3S3 38.8 1.9 35.6" stroke="#000" strokeWidth="5.6" />
      </mask>
      <g mask={`url(#${gap})`} strokeWidth="5.6">
        <path d="M33.8 5.2C20.8 9 12.6 18.6 12.6 29.6" />
        <circle cx="24.2" cy="29.6" r="11.6" />
      </g>
      <path d="M36.9 21.1c4.9-.6 8.1-.1 8.7 1.6 1.2 3.2-7.7 8.7-19.8 12.3S3 38.8 1.9 35.6c-.7-2 2.3-4.9 7.6-7.8" strokeWidth="2.8" strokeLinecap="round" />
    </svg>
  )
}
