/** Where the last jump put its heading. While it is still there, that is the section the reader asked for. */
let arrival: { id: string; top: number } | null = null

/** Take the reader to a heading and mark it for a moment, so the landing is clear without any movement. */
export function jumpTo(target: Element | null) {
  if (!(target instanceof HTMLElement)) return
  target.scrollIntoView({ block: 'start', behavior: 'instant' })
  arrival = target.id ? { id: target.id, top: target.getBoundingClientRect().top } : null
  document.querySelector('[data-landed]')?.removeAttribute('data-landed')
  target.dataset.landed = ''
  window.setTimeout(() => target.removeAttribute('data-landed'), 2200)
}

/**
 * The last heading above the upper part of the screen. After a jump to a short section the next heading is up there too,
 * so the one jumped to counts until the reader moves on.
 */
export function headingInView(ids: string[]): string | null {
  if (arrival && ids.includes(arrival.id)) {
    const node = document.getElementById(arrival.id)
    if (node && Math.abs(node.getBoundingClientRect().top - arrival.top) < 60) return arrival.id
    arrival = null
  }
  let found: string | null = null
  for (const id of ids) {
    const node = document.getElementById(id)
    if (!node || node.getBoundingClientRect().top > window.innerHeight * 0.4) break
    found = id
  }
  return found
}
