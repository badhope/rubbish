import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { InkCurrents } from '@/components/layers/ink-currents'

describe('InkCurrents', () => {
  it('renders two side rails with flowing ink paths and orbiting markers', () => {
    const { container } = render(<InkCurrents />)
    expect(container.querySelectorAll('.ink-rail')).toHaveLength(2)
    expect(container.querySelectorAll('.ink-rail-left')).toHaveLength(1)
    expect(container.querySelectorAll('.ink-rail-right')).toHaveLength(1)
    const flows = container.querySelectorAll('.ink-current-flow')
    expect(flows).toHaveLength(8)
    expect(Array.from(flows).every((flow) => flow.getAttribute('pathLength') === '1000')).toBe(true)
    expect(container.querySelectorAll('.ink-orbit')).toHaveLength(4)
    expect(container.querySelectorAll('.ink-star')).toHaveLength(4)
  })
})
