import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { useGlobalTabKeys } from '@/hooks/use-global-tab-keys'

function Harness() {
  useGlobalTabKeys()
  const [active, setActive] = useState<'one' | 'two' | 'three'>('one')
  return (
    <div role="tablist" aria-label="示例">
      {(['one', 'two', 'three'] as const).map((key) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={active === key}
          onClick={() => setActive(key)}
        >
          {key}
        </button>
      ))}
    </div>
  )
}

describe('useGlobalTabKeys', () => {
  it('moves focus and selection with arrow keys and Home/End', () => {
    render(<Harness />)
    const one = screen.getByRole('tab', { name: 'one' })
    const two = screen.getByRole('tab', { name: 'two' })
    const three = screen.getByRole('tab', { name: 'three' })

    one.focus()
    fireEvent.keyDown(one, { key: 'ArrowRight' })
    expect(two).toHaveFocus()
    expect(two).toHaveAttribute('aria-selected', 'true')

    fireEvent.keyDown(two, { key: 'End' })
    expect(three).toHaveFocus()
    expect(three).toHaveAttribute('aria-selected', 'true')

    fireEvent.keyDown(three, { key: 'ArrowRight' })
    expect(one).toHaveFocus()

    fireEvent.keyDown(one, { key: 'End' })
    expect(three).toHaveFocus()
  })
})
