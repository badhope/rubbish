import { describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import { BackdropPhysics } from '../BackdropPhysics'

describe('BackdropPhysics', () => {
  it('mounts its canvas and exits immediately for reduced motion', () => {
    const original = window.matchMedia
    window.matchMedia = vi.fn().mockReturnValue({
      matches: true,
      media: '(prefers-reduced-motion: reduce)',
      addEventListener: () => {},
      removeEventListener: () => {},
    }) as unknown as typeof window.matchMedia
    try {
      const { container } = render(<BackdropPhysics />)
      const canvas = container.querySelector('canvas.imm-physics')
      expect(canvas).toBeInTheDocument()
      expect(canvas).toHaveAttribute('aria-hidden', 'true')
    } finally {
      window.matchMedia = original
    }
  })
})
