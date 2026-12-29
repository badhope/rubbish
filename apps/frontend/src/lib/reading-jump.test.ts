import { beforeEach, describe, expect, it, vi } from 'vitest'
import { headingInView, jumpTo } from './reading-jump'

/** Three headings close together, as around a very short section. `at` is where each stands on the screen. */
const at: Record<string, number> = {}
beforeEach(() => {
  document.body.innerHTML = '<h2 id="a">a</h2><h2 id="b">b</h2><h2 id="c">c</h2>'
  Object.assign(at, { a: 20, b: 120, c: 260 })
  Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true })
  document.querySelectorAll('h2').forEach((node) => {
    node.getBoundingClientRect = () => ({ top: at[node.id] }) as DOMRect
    node.scrollIntoView = vi.fn(() => { const by = at[node.id] - 126; for (const id in at) at[id] -= by })
  })
})

describe('headingInView', () => {
  it('names the last heading in the upper part of the screen', () => {
    expect(headingInView(['a', 'b', 'c'])).toBe('c')
    at.c = 600
    expect(headingInView(['a', 'b', 'c'])).toBe('b')
  })

  it('names the section jumped to, even when the next heading is close below it', () => {
    jumpTo(document.getElementById('b'))
    expect(headingInView(['a', 'b', 'c'])).toBe('b')
  })

  it('goes back to the screen once the reader scrolls on', () => {
    jumpTo(document.getElementById('b'))
    for (const id in at) at[id] -= 100
    expect(headingInView(['a', 'b', 'c'])).toBe('c')
    for (const id in at) at[id] += 100
    expect(headingInView(['a', 'b', 'c'])).toBe('c')
  })
})
