import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { PageOpening } from '../page-opening'

describe('PageOpening', () => {
  it('keeps the page opening readable and announces the wait politely', () => {
    const { container } = render(<PageOpening />)
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite')
    expect(screen.getByText(/正在打开页面|Opening page/)).toBeInTheDocument()
    expect(container.querySelector('.page-opening-route')).not.toBeNull()
    expect(container.querySelectorAll('.page-opening-bar')).toHaveLength(3)
    expect(container.querySelector('.page-opening-orbit')).not.toBeNull()
    expect(container.querySelectorAll('.page-opening-ring')).toHaveLength(3)
  })
})
